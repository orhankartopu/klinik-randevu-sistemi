#!/usr/bin/env python3
"""
T3 FORWARD EVIDENCE LEDGER — Phase 1.25.

Amaç: T3 no-show SHADOW tahminlerinin FORWARD (ileriye dönük) başarımını,
sabit-lead (fixed-lead) protokolüyle, belirsizlik ölçütleriyle ve DEĞİŞMEZ
(append-only) bir kanıt kaydına yazarak gözlemlenebilir kılmak.

KESİN SINIRLAR:
  * Veritabanına yalnız okuma (salt-okuma oturumu). Hiçbir yazma fiili yapılmaz.
  * Mevcut outcome-linkage (matchOutcomesT3) DEĞİŞTİRİLMEZ; yalnız
    ml_predictions.eventual_outcome OKUNUR (1=gelmedi/no-show=pozitif, 0=geldi=negatif,
    NULL=henüz olgunlaşmamış).
  * "En son / randevuya en yakın tahmin" (optimism bias) ASLA seçilmez.
  * T3 is_active durumu okunmaz da yazılmaz da; bu araç modeli aktive etmez.
  * Ledger append-only: aynı kimlik yeniden üretilirse HİÇBİR satır eklenmez/dokunulmaz.

Çalıştırma (salt-okuma):
  DATABASE_URL=... GIT_COMMIT=$(git rev-parse --short HEAD) \
    python3 scripts/ml/forward_evidence_monitor.py
"""
import os
import re
import sys
import json
import math
import hashlib
import datetime as dt

SCHEMA_VERSION = "t3-forward-evidence-v1"
PROTOCOL_VERSION = "fixed-lead-7d-v1"

# Sabit-lead protokolü. Günlük shadow cron (0 6 * * *, HORIZON=7) her randevuyu
# 7..1 gün önceden birer kez skorlar; as_of_ts = koşu günü (gece yarısı UTC),
# lead = (appt.date - as_of_ts::date) tam gün. target=7'ye en yakını seçilir;
# tolerance=1, günlük kadans + tam-gün granülerliği + atlanan-koşuya sağlamlık
# gerekçesiyle (pencere [6,8] → asla kısa-lead/optimistik tahmin seçilmez).
TARGET_LEAD_DAYS = 7
TOLERANCE_DAYS = 1

# Ön-taahhütlü eşikler (bilimsel; değişmez). Sağlanmadan FORWARD_VALIDATED yoktur.
MIN_MATURED = 100
MIN_POSITIVE = 20

STATE_INSUFFICIENT = "INSUFFICIENT_EVIDENCE"
STATE_ELIGIBLE = "FORWARD_EVALUATION_ELIGIBLE"

LEDGER_PATH = os.environ.get("LEDGER_PATH", "logs/forward-evidence-ledger.jsonl")


class TenantConfigError(Exception):
    """Tenant runtime konfigurasyonu gecersiz/eksik — fail-closed."""


def resolve_tenant_id(env=None):
    """Tenant'i YALNIZ runtime config'ten (TENANT_ID env) al. Pozitif tam sayi olmali.
    Eksik/0/negatif/tam-sayi-degil -> TenantConfigError (fail-closed). tenant=1 fallback YOK,
    appointment'tan tahmin YOK, superadmin/platform bypass YOK."""
    env = os.environ if env is None else env
    raw = env.get("TENANT_ID")
    if raw is None or str(raw).strip() == "":
        raise TenantConfigError("TENANT_ID gerekli (fail-closed; fallback YOK).")
    s = str(raw).strip()
    if not re.fullmatch(r"[0-9]+", s):
        raise TenantConfigError("TENANT_ID pozitif tam sayi olmali (deger=%r)." % raw)
    tid = int(s)
    if tid <= 0:
        raise TenantConfigError("TENANT_ID pozitif olmali (deger=%r)." % raw)
    return tid

SELECTION_RULE = (
    "per-appointment: lead=(appt.date - as_of_ts::date); "
    "en yakin target'a ([target-tol, target+tol] penceresinde), esitlikte daha BUYUK lead "
    "(daha erken tahmin, anti-optimism), sonra en erken as_of_ts, sonra en kucuk pred_id; "
    "pencerede tahmini olmayan randevu HARIC tutulur (latest-fallback YOK)."
)


# --------------------------------------------------------------------------- #
#  SAF MANTIK (DB'siz test edilebilir)                                         #
# --------------------------------------------------------------------------- #
def select_fixed_lead(preds, target=TARGET_LEAD_DAYS, tol=TOLERANCE_DAYS):
    """Bir randevunun tahminleri icinden sabit-lead kuralina gore TEK tahmin sec.

    preds: [{'lead_days', 'as_of_ts', 'pred_id', 'probability', 'eventual_outcome'}, ...]
    Donen: secilen tahmin dict'i veya None (pencerede tahmin yoksa — fallback YOK).
    Secim eventual_outcome'a BAKMAZ (sizinti onlemi).
    """
    in_window = [p for p in preds if abs(p["lead_days"] - target) <= tol]
    if not in_window:
        return None
    in_window.sort(
        key=lambda p: (
            abs(p["lead_days"] - target),   # target'a yakinlik
            -p["lead_days"],                # esitlik: daha buyuk lead (anti-optimism)
            str(p["as_of_ts"]),             # sonra en erken as_of
            p["pred_id"],                   # sonra en kucuk id (determinizm)
        )
    )
    return in_window[0]


def threshold_state(n_matured, n_positive):
    """Deterministik durum makinesi. FORWARD_VALIDATED YOK (kabul kriteri tanimli degil)."""
    if n_matured < MIN_MATURED:
        return STATE_INSUFFICIENT
    if n_positive < MIN_POSITIVE:
        return STATE_INSUFFICIENT
    return STATE_ELIGIBLE


def wilson_ci(k, n, z=1.96):
    """Ikili oran icin Wilson skor araligi. n=0 -> None."""
    if n <= 0:
        return None
    phat = k / n
    denom = 1.0 + z * z / n
    center = (phat + z * z / (2 * n)) / denom
    half = (z * math.sqrt(phat * (1 - phat) / n + z * z / (4 * n * n))) / denom
    return [round(max(0.0, center - half), 4), round(min(1.0, center + half), 4)]


def snapshot_identity(snapshot):
    """Degismez kimlik = snapshot_date + protocol_version + prediction_cutoff."""
    key = "|".join([
        str(snapshot["snapshot_date"]),
        str(snapshot["protocol_version"]),
        str(snapshot["prediction_cutoff"]),
    ])
    return hashlib.sha256(key.encode("utf-8")).hexdigest()[:16]


def _existing_identities(path):
    ids = set()
    if not os.path.exists(path):
        return ids
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
            except ValueError:
                continue
            if isinstance(obj, dict) and "identity" in obj:
                ids.add(obj["identity"])
    return ids


def append_if_new(path, snapshot):
    """Append-only. Ayni kimlik varsa (False, mevcut) — HICBIR satir eklenmez/dokunulmaz.
    Yeni kimlikse tek satir eklenir (True). Var olan satirlar asla degistirilmez."""
    snapshot = dict(snapshot)
    snapshot["identity"] = snapshot_identity(snapshot)
    if snapshot["identity"] in _existing_identities(path):
        return (False, snapshot["identity"])
    parent = os.path.dirname(path)
    if parent:
        os.makedirs(parent, exist_ok=True)
    with open(path, "a", encoding="utf-8") as f:
        f.write(json.dumps(snapshot, ensure_ascii=False) + "\n")
    return (True, snapshot["identity"])


def _null_metrics():
    return {"roc_auc": None, "pr_auc": None, "lift_at_10": None, "brier": None, "roc_ci": None}


def compute_metrics(probs, ys, seed=12345, n_boot=2000):
    """Yalniz UYGUN ornekte (eligible) cagirilir. Iki sinif yoksa/kutuphane yoksa -> null.
    Wilson AUC icin KULLANILMAZ; AUC araligi bootstrap ile."""
    if len(ys) == 0 or len(set(ys)) < 2:
        return _null_metrics()
    try:
        import numpy as np
        from sklearn.metrics import roc_auc_score, average_precision_score
    except Exception:
        return _null_metrics()
    y = np.asarray(ys, dtype=float)
    p = np.asarray(probs, dtype=float)
    roc = float(roc_auc_score(y, p))
    pr = float(average_precision_score(y, p))
    brier = float(np.mean((p - y) ** 2))
    k = max(1, int(round(0.10 * len(y))))
    order = np.argsort(-p)
    base = float(y.mean())
    lift = float(y[order][:k].mean() / base) if base > 0 else None
    rng = np.random.default_rng(seed)
    boots = []
    for _ in range(n_boot):
        idx = rng.integers(0, len(y), len(y))
        yb = y[idx]
        if len(set(yb.tolist())) < 2:
            continue
        boots.append(float(roc_auc_score(yb, p[idx])))
    roc_ci = (
        [round(float(np.percentile(boots, 2.5)), 4), round(float(np.percentile(boots, 97.5)), 4)]
        if len(boots) >= 100 else None
    )
    return {
        "roc_auc": round(roc, 4),
        "pr_auc": round(pr, 4),
        "lift_at_10": round(lift, 4) if lift is not None else None,
        "brier": round(brier, 4),
        "roc_ci": roc_ci,
    }


def build_snapshot(selected, snapshot_date, git_commit):
    """selected: randevu-basi TEK secilmis tahmin listesi. Snapshot dict'i uretir.
    '0' (sayi) ile null (hesaplanamadi) ayrimi korunur: metrikler yalniz eligible'da hesaplanir."""
    matured = [s for s in selected if s.get("eventual_outcome") is not None]
    n_matured = len(matured)
    n_pos = sum(1 for s in matured if int(s["eventual_outcome"]) == 1)
    n_neg = n_matured - n_pos
    state = threshold_state(n_matured, n_pos)
    metrics = (
        compute_metrics([s["probability"] for s in matured],
                        [int(s["eventual_outcome"]) for s in matured])
        if state == STATE_ELIGIBLE else _null_metrics()
    )
    return {
        "schema_version": SCHEMA_VERSION,
        "protocol_version": PROTOCOL_VERSION,
        "snapshot_date": snapshot_date,
        "prediction_cutoff": snapshot_date,
        "n_predictions": len(selected),
        "n_matured": n_matured,
        "n_positive": n_pos,
        "n_negative": n_neg,
        "roc_auc": metrics["roc_auc"],
        "pr_auc": metrics["pr_auc"],
        "lift_at_10": metrics["lift_at_10"],
        "brier": metrics["brier"],
        "roc_ci": metrics["roc_ci"],
        "positive_rate_ci": wilson_ci(n_pos, n_matured),
        "thresholds": {"min_matured": MIN_MATURED, "min_positive": MIN_POSITIVE},
        "threshold_state": state,
        "fixed_lead": {
            "target_days": TARGET_LEAD_DAYS,
            "tolerance_days": TOLERANCE_DAYS,
            "selection_rule": SELECTION_RULE,
        },
        "generated_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "git_commit": git_commit,
    }


def select_per_appointment(rows, target=TARGET_LEAD_DAYS, tol=TOLERANCE_DAYS):
    """rows: DB satirlari (entity_id ile). Randevu basina grupla -> sabit-lead sec.
    Pencerede tahmini olmayan randevu tamamen dusurulur (latest-fallback YOK)."""
    by_appt = {}
    for r in rows:
        by_appt.setdefault(r["entity_id"], []).append(r)
    selected = []
    for _appt, preds in by_appt.items():
        chosen = select_fixed_lead(preds, target=target, tol=tol)
        if chosen is not None:
            selected.append(chosen)
    return selected


# --------------------------------------------------------------------------- #
#  SALT-OKUMA DB KATMANI                                                       #
# --------------------------------------------------------------------------- #
_READ_QUERY = """
    select p.entity_id as entity_id,
           (a.date - p.as_of_ts::date) as lead_days,
           p.as_of_ts as as_of_ts,
           p.id as pred_id,
           p.probability as probability,
           p.eventual_outcome as eventual_outcome
    from ml_predictions p
    join appointments a
      on a.id = p.entity_id and a.tenant_id = p.tenant_id
    where p.tenant_id = %(tenant_id)s
      and p.prediction_type = 'T3'
    order by p.entity_id, lead_days
"""


def fetch_rows(conn, tenant_id):
    """Salt-okuma cekim; tenant SQL'de parametrik (p.tenant_id = %(tenant_id)s, join a.tenant_id=p.tenant_id).
    Python tarafinda tenant filtrelemesi YOK. conn.set_session(readonly=True) cagiranin sorumlulugunda."""
    cur = conn.cursor()
    cur.execute(_READ_QUERY, {"tenant_id": tenant_id})
    cols = [c[0] for c in cur.description]
    out = []
    for rec in cur.fetchall():
        d = dict(zip(cols, rec))
        d["lead_days"] = int(d["lead_days"])
        d["probability"] = float(d["probability"])
        d["eventual_outcome"] = None if d["eventual_outcome"] is None else int(d["eventual_outcome"])
        d["as_of_ts"] = str(d["as_of_ts"])
        d["pred_id"] = int(d["pred_id"])
        out.append(d)
    cur.close()
    return out


def main():
    # Tenant'i ONCE coz — gecersizse HICBIR DB sorgusu calismadan fail-closed.
    try:
        tenant_id = resolve_tenant_id()
    except TenantConfigError as e:
        print("TENANT ISOLATION (fail-closed): %s" % e, file=sys.stderr)
        return 3
    db_url = os.environ.get("DATABASE_URL")
    if not db_url:
        print("DATABASE_URL gerekli (salt-okuma).", file=sys.stderr)
        return 2
    git_commit = os.environ.get("GIT_COMMIT", "unknown")
    snapshot_date = os.environ.get("SNAPSHOT_DATE") or dt.datetime.now(dt.timezone.utc).date().isoformat()

    import psycopg2
    conn = psycopg2.connect(db_url)
    conn.set_session(readonly=True, autocommit=True)  # salt-okuma zorunlulugu
    try:
        rows = fetch_rows(conn, tenant_id)
    finally:
        conn.close()

    selected = select_per_appointment(rows)
    snapshot = build_snapshot(selected, snapshot_date, git_commit)
    written, identity = append_if_new(LEDGER_PATH, snapshot)

    print(json.dumps(snapshot, ensure_ascii=False, indent=2))
    print("TENANT: %d | LEDGER: %s | identity=%s | %s"
          % (tenant_id, LEDGER_PATH, identity,
             "APPENDED" if written else "ALREADY_PRESENT (append-only, no-op)"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
