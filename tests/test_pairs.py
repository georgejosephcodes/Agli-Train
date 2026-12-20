import contextlib
import io
import json
import os
import pathlib
import sys
import unittest
from datetime import datetime, timedelta
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "backend"))
import api
import live
import pairs
import store as stores
import watcher


def history(train, stops, days, late=lambda i: 0, start="2024-12-01"):
    """`stops` is [(code, minutes after midnight)]. Each halt lasts two minutes."""
    rows = []
    for i in range(days):
        day = datetime.fromisoformat(start) + timedelta(days=i)
        for n, (code, due) in enumerate(stops):
            def at(minutes):
                t = day + timedelta(minutes=minutes)
                return t.strftime("%H:%M"), t.strftime("%d %b %Y"), t.isoformat() + "+05:30"
            arrive, leave, real = at(due), at(due + 2), at(due + late(i))
            rows.append({"date": day.strftime("%Y-%m-%d"), "train_no": train, "train_name": f"Train {train}",
                         "station_code": code, "halts_here": "1", "sch_arrival": arrive[0], "sch_arrival_date": arrive[1],
                         "sch_departure": leave[0], "sch_departure_date": leave[1], "act_arrival": real[0],
                         "act_arrival_date": real[1], "platform": "1", "reported": "1" if n else "0",
                         "reported_at": real[2]})
    return rows


# A reaches BPL at 23:00. B leaves BPL at 00:32 the next day, on its own second day.
FILES = {"11111": history("11111", [("NGP", 900), ("ET", 1200), ("BPL", 1380)], 40, lambda i: 120 if i % 4 == 0 else 0),
         "22222": history("22222", [("PUNE", 600), ("BPL", 1470), ("NDLS", 2000)], 40)}


class Pairs(unittest.TestCase):
    def setUp(self):
        pairs.cache.clear()
        self.store = stores.MemoryStore()
        for patch in (mock.patch.object(pairs.build, "__defaults__", (None, self.get)),
                      mock.patch.dict(os.environ, LIVE="on")):
            patch.start()
            self.addCleanup(patch.stop)

    def get(self, train):
        if train not in FILES:
            raise pairs.Unknown(f"no {train}")
        return FILES[train]

    def call(self, method, path, body=None, real=0):
        event = {"rawPath": path, "body": json.dumps(body or {}), "requestContext": {"http": {"method": method}}}
        reply = api.respond(self.store, event, real)
        return reply["statusCode"], json.loads(reply["body"])

    def test_odds_for_a_new_pair(self):
        status, odds = self.call("GET", "/pairs/11111/22222")
        self.assertEqual((status, odds["hub"], odds["hubName"], odds["wait"]), (200, "BPL", "Bhopal", 92))
        self.assertEqual((odds["nights"], odds["chances"]["luggage"]["value"]), (40, 0.75))
        self.assertEqual([r["night"] for r in odds["replays"]], ["missed", "smooth"])
        self.assertFalse(odds["tested"])
        self.assertEqual((len(odds["past"]), odds["past"][0]), (40, ["2024-12-01", 1500]))
        self.assertEqual(odds["safe"]["luggage"], 1380 + 120 + 30 - 5)
        pairs.cache.clear()
        with mock.patch.object(pairs, "build", side_effect=AssertionError("Expected the stored pair")):
            self.assertEqual(self.call("GET", "/pairs/11111/22222/BPL"), (200, odds))

    def test_replay_of_a_new_pair_alerts_and_ends(self):
        pair = self.call("GET", "/pairs/11111/22222")[1]["pair"]
        status, trip = self.call("POST", "/trips", {"pair": pair, "night": "missed", "change": "luggage"})
        self.assertEqual((status, trip["first"], trip["second"]), (201, "11111", "22222"))
        for real in range(0, 700, 60):
            self.assertEqual(watcher.run(self.store, None, real), {"failed": 0})
        trip = self.call("GET", f"/trips/{trip['tripId']}", real=700)[1]
        self.assertEqual((trip["state"], len(trip["alerts"])), ("Departed", 1))

    def test_refusals(self):
        for path in ("11111/11111", "22222/11111", "11111/99999", "11111/22222/NGP"):
            self.assertEqual(self.call("GET", f"/pairs/{path}")[0], 404, path)
        self.assertEqual(self.call("GET", "/pairs/1/22222")[0], 404)
        for pair in ("../../x", 5, "11111-22222-"):
            self.assertEqual(self.call("POST", "/trips", {"pair": pair, "night": "missed", "change": "quick"})[0], 404)

    def test_old_timetable_is_moved_to_the_new_one(self):
        old = history("11111", [("NGP", 800), ("ET", 1100), ("BPL", 1280)], 20, lambda i: 5, "2023-12-01")
        with mock.patch.dict(FILES, {"11111": old + FILES["11111"]}):
            pair = pairs.build("11111", "22222")
        self.assertEqual(pair["growth"]["2023-12-05"]["BPL"], 1385)
        self.assertGreater(min(n["date"] for n in pair["nights"].values()), "2024-12-01")

    def test_unrecorded_last_stop_is_marked_as_an_estimate(self):
        blind = [{**r, "reported": "0"} if r["station_code"] == "BPL" else r for r in FILES["11111"]]
        with mock.patch.dict(FILES, {"11111": blind}):
            odds = self.call("GET", "/pairs/11111/22222")[1]
            self.assertEqual((odds["estimate"], odds["replays"], odds["live"]), ({"stop": "Itarsi", "gap": 180}, [], None))
            self.assertEqual(odds["chances"]["luggage"]["value"], 0.75)
            body = {"pair": odds["pair"], "night": "live", "change": "quick"}
            self.assertEqual(self.call("POST", "/trips", body)[0], 409)

    def test_live_asks_for_the_second_trains_own_start_date(self):
        asked = []

        def fetch(train, date):
            asked.append((train, date))
            raise OSError

        now = datetime.fromisoformat("2026-12-20T20:00:00+05:30").timestamp()
        pair = pairs.build("11111", "22222")
        self.assertEqual(live.next_date(pair, now), "2026-12-20")
        with contextlib.redirect_stdout(io.StringIO()):
            live.poll(self.store, pair, "2026-12-20", now, fetch)
            self.assertEqual(asked, [("11111", "2026-12-20"), ("22222", "2026-12-20")])
            for minute in range(1, 240):
                live.poll(self.store, pair, "2026-12-20", now + minute * 60, fetch)
        self.assertEqual(len(asked), live.OTHER_CAP)


if __name__ == "__main__":
    unittest.main()
