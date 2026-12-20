import { AnimatePresence, motion, useMotionValue } from "motion/react";
import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { Result } from "./components/Result";
import { Start } from "./components/Start";
import { TrackRecord } from "./components/TrackRecord";
import { TripView } from "./components/TripView";
import { call, type Odds, type Trip } from "./lib/api";
import { useAwake } from "./lib/awake";
import { useText } from "./lib/i18n";
import { binned, middle } from "./lib/time";
import type { Step, YardState } from "./lib/yard";

const Yard = lazy(() => import("./yard/Yard"));

type View = { name: "start" } | { name: "odds"; odds: Odds } | { name: "trip"; id: string; trip: Trip | null };
const SAMPLE = ["12003", "20156"] as const; // the connection we tested the rule on

/** No WebGL, data saver, or a 3D crash: the page goes on with a flat drawing of the same columns. */
class Fallback extends Component<{ flat: ReactNode; children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  render() {
    return this.state.broken ? this.props.flat : this.props.children;
  }
}
const can3d = (() => {
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return false;
  const gl = document.createElement("canvas").getContext("webgl2");
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return !!gl;
})();

function Flat({ state }: { state: YardState | null }) {
  const bins = state?.bins ?? [], top = Math.max(1, ...bins.map(b => b.nights.length));
  return <div className="flat" aria-hidden="true">{bins.map(b => <i key={b.from} className={b.late ? "late" : "made"} style={{ height: `${(b.nights.length / top) * 100}%` }} />)}</div>;
}

export function App() {
  const { t } = useText();
  const [view, setView] = useState<View>({ name: "start" });
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  const [trains, setTrains] = useState<[string, string]>(["", ""]);
  const [sample, setSample] = useState<Odds | null>(null), [live, setLive] = useState<YardState | null>(null);
  const [step, setStep] = useState<Step>(0), awake = useAwake();
  const story = useMotionValue(0), asked = useRef(0);

  const go = useCallback((next: View, hash = "") => {
    history.replaceState(null, "", hash ? `#${hash}` : location.pathname + location.search);
    setView(next);
    scrollTo({ top: 0, behavior: "instant" });
  }, []);
  const leave = useCallback((text = "") => {
    asked.current++;
    setBusy(false);
    setLive(null);
    setProblem(text);
    go({ name: "start" });
  }, [go]);

  const check = useCallback(async (first: string, second: string, hub?: string) => {
    const mine = ++asked.current;
    setTrains([first, second]);
    setBusy(true);
    setProblem("");
    try {
      const odds = await call<Odds>("GET", `/pairs/${first}/${second}${hub ? `/${hub}` : ""}`);
      if (mine !== asked.current) return;
      const next: View = { name: "odds", odds };
      if (hub) {
        history.replaceState(null, "", `#${odds.pair}`);
        setView(next); // stay where the passenger is reading
      } else go(next, odds.pair);
    } catch (error) {
      if (mine === asked.current) setProblem((error as Error).message);
    } finally {
      if (mine === asked.current) setBusy(false);
    }
  }, [go]);

  useEffect(() => {
    const open = location.hash.slice(1), pair = open.match(/^(\d{5})-(\d{5})-([A-Z]{1,5})$/);
    if (pair) check(pair[1], pair[2], pair[3]);
    else if (/^[\w-]{16}$/.test(open)) setView({ name: "trip", id: open, trip: null });
    call<Odds>("GET", `/pairs/${SAMPLE.join("/")}`).then(setSample, () => {}); // the page reads fine without it
  }, [check]);

  // The front page shows the tested connection, from the same API as any other pair.
  const front = useMemo<YardState | null>(() => sample && {
    bins: binned(sample.past.map(([date, at]) => ({ date, at })), sample.second.depart - middle(sample.changes.quick)).bins,
    due: sample.first.arrive, second: sample.second.train, hub: sample.hubName, risk: 0.25, signal: "go",
  }, [sample]);
  const state = view.name === "start" ? front : live ?? front;
  const yard = state && busy ? { ...state, risk: 1 } : state; // fog closes in while we look

  const flat = <Flat state={yard} />;
  const request = asked.current;
  return (
    <>
      <div className="stage">
        {can3d ? <Fallback flat={flat}><Suspense><Yard state={yard} step={step} story={story} start={view.name === "start"} awake={awake} /></Suspense></Fallback> : flat}
      </div>
      <a className="jump" href="#main" onClick={e => { e.preventDefault(); document.getElementById("main")!.focus(); }}>{t("Skip to content")}</a>
      <Header start={view.name === "start"} onBack={() => leave()} />
      <main id="main" tabIndex={-1}>
        <AnimatePresence>
          {problem && view.name !== "start" && <motion.div className="alarm solid" role="alert" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
            <p className="problem">{t(problem)}</p></motion.div>}
        </AnimatePresence>
        <motion.div key={view.name} initial={view.name === "start" ? false : { opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0, transitionEnd: { transform: "none" } }}>
          {view.name === "start" && <Start trains={trains} setTrains={setTrains} busy={busy} problem={problem} check={check} sample={SAMPLE} story={story} onStep={setStep} />}
          {view.name === "odds" && <Result key={view.odds.pair} odds={view.odds} busy={busy} onHub={hub => check(view.odds.first.train, view.odds.second.train, hub)} onYard={setLive}
            onProblem={text => {
              if (request !== asked.current) return;
              setProblem(text);
              scrollTo({ top: 0 });
            }} onTrip={trip => {
              if (request !== asked.current) {
                void call("DELETE", `/trips/${trip.tripId}`).catch(() => {});
                return;
              }
              asked.current++;
              setProblem("");
              go({ name: "trip", id: trip.tripId, trip }, trip.tripId);
            }} />}
          {view.name === "trip" && <TripView id={view.id} initial={view.trip} onYard={setLive}
            onGone={text => { if (request === asked.current) leave(text); }} />}
        </motion.div>
        <TrackRecord />
        <Footer />
      </main>
    </>
  );
}
