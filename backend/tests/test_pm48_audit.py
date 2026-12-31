import unittest
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from pak_maintenance.pm_registry import period_matches, period_options
from pak_maintenance.pm_schedule import read_period


class Audits(unittest.TestCase):
    def test_exact_days_and_long_intervals_are_separate(self):
        forms = [read_period(p).json() for p in ("15 روز", "45 روز", "20 روز", "150 روز", "18 ماه", "20 ماه", "10 سال")]
        self.assertEqual([o["value"] for o in period_options(forms)],
                         ["biweekly", "six-weekly", "days-20", "days-150", "weeks-72", "weeks-80", "weeks-480"])
        self.assertEqual([i for i,f in enumerate(forms) if period_matches(f,"day-interval")], [2,3])
        self.assertTrue(period_matches(forms[1], "days-45"))
        self.assertFalse(period_matches(forms[4], "weeks-80"))

    def test_diagnostic_reads_saved_and_issued_slots_without_exporting_secrets(self):
        from pg_test_support import fresh_database
        from pak_maintenance.database import Database
        config, _ = fresh_database(self, prefix="pmaudit")
        spec = spec_from_file_location("audit_pm48", Path(__file__).absolute().parents[1]/"tools/audit_pm48.py")
        module = module_from_spec(spec)
        spec.loader.exec_module(module)
        self.assertEqual(module.capture(Database(config), 1405),
                         {"format": "PAK-PM48-status-v1", "year":1405, "plans":[]})
