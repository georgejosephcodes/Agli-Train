import json
import os
import pathlib
import sys
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "backend"))
import api
import store as stores


class Api(unittest.TestCase):
    def setUp(self):
        self.store = stores.MemoryStore()
        patch = mock.patch.dict(os.environ, ALERT_CODE="right")
        patch.start()
        self.addCleanup(patch.stop)

    def call(self, method, path, body=None, real=0):
        event = {"rawPath": path, "body": body if isinstance(body, str) else json.dumps(body) if body is not None else None,
                 "requestContext": {"http": {"method": method}}}
        reply = api.respond(self.store, event, real)
        return reply["statusCode"], json.loads(reply["body"])

    def create(self, **body):
        return self.call("POST", "/trips", {"night": "missed", "change": "luggage", **body})

    def test_create_read_change_stop(self):
        status, trip = self.create()
        self.assertEqual((status, trip["mode"], trip["email"]), (201, "replay", False))
        path = f"/trips/{trip['tripId']}"
        slow = self.call("PATCH", path, {"change": "elders"}, 120)[1]
        fast = self.call("PATCH", path, {"change": "quick"}, 120)[1]
        self.assertLess(slow["chance"], fast["chance"])
        self.assertEqual(self.call("PATCH", path, {"skip": 60}, 120)[1]["now"], fast["now"] + 60)
        self.assertEqual(self.call("DELETE", path)[0], 200)
        self.assertEqual(self.call("GET", path)[0], 404)
        self.assertEqual(self.store.active(), [])

    def test_own_change_time(self):
        status, trip = self.create(change="25")
        self.assertEqual((status, trip["change"], trip["changeMinutes"]), (201, "25", [25]))
        path = f"/trips/{trip['tripId']}"
        self.assertLess(self.call("PATCH", path, {"change": "90"}, 120)[1]["chance"],
                        self.call("PATCH", path, {"change": "5"}, 120)[1]["chance"])
        for change in ("quick", "luggage", "elders", "5", "23", "120"):
            self.assertEqual(self.call("PATCH", path, {"change": change}, 120)[0], 200)
            self.assertEqual(self.call("GET", path, real=125)[1]["change"], change)
        for bad in ("4", "121", "-5", "2.5", 25, "", "abc"):
            self.assertEqual(self.create(change=bad)[0], 400, bad)
            self.assertEqual(self.call("PATCH", path, {"change": bad}, 125)[0], 400, bad)
        odds = self.call("GET", "/pairs/12003/20156")[1]
        recorded, earlier = dict(odds["past"]), dict(odds["earlier"]["nights"])
        self.assertEqual((len(recorded), odds["nights"]), (178, 178))  # estimates are shown, never counted
        self.assertFalse(recorded.keys() & earlier.keys())
        self.assertGreater(odds["earlier"]["right"] / odds["earlier"]["checked"], .95)
        self.assertGreater(odds["chances"]["5"]["value"], odds["chances"]["60"]["value"])

    def test_future_reports_are_never_shown(self):
        _, trip = self.create()
        self.assertEqual([s for s in trip["route"] if s["arrived"] is not None], [])

    def test_alert_code(self):
        self.assertTrue(self.create(alertCode="right")[1]["email"])
        self.assertEqual(self.create(alertCode="wrong")[0], 403)
        self.assertEqual(self.create(alertCode=5)[0], 400)
        os.environ["ALERT_CODE"] = ""
        self.assertEqual(self.create(alertCode="x")[0], 403)

    def test_bad_input(self):
        for body in ("{", "[]", "{}", {"night": "x", "change": "quick"}, {"night": ["missed"], "change": "quick"}):
            self.assertEqual(self.call("POST", "/trips", body)[0], 400)
        path = f"/trips/{self.create()[1]['tripId']}"
        for body in ({}, {"skip": -5}, {"skip": True}, {"skip": 1e9}, {"change": "fly"}):
            self.assertEqual(self.call("PATCH", path, body)[0], 400)
        self.assertEqual(self.call("GET", "/trips/../x")[0], 404)
        self.assertEqual(self.call("PATCH", "/trips/" + "a" * 16, {"skip": 1})[0], 404)
        self.assertEqual(self.call("PUT", path)[0], 405)
        self.assertEqual(self.call("DELETE", path)[0], 200)
        self.assertEqual(self.call("DELETE", path)[0], 404)

    def test_health(self):
        self.store.set_last_run(5)
        self.assertEqual(self.call("GET", "/health"), (200, {"lastWatcherRun": 5, "live": False}))


if __name__ == "__main__":
    unittest.main()
