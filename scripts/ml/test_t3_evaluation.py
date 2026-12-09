#!/usr/bin/env python3
"""Phase 1.27 — t3_evaluation birim testleri (salt-mantik, DB'siz, stdlib)."""
import os
import re
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import t3_evaluation as ev


def _row(pred_id, lead=7, prob=0.5, outcome=None, band="MEDIUM",
         appt_type="randevu", source="whatsapp", city="Istanbul"):
    return {"entity_id": pred_id, "pred_id": pred_id, "lead_days": lead, "as_of_ts": "2026-09-01",
            "probability": prob, "risk_band": band, "eventual_outcome": outcome,
            "appt_type": appt_type, "source": source, "city": city, "treatment_id": 1}


class Confusion(unittest.TestCase):
    def test_counts_and_rates(self):
        probs = [0.9, 0.8, 0.2, 0.1]
        ys = [1, 0, 0, 1]  # 1=no-show
        c = ev.confusion_at(probs, ys, 0.5)
        self.assertEqual((c["tp"], c["fp"], c["tn"], c["fn"]), (1, 1, 1, 1))
        self.assertEqual(c["precision"], 0.5)
        self.assertEqual(c["recall"], 0.5)

    def test_precision_none_when_no_positive_pred(self):
        c = ev.confusion_at([0.1, 0.2], [0, 1], 0.9)
        self.assertIsNone(c["precision"])  # tp+fp=0 -> None (0 degil)


class Calibration(unittest.TestCase):
    def test_bins_skip_empty(self):
        b = ev.calibration_bins([0.05, 0.95], [0, 1], n_bins=10)
        self.assertEqual(len(b), 2)
        self.assertEqual(b[0]["n"], 1)


class LeadTime(unittest.TestCase):
    def test_breakdown_counts_matured_only(self):
        rows = [_row(1, lead=7, outcome=1), _row(2, lead=7, outcome=0), _row(3, lead=6, outcome=None)]
        lt = ev.lead_time_breakdown(rows)
        self.assertEqual(lt["7"], {"matured": 2, "positive": 1})
        self.assertEqual(lt["6"], {"matured": 0, "positive": 0})  # pending sayilmaz


class SegmentStability(unittest.TestCase):
    def test_small_n_suppressed(self):
        rows = [_row(i, outcome=(i % 2), appt_type="operasyon") for i in range(5)]  # n=5 < 30
        s = ev.segment_stability(rows, "appt_type")
        self.assertTrue(s["operasyon"]["suppressed"])
        self.assertNotIn("positive_rate", s["operasyon"])

    def test_large_n_rate_and_ci(self):
        rows = [_row(i, outcome=1, source="ads") for i in range(10)] + \
               [_row(100 + i, outcome=0, source="ads") for i in range(30)]  # n=40 >= 30
        s = ev.segment_stability(rows, "source")
        self.assertEqual(s["ads"]["n"], 40)
        self.assertEqual(s["ads"]["positive"], 10)
        self.assertEqual(s["ads"]["positive_rate"], 0.25)
        self.assertIsNotNone(s["ads"]["positive_rate_ci"])


class ErrorAnalysis(unittest.TestCase):
    def test_fp_fn_by_risk_band(self):
        rows = [
            _row(1, band="HIGH", outcome=0),   # FP: HIGH ama geldi
            _row(2, band="HIGH", outcome=1),   # dogru pozitif
            _row(3, band="LOW", outcome=1),    # FN: LOW ama gelmedi
            _row(4, band="LOW", outcome=0),    # dogru negatif
            _row(5, band="HIGH", outcome=None),  # pending -> yok sayilir
        ]
        e = ev.error_analysis(rows)
        self.assertEqual(e["false_positive_high_but_attended"], {"count": 1, "examples": [1]})
        self.assertEqual(e["false_negative_low_but_noshow"], {"count": 1, "examples": [3]})


class DeepEvaluationGating(unittest.TestCase):
    def test_insufficient_null_sections_but_accrual_present(self):
        rows = [_row(1, outcome=1), _row(2, outcome=0), _row(3, outcome=None)]  # 2 matured < 100
        r = ev.deep_evaluation(rows)
        self.assertFalse(r["evaluation_ready"])
        self.assertEqual(r["n_matured"], 2)      # sayi (0 degil)
        for k in ("metrics", "calibration", "confusion", "lead_time_breakdown",
                  "segment_stability", "error_analysis"):
            self.assertIsNone(r[k], "%s null olmali (yetersiz kanit)" % k)
        # accrual (sayim) her zaman gosterilir
        self.assertIn("lead_time_accrual", r)
        self.assertEqual(r["lead_time_accrual"]["7"]["matured"], 2)
        self.assertIn("INSUFFICIENT_EVIDENCE", r["note"])

    def test_ready_sections_present(self):
        rows = [_row(i, prob=0.9, outcome=1, band="HIGH", appt_type="randevu", source="ads", city="Izmir")
                for i in range(20)]
        rows += [_row(100 + i, prob=0.1, outcome=0, band="LOW", appt_type="randevu", source="ads", city="Izmir")
                 for i in range(80)]  # 100 matured, 20 pozitif -> eligible
        r = ev.deep_evaluation(rows)
        self.assertTrue(r["evaluation_ready"])
        self.assertIsNotNone(r["confusion"])
        self.assertIsNotNone(r["calibration"])
        self.assertIsNotNone(r["error_analysis"])
        self.assertIn("ads", r["segment_stability"]["source"])
        self.assertEqual(r["segment_stability"]["source"]["ads"]["n"], 100)

    def test_deterministic(self):
        rows = [_row(1, outcome=1), _row(2, outcome=0)]
        self.assertEqual(ev.deep_evaluation(rows), ev.deep_evaluation(list(rows)))


class ReadOnlyAndTenant(unittest.TestCase):
    def _src(self):
        p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "t3_evaluation.py")
        with open(p, encoding="utf-8") as f:
            return f.read()

    def test_select_only_sql(self):
        # Asil salt-okuma garantisi SQL'de: tek sorgu SELECT ile baslar, write-verb icermez.
        q = ev._EVAL_QUERY.strip().lower()
        self.assertTrue(q.startswith("select"), "sorgu SELECT ile baslamali")
        for verb in ("insert", "update", "delete", "alter", "create", "drop", "truncate"):
            self.assertNotIn(verb, q, "SQL salt-okuma ihlali: '%s'" % verb)

    def test_declares_readonly(self):
        self.assertIn("readonly=True", self._src())

    def test_tenant_parameterized_no_literal(self):
        q = ev._EVAL_QUERY
        self.assertIn("%(tenant_id)s", q)
        self.assertNotRegex(q, r"tenant_id\s*=\s*\d")

    def test_fetch_parameterized(self):
        captured = {}

        class _Cur:
            description = [("entity_id",), ("lead_days",), ("as_of_ts",), ("pred_id",),
                           ("probability",), ("risk_band",), ("eventual_outcome",),
                           ("appt_type",), ("treatment_id",), ("city",), ("source",)]

            def execute(self, q, params=None):
                captured["params"] = params

            def fetchall(self):
                return [(10, 7, "2026-09-01", 1, 0.5, "HIGH", None, "randevu", 1, "Istanbul", "ads")]

            def close(self):
                pass

        class _Conn:
            def cursor(self):
                return _Cur()

        rows = ev.fetch_eval_rows(_Conn(), 9)
        self.assertEqual(captured["params"], {"tenant_id": 9})
        self.assertEqual(len(rows), 1)

    def test_reuses_immutable_selection(self):
        # fixed-lead secim protokolu bu modulde YENIDEN tanimlanmamali (reuse edilmeli).
        src = self._src()
        self.assertIn("fem.select_per_appointment", src)
        self.assertNotIn("def select_fixed_lead", src)


if __name__ == "__main__":
    unittest.main(verbosity=2)
