import { motion } from "motion/react";
import { useMemo, useState } from "react";
import type { Odds } from "../lib/api";
import { useText } from "../lib/i18n";
import { clock, DAY, day } from "../lib/time";
import { summary, winters, type Day } from "../lib/winters";

const share = (part: number, all: number) => `${Math.round((part / all) * 100)}%`;

/** What the past winters say, first in a few numbers, then night by night on a calendar of train coaches. */
export function NightWall({ odds: p, cutoff }: { odds: Odds; cutoff: number }) {
  const { t } = useText(), [chosen, setChosen] = useState<Day | null>(null);
  const all = useMemo(() => winters(p), [p]), s = useMemo(() => summary(p.past, cutoff), [p, cutoff]);
  const byDate = useMemo(() => new Map(all.flatMap(w => w.nights).map(d => [d.date, d])), [all]);
  const pick = (event: React.SyntheticEvent) => {
    const found = byDate.get((event.target as HTMLElement).dataset.date ?? "");
    if (found) setChosen(found);
  };
  const late = (d: Day) => d.at! > cutoff, when = (at: number) => `${clock(at)}${at >= DAY ? " next day" : ""}`;
  return (
    <>
      <section className="panel">
        <h2>{t("Summary")}</h2>
        <p>{t(`${s.late} of ${p.past.length} winter nights were too late for ${p.second.train}.${p.estimate ? " Delays here are estimated." : ""} Recorded at ${p.hubName} from ${day(s.from)} to ${day(s.to)}.`)}</p>
        <dl className="facts">
          <div><dt>{t("Nights too late")}</dt><dd>{share(s.late, p.past.length)}</dd><dd>{t(`${s.late} of ${p.past.length} nights`)}</dd></div>
          <div><dt>{t("Worst month")}</dt><dd>{t(s.worst.name)}</dd><dd>{t(`${s.worst.late} of ${s.worst.all} nights too late`)}</dd></div>
          <div><dt>{t("Usual arrival")}</dt><dd>{clock(s.usual)}</dd><dd>{t(`Due ${clock(p.first.arrive)}`)}</dd></div>
          <div><dt>{t("Latest arrival")}</dt><dd>{clock(s.latest[1])}</dd><dd>{t(`Train of ${day(s.latest[0])}${s.latest[1] >= DAY ? ", next day" : ""}`)}</dd></div>
        </dl>
      </section>
      <section className="panel">
        <h2>{t("Every window is a real night")}</h2>
        <p>{t("The number in each window is the day of the month.")}{p.earlier && <> {t(`${p.hubName} did not record every winter. Outlined nights are estimated: the arrival at ${p.earlier.stop}, the stop before, plus the usual ${p.earlier.run} min. Checked on ${p.earlier.checked} nights with both records and a 15 min change, this was right ${p.earlier.right} times. Estimated nights are not counted in your chance.`)}</>}</p>
        <div className="key">
          <span><i className="made" />{t("Enough time to change")}</span><span><i className="late" />{t("Too late")}</span>
          {p.earlier && <span><i className="guess" />{t("Estimated")}</span>}<span><i className="none" />{t("No record")}</span>
        </div>
        <div className="wall" onPointerOver={pick} onClick={pick}>
          {all.map(w => {
            const missed = w.nights.filter(late).length;
            return (
              <div key={w.year}>
                <h3>{t(`Winter ${w.year}–${String(w.year + 1).slice(2)}`)} <small>{t(`${missed} of ${w.nights.length} nights too late`)}, {share(missed, w.nights.length)}{w.nights.every(d => d.guessed) && `, ${t("estimated")}`}</small></h3>
                <div className="months">{w.months.map(m => {
                  const seen = m.days.filter(d => d.at !== null);
                  return (
                    <div key={m.name}><p>{t(m.name)}</p>
                      <motion.div className="coach" role="img" aria-label={t(`${m.name}: ${seen.filter(late).length} of ${seen.length} nights too late`)}
                        initial={{ opacity: 0.25 }} whileInView={{ opacity: 1 }} viewport={{ once: true, amount: 0.2 }}>
                        {m.days.map(d => (
                          <i key={d.date} data-date={d.date} className={d.at === null ? "none" : `${late(d) ? "late" : "made"}${d.guessed ? " guess" : ""}${d.date === chosen?.date ? " on" : ""}`}>{+d.date.slice(8)}</i>
                        ))}
                      </motion.div></div>
                  );
                })}</div>
              </div>
            );
          })}
        </div>
        <p className="readout stuck" aria-hidden="true">{t(chosen ? `${day(chosen.date)}: arrived ${when(chosen.at!)}. ${late(chosen) ? "Too late." : "Enough time."}${chosen.guessed ? " Estimated." : ""}` : "Point at a window or tap it to see that night.")}</p>
      </section>
    </>
  );
}
