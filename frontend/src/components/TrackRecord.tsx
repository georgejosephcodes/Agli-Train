import backtest from "../lib/backtest.json"; // written by analysis/backtest.py, never by hand
import { useText } from "../lib/i18n";
import { clock, DAY, day, wait } from "../lib/time";

const { departure, change, nights, simple, learned, warning } = backtest;
const missed = nights.filter(n => n.arrived + change > departure), fine = nights.filter(n => n.arrived + change <= departure);
const caught = missed.filter(n => n.alert !== null), wrong = fine.filter(n => n.alert !== null);

const STEPS = [
  ["Read the records", "We download the public run history of both trains: when each one really reached each station, night by night."],
  ["Count the nights", "We count how many past winter nights left enough time to change. For 12003 and a 15 minute change, 146 of 178 nights did. That is 82%."],
  ["Follow your night", "When a station reports your train, we look at how long past nights took from that station. The range gets smaller and your chance is counted again."],
  ["Warn you once", "If your chance falls below 25%, we send one alert, while you can still change plans."],
] as const;
const RULES = [
  ["Agli Train", caught.length, wrong.length],
  ["Warn when less than 10 min would be left", simple[0].caught, simple[0].false],
  ["The same rule, adjusted to this route", simple[1].caught, simple[1].false],
] as const;

export function TrackRecord() {
  const { t } = useText();
  return (
    <section id="proof" className="sheet solid" tabIndex={-1}>
      <h2 className="huge">{t("How we get your chance")}</h2>
      <p>{t("No AI model and no guessing. We count what really happened.")}</p>
      <ol className="steps">{STEPS.map(([title, text]) => <li key={title}><h3>{t(title)}</h3><p>{t(text)}</p></li>)}</ol>

      <h2>{t("Does this work?")}</h2>
      <p>{t(`We tested it on a winter it had not seen. We played back ${nights.length} real nights of winter 2024–25 for 12003 then 20156, one station report at a time, using only the ${learned} nights of the winter before.`)}</p>
      <dl className="facts">
        <div><dt>{t("Missed connections we warned about")}</dt><dd>{t(`${caught.length} of ${missed.length}`)}</dd><dd>{t(`Half of the warnings came at least ${wait(warning)} before 20156 left`)}</dd></div>
        <div><dt>{t("False alarms")}</dt><dd>{t(`${wrong.length} of ${fine.length}`)}</dd><dd>{t("Nights we warned, but the change was possible")}</dd></div>
      </dl>

      <h3>{t(`The ${missed.length} nights 12003 came in too late`)}</h3>
      <div className="scroll"><table className="proof-nights">
        <thead><tr><th>{t("Night")}</th><th>{t("12003 came in")}</th><th>{t("We warned at")}</th><th>{t("Time left before 20156")}</th></tr></thead>
        <tbody>{missed.map(n => (
          <tr key={n.date}><th scope="row">{t(day(n.date))}</th><td>{t(`${clock(n.arrived)}${n.arrived >= DAY ? " next day" : ""}`)}</td>
            <td>{n.alert === null ? <b className="no">{t("No warning")}</b> : clock(n.alert)}</td><td>{n.alert === null ? "–" : t(wait(departure - n.alert))}</td></tr>
        ))}</tbody>
      </table></div>
      <p>{t(`The false alarm was on ${day(wrong[0].date)}: we warned at ${clock(wrong[0].alert!)}, but 12003 came in at ${clock(wrong[0].arrived)}, in time.`)}</p>

      <h3>{t("Compared with simpler rules, on the same nights")}</h3>
      <div className="scroll"><table>
        <thead><tr><th>{t("Rule")}</th><th>{t("Misses caught")}</th><th>{t("False alarms")}</th></tr></thead>
        <tbody>{RULES.map(([name, hit, bad]) => <tr key={name}><th scope="row">{t(name)}</th><td>{t(`${hit} of ${missed.length}`)}</td><td>{t(`${bad} of ${fine.length}`)}</td></tr>)}</tbody>
      </table></div>

      <h3>{t("What to keep in mind")}</h3>
      <ul className="limits">
        <li>{t("Nine misses is a small test. A carefully tuned simple rule does about as well at alerting. Ours also shows the chance and how wide the arrival range is.")}</li>
        <li>{t("We reran the test winter after removing silence-only alerts. False alarms fell from two to one.")}</li>
        <li>{t("This assumes a 15 minute change and 20156 leaving on time. Other pairs use the same rule without their own test.")}</li>
        <li>{t("Limits: third-party history, winter delays from any cause, our own estimates of change time, and the second train is assumed to leave on time. Check that both trains run on your date.")}</li>
      </ul>
      <p className="sources">{t("Check it yourself:")} <a href="https://huggingface.co/datasets/yadavsaurabh/indian-railways-runs">{t("the run history we use")}</a>, <a href="https://github.com/georgejosephcodes/Agli-Train/blob/main/analysis/backtest.py">{t("the code of this test")}</a>.</p>
    </section>
  );
}
