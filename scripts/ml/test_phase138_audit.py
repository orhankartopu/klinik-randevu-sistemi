#!/usr/bin/env python3
"""Phase 1.38.1 — hardened audit pure-logic + safety tests (DB'siz, stdlib)."""
import os
import re
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import phase138_historical_evidence_audit as A


def full_rec(**over):
    """Tam, GEÇERLİ (eligible) kayıt kur; override ile red senaryoları test edilir."""
    pred_id = over.pop("pred_id", 100)
    tenant_id = over.pop("tenant_id", 1)
    appt_id = over.pop("appt_id", 500)
    mv = over.pop("model_version", A.MODEL_VERSION)
    as_of = over.pop("as_of_date", "2026-09-01")
    appt_date = over.pop("appt_date", "2026-09-02")
    eo = over.pop("eventual_outcome", 0)
    status = over.pop("appt_status", "geldi")
    rec = {
        "pred_id": pred_id, "tenant_id": tenant_id, "appt_id": appt_id,
        "appt_tenant": over.pop("appt_tenant", tenant_id), "appt_status": status,
        "as_of_date": as_of, "appt_date": appt_date, "eventual_outcome": eo, "model_version": mv,
        "entity_type": A.ENTITY_TYPE, "outcome_type": A.OUTCOME_TYPE,
        "classification": A.classify_outcome(eo, status),
        "identities": A.reconstruct_identities(tenant_id, pred_id, appt_id, mv, appt_date),
        "lead_days": A.lead_days(as_of, appt_date), "outcome_at_kind": A.outcome_at_kind(appt_date),
        "has_correlation_collision": over.pop("has_correlation_collision", False),
        "has_evidence_id_collision": over.pop("has_evidence_id_collision", False),
    }
    rec.update(over)
    return rec


class OutcomeClassification(unittest.TestCase):
    def test_cases(self):
        self.assertEqual(A.classify_outcome(1, "gelmedi"), {"status": "POSITIVE", "fact": "NO_SHOW"})
        self.assertEqual(A.classify_outcome(0, "geldi"), {"status": "NEGATIVE", "fact": "ATTENDED"})
        self.assertEqual(A.classify_outcome(1, "geldi")["status"], "INVALID")
        self.assertEqual(A.classify_outcome(0, "gelmedi")["status"], "INVALID")
        self.assertEqual(A.classify_outcome(None, "bekliyor")["status"], "IMMATURE")


class DateArithmetic(unittest.TestCase):
    def test_lead_days_real(self):
        self.assertEqual(A.lead_days("2026-09-01", "2026-09-02"), 1)
        self.assertEqual(A.lead_days("2026-09-01", "2026-09-01"), 0)
        self.assertEqual(A.lead_days("2026-09-30", "2026-10-01"), 1)   # AY sınırı
        self.assertEqual(A.lead_days("2026-12-31", "2027-01-01"), 1)   # YIL sınırı
        self.assertEqual(A.lead_days("2026-09-05", "2026-09-01"), -4)  # negatif (invalid)
        self.assertIsNone(A.lead_days(None, "2026-09-01"))
        self.assertIsNone(A.lead_days("bad", "2026-09-01"))

    def test_outcome_at_kind(self):
        self.assertEqual(A.outcome_at_kind("2026-09-02"), "AVAILABLE_DATE")
        self.assertEqual(A.outcome_at_kind(None), "UNKNOWN")
        self.assertEqual(A.outcome_at_kind("nope"), "INVALID")


class IdentityReconstruction(unittest.TestCase):
    def test_matches_canary_pattern(self):
        ids = A.reconstruct_identities(1, 694, 286241, "t3-serve-v2", None)
        self.assertEqual(ids["correlation_id"], "t3:pred:694")
        self.assertEqual(ids["signal_id"], "T3_NO_SHOW_RISK:appointment:286241:t3-serve-v2")
        self.assertEqual(ids["decision_id"], "dec:1:t3:pred:694:REVIEW_REQUIRED:T3_NO_SHOW_RISK:appointment:286241:t3-serve-v2")
        self.assertTrue(ids["evidence_id"].endswith(":APPOINTMENT_ATTENDANCE:immature"))

    def test_matured_uses_date_not_immature(self):
        ids = A.reconstruct_identities(1, 100, 500, "t3-serve-v2", "2026-09-02")
        self.assertTrue(ids["evidence_id"].endswith(":APPOINTMENT_ATTENDANCE:2026-09-02"))
        self.assertNotIn("immature", ids["evidence_id"])

    def test_evidence_id_varies_by_tenant_and_date(self):
        a = A.reconstruct_identities(1, 100, 500, "m", "2026-09-02")["evidence_id"]
        b = A.reconstruct_identities(2, 100, 500, "m", "2026-09-02")["evidence_id"]
        c = A.reconstruct_identities(1, 100, 500, "m", "2026-09-03")["evidence_id"]
        self.assertNotEqual(a, b); self.assertNotEqual(a, c)

    def test_deterministic_replay(self):
        self.assertEqual(A.reconstruct_identities(1, 1, 2, "m", "d"), A.reconstruct_identities(1, 1, 2, "m", "d"))

    def test_correlation_varies_by_pred(self):
        self.assertNotEqual(A.reconstruct_identities(1, 1, 2, "m", "d")["correlation_id"],
                            A.reconstruct_identities(1, 2, 2, "m", "d")["correlation_id"])


class HardenedContract(unittest.TestCase):
    def test_eligible_full(self):
        v = A.validate_backfill_record(full_rec())
        self.assertTrue(v["eligible"], v["reasons"])
        self.assertEqual(len(v["checks"]), 28)  # 28 koşulun HEPSİ açık

    def test_reject_reasons(self):
        cases = {
            "3_appt_id_exists": full_rec(appt_id=None),
            "5_appt_tenant_match": full_rec(appt_tenant=2),
            "8_outcome_consistent": full_rec(eventual_outcome=1, appt_status="geldi"),
            "10_model_version_expected": full_rec(model_version="t3-serve-v9"),
            "13_temporal_valid": full_rec(as_of_date="2026-09-05", appt_date="2026-09-01"),
            "20_no_evidence_collision": full_rec(has_evidence_id_collision=True),
            "21_not_canary": full_rec(pred_id=694),
            "12_outcome_at_exists": full_rec(appt_date=None),
        }
        for expected, rec in cases.items():
            v = A.validate_backfill_record(rec)
            self.assertFalse(v["eligible"])
            self.assertIn(expected, v["reasons"], f"{expected} bekleniyordu: {v['reasons']}")

    def test_correlation_collision_rejects(self):
        self.assertFalse(A.validate_backfill_record(full_rec(has_correlation_collision=True))["eligible"])

    def test_identities_non_empty_guard(self):
        # appt_id None → signal/evidence 'None' içerir → 18_identities_non_empty False
        v = A.validate_backfill_record(full_rec(appt_id=None))
        self.assertFalse(v["checks"]["18_identities_non_empty"])


class Summarize(unittest.TestCase):
    def test_lead0_counts_as_temporal_ok(self):
        # regresyon: lead_days=0 (aynı gün) temporal-ok sayılmalı (falsy-0 bug'ına karşı).
        recs = [full_rec(pred_id=1, appt_id=10, as_of_date="2026-09-02", appt_date="2026-09-02")]
        recs[0]["backfill"] = A.validate_backfill_record(recs[0])
        s = A.summarize(recs, 1)
        self.assertEqual(s["temporal"]["ok"], 1)
        self.assertEqual(s["temporal"]["invalid"], 0)
        self.assertEqual(s["lead_days"]["min"], 0)


class Safety(unittest.TestCase):
    def _src(self):
        p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "phase138_historical_evidence_audit.py")
        with open(p, encoding="utf-8") as f:
            return f.read()

    def _code(self):
        return re.sub(r"#.*", "", re.sub(r'"""[\s\S]*?"""', "", self._src()))

    def test_sql_select_only(self):
        for q in (A._Q, A._CORR_Q, A._EVID_Q):
            low = q.strip().lower()
            self.assertTrue(low.startswith("select"))
            for verb in ("insert", "update ", "delete", "alter", "create ", "drop ", "truncate"):
                self.assertNotIn(verb, low)

    def test_readonly_declared(self):
        self.assertIn("readonly=True", self._src())

    def test_no_writer_in_code(self):
        code = self._code()
        for bad in ["EvidenceRepository", "maturation", "AI_EVIDENCE_RUNTIME_WRITE", "AI_EVIDENCE_MATURATION_WRITE", ".insert("]:
            self.assertNotIn(bad, code, f"kodda yazma yolu: {bad}")

    def test_pii_scanner(self):
        self.assertTrue(A.record_has_pii({"x": "0555 123 4567".replace(" ", "")}))
        self.assertTrue(A.record_has_pii({"x": "a@b.com"}))
        self.assertFalse(A.record_has_pii({"pred": "t3:pred:100", "appt": "500"}))

    def test_canary_invariant(self):
        self.assertEqual(A.CANARY_PRED_IDS, {693, 694, 695, 696, 697})


if __name__ == "__main__":
    unittest.main(verbosity=2)
