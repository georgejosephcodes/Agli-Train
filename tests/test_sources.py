import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "backend"))
import sources


class Replay(unittest.TestCase):
    def test_clock_runs_skips_and_stops_at_departure(self):
        trip = {"created": 1000, "skipped": 0}
        self.assertEqual(sources.replay_now(trip, 1000), sources.START)
        self.assertEqual(sources.replay_now(trip, 1030), sources.START + 30)
        self.assertEqual(sources.replay_now({**trip, "skipped": 20}, 1030), sources.START + 50)
        self.assertEqual(sources.replay_now(trip, 99999), sources.END)

    def test_a_report_is_hidden_until_it_appeared(self):
        for night, data in sources.NIGHTS.items():
            for stop, r in data["reports"].items():
                self.assertNotIn(stop, sources.reports_at(night, r["reported"] - 1))
                self.assertIn(stop, sources.reports_at(night, r["reported"]))

    def test_missed_demo_gap_and_recovery(self):
        trip = {"night": "missed", "change": "luggage"}
        for now in range(22 * 60 + 43, 22 * 60 + 52):
            result = sources.look(trip, now)
            self.assertEqual((result["state"], result["chance"]), ("Lost contact", None))
        result = sources.look(trip, 22 * 60 + 52)
        self.assertEqual((result["state"], result["chanceText"], result["last"]["name"], result["last"]["late"]),
                         ("At risk", "under 5%", "Ghaziabad", 72))
        self.assertEqual(sources.look(trip, 23 * 60 + 25)["state"], "Departed")


if __name__ == "__main__":
    unittest.main()
