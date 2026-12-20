"""Turn public run history into the small JSON files the app ships with.

Run: python3 analysis/build_tables.py   (downloads missing CSVs into data_raw/)
Source: huggingface.co/datasets/yadavsaurabh/indian-railways-runs (GPL-3.0)
"""
import csv
import json
import pathlib
import statistics
import sys
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
from core import WINTER
from pairs import latest_run, minutes, observed

RAW, OUT = ROOT / "data_raw", ROOT / "backend" / "data"
URL = "https://huggingface.co/datasets/yadavsaurabh/indian-railways-runs/resolve/main/trains/%s.csv"
FIRST, SECOND, BACKUPS = "12003", "20156", ("12920", "12416")
HUB, DESTINATION = "NDLS", "INDB"
STOPS = ["CNB", "PHD", "ETW", "TDL", "ALJN", "GZB", HUB]
NAMES = {"CNB": "Kanpur", "PHD": "Phaphund", "ETW": "Etawah", "TDL": "Tundla", "ALJN": "Aligarh",
         "GZB": "Ghaziabad", "LJN": "Lucknow Junction", "NDLS": "New Delhi", "INDB": "Indore"}
CUTOFF = 1405 - 15  # 20156 leaves at 23:25
REPLAYS = {"smooth": "2025-02-10", "missed": "2023-12-31", "gap": "2024-01-03"}


def rows(train):
    path = RAW / f"{train}.csv"
    if not path.exists():
        RAW.mkdir(exist_ok=True)
        part = path.with_suffix(".part")  # an interrupted download must not look complete
        urllib.request.urlretrieve(URL % train, part)
        part.rename(path)
    with path.open(newline="") as f:
        return list(csv.DictReader(f))


def winter(date):
    return int(date[:4]) - (date[5:7] != "12")


def estimated(history, seen, plan):
    """New Delhi recorded 12003 for two winters only. For the others, take the arrival at the stop before it,
    on today's timetable, plus the usual run from there. Shown on the page, never counted in the odds.
    """
    near = STOPS[-2]
    due = {r["date"]: minutes(r["date"], r["sch_arrival_date"], r["sch_arrival"]) for r in history if r["station_code"] == near}
    cold = {d: n for d, n in seen.items() if d[5:7] in WINTER and near in n}
    run = {d: n[HUB][0] - n[near][0] for d, n in cold.items() if HUB in n}
    right = 0  # each night is checked with the usual run of the other winters, for a 15 minute change
    for d in run:
        guess = cold[d][near][0] + statistics.median(r for e, r in run.items() if winter(e) != winter(d))
        right += (guess > CUTOFF) == (cold[d][HUB][0] > CUTOFF)
    usual = round(statistics.median(run.values()))
    return {"stop": NAMES[near], "run": usual, "right": right, "checked": len(run),
            "nights": {d: n[near][0] + plan[near]["arrive"] - due[d] + usual for d, n in sorted(cold.items()) if HUB not in n}}


def main():
    first = rows(FIRST)
    seen = observed(first, STOPS)
    growth = {d: {s: t[0] for s, t in sorted(n.items(), key=lambda x: STOPS.index(x[0]))}
              for d, n in sorted(seen.items()) if HUB in n and len(n) > 1}
    second = {"train": SECOND, "title": "Indore Superfast", "stops": latest_run(rows(SECOND), (HUB, DESTINATION))}
    backups = [{"train": t, "stops": latest_run(rows(t), (HUB, DESTINATION))} for t in BACKUPS]
    timetable = {"order": STOPS, "names": NAMES, "hub": HUB, "destination": DESTINATION, "origin": "LJN",
                 "asOf": max(seen),
                 "first": {"train": FIRST, "title": "Swarn Shatabdi", "stops": latest_run(first, STOPS)},
                 "second": second, "backups": backups}
    nights = {k: {"date": d, "reports": {s: {"arrived": seen[d][s][0], "reported": seen[d][s][1]}
                                         for s in STOPS if s in seen[d]}} for k, d in REPLAYS.items()}
    OUT.mkdir(parents=True, exist_ok=True)
    for name, data in (("growth", growth), ("timetable", timetable), ("nights", nights),
                       ("estimated", estimated(first, seen, timetable["first"]["stops"]))):
        (OUT / f"{name}.json").write_text(json.dumps(data, separators=(",", ":")) + "\n")
    print(f"{len(growth)} nights with an observed {HUB} arrival")


if __name__ == "__main__":
    main()
