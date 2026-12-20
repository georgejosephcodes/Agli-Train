import { animate, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useText } from "../lib/i18n";

/** Legend. With `yours` it belongs to the 3D yard and explains each colour in full. */
export function Key({ title, yours = true }: { title?: string; yours?: boolean }) {
  const { t } = useText();
  return (
    <div className={`key${yours ? " full" : ""}`}>
      {title && <p>{t(title)}</p>}
      <span><i className="made" />{yours ? <><b>{t("In time")}</b> {t("You catch your next train")}</> : t("Enough time to change")}</span>
      <span><i className="late" />{yours ? <><b>{t("Too late")}</b> {t("You miss it")}</> : t("Too late")}</span>
      {yours && <span><i className="yours" /><b>{t("Your next train")}</b> {t("The one you want to catch")}</span>}
    </div>
  );
}

/** Counts up to a percentage. Screen readers get the final text at once. */
export function Chance({ text }: { text: string }) {
  const { t } = useText(), calm = useReducedMotion(), value = Number(text.match(/\d+/)?.[0] ?? 0);
  const exact = /^\d+%$/.test(text);
  const from = useRef(1), [shown, setShown] = useState(calm ? value : 1), [done, setDone] = useState(!!calm);
  useEffect(() => {
    if (!exact || calm || document.hidden) {
      from.current = value;
      setShown(value);
      setDone(true);
      return;
    }
    setDone(false);
    const run = animate(from.current, value, { duration: 0.9, ease: [0.2, 0.8, 0.2, 1],
      onUpdate: v => { from.current = v; setShown(Math.round(v)); }, onComplete: () => setDone(true) });
    return () => run.stop();
  }, [value, exact, calm]);
  const final = t(text);
  return <p className={`big${final.length > 4 ? " long" : ""}`} role="img" aria-label={final}>{!exact || done ? final : `${shown}%`}</p>;
}

/** Minutes a passenger types. Only whole numbers from 5 to 120 are passed on. */
export function Minutes({ value, onValue }: { value: string; onValue: (minutes: string) => void }) {
  const { t } = useText(), [typed, setTyped] = useState(value);
  return (
    <label className="own">{t("Minutes you need to change trains")}
      <input type="number" inputMode="numeric" min={5} max={120} step={1} required value={typed}
        onChange={e => { setTyped(e.target.value); if (e.target.checkValidity()) onValue(String(+e.target.value)); }}
        onBlur={e => e.target.reportValidity()} />
    </label>
  );
}

export function Board({ state, children }: { state?: string; children: ReactNode }) {
  return <div className="board solid" data-state={state}>{children}</div>;
}
