"""Where train reports come from. Replay plays a real past night on a sped-up clock."""
import json
import pathlib

import core

DATA = pathlib.Path(__file__).parent / "data"
TIMETABLE, NIGHTS, GROWTH, ESTIMATED = (json.loads((DATA / f"{n}.json").read_text())
                                        for n in ("timetable", "nights", "growth", "estimated"))
# The one connection we tested the alert rule on. pairs.py builds the same shape for any other.
DEMO = {"id": "12003-20156-NDLS", "timetable": TIMETABLE, "growth": GROWTH, "nights": NIGHTS, "estimated": ESTIMATED}
LEAD = 18  # replays and live checks begin this long before the first stop is due
SPEED = 60  # replay seconds per real second


def start(pair):
    table = pair["timetable"]
    return table["first"]["stops"][table["order"][0]]["arrive"] - LEAD


def end(pair):
    table = pair["timetable"]
    return table["second"]["stops"][table["hub"]]["depart"]


START, END = start(DEMO), end(DEMO)


def replay_now(trip, real, pair=DEMO):
    return min(end(pair), start(pair) + trip["skipped"] + int((real - trip["created"]) * SPEED / 60))


def reports_at(night, now, pair=DEMO):
    """{stop: arrival} for reports that had appeared by `now`."""
    return {s: r["arrived"] for s, r in pair["nights"][night]["reports"].items() if r["reported"] <= now}


def report_times(night, after, until, pair=DEMO):
    return sorted({r["reported"] for r in pair["nights"][night]["reports"].values() if after < r["reported"] <= until})


def look(trip, now, pair=DEMO):
    night = pair["nights"][trip["night"]]
    past = core.winter_before(pair["growth"], night["date"])
    return core.assess(past, pair["timetable"], reports_at(trip["night"], now, pair), now, trip["change"])
