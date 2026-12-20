import { motion, useMotionValueEvent, useScroll, useSpring, type MotionValue } from "motion/react";
import { useEffect, useRef } from "react";
import { open } from "../lib/awake";
import { useText } from "../lib/i18n";
import type { Step } from "../lib/yard";
import { Key } from "./ui";

const EXAMPLES = [
  ["12555", "12002", "Gorakhpur, New Delhi, Bhopal"],
  ["12003", "20156", "Lucknow, New Delhi, Indore"],
  ["12621", "12723", "Change at Jhansi"],
] as const;
const STORY = [
  ["On paper, you have 50 minutes", "12003 from Lucknow is due at New Delhi at 22:35. 20156 to Indore leaves at 23:25. If every night ran to the timetable, every coach would stand on one track."],
  ["Then we park 178 real nights", "Each coach is one recorded winter night, standing at the time the train really came in. Further right means later."],
  ["32 of them were too late", "With 15 minutes to change, every orange coach missed 20156. The share of blue coaches is your chance. We count nights, we do not guess."],
  ["On the night, it watches for you", "Each station report narrows the range. If your chance falls below 25%, you get one email while you can still change plans."],
] as const;

export function Start({ trains, setTrains, busy, problem, check, sample, story, onStep }: {
  trains: [string, string]; setTrains: (t: [string, string]) => void; busy: boolean; problem: string; check: (a: string, b: string) => void;
  sample: readonly [string, string]; story: MotionValue<number>; onStep: (step: Step) => void;
}) {
  const { t } = useText(), how = useRef<HTMLElement>(null);
  useEffect(() => open(how.current), []); // once: registering on every render paused the 3D again and again
  // 0 while the question fills the screen, then 1 to 4 as each part of the story reaches the middle.
  const { scrollYProgress } = useScroll({ target: how, offset: ["start end", "end end"] });
  useMotionValueEvent(scrollYProgress, "change", p => {
    story.set(p * 4);
    onStep(Math.round(p * 4) as Step);
  });
  const line = useScroll({ target: how, offset: ["start center", "end center"] }), drawn = useSpring(line.scrollYProgress, { stiffness: 160, damping: 30 });
  const digits = { inputMode: "numeric" as const, pattern: "\\d{5}", maxLength: 5, autoComplete: "off", required: true, title: t("Five digits") };
  return (
    <>
      <form className="hero" ref={open} onSubmit={e => { e.preventDefault(); check(...trains); }}>
        <div className="pitch">
          <h1>{t("Will you catch your next train?")}</h1>
          <p className="lead"><strong>{t("For anyone changing trains in India this winter.")}</strong> {t("Enter two trains and see how often past winter nights would have let you make the change.")}</p>
          <Key title="Above: 178 real winter nights of 12003 into New Delhi, December 2023 to February 2025. One coach is one night, parked at the time it came in. Point at a coach to see its date." />
        </div>
        <div className="ticket solid">
          <div className="pair">
            <label>{t("First train")}<input {...digits} placeholder="12003" value={trains[0]} onChange={e => setTrains([e.target.value, trains[1]])} /></label>
            <span className="link" aria-hidden="true" />
            <label>{t("Then")}<input {...digits} placeholder="20156" value={trains[1]} onChange={e => setTrains([trains[0], e.target.value])} /></label>
          </div>
          <button disabled={busy} className={busy ? "busy" : ""}>{t(busy ? "Reading past winter nights…" : "Check this connection")}</button>
          {problem && <p className="problem" role="alert">{t(problem)}</p>}
          <p>{t("Try one:")}</p>
          <ul>{EXAMPLES.map(([a, b, where]) => (
            <li key={a}><button type="button" className="row" disabled={busy} onClick={() => check(a, b)}><b>{t(`${a}, then ${b}`)}</b> <small>{t(where)}</small></button></li>
          ))}</ul>
        </div>
      </form>
      <section id="how" ref={how} tabIndex={-1} aria-label={t("How it works")}>
        <div className="rail" aria-hidden="true"><motion.i style={{ scaleY: drawn }} /></div>
        {STORY.map(([title, text], i) => (
          <article key={title}>
            {/* The article is watched, not the moving text: text that shifts must not decide whether it is in view. */}
            <motion.div initial="away" whileInView="here" viewport={{ amount: 0.5, once: true }}>
              <motion.div className="words solid" variants={{ away: { opacity: 0, y: 32 }, here: { opacity: 1, y: 0 } }}>
                <h2>{t(title)}</h2>
                <p>{t(text)}</p>
                {i === 3 && <button type="button" disabled={busy} onClick={() => check(...sample)}>{t("Open this connection")}</button>}
              </motion.div>
            </motion.div>
          </article>
        ))}
      </section>
    </>
  );
}
