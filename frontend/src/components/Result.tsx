import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { call, type Change, type Odds, type Trip } from "../lib/api";
import { open } from "../lib/awake";
import { useText } from "../lib/i18n";
import { binned, capital, clock, day, middle, today, wait } from "../lib/time";
import type { Signal, YardState } from "../lib/yard";
import { NightWall } from "./NightWall";
import { Spread } from "./Spread";
import { Board, Chance, Key, Minutes } from "./ui";

const SPEEDS = [["quick", "Quick", "10 to 20 min"], ["luggage", "Luggage", "15 to 30 min"], ["elders", "Elders, children", "20 to 40 min"], ["own", "My own time", "5 to 120 min"]] as const;
const ENDING = { missed: "missed", smooth: "caught", gap: "reports went silent" };

export function Result({ odds: p, busy, onHub, onYard, onProblem, onTrip }: {
  odds: Odds; busy: boolean; onHub: (hub: string) => void; onYard: (yard: YardState) => void; onProblem: (text: string) => void; onTrip: (trip: Trip) => void;
}) {
  const { t } = useText(), title = useRef<HTMLHeadingElement>(null);
  const [speed, setSpeed] = useState<string>("luggage"), [own, setOwn] = useState("25"), [code, setCode] = useState("");
  const [starting, setStarting] = useState(""), [copied, setCopied] = useState(false);
  const change: Change = speed === "own" ? own : speed, chance = p.chances[change], minutes = middle(p.changes[change]);
  const state = chance.value < 0.25 ? "At risk" : chance.value < 0.8 ? "Tight" : "On track";
  const nights = useMemo(() => p.past.map(([date, at]) => ({ date, at })), [p]);
  const columns = useMemo(() => binned(nights, p.second.depart - minutes), [nights, p, minutes]);

  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    const signal: Signal = state === "At risk" ? "stop" : state === "Tight" ? "care" : "go";
    onYard({ bins: columns.bins, due: p.first.arrive, second: p.second.train, hub: p.hubName, risk: 1 - chance.value, signal });
  }, [columns, p, chance.value, state, onYard]);

  const begin = async (night: string) => {
    setStarting(night);
    try {
      onTrip(await call<Trip>("POST", "/trips", { pair: p.pair, night, alertCode: code.trim(), change }));
    } catch (error) {
      onProblem((error as Error).message);
      setStarting("");
    }
  };
  const share = async () => {
    const text = `${p.first.train}, then ${p.second.train} at ${p.hubName}: ${chance.text} chance of making the change on a winter night.`;
    const url = `${location.origin}${location.pathname}#${p.pair}`;
    try {
      if (navigator.share) return await navigator.share({ title: "Agli Train", text, url });
      await navigator.clipboard.writeText(`${text} ${url}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (error) {
      if ((error as Error).name !== "AbortError") prompt(t("Copy this link:"), url); // closing the share sheet is not a failure
    }
  };
  const early = columns.bins.reduce((sum, b) => sum + (b.late ? 0 : b.nights.length), 0);
  const safe = Math.ceil(p.safe[change] / 5) * 5;
  const replays = (["missed", "smooth", "gap"] as const).flatMap(kind => p.replays.filter(r => r.night === kind));

  return (
    <>
      <section className="split" ref={open}>
        <div className="side">
          <h1 ref={title} tabIndex={-1}>{t(`${p.first.train}, then ${p.second.train}`)}</h1>
          <div className="legs" aria-hidden="true"><b>{clock(p.first.arrive)}</b><span>{t(wait(p.wait))}</span><b>{clock(p.second.depart)}</b></div>
          <p>{t(`${p.first.train}${p.first.from ? ` from ${p.first.from}` : ""} is due at ${p.hubName} at ${clock(p.first.arrive)}. ${p.second.train} to ${p.second.to} leaves at ${clock(p.second.depart)}, ${wait(p.wait)} later.`)}</p>
          <Board state={state}>
            <div className="top"><p className="label">{t("Chance you make the change on a winter night")}</p>
              <button type="button" className="quiet" onClick={share}>{t(copied ? "Link copied" : "Share")}</button></div>
            <Chance text={capital(chance.text)} />
            <div className="share" aria-hidden="true"><i className="made" style={{ flexGrow: early }} /><i className="late" style={{ flexGrow: p.nights - early }} /></div>
            <p className="split-count"><span>{t(`${early} in time`)}</span><span>{t(`${p.nights - early} too late`)}</span></p>
            <p className="label">{t(`From ${p.nights} past nights, December to February.`)}</p>
            {!p.estimate && ( // an estimated spread is too narrow to advise on
              <div className="safe"><h2>{t("Safer choice")}</h2>
                <p>{t(p.safe[change] <= p.second.depart ? "This wait is long enough for a 90% chance."
                  : `For a 90% chance, pick a train that leaves ${p.hubName} at ${clock(safe)} or later. That is ${wait(safe - p.first.arrive)} after ${p.first.train} is due.`)}</p></div>
            )}
          </Board>
          <div className="controls solid">
            {p.hubs.length > 1 && (
              <label>{t("Change at")}<select value={p.hub} disabled={busy || !!starting} onChange={e => onHub(e.target.value)}>
                {p.hubs.map(h => <option key={h.code} value={h.code}>{h.name}</option>)}</select></label>
            )}
            <fieldset>
              <legend>{t("How fast can you change trains?")}</legend>
              <div className="segments">
                {SPEEDS.map(([value, label, range]) => (
                  <label key={value} className={speed === value ? "on" : ""}>
                    <input type="radio" name="change" value={value} checked={speed === value} onChange={() => setSpeed(value)} />
                    {speed === value && <motion.i layoutId="speed" className="slab" transition={{ type: "spring", stiffness: 480, damping: 38 }} />}
                    <span>{t(label)} <small>{t(range)}</small></span>
                  </label>
                ))}
              </div>
              <AnimatePresence initial={false}>
                {speed === "own" && <motion.div className="fold" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}><Minutes value={own} onValue={setOwn} /></motion.div>}
              </AnimatePresence>
            </fieldset>
            <div className="actions">
              {p.live && <button type="button" disabled={busy || !!starting} className={starting === "live" ? "busy" : ""} onClick={() => begin("live")}>
                {t(p.live === today() ? "Watch tonight's trains live" : `Watch live, the train that left on ${day(p.live)}`)}</button>}
              {replays.length > 0 && <>
                <p className="label">{t(p.live ? "Or replay a real night" : "Replay a real night")}</p>
                <div className="replays">{replays.map(r => (
                  <button key={r.night} type="button" className="quiet" disabled={busy || !!starting} onClick={() => begin(r.night)}>{t(`${day(r.date)}, ${ENDING[r.night]}`)}</button>
                ))}</div></>}
            </div>
            {(p.live || replays.length > 0) && (
              <details><summary>{t("Get the alert by email")}</summary>
                <label>{t("Alert code")}<input value={code} onChange={e => setCode(e.target.value)} autoComplete="off" maxLength={100} aria-describedby="code-help" /></label>
                <small id="code-help">{t("Without a code, alerts show on this page only.")}</small></details>
            )}
            <p className="note">{t(p.estimate
              ? `This is an estimate. Arrivals of ${p.first.train} at ${p.hubName} are not recorded, so we carry its delay at ${p.estimate.stop} forward ${wait(p.estimate.gap)}. The real spread is wider, and we cannot replay or watch this one.`
              : `Timetable as of ${day(p.asOf)}. Check that both trains run on your date.`)}</p>
          </div>
        </div>
        <div className="view"><Key title="One coach is one past winter night, parked at the time it came in." /><p className="hint">{t("Point at a coach to see its night. The fog thickens as your chance falls.")}</p></div>
      </section>
      <div className="sheet solid">
        <NightWall odds={p} cutoff={p.second.depart - minutes} />
        <Spread first={p.first.train} second={p.second.train} departure={p.second.depart} minutes={minutes} columns={columns} times={p.arrivals}
          spread={[p.arrivals[Math.floor(p.arrivals.length / 10)], p.arrivals[p.arrivals.length - 1 - Math.floor(p.arrivals.length / 10)]]} />
      </div>
    </>
  );
}
