"""HTTP API: create, read, change and stop a watched trip."""
import base64
import hmac
import json
import os
import re
import secrets
import time

import core
import live
import pairs
import sources
import store as stores


class Refused(Exception):
    def __init__(self, status, text):
        super().__init__(text)
        self.status, self.text = status, text


def read_body(event):
    raw = event.get("body") or "{}"
    try:
        if event.get("isBase64Encoded"):
            raw = base64.b64decode(raw).decode()
        body = json.loads(raw)
    except ValueError:
        raise Refused(400, "Body is not valid JSON")
    if not isinstance(body, dict):
        raise Refused(400, "Body must be a JSON object")
    return body


def choice(body, field, allowed):
    value = body.get(field)
    if not isinstance(value, str) or value not in allowed:
        raise Refused(400, f"{field} must be one of: {', '.join(a for a in allowed if not a.isdigit())}"
                      + (", or 5 to 120 minutes" if field == "change" else ""))
    return value


def view(store, trip, real):
    pair, is_live = pairs.of(store, trip), trip["night"] == "live"
    table = pair["timetable"]
    if is_live:
        run = store.get_live()
        now = live.minute(trip["date"], real)
        result = live.look(trip, now, run, pair)
        seen = live.answers(run, pair, trip["date"])[0].get("reports", {})
    else:
        now = sources.replay_now(trip, real, pair)
        result, seen = sources.look(trip, now, pair), sources.reports_at(trip["night"], now, pair)
    route = [{"stop": s, "name": table["names"][s], "due": table["first"]["stops"][s]["arrive"],
              "arrived": seen.get(s)} for s in table["order"]]
    return {"tripId": trip["id"], "pair": pair["id"], "start": sources.start(pair), "mode": "live" if is_live else "replay", "night": trip["date"],
            "change": trip["change"], "changeMinutes": core.CHANGES[trip["change"]], "email": trip["email"],
            "first": table["first"]["train"], "second": table["second"]["train"],
            "hub": table["names"][table["hub"]], "destination": table["names"][table["destination"]],
            "platforms": [table[t]["stops"][table["hub"]]["platform"] for t in ("first", "second")],
            "route": route, "alerts": store.alerts(trip["id"]), **result}


def find_pair(store, *trains):
    try:
        return pairs.by_id(store, *trains) if len(trains) == 1 else pairs.find(store, *trains)
    except pairs.Unknown as error:
        raise Refused(404, str(error))


def odds(store, first, second, hub, real):
    """What past winters say about a connection, before anybody starts watching it."""
    pair = find_pair(store, first, second, hub)
    table = pair["timetable"]
    more = pair.get("estimated")  # nights to show, not to count
    past = [n for d, n in pair["growth"].items() if d[5:7] in core.WINTER]
    arrivals = sorted(n[table["hub"]] for n in past)
    leaves, due = sources.end(pair), table["first"]["stops"][table["hub"]]["arrive"]
    chances = {c: core.chance(arrivals, leaves, spread) for c, spread in core.CHANGES.items()}
    tonight = os.environ.get("LIVE") and not table.get("estimate") and live.next_date(pair, real)
    return {"pair": pair["id"], "tested": pair["id"] == sources.DEMO["id"], "asOf": table.get("asOf"),
            "estimate": table.get("estimate"),
            "first": {"train": first, "title": table["first"].get("title"), "arrive": due,
                      "from": table["names"].get(table.get("origin"))},
            "second": {"train": second, "title": table["second"].get("title"), "depart": leaves,
                       "to": table["names"][table["destination"]]},
            "hub": table["hub"], "hubs": [{"code": h, "name": table["names"][h]} for h in table.get("hubs", [table["hub"]])],
            "hubName": table["names"][table["hub"]], "wait": leaves - due, "nights": len(arrivals),
            "arrivals": arrivals, "past": sorted((d, n[table["hub"]]) for d, n in pair["growth"].items() if d[5:7] in core.WINTER),
            "earlier": {**more, "nights": sorted(more["nights"].items())} if more else None,
            "safe": {c: core.safe_departure(arrivals, spread) for c, spread in core.CHANGES.items()}, "changes": core.CHANGES,
            "chances": {c: {"value": p, "text": core.percent(p)} for c, p in chances.items()},
            "replays": [{"night": k, "date": n["date"]} for k, n in pair["nights"].items()], "live": tonight or None}


def create(store, body, real):
    pair = find_pair(store, body["pair"]) if "pair" in body else sources.DEMO
    if pair["timetable"].get("estimate"):
        raise Refused(409, "Arrivals at this station are not recorded, so we can only show winter odds.")
    night, change = choice(body, "night", [*pair["nights"], "live"]), choice(body, "change", core.CHANGES)
    code, secret = body.get("alertCode") or "", os.environ.get("ALERT_CODE", "")
    if not isinstance(code, str):
        raise Refused(400, "alertCode must be text")
    if code and not (secret and hmac.compare_digest(code.encode(), secret.encode())):
        raise Refused(403, "That alert code is not right. Leave it empty to continue without email.")
    date = live.next_date(pair, real) if night == "live" else pair["nights"][night]["date"]
    if night == "live" and not os.environ.get("LIVE"):
        raise Refused(400, "Live reports are not set up here. Choose a replay night.")
    if not date:
        raise Refused(409, "Tonight's train has left. Choose a replay night, or come back tomorrow.")
    trip = {"id": secrets.token_urlsafe(12), "night": night, "date": date, "change": change, "email": bool(code),
            "created": real, "skipped": 0, "checked": sources.start(pair) - 1, "pair": pair["id"], "latch": core.NEW_LATCH}
    store.create(trip)
    return trip


def change_trip(store, trip_id, body):
    if not body.keys() & {"change", "skip"}:
        raise Refused(400, "Send change or skip")
    new = choice(body, "change", core.CHANGES) if "change" in body else None
    skip = body.get("skip", 0)
    if type(skip) is not int or not 0 <= skip <= 60:
        raise Refused(400, "skip must be 0 to 60 minutes")
    for _ in range(5):  # the watcher may save at the same moment
        trip = store.get(trip_id)
        if not trip:
            raise Refused(404, "Trip not found")
        if skip and trip["night"] == "live":
            raise Refused(400, "A live trip cannot skip ahead")
        trip = {**trip, "change": new or trip["change"], "skipped": trip["skipped"] + skip}
        if store.update(trip):
            return trip
    raise Refused(409, "Trip is busy, try again")


def route(store, event, real):
    method, path = event["requestContext"]["http"]["method"], event["rawPath"].rstrip("/")
    if (method, path) == ("GET", "/health"):
        return 200, {"lastWatcherRun": store.get_last_run(), "live": bool(os.environ.get("LIVE"))}
    if (method, path) == ("POST", "/trips"):
        return 201, view(store, create(store, read_body(event), real), real)
    match = re.fullmatch(r"/pairs/(\d{5})/(\d{5})(?:/([A-Z]{1,5}))?", path)
    if match and method == "GET":
        return 200, odds(store, *match.groups(), real)
    match = re.fullmatch(r"/trips/([\w-]{16})", path)
    if not match:
        raise Refused(404, "Not found")
    if method == "PATCH":
        return 200, view(store, change_trip(store, match[1], read_body(event)), real)
    trip = store.get(match[1])
    if not trip:
        raise Refused(404, "Trip not found")
    if method == "GET":
        return 200, view(store, trip, real)
    if method == "DELETE":
        store.delete(trip["id"])
        return 200, {"stopped": True}
    raise Refused(405, "Method not allowed")


def respond(store, event, real):
    try:
        status, body = route(store, event, real)
    except Refused as error:
        status, body = error.status, {"error": error.text}
    return {"statusCode": status, "body": json.dumps(body),
            "headers": {"content-type": "application/json", "cache-control": "no-store"}}


def handler(event, context):
    return respond(stores.from_environment(), event, time.time())
