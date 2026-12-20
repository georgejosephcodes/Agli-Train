"""Does the chance rule beat a fixed-margin rule? Tune on winter 2023-24, test once on 2024-25.

Run: python3 analysis/backtest.py   (also writes the results the page shows)
Assumes train B leaves on time and a 15 minute change.
"""
import json
import pathlib
import statistics
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT / "backend"), str(ROOT / "analysis")]
import core
from build_tables import FIRST, HUB, STOPS, SECOND, rows
from pairs import latest_run, observed

CHANGE, TICK = 15, 5
history = rows(FIRST)
NIGHTS = {d: n for d, n in observed(history, STOPS).items() if HUB in n}
PLAN = latest_run(history, STOPS)
DEPART = latest_run(rows(SECOND), (HUB,))[HUB]["depart"]


def winter(start):
    return {d: n for d, n in sorted(NIGHTS.items()) if f"{start}-12" <= d < f"{start + 1}-03"}


TRAIN, TEST = winter(2023), winter(2024)


def scores(night, past):
    """(time, chance, fixed margin) every 5 minutes until train A arrives or train B leaves."""
    out = []
    now = min(seen for _, seen in night.values())
    while now < min(night[HUB][0], DEPART):
        reports = {s: a for s, (a, seen) in night.items() if seen <= now}
        p = core.reported_chance(past, STOPS, reports, DEPART, [CHANGE])
        last = [s for s in STOPS if s in reports][-1]
        margin = DEPART - CHANGE - PLAN[HUB]["arrive"] - (reports[last] - PLAN[last]["arrive"])
        out.append((now, p, margin))
        now += TICK
    return out


def first_alert(ticks, column, threshold):
    return next((t[0] for t in ticks if t[column] is not None and t[column] < threshold), None)


def result(runs, column, threshold):
    caught, false, warning, misses = 0, 0, [], 0
    for night, ticks in runs:
        miss = night[HUB][0] + CHANGE > DEPART
        misses += miss
        alert = first_alert(ticks, column, threshold)
        if alert is not None and miss:
            caught += 1
            warning.append(DEPART - alert)
        elif alert is not None:
            false += 1
    return caught, misses, false, len(runs) - misses, statistics.median(warning) if warning else 0


def plain(nights):
    return [{s: a for s, (a, _) in n.items()} for n in nights]


def main():
    # Leave one night out while tuning, so no night predicts itself.
    tune = [(n, scores(n, plain(m for e, m in TRAIN.items() if e != d))) for d, n in TRAIN.items()]
    test = [(n, scores(n, plain(TRAIN.values()))) for n in TEST.values()]
    grids = {"chance": (1, [p / 100 for p in range(5, 100, 5)]), "fixed margin": (2, range(-60, 61, 5))}

    def worth(column, threshold):
        caught, _, false, _, _ = result(tune, column, threshold)
        return caught - false

    picks = [("fixed margin, 10 min", 2, 10)]
    for name, (column, grid) in grids.items():
        best = max(grid, key=lambda t: worth(column, t))
        picks.append((f"{name}, tuned to {best}", column, best))
    for label, runs in (("tune 2023-24", tune), ("test 2024-25", test)):
        print(label)
        for name, column, threshold in picks:
            c, m, f, ok, w = result(runs, column, threshold)
            print(f"  {name:28} caught {c}/{m}  false alarms {f}/{ok}  median warning {w:.0f} min")
    _, column, threshold = picks[1]  # the rule the app uses
    page = {"departure": DEPART, "change": CHANGE, "learned": len(TRAIN), "warning": round(result(test, column, threshold)[4]),
            "nights": [{"date": d, "arrived": n[HUB][0], "alert": first_alert(ticks, column, threshold)}
                       for d, (n, ticks) in zip(TEST, test)],
            "simple": [{"caught": c, "false": f} for c, _, f, _, _ in (result(test, *p[1:]) for p in (picks[0], picks[2]))]}
    (ROOT / "frontend" / "src" / "lib" / "backtest.json").write_text(json.dumps(page, indent=1) + "\n")


if __name__ == "__main__":
    main()
