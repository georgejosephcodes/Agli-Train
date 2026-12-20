import { useText } from "../lib/i18n";

const RULES = [["Agli Train", 8, 1], ["Alert when under 10 min spare", 9, 20], ["Same, tuned to this route", 8, 3]] as const;
const MISSES = 9, OTHERS = 79;

/** One dot per night of the test winter. The text beside it says the same. */
function Dots({ hit, all }: { hit: number; all: number }) {
  return <span className="dots" aria-hidden="true">{Array.from({ length: all }, (_, i) => <i key={i} className={i < hit ? "on" : ""} />)}</span>;
}

export function TrackRecord() {
  const { t } = useText();
  return (
    <section id="proof" className="sheet solid" tabIndex={-1}>
      <h2 className="huge">{t("Does this work?")}</h2>
      <p>{t("We count what happened on real past winter nights. Nothing here is a trained model. We tested the alert rule on one connection, 12003 then 20156: set on winter 2023–24, then tried on winter 2024–25, 88 nights with 9 missed connections. This assumes a 15 minute change and 20156 leaving on time. Other pairs use the same rule without their own test.")}</p>
      <table className="rules">
        <thead><tr><th>{t("Rule")}</th><th>{t("Misses caught")}</th><th>{t("False alarms")}</th></tr></thead>
        <tbody>{RULES.map(([name, caught, wrong]) => (
          <tr key={name}><th scope="row">{t(name)}</th>
            <td className="caught"><small className="phone" aria-hidden="true">{t("Misses caught")}</small>{t(`${caught} of ${MISSES}`)}<Dots hit={caught} all={MISSES} /></td>
            <td className="false"><small className="phone" aria-hidden="true">{t("False alarms")}</small>{t(`${wrong} of ${OTHERS}`)}<Dots hit={wrong} all={OTHERS} /></td></tr>
        ))}</tbody>
      </table>
      <p>{t("We reran the test winter after removing silence-only alerts. False alarms fell from two to one.")}</p>
      <p>{t("Nine misses is a small test. A carefully tuned simple rule does about as well at alerting. Ours also shows the chance and how wide the arrival range is.")}</p>
      <p>{t("Limits: third-party history, winter delays from any cause, our own estimates of change time, and the second train is assumed to leave on time. Check that both trains run on your date.")}</p>
    </section>
  );
}
