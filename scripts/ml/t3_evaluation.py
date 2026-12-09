#!/usr/bin/env python3
"""
T3 DEEP EVALUATION + ERROR ANALYSIS — Phase 1.27 (learning loop: EVALUATION + ERROR ANALYSIS halkasi).

Bu modul, forward_evidence_monitor'un DEGISMEZ fixed-lead(7d) secim protokolunu
(select_per_appointment) ve olcum yardimcilarini (wilson_ci, compute_metrics)
YENIDEN KULLANIR — hicbirini kopyalamaz/degistirmez. Uzerine, mevcut sistemde
EKSIK olan deterministik analizleri ekler:

  * confusion matrix (sabit, on-tanimli esik izgarasinde)
  * lead-time breakdown (matured/pozitif dagilimi lead gunune gore)
  * segment stability (appt_type / source / city) — KUCUK-n baskilanir (yorumlanmaz)
  * error analysis: yanlis-pozitif (risk_band=HIGH ama GELDI) + yanlis-negatif (LOW ama GELMEDI)

NOT (duplikasyon onleme): kalibrasyon egrisi + Brier + base-rate drift ZATEN
src/lib/ml/monitoring/t3-monitor.ts icinde var (t3CalibrationMonitor, t3BaseRateDrift);
temel forward metrikleri (ROC/PR/Brier/lift/Wilson) forward_evidence_monitor.compute_metrics
icinde. Bu modul onlari cagirir/tamamlar, tekrar yazmaz.

KESIN SINIRLAR (Phase 1.25/1.26 ile ayni):
  * DB'ye YALNIZ okuma (readonly session). Yazma/migration/retrain/aktivasyon YOK.
  * Analizler YALNIZ yeterli matured kanit varken (MIN_MATURED/MIN_POSITIVE) hesaplanir;
    yetersizse "0" (sayi) ile null (hesaplanamadi) ayrimi korunur (evaluation_ready=false).
  * Secim outcome'a bakmaz (leakage yok); outcome yalniz LABEL olarak kullanilir.
  * risk_band, MODELIN kendi on-tanimli bandidir → post-hoc esik ayari (tuning) YOK.
  * Tenant SQL'de parametrik; fail-closed (TENANT_ID). tenant=1 fallback YOK.
"""
import os
import sys
import json

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import forward_evidence_monitor as fem  # DEGISMEZ protokol + yardimcilar (reuse)

# Segment yorumlanabilirligi icin on-tanimli minimum ornek (kucuk-n baskilama).
MIN_SEGMENT_N = 30
# Confusion matrisi icin SABIT, on-kayitli esik izgarasi (data'ya gore tuning YOK).
CONFUSION_THRESHOLDS = (0.10, 0.20, 0.30, 0.50)
# Error-analysis icin ornek id ust siniri (rapor boyutu).
MAX_EXAMPLES = 20


def confusion_at(probs, ys, threshold):
    """Sabit esikte confusion + precision/recall. ys in {0,1} (1=gelmedi/pozitif)."""
    tp = fp = tn = fn = 0
    for p, y in zip(probs, ys):
        pred = 1 if p >= threshold else 0
        if pred == 1 and y == 1:
            tp += 1
        elif pred == 1 and y == 0:
            fp += 1
        elif pred == 0 and y == 0:
            tn += 1
        else:
            fn += 1
    prec = tp / (tp + fp) if (tp + fp) > 0 else None
    rec = tp / (tp + fn) if (tp + fn) > 0 else None
    return {
        "threshold": threshold, "tp": tp, "fp": fp, "tn": tn, "fn": fn,
        "precision": round(prec, 4) if prec is not None else None,
        "recall": round(rec, 4) if rec is not None else None,
    }


def calibration_bins(probs, ys, n_bins=10):
    """10-kova kalibrasyon (pred vs obs). Bos kovalar atlanir."""
    acc = [{"sp": 0.0, "so": 0, "k": 0} for _ in range(n_bins)]
    for p, y in zip(probs, ys):
        b = min(n_bins - 1, int(p * n_bins))
        acc[b]["sp"] += p
        acc[b]["so"] += y
        acc[b]["k"] += 1
    return [{"pred": round(b["sp"] / b["k"], 4), "obs": round(b["so"] / b["k"], 4), "n": b["k"]}
            for b in acc if b["k"] > 0]


def lead_time_breakdown(rows):
    """Lead gunune gore matured/pozitif dagilimi. rows: secilmis tahminler (matured veya degil)."""
    out = {}
    for r in rows:
        d = out.setdefault(int(r["lead_days"]), {"matured": 0, "positive": 0})
        if r.get("eventual_outcome") is not None:
            d["matured"] += 1
            d["positive"] += 1 if int(r["eventual_outcome"]) == 1 else 0
    return {str(k): out[k] for k in sorted(out)}


def segment_stability(rows, key, min_n=MIN_SEGMENT_N):
    """Segment bazli pozitif oran + Wilson CI. KUCUK-n (< min_n) baskilanir (yorumlanmaz)."""
    seg = {}
    for r in rows:
        if r.get("eventual_outcome") is None:
            continue
        g = r.get(key)
        s = seg.setdefault(g, {"n": 0, "pos": 0})
        s["n"] += 1
        s["pos"] += 1 if int(r["eventual_outcome"]) == 1 else 0
    out = {}
    for g, s in seg.items():
        if s["n"] >= min_n:
            out[str(g)] = {"n": s["n"], "positive": s["pos"],
                           "positive_rate": round(s["pos"] / s["n"], 4),
                           "positive_rate_ci": fem.wilson_ci(s["pos"], s["n"])}
        else:
            out[str(g)] = {"n": s["n"], "suppressed": True}  # kucuk-n: yoruma kapali
    return out


def error_analysis(rows, max_examples=MAX_EXAMPLES):
    """Modelin KENDI risk_band'ine gore (post-hoc tuning YOK) hata siniflari:
       yanlis-pozitif = HIGH band ama GELDI (outcome=0); yanlis-negatif = LOW band ama GELMEDI (1)."""
    fp_ids, fn_ids = [], []
    for r in rows:
        if r.get("eventual_outcome") is None:
            continue
        band = str(r.get("risk_band") or "").upper()
        y = int(r["eventual_outcome"])
        if band == "HIGH" and y == 0:
            fp_ids.append(r["pred_id"])
        elif band == "LOW" and y == 1:
            fn_ids.append(r["pred_id"])
    return {
        "false_positive_high_but_attended": {"count": len(fp_ids), "examples": sorted(fp_ids)[:max_examples]},
        "false_negative_low_but_noshow": {"count": len(fn_ids), "examples": sorted(fn_ids)[:max_examples]},
    }


def deep_evaluation(selected):
    """selected: randevu-basi TEK secilmis fixed-lead tahmin (fem.select_per_appointment ciktisi).
    Yalniz evaluation_ready iken (MIN_MATURED & MIN_POSITIVE) tam analiz uretir; aksi halde
    tum analiz alanlari null (0 != hesaplanamadi), ama lead_time_accrual (sayim) her zaman gosterilir."""
    matured = [s for s in selected if s.get("eventual_outcome") is not None]
    n_matured = len(matured)
    n_pos = sum(1 for s in matured if int(s["eventual_outcome"]) == 1)
    n_neg = n_matured - n_pos
    ready = (n_matured >= fem.MIN_MATURED and n_pos >= fem.MIN_POSITIVE)

    report = {
        "n_selected": len(selected),
        "n_matured": n_matured,
        "n_positive": n_pos,
        "n_negative": n_neg,
        "evaluation_ready": ready,
        "thresholds": {"min_matured": fem.MIN_MATURED, "min_positive": fem.MIN_POSITIVE},
        # Birikim gorunurlugu: bir METRIK degil, SAYIMdir; yetersizken bile dürüsttür.
        "lead_time_accrual": lead_time_breakdown(selected),
    }
    if not ready:
        report.update({
            "metrics": None, "calibration": None, "confusion": None,
            "lead_time_breakdown": None, "segment_stability": None, "error_analysis": None,
            "note": "INSUFFICIENT_EVIDENCE — analizler hesaplanmadi (0 != unavailable).",
        })
        return report

    probs = [s["probability"] for s in matured]
    ys = [int(s["eventual_outcome"]) for s in matured]
    report.update({
        "metrics": fem.compute_metrics(probs, ys),  # ROC/PR/Brier/lift/roc_ci (reuse — duplikasyon yok)
        "calibration": calibration_bins(probs, ys),
        "confusion": [confusion_at(probs, ys, t) for t in CONFUSION_THRESHOLDS],
        "lead_time_breakdown": lead_time_breakdown(matured),
        "segment_stability": {k: segment_stability(matured, k) for k in ("appt_type", "source", "city")},
        "error_analysis": error_analysis(matured),
        "note": "EVALUATION_READY — deterministik, point-in-time, leakage-safe.",
    })
    return report


# --------------------------------------------------------------------------- #
#  SALT-OKUMA DB KATMANI (zengin alanlar; tenant parametrik)                   #
# --------------------------------------------------------------------------- #
_EVAL_QUERY = """
    select p.entity_id as entity_id,
           (a.date - p.as_of_ts::date) as lead_days,
           p.as_of_ts as as_of_ts,
           p.id as pred_id,
           p.probability as probability,
           p.risk_band as risk_band,
           p.eventual_outcome as eventual_outcome,
           a.type as appt_type,
           a.treatment_id as treatment_id,
           pt.city as city,
           pt.call_type as source
    from ml_predictions p
    join appointments a
      on a.id = p.entity_id and a.tenant_id = p.tenant_id
    join patients pt
      on pt.id = a.patient_id and pt.tenant_id = p.tenant_id
    where p.tenant_id = %(tenant_id)s
      and p.prediction_type = 'T3'
    order by p.entity_id, lead_days
"""


def fetch_eval_rows(conn, tenant_id):
    """Salt-okuma cekim; tenant SQL'de parametrik. Python tarafinda tenant filtresi YOK."""
    cur = conn.cursor()
    cur.execute(_EVAL_QUERY, {"tenant_id": tenant_id})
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
    try:
        tenant_id = fem.resolve_tenant_id()
    except fem.TenantConfigError as e:
        print("TENANT ISOLATION (fail-closed): %s" % e, file=sys.stderr)
        return 3
    db_url = os.environ.get("DATABASE_URL")
    if not db_url:
        print("DATABASE_URL gerekli (salt-okuma).", file=sys.stderr)
        return 2

    import psycopg2
    conn = psycopg2.connect(db_url)
    conn.set_session(readonly=True, autocommit=True)
    try:
        rows = fetch_eval_rows(conn, tenant_id)
    finally:
        conn.close()

    selected = fem.select_per_appointment(rows)   # DEGISMEZ fixed-lead protokol (reuse)
    report = deep_evaluation(selected)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    # NOT: bu arac ledger'a YAZMAZ (ledger = forward_evidence_monitor sorumlulugu). Salt rapor.
    return 0


if __name__ == "__main__":
    sys.exit(main())
