"""Connection risk rules. Times are minutes after midnight on the day train A starts."""
import math
import statistics

WINTER = ("12", "01", "02")
REPORT_LAG = 15  # 95% of stop reports appear within 13 minutes of arrival
MIN_NIGHTS = 10
RISK_BELOW = 0.25  # tuned in analysis/backtest.py
CLEAR_FROM = 0.80
BACKUP_GAP = 10
DAY = 1440
# Our estimates of a platform change at New Delhi, not measured times.
CHANGES = {"quick": (10, 15, 20), "luggage": (15, 20, 25, 30), "elders": (20, 25, 30, 35, 40),
           **{str(m): (m,) for m in range(5, 121)}}  # or the passenger's own number of minutes


def clock(m):
    return f"{m // 60 % 24:02}:{m % 60:02}"


def percent(p):
    """A few dozen past nights cannot support claims like 0% or 100%."""
    return "under 5%" if p < 0.05 else "over 95%" if p > 0.95 else f"{round(p * 100)}%"


def winter_before(growth, date):
    """Past winter nights only, so a replay never sees its own outcome."""
    return [n for d, n in growth.items() if d < date and d[5:7] in WINTER]


def last_stop(stops, reports):
    return next((s for s in reversed(stops) if s in reports), None)


def shifted_nights(nights, stops, reports):
    """(quiet until, {stop: time}) per past night, shifted to the last report, soonest first.

    With no report yet, past nights are used as they were.
    """
    last, end = last_stop(stops, reports), stops[-1]
    ahead = stops[stops.index(last) + 1:] if last else stops
    out = []
    for night in nights:
        if end not in night or (last and last not in night):
            continue
        shift = reports[last] - night[last] if last else 0
        times = {s: night[s] + shift for s in ahead if s in night}
        out.append((min(times.values()) + REPORT_LAG, times))
    return sorted(out, key=lambda n: n[0])


def fitting_nights(nights, stops, reports, now):
    """Silence counts: leave out nights where a later stop would have reported by now."""
    return [times for quiet, times in shifted_nights(nights, stops, reports) if quiet >= now]


def possible_arrivals(nights, stops, reports, now):
    """Arrival times at the last stop, one per past night that still fits. None means lost contact."""
    if stops[-1] in reports:
        return [reports[stops[-1]]]
    fits = fitting_nights(nights, stops, reports, now)
    return [n[stops[-1]] for n in fits] if len(fits) >= MIN_NIGHTS else None


def chance(arrivals, departure, changes):
    """Share of arrival and change-time combinations that reach train B in time."""
    made = sum(a + c <= departure for a in arrivals for c in changes)
    return made / (len(arrivals) * len(changes))


def safe_departure(arrivals, changes, share=0.9):
    """The earliest departure that at least `share` of the combinations reach."""
    ready = sorted(a + c for a in arrivals for c in changes)
    return ready[math.ceil(share * len(ready)) - 1]


def silent_chance(nights, stops, reports, now, departure, changes):
    """Lowest chance reached since the last report, so waiting in silence never looks like good news."""
    shifted = shifted_nights(nights, stops, reports)
    made = [chance([times[stops[-1]]], departure, changes) for _, times in shifted]
    total, left = sum(made), len(made)
    lowest = total / left
    for (quiet, _), m in zip(shifted, made):
        if quiet >= now:
            break
        total, left = total - m, left - 1
        lowest = min(lowest, total / left)
    return lowest


def reported_chance(nights, stops, reports, departure, changes):
    """Chance from the last report alone. Emails use this, because feeds often skip a stop."""
    last = last_stop(stops, reports)
    arrivals = possible_arrivals(nights, stops, reports, reports[last]) if last else None
    return chance(arrivals, departure, changes) if arrivals else None


def find_backups(timetable, departure, ready):
    """Next run of each later train from the same station to the same destination."""
    hub, end = timetable["hub"], timetable["destination"]
    found = []
    for train in timetable["backups"]:
        stops = train["stops"]
        if hub not in stops or end not in stops or stops[end]["arrive"] <= stops[hub]["depart"]:
            continue
        leave, arrive = stops[hub]["depart"], stops[end]["arrive"]
        while leave <= departure or leave < ready + BACKUP_GAP:
            leave, arrive = leave + DAY, arrive + DAY
        found.append({"train": train["train"], "depart": leave, "arrive": arrive,
                      "platform": stops[hub]["platform"]})
    return sorted(found, key=lambda b: b["arrive"])


def assess(nights, timetable, reports, now, change="luggage", disrupted=None, departure=None,
           heard=None, lost=None):
    """Everything the passenger sees at one moment. `reports` is {stop: arrival minute}.

    `heard` is when the reports were collected: silence after that proves nothing.
    """
    heard = now if heard is None else heard
    stops, names = timetable["order"], timetable["names"]
    first, second, hub = timetable["first"], timetable["second"], timetable["hub"]
    departure = second["stops"][hub]["depart"] if departure is None else departure
    changes = CHANGES[change]
    last = last_stop(stops, reports)
    out = {"state": None, "reason": None, "chance": None, "chanceText": None, "confirmed": False, "arrivals": None,
           "spread": None, "decideBy": None, "now": now, "departure": departure, "last": None,
           "backups": find_backups(timetable, departure, now + min(changes))}
    if last:
        out["last"] = {"stop": last, "name": names[last], "arrived": reports[last],
                       "late": reports[last] - first["stops"][last]["arrive"]}

    def say(state, reason):
        return {**out, "state": state, "reason": reason}

    if disrupted:
        return say("Disrupted", f"{disrupted}. Check official updates before you travel on.")
    if now >= departure:
        return say("Departed", f"{second['train']} was due to leave at {clock(departure)}. See the later trains.")
    if lost:
        return say("Lost contact", lost)
    arrivals = possible_arrivals(nights, stops, reports, heard)
    if arrivals is None:
        since = f"since {names[last]}" if last else f"from {first['train']} yet"
        return say("Lost contact", f"No report {since}. We cannot give a chance. Check station information.")

    arrivals = sorted(arrivals)
    tenth = len(arrivals) // 10
    p = chance(arrivals, departure, changes) if last == hub else silent_chance(
        nights, stops, reports, heard, departure, changes)
    sure = reported_chance(nights, stops, reports, departure, changes)
    out.update(chance=p, chanceText=percent(p), arrivals=arrivals, confirmed=sure is not None and sure < RISK_BELOW,
               spread=[arrivals[tenth], round(statistics.median(arrivals)), arrivals[-1 - tenth]])
    out["backups"] = find_backups(timetable, departure, out["spread"][2] + max(changes))
    # The stop before the hub gives the last new evidence, so decide when it should report.
    before = stops[-2]
    if last in (before, hub):
        out["decideBy"] = now
    else:
        due = [n[before] for n in fitting_nights(nights, stops, reports, heard) if before in n]
        out["decideBy"] = min(departure, max(now, round(statistics.median(due)))) if due else now

    if last == hub:
        why = f"{first['train']} reached {names[hub]} at {clock(reports[hub])}."
    elif last:
        why = f"Based on {len(arrivals)} past winter nights from {names[last]}."
    else:
        why = f"No report yet. Based on {len(arrivals)} past winter nights."
    if p < RISK_BELOW:
        out["decideBy"] = now
        if not out["confirmed"]:
            why += " The next stop has not reported when expected."
        return say("At risk", why + " Plan for a later train.")
    if p < CLEAR_FROM:
        return say("Tight", why + " Keep a later train in mind.")
    return say("On track", why)


def step(latch, result):
    """One alert per risk. Re-arms after two different stops report On track. Returns (latch, alert)."""
    latched, clear, stop = latch["latched"], latch["clear"], latch["stop"]
    here = result["last"]["stop"] if result["last"] else None
    fresh = here is not None and here != stop
    if result["state"] in ("Disrupted", "Departed", "Lost contact"):
        return {**latch, "stop": here} if fresh else latch, False
    if result["state"] != "On track":
        clear = 0
    elif fresh:
        clear += 1
    if clear >= 2:
        latched = False
    alert = fresh and result["state"] == "At risk" and result["confirmed"] and not latched
    return {"latched": latched or alert, "clear": clear, "stop": here or stop}, alert


NEW_LATCH = {"latched": False, "clear": 0, "stop": None}
