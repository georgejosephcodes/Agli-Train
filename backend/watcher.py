"""Runs every minute. Checks each active trip and sends one alert when risk is confirmed."""
import os
import time
import traceback

import core
import live
import pairs
import sources
import store as stores


def message(trip, result, pair):
    table = pair["timetable"]
    second, names = table["second"]["train"], table["names"]
    hub, end = names[table["hub"]], names[table["destination"]]
    replay = trip["night"] != "live"
    about = f"REPLAY of a real night, {trip['date']}. Not a live train." if replay else \
        f"Live reports for {trip['date']}. Confirm with station information."
    lines = [about, "",
             f"You are likely to miss {second} from {hub} at {core.clock(result['departure'])}.",
             f"Chance you make it: {result['chanceText']}.",
             f"Last report: {result['last']['name']} at {core.clock(result['last']['arrived'])}, "
             f"{max(0, result['last']['late'])} min late.", "", f"Later trains to {end} (seats not checked):"]
    lines += [f"- {b['train']}, leaves {hub} {core.clock(b['depart'])}"
              f"{' next day' if b['depart'] >= core.DAY else ''}" for b in result["backups"]] or [
        "- Not in our data for this pair. Check NTES or ask at the station."]
    return f"Agli Train: {second} at risk{' (replay)' if replay else ''}", "\n".join(lines)


def moments(trip, real, run, pair):
    """(minute, result) for each moment to judge."""
    if trip["night"] == "live":
        now = live.minute(trip["date"], real)
        return [(now, live.look(trip, now, run, pair))]
    # The replay clock can jump past several reports between runs, so judge each one as it appeared.
    now = sources.replay_now(trip, real, pair)
    times = sorted({*sources.report_times(trip["night"], trip["checked"], now, pair), now})
    return [(t, sources.look(trip, t, pair)) for t in times]


def check(store, trip, notify, real, run=None):
    pair = pairs.of(store, trip)
    for moment, result in moments(trip, real, run, pair):
        latch, alert = core.step(trip["latch"], result)
        if alert:
            key = result["last"]["stop"]
            entry = {"at": moment, "chance": result["chance"], "reason": result["reason"], "emailed": trip["email"]}
            claim = {**entry, "pending": True} if trip["email"] else entry
            if not store.claim_alert(trip, key, claim):
                # Only the publisher may advance past a pending alert. A failed publish releases it for retry.
                if not store.alert_recorded(trip["id"], key):
                    return
            elif trip["email"]:
                try:
                    notify(*message(trip, result, pair))
                except Exception:
                    store.release_alert(trip["id"], key)
                    raise
                store.finish_alert(trip, key, entry)
        trip = {**trip, "latch": latch, "checked": moment}
    # A failed save means the passenger changed the trip meanwhile. The next run picks it up.
    if store.update(trip) and moment >= result["departure"]:
        store.stop_watching(trip["id"])


def run(store, notify, real):
    failed = 0
    trips = [t for t in map(store.get, store.active()) if t]
    for pair_id, date in sorted({(t.get("pair", sources.DEMO["id"]), t["date"]) for t in trips if t["night"] == "live"}):
        try:
            live.poll(store, pairs.by_id(store, pair_id), date, real)
        except pairs.Unknown as error:
            print(f"No tables for {pair_id}: {error}", flush=True)
    live.forget(store, real)
    run_tonight = store.get_live()
    for trip in trips:
        try:
            check(store, trip, notify, real, run_tonight)
        except Exception:  # one broken trip must not stop the others
            failed += 1
            traceback.print_exc()
    store.set_last_run(real)
    return {"failed": failed}


def handler(event, context):
    import boto3

    def send(subject, body):
        boto3.client("sns").publish(TopicArn=os.environ["TOPIC"], Subject=subject, Message=body)

    return run(stores.from_environment(), send, time.time())
