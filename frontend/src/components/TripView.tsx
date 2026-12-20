import { useEffect, useMemo, useRef, useState } from "react";
import { apiBase, type State, type Trip } from "../lib/api";
import { open } from "../lib/awake";
import { useText } from "../lib/i18n";
import { binned, capital, clock, DAY, day, middle } from "../lib/time";
import { useTrip } from "../lib/useTrip";
import type { Signal, YardState } from "../lib/yard";
import { Spread } from "./Spread";
import { Board, Chance, Key, Minutes } from "./ui";

const ICONS: Record<State, string> = { "On track": "✓", Tight: "!", "At risk": "×", Disrupted: "×", "Lost contact": "?", Departed: "–" };
const SIGNALS: Partial<Record<State, Signal>> = { "On track": "go", Tight: "care", "At risk": "stop", Disrupted: "stop" };
// The limits are CLEAR_FROM and RISK_BELOW in backend/core.py.
const MEANING = [
  ["On track", "Your chance is 80% or more."], ["Tight", "Your chance is from 25% to 79%. Keep a later train in mind."], ["At risk", "Your chance is below 25%. Plan for a later train."],
  ["Lost contact", "Too few reports to give an honest number. We do not guess."],
] as const;

export function TripView({ id, initial, onYard, onGone }: { id: string; initial: Trip | null; onYard: (yard: YardState) => void; onGone: (text?: string) => void }) {
  const { t } = useText(), { trip, problem, refresh, stop } = useTrip(id, initial, onGone);
  return (
    <>
      {problem && <div className="alarm solid" role="alert"><p className="problem">{t(problem)}</p></div>}
      {trip ? <Watching trip={trip} stale={!!problem} refresh={refresh} stop={stop} onYard={onYard} /> : <section className="split" ref={open}><p role="status">{t("Finding your trip…")}</p></section>}
    </>
  );
}

function Watching({ trip, stale, refresh, stop, onYard }: { trip: Trip; stale: boolean; refresh: (method: string, body: unknown) => void; stop: () => void; onYard: (yard: YardState) => void }) {
  const { t } = useText(), title = useRef<HTMLHeadingElement>(null);
  const typed = /^\d+$/.test(trip.change), [own, setOwn] = useState(typed);
  const live = trip.mode === "live", minutes = middle(trip.changeMinutes), over = trip.state === "Departed", end = trip.route[trip.route.length - 1];
  const times = trip.arrivals && trip.arrivals.length > 1 ? trip.arrivals : null, key = JSON.stringify(times);
  const columns = useMemo(() => times && binned(times.map(at => ({ at })), trip.departure - minutes), [key, trip.departure, minutes]);

  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    onYard({ bins: columns?.bins ?? [], due: end.due, second: trip.second, hub: trip.last?.name ?? trip.hub, risk: trip.chance === null ? 1 : 1 - trip.chance, signal: SIGNALS[trip.state] ?? "none", gone: over });
  }, [columns, trip.chance, trip.state, trip.second, trip.hub, trip.last?.name, end.due, over, onYard]);

  const pick = (value: string) => {
    setOwn(value === "own");
    refresh("PATCH", { change: value === "own" ? (typed ? trip.change : "25") : value });
  };
  const next = trip.backups[0], last = trip.last;
  return (
    <>
      <section className={`split${stale ? " stale" : ""}`} ref={open}>
        <div className="side">
          <h1 ref={title} tabIndex={-1}>{t(`${trip.first}, then ${trip.second}`)}</h1>
          <p><strong>{t(live ? "Live reports" : "Replay of a real night")}</strong>, {t(day(trip.night))}. {t(live ? "From RailCore. Confirm with the station." : "Not a live train.")}</p>
          <Board state={trip.state}>
            <div className="top">
              <p className="state" role="status"><span aria-hidden="true">{ICONS[trip.state]}</span> {t(trip.state)}</p>
              <strong className="clock">{clock(trip.now)}</strong>
            </div>
            {trip.chance !== null && trip.chanceText && <><Chance text={capital(trip.chanceText)} /><p className="chance-label">{t(`chance you make ${trip.second} at ${clock(trip.departure)}`)}</p></>}
            <p className="reason">{t(trip.reason)}</p>
            <dl>
              <div><dt>{t("Last report")}</dt><dd>{t(last ? `${last.name}, ${last.late > 0 ? `${last.late} min late` : "on time"}, ${trip.now - last.arrived} min ago` : "None yet")}</dd></div>
              <div><dt>{t("Decide by")}</dt><dd>{t(trip.decideBy === null ? "No time to give" : trip.decideBy <= trip.now ? "Now" : clock(trip.decideBy))}</dd></div>
              <div><dt>{t("Next train if you miss it")}</dt><dd>{t(next ? `${next.train}, ${clock(next.depart)}${next.depart >= DAY ? " next day" : ""}. Seats not checked.` : "Not in our data. Check NTES.")}</dd></div>
            </dl>
            <p className="label">{t(!live ? "One minute passes each second." : trip.checkedAt == null ? "Not checked yet." : `Last checked ${clock(trip.checkedAt)}.`)}</p>
          </Board>
          <div className="controls solid">
            <div className="buttons">
              {!live && <button type="button" disabled={over} onClick={() => refresh("PATCH", { skip: 30 })}>{t("Skip 30 min")}</button>}
              <button type="button" className="quiet" onClick={stop}>{t("Stop watching")}</button>
            </div>
            <label>{t("Your change time at")} {trip.hub}
              <select value={own ? "own" : trip.change} onChange={e => pick(e.target.value)}>
                <option value="quick">{t("Quick, 10 to 20 min")}</option>
                <option value="luggage">{t("With luggage, 15 to 30 min")}</option>
                <option value="elders">{t("With elders or children, 20 to 40 min")}</option>
                <option value="own">{t("My own time")}</option>
              </select></label>
            {own && <Minutes value={typed ? trip.change : "25"} onValue={change => refresh("PATCH", { change })} />}
            <small>{t(trip.platforms.every(Boolean) ? `Usually platform ${trip.platforms[0]} to platform ${trip.platforms[1]}. Check the station boards.` : "Check the station boards for platforms.")}</small>
          </div>
        </div>
        <div className="view"><Key title="One coach is one past winter night, parked at the time it came in." /></div>
      </section>
      <div className="sheet below solid">
        <section className="panel">
          <h2>{t(`Where ${trip.first} is`)}</h2>
          <ol className="route">{trip.route.map(s => (
            <li key={s.stop} className={s.arrived === null ? "" : `seen${last?.stop === s.stop ? " here" : ""}`}>
              <span>{s.name}</span>
              <span>{t(s.arrived === null ? `Due ${clock(s.due)}, no report` : `${clock(s.arrived)}, ${s.arrived > s.due ? `${s.arrived - s.due} min late` : "on time"}`)}</span>
            </li>
          ))}</ol>
        </section>
        <div className="slot">{columns && times && trip.spread && <Spread first={trip.first} second={trip.second} departure={trip.departure} minutes={minutes} columns={columns} times={times} spread={[trip.spread[0], trip.spread[2]]} />}</div>
        <section className="panel">
          <h2>{t("Alerts")}</h2>
          <ul className="alerts">{trip.alerts.length ? trip.alerts.map(a => <li key={a.at}>{t(`${clock(a.at)}: ${trip.second} at risk. ${a.emailed ? "Email sent." : "Shown here only, no email."}`)}</li>) : <li>{t("None so far.")}</li>}</ul>
          {apiBase() && <p className="note">{t("AWS checks this trip every minute, also when you close this page.")} <a href="#aws" onClick={e => { e.preventDefault(); document.getElementById("aws")?.scrollIntoView(); }}>{t("See how")}</a></p>}
          <details className="states" open><summary>{t("What each state means")}</summary>
            <dl>{MEANING.map(([state, text]) => <div key={state}><dt>{t(state)}</dt><dd>{t(text)}</dd></div>)}</dl>
          </details>
        </section>
      </div>
    </>
  );
}
