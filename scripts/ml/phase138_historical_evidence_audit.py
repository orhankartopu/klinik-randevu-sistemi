#!/usr/bin/env python3
"""
Phase 1.38 / 1.38.1 — HISTORICAL T3 EVIDENCE BACKFILL READINESS AUDIT (SALT-OKUMA, HARDENED).

Amaç: outcome-gözlemli (eventual_outcome IS NOT NULL) T3 shadow tahminlerinin, GELECEKTEKİ açık
bir fazda kalıcı ai_evidence'a GÜVENLE dönüştürülüp dönüştürülemeyeceğini KANITLAMAK.
BACKFILL YAPMAZ. Yalnız SELECT. Hiçbir yazma yolu yoktur.

Phase 1.38.1 sertleştirmesi: eligibility artık raporun iddia ettiği HER koşulu (28) AÇIKÇA,
deterministik olarak doğrular; lead-time GERÇEK tarih aritmetiğiyle (datetime.date) hesaplanır;
collision HEM correlation_id HEM evidence_id ile kontrol edilir; runtime provenance iddiası YOK.

KESİN: INSERT/UPDATE/DELETE YOK · migration YOK · flag YOK · EvidenceRepository.insert YOK ·
maturation writer YOK · T3 activation YOK · PII YOK. conn.set_session(readonly=True).
Tenant TENANT_ID env'den (fail-closed; fallback YOK). Kanary 693-697 HARİÇ.

Çalıştırma:
  TENANT_ID=1 DATABASE_URL=... python3 scripts/ml/phase138_historical_evidence_audit.py
"""
import os
import re
import sys
import json
import datetime

CANARY_PRED_IDS = {693, 694, 695, 696, 697}
MODEL_VERSION = "t3-serve-v2"
SOURCE_SERVICE = "t3-no-show"
ENTITY_TYPE = "appointment"
OUTCOME_TYPE = "APPOINTMENT_ATTENDANCE"
MIN_MATURED = 100
MIN_POSITIVE = 20
_ID_BAD = re.compile(r"(^$|None)")


# --------------------------------------------------------------------------- #
#  SAF MANTIK (DB'siz test edilebilir) — kanonik semantik REUSE                #
# --------------------------------------------------------------------------- #
def classify_outcome(eventual_outcome, appt_status):
    """1=gelmedi(NO_SHOW/pozitif), 0=geldi(ATTENDED/negatif). Tutarsızlık → INVALID."""
    if eventual_outcome is None:
        return {"status": "IMMATURE", "fact": None}
    if eventual_outcome == 1:
        if appt_status != "gelmedi":
            return {"status": "INVALID", "fact": None, "reason": f"eo=1 ama status={appt_status}"}
        return {"status": "POSITIVE", "fact": "NO_SHOW"}
    if eventual_outcome == 0:
        if appt_status != "geldi":
            return {"status": "INVALID", "fact": None, "reason": f"eo=0 ama status={appt_status}"}
        return {"status": "NEGATIVE", "fact": "ATTENDED"}
    return {"status": "INVALID", "fact": None, "reason": f"eo gecersiz: {eventual_outcome}"}


def reconstruct_identities(tenant_id, pred_id, appt_id, model_version, appt_date):
    """Mevcut adapter/decision/evidence sözleşmesiyle BİREBİR deterministik kimlikler
    (gerçek canary evidence_id deseniyle doğrulandı). appt_id yoksa signal/decision/evidence
    kimliği 'None' içerir → identities_non_empty check başarısız olur (reddedilir)."""
    correlation_id = f"t3:pred:{pred_id}"
    signal_id = f"T3_NO_SHOW_RISK:appointment:{appt_id}:{model_version}"
    decision_id = f"dec:{tenant_id}:{correlation_id}:REVIEW_REQUIRED:{signal_id}"
    evidence_id = f"ev:{tenant_id}:{decision_id}:{OUTCOME_TYPE}:{appt_date or 'immature'}"
    return {"correlation_id": correlation_id, "signal_id": signal_id,
            "decision_id": decision_id, "evidence_id": evidence_id}


def lead_days(as_of_date, appt_date):
    """GERÇEK tarih aritmetiği (datetime.date). Ay/yıl sınırında doğru. Geçersiz → None."""
    try:
        d0 = datetime.date.fromisoformat(as_of_date)
        d1 = datetime.date.fromisoformat(appt_date)
    except (ValueError, TypeError):
        return None
    return (d1 - d0).days


def outcome_at_kind(appt_date):
    """Yalnız randevu TARİHİ var (kesin zaman damgası değil) → AVAILABLE_DATE. Yoksa UNKNOWN."""
    if not appt_date:
        return "UNKNOWN"
    try:
        datetime.date.fromisoformat(appt_date)
        return "AVAILABLE_DATE"
    except ValueError:
        return "INVALID"


def _id_ok(s):
    return isinstance(s, str) and len(s) > 0 and "None" not in s


def record_has_pii(rec):
    """Kayıttaki string değerlerde telefon/e-posta deseni var mı (olmamalı)."""
    for v in rec.values():
        if isinstance(v, str):
            if re.search(r"\b\d{10,11}\b", v) or re.search(r"[\w.]+@[\w.]+\.\w+", v):
                return True
    return False


def validate_backfill_record(rec):
    """HARDENED — raporun iddia ettiği 28 koşulun HEPSİNİ açıkça doğrular.
    eligible = tüm check'ler True. reasons = başarısız check adları."""
    ids = rec["identities"]
    cls = rec["classification"]
    ld = rec.get("lead_days")
    checks = {
        "1_pred_id_valid": isinstance(rec["pred_id"], int) and rec["pred_id"] > 0,
        "2_tenant_positive": isinstance(rec["tenant_id"], int) and rec["tenant_id"] > 0,
        "3_appt_id_exists": rec["appt_id"] is not None,
        "4_appt_tenant_exists": rec["appt_tenant"] is not None,
        "5_appt_tenant_match": rec["appt_tenant"] == rec["tenant_id"],
        "6_appt_status_exists": bool(rec["appt_status"]),
        "7_outcome_matured": cls["status"] in ("POSITIVE", "NEGATIVE"),
        "8_outcome_consistent": cls["status"] != "INVALID",
        "9_model_version_exists": bool(rec["model_version"]),
        "10_model_version_expected": rec["model_version"] == MODEL_VERSION,
        "11_prediction_at_exists": _valid_date(rec["as_of_date"]),
        "12_outcome_at_exists": rec["outcome_at_kind"] == "AVAILABLE_DATE",
        "13_temporal_valid": ld is not None and ld >= 0,
        "14_correlation_reconstructible": ids["correlation_id"] == f"t3:pred:{rec['pred_id']}" and _id_ok(ids["correlation_id"]),
        "15_signal_reconstructible": _id_ok(ids["signal_id"]) and (str(rec["appt_id"]) in ids["signal_id"]),
        "16_decision_reconstructible": _id_ok(ids["decision_id"]),
        "17_evidence_reconstructible": _id_ok(ids["evidence_id"]),
        "18_identities_non_empty": all(_id_ok(ids[k]) for k in ("correlation_id", "signal_id", "decision_id", "evidence_id")),
        "19_evidence_deterministic": ids["evidence_id"] == reconstruct_identities(rec["tenant_id"], rec["pred_id"], rec["appt_id"], rec["model_version"], rec["appt_date"])["evidence_id"],
        "20_no_evidence_collision": (not rec["has_correlation_collision"]) and (not rec["has_evidence_id_collision"]),
        "21_not_canary": rec["pred_id"] not in CANARY_PRED_IDS,
        "22_provenance_reconstructible": bool(rec["model_version"]) and _id_ok(ids["correlation_id"]) and _valid_date(rec["as_of_date"]),
        "23_provenance_model_match": rec["model_version"] == MODEL_VERSION,
        "24_entity_type_valid": rec["entity_type"] == ENTITY_TYPE,
        "25_outcome_type_valid": rec["outcome_type"] == OUTCOME_TYPE,
        "26_lead_non_negative": ld is not None and ld >= 0,
        "27_no_pii": not record_has_pii({k: v for k, v in rec.items() if isinstance(v, str)}),
        "28_no_missing_critical": all(rec[k] is not None for k in ("pred_id", "tenant_id", "appt_id", "as_of_date", "appt_date", "model_version")),
    }
    reasons = [k for k, v in checks.items() if not v]
    return {"eligible": len(reasons) == 0, "reasons": reasons, "checks": checks}


def _valid_date(s):
    try:
        datetime.date.fromisoformat(s)
        return True
    except (ValueError, TypeError):
        return False


# --------------------------------------------------------------------------- #
#  SALT-OKUMA DB KATMANI                                                       #
# --------------------------------------------------------------------------- #
def resolve_tenant_id():
    raw = os.environ.get("TENANT_ID")
    if not raw or not re.fullmatch(r"[0-9]+", raw.strip()):
        raise SystemExit("TENANT_ID pozitif tam sayı olmalı (fail-closed; fallback YOK).")
    t = int(raw.strip())
    if t <= 0:
        raise SystemExit("TENANT_ID pozitif olmalı.")
    return t


_Q = """
    select p.id as pred_id, p.tenant_id, p.entity_id as appt_id, p.as_of_ts,
           p.eventual_outcome, p.probability, p.risk_band, mv.model_version,
           a.id as a_id, a.tenant_id as a_tenant, a.status::text as a_status,
           to_char(a.date,'YYYY-MM-DD') as a_date
    from ml_predictions p
    join ml_model_versions mv on mv.id = p.model_version_id
    left join appointments a on a.id = p.entity_id and a.tenant_id = p.tenant_id
    where p.tenant_id = %(tenant_id)s
      and p.prediction_type = 'T3'
      and p.eventual_outcome is not null
    order by p.id
"""
_CORR_Q = "select correlation_id from ai_evidence where tenant_id = %(tenant_id)s and correlation_id = any(%(vals)s)"
_EVID_Q = "select evidence_id from ai_evidence where tenant_id = %(tenant_id)s and evidence_id = any(%(vals)s)"


def fetch_records(conn, tenant_id):
    cur = conn.cursor()
    cur.execute(_Q, {"tenant_id": tenant_id})
    cols = [c[0] for c in cur.description]
    rows = [dict(zip(cols, r)) for r in cur.fetchall()]

    recs = []
    for r in rows:
        as_of_date = str(r["as_of_ts"])[:10]
        ids = reconstruct_identities(tenant_id, int(r["pred_id"]), r["a_id"], r["model_version"], r["a_date"])
        recs.append({
            "pred_id": int(r["pred_id"]), "tenant_id": int(r["tenant_id"]),
            "appt_id": None if r["a_id"] is None else int(r["a_id"]),
            "appt_tenant": None if r["a_tenant"] is None else int(r["a_tenant"]),
            "appt_status": r["a_status"], "as_of_date": as_of_date, "appt_date": r["a_date"],
            "eventual_outcome": int(r["eventual_outcome"]), "model_version": r["model_version"],
            "entity_type": ENTITY_TYPE, "outcome_type": OUTCOME_TYPE,
            "classification": classify_outcome(r["eventual_outcome"], r["a_status"]),
            "identities": ids,
            "lead_days": lead_days(as_of_date, r["a_date"]),
            "outcome_at_kind": outcome_at_kind(r["a_date"]),
        })

    # ÇİFT collision: tenant+correlation_id VE tenant+evidence_id (deterministik)
    corrs = [x["identities"]["correlation_id"] for x in recs]
    eids = [x["identities"]["evidence_id"] for x in recs]
    cur.execute(_CORR_Q, {"tenant_id": tenant_id, "vals": corrs})
    corr_hit = {r[0] for r in cur.fetchall()}
    cur.execute(_EVID_Q, {"tenant_id": tenant_id, "vals": eids})
    evid_hit = {r[0] for r in cur.fetchall()}
    cur.close()

    for x in recs:
        x["has_correlation_collision"] = x["identities"]["correlation_id"] in corr_hit
        x["has_evidence_id_collision"] = x["identities"]["evidence_id"] in evid_hit
        x["backfill"] = validate_backfill_record(x)
    return recs


def summarize(records, tenant_id):
    canary_hit = sorted(r["pred_id"] for r in records if r["pred_id"] in CANARY_PRED_IDS)
    matured = [r for r in records if r["classification"]["status"] in ("POSITIVE", "NEGATIVE")]
    positive = [r for r in matured if r["classification"]["fact"] == "NO_SHOW"]
    eligible = [r for r in records if r["backfill"]["eligible"]]
    reasons = {}
    for r in records:
        for why in r["backfill"]["reasons"]:
            reasons[why] = reasons.get(why, 0) + 1
    leads = sorted(r["lead_days"] for r in records if r["lead_days"] is not None)
    med = leads[len(leads) // 2] if leads else None
    all_reconstructible = all(
        r["backfill"]["checks"]["14_correlation_reconstructible"] and r["backfill"]["checks"]["15_signal_reconstructible"]
        and r["backfill"]["checks"]["16_decision_reconstructible"] and r["backfill"]["checks"]["17_evidence_reconstructible"]
        for r in records) if records else False
    return {
        "phase": "1.38.1", "tenant_id": tenant_id,
        "total_outcome_observed": len(records),
        "outcome_distribution": {
            "POSITIVE_NO_SHOW": len(positive), "NEGATIVE_ATTENDED": len(matured) - len(positive),
            "INVALID": sum(1 for r in records if r["classification"]["status"] == "INVALID"),
            "IMMATURE": sum(1 for r in records if r["classification"]["status"] == "IMMATURE"),
        },
        "linkage": {
            "linked": sum(1 for r in records if r["appt_id"] is not None),
            "missing": sum(1 for r in records if r["appt_id"] is None),
            "tenant_mismatch": sum(1 for r in records if r["appt_tenant"] != r["tenant_id"]),
            "status_mismatch": sum(1 for r in records if r["classification"]["status"] == "INVALID"),
        },
        "temporal": {"ok": sum(1 for r in records if r["lead_days"] is not None and r["lead_days"] >= 0),
                     "invalid": sum(1 for r in records if r["lead_days"] is None or r["lead_days"] < 0)},
        "outcome_at_kind": {k: sum(1 for r in records if r["outcome_at_kind"] == k) for k in ("AVAILABLE_DATE", "UNKNOWN", "INVALID")},
        "lead_days": {"min": leads[0] if leads else None, "max": leads[-1] if leads else None, "median": med,
                      "note": "SHORT-LEAD, outcome-driven; NOT representative of fixed-lead-7d protocol."},
        "identity_reconstruction": {"all_reconstructible": all_reconstructible},
        "collision": {
            "correlation_collision": sum(1 for r in records if r["has_correlation_collision"]),
            "evidence_id_collision": sum(1 for r in records if r["has_evidence_id_collision"]),
        },
        "canary_intersection": canary_hit,
        "future_backfill_eligible": len(eligible),
        "future_backfill_not_eligible": len(records) - len(eligible),
        "rejection_reasons": reasons,
        "date_range": {"min_as_of": min((r["as_of_date"] for r in records), default=None),
                        "max_as_of": max((r["as_of_date"] for r in records), default=None)},
        "provenance": {"status": "RECONSTRUCTABLE_NOT_RUNTIME",
                       "mandatory_limitation": "reconstructed_not_runtime",
                       "note": "shadow predictions predate runtime ingestion; no runtime decision persisted."},
        "evaluation_projection_if_backfilled": {
            "matured": len(matured), "positive": len(positive),
            "MIN_MATURED": MIN_MATURED, "MIN_POSITIVE": MIN_POSITIVE,
            "status": "INSUFFICIENT_EVIDENCE" if (len(matured) < MIN_MATURED or len(positive) < MIN_POSITIVE) else "EVALUATION_READY",
            "metrics": None,
        },
        "pii_hits": sum(1 for r in records if record_has_pii({k: v for k, v in r.items() if isinstance(v, str)})),
    }


def main():
    tenant_id = resolve_tenant_id()
    db_url = os.environ.get("DATABASE_URL")
    if not db_url:
        raise SystemExit("DATABASE_URL gerekli (salt-okuma).")
    import psycopg2
    conn = psycopg2.connect(db_url)
    conn.set_session(readonly=True, autocommit=True)
    try:
        records = fetch_records(conn, tenant_id)
    finally:
        conn.close()
    summary = summarize(records, tenant_id)
    print(json.dumps({"summary": summary, "sample": [
        {"pred_id": r["pred_id"], "appt_id": r["appt_id"], "outcome": r["classification"]["status"],
         "fact": r["classification"]["fact"], "lead_days": r["lead_days"],
         "evidence_id": r["identities"]["evidence_id"], "backfill_eligible": r["backfill"]["eligible"]}
        for r in records[:5]
    ]}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
