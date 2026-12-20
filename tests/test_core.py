import json
import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT / "backend"), str(ROOT / "analysis")]
import pairs
import core

STOPS = ["A", "B", "HUB"]
# Twenty nights: 60 minutes to B, then 40 to 59 minutes to the hub.
NIGHTS = [{"A": 0, "B": 60, "HUB": 100 + i} for i in range(20)]


class Arrivals(unittest.TestCase):
    def test_shifts_past_nights_to_the_last_report(self):
        self.assertEqual(min(core.possible_arrivals(NIGHTS, STOPS, {"A": 10}, 10)), 110)

    def test_silence_drops_nights_that_no_longer_fit(self):
        slow = [{"A": 0, "B": 60 + i, "HUB": 100 + i} for i in range(20)]
        self.assertEqual(len(core.possible_arrivals(slow, STOPS, {"A": 0}, 80)), 15)

    def test_long_silence_is_lost_contact(self):
        self.assertIsNone(core.possible_arrivals(NIGHTS, STOPS, {"A": 0}, 200))

    def test_fitting_nights_boundary(self):
        slow = [{"A": 0, "B": 60 + i, "HUB": 100 + i} for i in range(20)]
        self.assertEqual(len(core.possible_arrivals(slow, STOPS, {"A": 0}, 85)), 10)
        self.assertIsNone(core.possible_arrivals(slow, STOPS, {"A": 0}, 86))

    def test_before_any_report_past_nights_are_used_as_they_were(self):
        self.assertEqual(min(core.possible_arrivals(NIGHTS, STOPS, {}, 0)), 100)

    def test_observed_arrival_is_certain(self):
        self.assertEqual(core.possible_arrivals([], STOPS, {"HUB": 105}, 106), [105])

    def test_chance_counts_every_combination(self):
        self.assertEqual(core.chance([100, 110], 120, [10, 20]), 0.75)

    def test_history_excludes_the_replay_night_and_other_seasons(self):
        growth = {"2024-01-01": 1, "2024-06-01": 2, "2024-12-31": 3, "2025-01-01": 4}
        self.assertEqual(core.winter_before(growth, "2024-12-31"), [1])


DATA = ROOT / "backend" / "data"
TIMETABLE = json.loads((DATA / "timetable.json").read_text())
GROWTH = json.loads((DATA / "growth.json").read_text())
PAST = core.winter_before(GROWTH, "2025-02-10")


def look(reports, now, **kw):
    return core.assess(PAST, TIMETABLE, reports, now, **kw)


class Assess(unittest.TestCase):
    def test_alert_threshold_is_strict_and_equality_makes_the_train(self):
        for made in (24, 25, 26):
            with self.subTest(made=made):
                # A five-minute change exactly makes 23:25 on the earlier sample.
                nights = [{"GZB": 1350, "NDLS": 1400 if i < made else 1401} for i in range(100)]
                result = core.assess(nights, TIMETABLE, {"GZB": 1350}, 1350, change="5")
                self.assertAlmostEqual(result["chance"], made / 100)
                self.assertEqual(core.step(core.NEW_LATCH, result)[1], made < 25)

    def test_states(self):
        self.assertEqual(look({"CNB": 1008}, 1010)["state"], "On track")
        self.assertEqual(look({"CNB": 1038}, 1040)["state"], "Tight")
        risk = look({"CNB": 1108}, 1110)
        self.assertEqual((risk["state"], risk["confirmed"]), ("At risk", True))
        self.assertEqual(look({"CNB": 1008}, 1390)["state"], "Lost contact")
        self.assertEqual(look({"CNB": 1008}, 1405)["state"], "Departed")

    def test_lost_contact_gives_no_percentage(self):
        self.assertIsNone(look({"CNB": 1008}, 1390)["chance"])

    def test_cancelled_overrides_everything(self):
        for now in (1010, 1390, 1500):
            self.assertEqual(look({"CNB": 1008}, now, disrupted="12003 is cancelled")["state"], "Disrupted")

    def test_silence_never_improves_the_chance(self):
        for stop in TIMETABLE["order"][:-1]:
            for late in (0, 20, 40):
                seen = TIMETABLE["first"]["stops"][stop]["arrive"] + late
                chances = [look({stop: seen}, now)["chance"] for now in range(seen, 1405)]
                for before, after in zip(chances, chances[1:]):
                    if before is not None and after is not None:
                        self.assertLessEqual(after, before + 1e-9)

    def test_spread_narrows_along_the_route(self):
        widths = []
        for stop in ("CNB", "TDL", "GZB"):
            at = TIMETABLE["first"]["stops"][stop]["arrive"]
            low, _, high = look({stop: at}, at)["spread"]
            widths.append(high - low)
        self.assertEqual(widths, sorted(widths, reverse=True))
        self.assertLess(widths[-1], widths[0])

    def test_slower_change_never_helps(self):
        c = [look({"CNB": 1030}, 1030, change=k)["chance"] for k in ("quick", "luggage", "elders")]
        self.assertEqual(c, sorted(c, reverse=True))

    def test_second_train_late_helps(self):
        self.assertGreater(look({"CNB": 1060}, 1060, departure=1465)["chance"], look({"CNB": 1060}, 1060)["chance"])

    def test_decide_by_is_never_past_or_after_departure(self):
        for now in range(1010, 1405, 5):
            decide = look({"CNB": 1008}, now)["decideBy"]
            if decide is not None:
                self.assertTrue(now <= decide <= 1405)


    def test_percent_never_claims_certainty(self):
        self.assertEqual([core.percent(p) for p in (0, 0.72, 1)], ["under 5%", "72%", "over 95%"])


class Backups(unittest.TestCase):
    def test_midnight_wrong_terminal_and_order(self):
        def train(number, station, leave, arrive, end="X"):
            return {"train": number, "stops": {station: {"depart": leave, "arrive": leave, "platform": "1"},
                                               end: {"depart": arrive, "arrive": arrive, "platform": "1"}}}
        table = {"hub": "H", "destination": "X", "backups": [
            train("slow", "H", 1410, 2500), train("fast", "H", 20, 500), train("other station", "Z", 1420, 1500),
            train("other end", "H", 1420, 1500, "Y"), train("too soon", "H", 1406, 1500)]}
        found = core.find_backups(table, 1405, 1398)
        # "slow" leaves 12 minutes after we are ready, "fast" after midnight, "too soon" only the next day.
        self.assertEqual([(b["train"], b["depart"]) for b in found],
                         [("fast", 1460), ("slow", 1410), ("too soon", 2846)])


class Latch(unittest.TestCase):
    def run_states(self, *pairs):
        latch, alerts = core.NEW_LATCH, []
        for state, stop in pairs:
            latch, alert = core.step(latch, {"state": state, "confirmed": True, "last": {"stop": stop}})
            alerts.append(alert)
        return alerts

    def test_one_alert_through_a_gap_then_rearms_after_two_clear_reports(self):
        self.assertEqual(self.run_states(("At risk", "A"), ("Lost contact", "A"), ("At risk", "B"), ("On track", "C"),
                                         ("On track", "D"), ("At risk", "E")), [True, False, False, False, False, True])

    def test_same_report_seen_twice_is_one_clear_report(self):
        self.assertEqual(self.run_states(("At risk", "A"), ("On track", "B"), ("On track", "B"), ("At risk", "C")),
                         [True, False, False, False])

    def test_silence_alone_sends_nothing(self):
        result = {"state": "At risk", "confirmed": False, "last": {"stop": "A"}}
        self.assertFalse(core.step(core.NEW_LATCH, result)[1])

    def test_recalculation_of_same_report_does_not_send_an_alert(self):
        self.assertEqual(self.run_states(("On track", "A"), ("At risk", "A"), ("At risk", "B")),
                         [False, False, True])


class Safe(unittest.TestCase):
    def test_safe_departure_is_the_earliest_that_reaches_the_share(self):
        arrivals, changes = [n["HUB"] for n in NIGHTS], [15, 20, 30]
        safe = core.safe_departure(arrivals, changes)
        self.assertGreaterEqual(core.chance(arrivals, safe, changes), 0.9)
        self.assertLess(core.chance(arrivals, safe - 1, changes), 0.9)


class Tables(unittest.TestCase):
    def test_minutes_pass_midnight(self):
        self.assertEqual(pairs.minutes("2024-01-14", "15 Jan 2024", "00:57"), 1497)
        self.assertIsNone(pairs.minutes("2024-01-14", "", ""))

    def test_unreported_timetable_row_is_ignored(self):
        row = {"date": "2024-01-14", "station_code": "NDLS", "act_arrival_date": "15 Jan 2024",
               "act_arrival": "12:24", "reported": "1", "reported_at": "2024-01-15T12:31:45+05:30"}
        blank = {**row, "act_arrival_date": "14 Jan 2024", "act_arrival": "22:35", "reported": "0", "reported_at": ""}
        self.assertEqual(pairs.observed([blank, row], ["NDLS"])["2024-01-14"]["NDLS"], (2184, 2192))


if __name__ == "__main__":
    unittest.main()
