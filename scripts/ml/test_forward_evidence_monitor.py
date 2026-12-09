#!/usr/bin/env python3
"""
Phase 1.25 — forward_evidence_monitor birim testleri (salt-mantik, DB'siz, stdlib).
Calistirma: python3 scripts/ml/test_forward_evidence_monitor.py
"""
import os
import re
import sys
import json
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import forward_evidence_monitor as m


def _p(lead, pred_id, outcome=None, prob=0.5, as_of="2026-09-01"):
    return {"lead_days": lead, "pred_id": pred_id, "eventual_outcome": outcome,
            "probability": prob, "as_of_ts": as_of, "entity_id": 1}


class FixedLeadSelection(unittest.TestCase):
    def test_prefers_exact_7_not_latest(self):
        # leadler [1,3,7,9]: "en son"=lead1 secilmemeli; sabit-lead=7 secilmeli.
        preds = [_p(1, 101), _p(3, 102), _p(7, 103), _p(9, 104)]
        chosen = m.select_fixed_lead(preds)
        self.assertEqual(chosen["lead_days"], 7)
        self.assertEqual(chosen["pred_id"], 103)

    def test_tie_prefers_larger_lead_anti_optimism(self):
        # 6 ve 8 esit uzaklikta -> daha buyuk lead (8) secilir (anti-optimism).
        preds = [_p(6, 201), _p(8, 202)]
        self.assertEqual(m.select_fixed_lead(preds)["lead_days"], 8)

    def test_out_of_window_returns_none_no_fallback(self):
        # Hicbiri [6,8] degil -> None (latest=5 ASLA secilmez).
        preds = [_p(1, 301), _p(2, 302), _p(5, 303)]
        self.assertIsNone(m.select_fixed_lead(preds))

    def test_selection_ignores_outcome_no_leakage(self):
        # Ayni leadler, farkli outcome -> AYNI secim (secim outcome'a bakmaz).
        a = [_p(7, 401, outcome=1), _p(1, 402, outcome=0)]
        b = [_p(7, 401, outcome=0), _p(1, 402, outcome=1)]
        self.assertEqual(m.select_fixed_lead(a)["pred_id"], m.select_fixed_lead(b)["pred_id"])

    def test_deterministic_same_lead_smallest_asof_then_id(self):
        preds = [_p(7, 502, as_of="2026-09-03"), _p(7, 501, as_of="2026-09-01")]
        self.assertEqual(m.select_fixed_lead(preds)["pred_id"], 501)  # en erken as_of


class PerAppointment(unittest.TestCase):
    def test_multiple_appointments_one_each(self):
        rows = [
            {**_p(7, 1), "entity_id": 10},
            {**_p(1, 2), "entity_id": 10},   # 10 -> lead7 (id1)
            {**_p(6, 3), "entity_id": 20},   # 20 -> lead6 (id3)
            {**_p(2, 4), "entity_id": 30},   # 30 -> pencerede yok -> HARIC
        ]
        sel = m.select_per_appointment(rows)
        ids = sorted(s["pred_id"] for s in sel)
        self.assertEqual(ids, [1, 3])  # 30 dusuruldu, latest-fallback yok


class Thresholds(unittest.TestCase):
    def test_state_machine(self):
        self.assertEqual(m.threshold_state(99, 50), m.STATE_INSUFFICIENT)
        self.assertEqual(m.threshold_state(100, 19), m.STATE_INSUFFICIENT)
        self.assertEqual(m.threshold_state(100, 20), m.STATE_ELIGIBLE)
        self.assertEqual(m.threshold_state(0, 0), m.STATE_INSUFFICIENT)


class Wilson(unittest.TestCase):
    def test_zero_n_none(self):
        self.assertIsNone(m.wilson_ci(0, 0))

    def test_bounds_and_order(self):
        lo, hi = m.wilson_ci(2, 100)
        self.assertTrue(0.0 <= lo < hi <= 1.0)
        # 0 pozitif / 100 -> alt sinir 0, ust sinir kucuk ama >0
        lo0, hi0 = m.wilson_ci(0, 100)
        self.assertEqual(lo0, 0.0)
        self.assertTrue(0.0 < hi0 < 0.1)


class SnapshotSchemaAndZeroVsNull(unittest.TestCase):
    REQUIRED = {"schema_version", "protocol_version", "snapshot_date", "prediction_cutoff",
                "n_predictions", "n_matured", "n_positive", "n_negative",
                "roc_auc", "pr_auc", "lift_at_10", "brier", "roc_ci", "positive_rate_ci",
                "thresholds", "threshold_state", "fixed_lead", "generated_at", "git_commit"}

    def test_insufficient_snapshot_zero_counts_null_metrics(self):
        # 3 secilmis, 1 olgunlasmis -> INSUFFICIENT; sayilar 0/int, metrikler null.
        selected = [_p(7, 1, outcome=1, prob=0.9), _p(7, 2), _p(7, 3)]
        snap = m.build_snapshot(selected, "2026-09-03", "423c7de")
        self.assertEqual(self.REQUIRED, set(snap.keys()))
        self.assertEqual(snap["n_predictions"], 3)
        self.assertEqual(snap["n_matured"], 1)        # int 0 degil ama sayi
        self.assertEqual(snap["n_positive"], 1)
        self.assertEqual(snap["n_negative"], 0)
        self.assertEqual(snap["threshold_state"], m.STATE_INSUFFICIENT)
        for k in ("roc_auc", "pr_auc", "lift_at_10", "brier", "roc_ci"):
            self.assertIsNone(snap[k], "%s null olmali (hesaplanamadi)" % k)
        self.assertEqual(snap["fixed_lead"]["target_days"], 7)
        self.assertEqual(snap["fixed_lead"]["tolerance_days"], 1)

    def test_empty_selected_all_zero(self):
        snap = m.build_snapshot([], "2026-09-03", "423c7de")
        self.assertEqual(snap["n_predictions"], 0)
        self.assertEqual(snap["n_matured"], 0)
        self.assertEqual(snap["threshold_state"], m.STATE_INSUFFICIENT)
        self.assertIsNone(snap["positive_rate_ci"])  # n=0 -> None


class IdempotencyAppendOnly(unittest.TestCase):
    def test_idempotent_no_duplicate(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "ledger.jsonl")
            snap = m.build_snapshot([_p(7, 1, outcome=1)], "2026-09-03", "423c7de")
            w1, _ = m.append_if_new(path, snap)
            w2, _ = m.append_if_new(path, dict(snap))  # ayni kimlik tekrar
            self.assertTrue(w1)
            self.assertFalse(w2)
            with open(path) as f:
                lines = [l for l in f if l.strip()]
            self.assertEqual(len(lines), 1)

    def test_append_only_existing_line_unchanged(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "ledger.jsonl")
            s1 = m.build_snapshot([_p(7, 1, outcome=1)], "2026-09-03", "423c7de")
            m.append_if_new(path, s1)
            with open(path) as f:
                first_line_before = f.readline()
            s2 = m.build_snapshot([_p(7, 2, outcome=0)], "2026-09-04", "423c7de")  # farkli gun -> yeni kimlik
            w2, _ = m.append_if_new(path, s2)
            self.assertTrue(w2)
            with open(path) as f:
                lines = [l for l in f if l.strip()]
            self.assertEqual(len(lines), 2)
            self.assertEqual(lines[0], first_line_before)  # ilk satir byte-ayni (degismedi)
            # her satir gecerli JSON + kimlik alani var
            for l in lines:
                obj = json.loads(l)
                self.assertIn("identity", obj)

    def test_identity_deterministic(self):
        s = m.build_snapshot([], "2026-09-03", "423c7de")
        self.assertEqual(m.snapshot_identity(s), m.snapshot_identity(dict(s)))


class ReadOnlyAndLeakageSourceScan(unittest.TestCase):
    def _src(self):
        p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "forward_evidence_monitor.py")
        with open(p, encoding="utf-8") as f:
            return f.read()

    def test_no_write_sql_verbs(self):
        src = self._src().lower()
        for verb in ("insert", "update ", "delete", "alter", "create ", "drop ", "truncate"):
            self.assertNotIn(verb, src, "salt-okuma ihlali: '%s' bulundu" % verb.strip())

    def test_declares_readonly_session(self):
        self.assertIn("readonly=True", self._src())

    def test_no_future_outcome_in_selection(self):
        # select_fixed_lead KODU (docstring/yorum haric) eventual_outcome kullanmamali (siziti onlemi).
        import inspect
        body = inspect.getsource(m.select_fixed_lead)
        body = re.sub(r'"""[\s\S]*?"""', "", body)   # docstring cikar
        body = re.sub(r"#.*", "", body)               # yorum cikar
        self.assertNotIn("eventual_outcome", body,
                         "secim kodu outcome'a bakiyor (leakage riski)")


class MetricsGatingIfLibs(unittest.TestCase):
    def test_metrics_computed_when_eligible(self):
        try:
            import numpy, sklearn  # noqa
        except Exception:
            self.skipTest("numpy/sklearn yok — metrik hesabi bu ortamda atlandi")
        # 100 matured, 20 pozitif, ayirt edici olasilik -> eligible + gercek metrikler.
        sel = []
        for i in range(20):
            sel.append(_p(7, 1000 + i, outcome=1, prob=0.9))
        for i in range(80):
            sel.append(_p(7, 2000 + i, outcome=0, prob=0.1))
        snap = m.build_snapshot(sel, "2026-09-03", "423c7de")
        self.assertEqual(snap["threshold_state"], m.STATE_ELIGIBLE)
        self.assertIsNotNone(snap["roc_auc"])
        self.assertGreater(snap["roc_auc"], 0.9)   # ayrilabilir -> yuksek AUC
        self.assertIsNotNone(snap["roc_ci"])
        self.assertIsNotNone(snap["brier"])


class TenantIsolation(unittest.TestCase):
    def test_missing_tenant_fail_closed(self):
        for env in ({}, {"TENANT_ID": ""}, {"TENANT_ID": "   "}):
            with self.assertRaises(m.TenantConfigError):
                m.resolve_tenant_id(env)

    def test_invalid_tenant_fail_closed(self):
        for bad in ("0", "-1", "1.5", "abc", "1x", "0x1", "1e3", " "):
            with self.assertRaises(m.TenantConfigError):
                m.resolve_tenant_id({"TENANT_ID": bad})

    def test_valid_tenant_positive_integer(self):
        self.assertEqual(m.resolve_tenant_id({"TENANT_ID": "3"}), 3)
        self.assertEqual(m.resolve_tenant_id({"TENANT_ID": " 2 "}), 2)

    def test_no_hardcoded_tenant_in_sql(self):
        # SQL'de literal tenant_id = <sayi> YOK; parametrik placeholder VAR.
        q = m._READ_QUERY
        self.assertNotRegex(q, r"tenant_id\s*=\s*\d")
        self.assertIn("%(tenant_id)s", q)

    def test_fetch_parameterized_no_cross_tenant(self):
        # fetch_rows tenant'i SQL parametresi olarak iletir; cross-tenant satir python'da SIZMAZ.
        captured = {}

        class _Cur:
            description = [("entity_id",), ("lead_days",), ("as_of_ts",),
                           ("pred_id",), ("probability",), ("eventual_outcome",)]

            def execute(self, q, params=None):
                captured["q"] = q
                captured["params"] = params

            def fetchall(self):
                return [(10, 7, "2026-09-01", 1, 0.5, None)]

            def close(self):
                pass

        class _Conn:
            def cursor(self):
                return _Cur()

        rows = m.fetch_rows(_Conn(), 7)
        self.assertEqual(captured["params"], {"tenant_id": 7})   # tenant parametrik
        self.assertIn("%(tenant_id)s", captured["q"])
        self.assertNotRegex(captured["q"], r"tenant_id\s*=\s*\d")  # literal yok
        self.assertEqual(len(rows), 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
