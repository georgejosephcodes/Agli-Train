import { motion } from "motion/react";
import { useState } from "react";
import { useText } from "../lib/i18n";
import { clock, type binned } from "../lib/time";
import { Key } from "./ui";

export function Spread({ first, second, departure, minutes, columns: { bins, size, open }, times, spread }: {
  first: string; second: string; departure: number; minutes: number; columns: ReturnType<typeof binned>; times: number[]; spread: [number, number];
}) {
  const { t } = useText(), [chosen, setChosen] = useState<number | null>(null);
  const top = Math.max(...bins.map(b => b.nights.length)), last = bins.length - 1, bin = bins.find(b => b.from === chosen);
  const marker = Math.min(100, ((departure + 1 - bins[0].from) / (bins.length * size)) * 100);
  const say = (b: (typeof bins)[number]) => t(`${b.name}: ${b.nights.length} of ${times.length} past nights`);
  return (
    <section className="panel">
      <h2>{t(`When ${first} may arrive`)}</h2>
      <p>{t(`Most of ${times.length} past nights point to ${clock(spread[0])} to ${clock(spread[1])}. Arrive by ${clock(departure - minutes)} to have ${minutes} minutes to change.`)}</p>
      <Key yours={false} />
      <div className="chart">
        {bins.map((b, i) => (
          <div key={b.from} className="bin" tabIndex={0} role="img" aria-label={say(b)} onPointerEnter={() => setChosen(b.from)} onFocus={() => setChosen(b.from)}>
            <motion.i className={b.late ? "late" : "made"} initial={{ height: 0 }} whileInView={{ height: `${(b.nights.length / top) * 100}%` }} viewport={{ once: true }} transition={{ delay: i * 0.03 }} />
            {open && i === last ? <span>{t("later")}</span> : i % 3 === 0 && i < last - 1 && <span>{clock(b.from - 1)}</span>}
          </div>
        ))}
        <div className="leaves" style={{ left: `${marker}%` }}>
          <b style={{ transform: `translateX(${100 - marker}%)` }}>{t(`${second} leaves ${clock(departure)}`)}</b>
        </div>
      </div>
      <p className="readout">{bin ? say(bin) : t("Tap or point at a column for its count.")}</p>
      <details><summary>{t("Show as a table")}</summary>
        <table><thead><tr><th>{t("Arrives")}</th><th>{t("Past nights")}</th><th>{t("Result")}</th></tr></thead>
          <tbody>{bins.filter(b => b.nights.length).map(b => <tr key={b.from}><td>{t(b.name)}</td><td>{b.nights.length}</td><td>{t(b.late ? "Too late" : "Enough time")}</td></tr>)}</tbody></table>
      </details>
    </section>
  );
}
