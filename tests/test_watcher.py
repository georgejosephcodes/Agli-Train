import contextlib
import io
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "backend"))
import core
import sources
import store as stores
import watcher


def new_trip(night, email=True):
    return {"id": "t", "night": night, "date": sources.NIGHTS[night]["date"], "change": "luggage", "email": email, "created": 0, "skipped": 0,
            "checked": sources.START - 1, "latch": core.NEW_LATCH}


class Watch(unittest.TestCase):
    def setUp(self):
        self.store, self.sent = stores.MemoryStore(), []

    def notify(self, subject, body):
        self.sent.append((subject, body))

    def play(self, night, every=60, **kw):
        self.store.create(new_trip(night, **kw))
        for real in range(0, 601, every):
            watcher.run(self.store, self.notify, real)

    def test_full_nights(self):
        for night, emails in (("smooth", 0), ("missed", 1), ("gap", 1)):
            for every in (5, 60, 300):
                with self.subTest(night=night, every=every):
                    self.setUp()
                    self.play(night, every)
                    self.assertEqual(len(self.sent), emails)
                    self.assertEqual(self.store.active(), [])

    def test_email_says_replay_and_names_a_later_train(self):
        self.play("missed")
        subject, body = self.sent[0]
        self.assertIn("replay", subject)
        self.assertIn("REPLAY", body)
        self.assertIn("12416", body)
        self.assertIn("seats not checked", body)

    def test_retry_of_the_same_run_sends_one_email(self):
        self.store.create(new_trip("missed"))
        before = self.store.get("t")
        real = 385  # past the Ghaziabad report at 22:52
        watcher.check(self.store, before, self.notify, real)
        watcher.check(self.store, before, self.notify, real)
        self.assertEqual(len(self.sent), 1)

    def test_failed_email_is_tried_again(self):
        self.store.create(new_trip("missed"))

        def broken(subject, body):
            raise OSError("no network")

        with contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(watcher.run(self.store, broken, 385)["failed"], 1)
        self.assertEqual(self.store.alerts("t"), [])
        watcher.run(self.store, self.notify, 390)
        self.assertEqual(len(self.sent), 1)

    def test_without_code_the_alert_is_logged_not_emailed(self):
        self.play("missed", email=False)
        self.assertEqual(self.sent, [])
        self.assertEqual([a["emailed"] for a in self.store.alerts("t")], [False])

    def test_overlapping_run_does_not_consume_a_failed_publish(self):
        self.store.create(new_trip("missed"))
        before = self.store.get("t")

        def broken(subject, body):
            self.assertEqual(self.store.alerts("t"), [])
            watcher.check(self.store, before, self.notify, 386)
            raise OSError("no network")

        with self.assertRaises(OSError):
            watcher.check(self.store, before, broken, 385)
        self.assertEqual(self.sent, [])
        watcher.run(self.store, self.notify, 445)
        self.assertEqual(len(self.sent), 1)
        self.assertEqual(self.store.alerts("t")[0]["at"], 22 * 60 + 52)

    def test_watcher_snapshot_cannot_alert_after_stop(self):
        self.store.create(new_trip("missed"))
        before = self.store.get("t")
        self.store.delete("t")
        watcher.check(self.store, before, self.notify, 385)
        self.assertEqual(self.sent, [])
        self.assertEqual(self.store.alerts("t"), [])


if __name__ == "__main__":
    unittest.main()
