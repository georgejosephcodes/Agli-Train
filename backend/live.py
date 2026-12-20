"""Tonight's trains from the RailCore API. Only the watcher calls it, so one set of requests serves everybody."""
import json
import os
import urllib.request
from datetime import datetime, timedelta, timezone

import core
import sources

IST = timezone(timedelta(hours=5, minutes=30))
EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)
URL = "https://ir.railcore.tech/v1/trains/%s/live?date=%s"
FIRST, SECOND = sources.TIMETABLE["first"]["train"], sources.TIMETABLE["second"]["train"]
DAILY_CAP = 80  # the free plan allows 100 a day
OTHER_CAP = 25  # of those, for all pairs except the demo one
EVERY, RETRY, STALE = 10, 2, 25  # minutes
KEEP_HOURS = 23  # RailCore's terms allow 24


def today(real):
    return (EPOCH + timedelta(seconds=real)).astimezone(IST).date().isoformat()


def minute(date, real):
    """Minutes after midnight IST on `date`. Goes past 1440 the next day."""
    return int((real - datetime.fromisoformat(date).replace(tzinfo=IST).timestamp()) // 60)


def fetch(train, date):
    request = urllib.request.Request(URL % (train, date), headers={
        "X-RailCore-Key": os.environ["RAILCORE_KEY"], "User-Agent": "train-connection-app/1.0"})
    with urllib.request.urlopen(request, timeout=10) as reply:
        return json.load(reply)["data"]


def trains_of(pair, date):
    """[(train, its own start date)]. The second train can start on another day than the first."""
    second = pair["timetable"]["second"]
    other = (datetime.fromisoformat(date) + timedelta(days=second.get("days", 0))).strftime("%Y-%m-%d")
    return [(pair["timetable"]["first"]["train"], date), (second["train"], other)]


def key(pair, date, train):
    return f"{pair['id']}/{date}/{train}"


def answers(run, pair, date):
    """What we know about the first and the second train of this trip."""
    known = (run or {}).get("trains", {})
    return [known.get(key(pair, date, train), {}) for train, _ in trains_of(pair, date)]


def parse(data, train, date, pair=sources.DEMO, base=None):
    """The few facts the rules need, in minutes of day `base`. Missing fields mean unknown, never on time."""
    if data["train_number"] != train or data["journey_date"] != date:
        raise ValueError("RailCore answered for another run")

    def at(text):
        return minute(base or date, datetime.fromisoformat(text).timestamp())

    table = pair["timetable"]
    stations = {s["station_code"]: s for s in data["stations"]}
    reports = {s: at(stations[s]["actual_arrival"]) for s in table["order"]
               if stations.get(s, {}).get("actual_arrival")}
    cancelled = data["cancellation"]["status"]
    trouble = ("cancelled" if cancelled == "CANCELLED" or data["status"] == "CANCELLED" else
               "partly cancelled" if cancelled == "PARTIALLY_CANCELLED" else
               "diverted" if data["status"] == "DIVERTED" else None)
    left = stations.get(table["hub"], {}).get("actual_departure")
    return {"reports": reports, "disrupted": trouble, "left": at(left) if left else None,
            "moved": max(0, data.get("rescheduled_minutes") or 0)}


def departure(run, pair=sources.DEMO, date=None):
    second = answers(run, pair, date)[1] if date else {}
    if second.get("left") is not None:
        return second["left"]
    return sources.end(pair) + second.get("moved", 0)


def next_date(pair, real):
    """Start date of the run whose connection is still ahead. Long trains may have started days ago."""
    for back in range(3, -1, -1):
        date = today(real - back * 86400)
        if minute(date, real) < sources.end(pair):
            return date
    return None


def poll(store, pair, date, real, get=fetch):
    """Ask RailCore when an answer is due. Failures keep the old answer and are tried again soon."""
    run = store.get_live() or {"day": None, "trains": {}}
    if run["day"] != today(real):
        run = {**run, "day": today(real), "calls": 0, "others": 0}
    now, changed, demo = minute(date, real), False, pair["id"] == sources.DEMO["id"]
    leaves = departure(run, pair, date)
    if now < sources.start(pair) or now > leaves:
        return
    for position, (train, starts) in enumerate(trains_of(pair, date)):
        old = run["trains"].get(key(pair, date, train), {})
        # The second train matters most in its last hour. Before that, save requests.
        every = EVERY if position == 0 or now >= leaves - 60 else 3 * EVERY
        if real < old.get("next", 0) or run["calls"] >= DAILY_CAP or (not demo and run["others"] >= OTHER_CAP):
            continue
        changed = True
        run["calls"] += 1
        run["others"] += not demo
        try:
            new = {**parse(get(train, starts), train, starts, pair, date), "fetched": real, "next": real + every * 60 - 5}
        except Exception as error:
            # The type only: request errors must not carry the key into logs.
            print(f"RailCore failed for {train}: {type(error).__name__} {getattr(error, 'code', '')}", flush=True)
            new = {**old, "asked": real, "next": real + RETRY * 60 - 5}
        run["trains"][key(pair, date, train)] = new
    if changed:
        store.set_live(run)


def forget(store, real):
    """Drop answers near RailCore's 24 hour limit. The day's request count stays until the next day."""
    run = store.get_live()
    if not run:
        return
    kept = {k: t for k, t in run["trains"].items() if real - t.get("fetched", t.get("asked", 0)) <= KEEP_HOURS * 3600}
    if not kept and run["day"] != today(real):
        store.clear_live()
    elif len(kept) < len(run["trains"]):
        store.set_live({**run, "trains": kept})


def look(trip, now, run, pair=sources.DEMO):
    trains = [train for train, _ in trains_of(pair, trip["date"])]
    known = answers(run, pair, trip["date"])
    first = known[0]
    heard = minute(trip["date"], first["fetched"]) if "fetched" in first else None
    lost = None
    if now < sources.start(pair):
        heard = now
    elif heard is None:
        lost = "No live report yet. The first check takes up to two minutes."
        if pair["id"] != sources.DEMO["id"] and (run or {}).get("others", 0) >= OTHER_CAP:
            lost = "Today's free live checks are used up. The replay and the winter odds still work."
    elif now - heard > STALE:
        lost = f"The live feed has not answered since {core.clock(heard)}. Check station information."
    trouble = next((f"{t} is {k['disrupted']}" for t, k in zip(trains, known) if k.get("disrupted")), None)
    past = core.winter_before(pair["growth"], trip["date"])
    result = core.assess(past, pair["timetable"], first.get("reports", {}), now, trip["change"], trouble,
                         departure(run, pair, trip["date"]), heard, lost)
    return {**result, "checkedAt": heard if "fetched" in first else None}
