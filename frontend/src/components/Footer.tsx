import { useEffect, useState } from "react";
import { apiBase, call } from "../lib/api";
import { useText } from "../lib/i18n";

const REPO = "https://github.com/georgejosephcodes/Agli-Train/blob/main/";
const WIDE = 215, OUTSIDE = 180, TALL = 84;
// [left, top, name, job, outside AWS]
const NODES = {
  you: [0, 170, "You", "Phone or laptop", true],
  amplify: [230, 40, "Amplify", "Hosts this page", false],
  gateway: [230, 170, "API Gateway", "Takes each request", false],
  api: [490, 170, "Lambda: API", "Works out your odds", false],
  db: [750, 170, "DynamoDB", "Trips, alerts, history", false],
  history: [1010, 40, "Run history", "Public records", true],
  clock: [230, 330, "EventBridge", "Rings every minute", false],
  watcher: [490, 330, "Lambda: watcher", "Checks every trip", false],
  sns: [750, 330, "SNS", "Sends the email", false],
  email: [1010, 330, "Email", "One per warning", true],
  railcore: [0, 455, "RailCore", "Live train reports", true],
} as const;
// [line, where its number goes]. Each flow lists the lines it uses, step by step.
const LINES = {
  page: ["M230 82H90V170", 90, 126],
  ask: ["M180 212H230", 193, 212],
  run: ["M445 212H490", 467, 212],
  read: ["M1010 82H597V170", 597, 126],
  save: ["M705 212H750", 727, 212],
  wake: ["M445 372H490", 467, 372],
  live: ["M180 497H597V414", 597, 456],
  claim: ["M597 330V292H857V254", 727, 292],
  send: ["M705 372H750", 727, 372],
  mail: ["M965 372H1010", 987, 372],
} as const;
type Line = keyof typeof LINES;
const FLOWS: { title: string; steps: { lines: Line[]; name: string; text: string }[] }[] = [
  { title: "You check a connection", steps: [
    { lines: ["page"], name: "Amplify", text: "Sends this page to your phone or laptop." },
    { lines: ["ask", "run"], name: "API Gateway + Lambda", text: "API Gateway takes your two train numbers and limits how fast requests come in. Lambda runs our code only when somebody asks." },
    { lines: ["read"], name: "Lambda + run history", text: "For a new pair of trains, Lambda reads the public records of both and counts the past winter nights." },
    { lines: ["save"], name: "DynamoDB", text: "Keeps the result for two days. The next person who asks does not wait for the download." },
  ] },
  { title: "Your connection is at risk", steps: [
    { lines: ["wake"], name: "EventBridge Scheduler", text: "Wakes the watcher every minute. This goes on when you close this page." },
    { lines: ["live"], name: "Lambda", text: "Reads the trips being watched and counts each chance again. Live trips use RailCore reports. A replay uses the reports of that real night." },
    { lines: ["claim"], name: "DynamoDB", text: "Saves the alert before it is sent. A second copy of the same alert is refused, so a repeated run does not email you twice." },
    { lines: ["send", "mail"], name: "SNS", text: "Sends the email. In this demo it goes to one confirmed address, for trips started with the alert code." },
  ] },
];

function Diagram({ flow }: { flow: number }) {
  const { t } = useText(), steps = FLOWS[flow].steps;
  const step = (line: Line) => steps.findIndex(s => s.lines.includes(line)) + 1;
  const lines = Object.entries(LINES) as [Line, (typeof LINES)[Line]][];
  return (
    <div className="scroll" tabIndex={0} role="group" aria-label={t("How the parts connect")}>
      <svg className="cloud" viewBox="-2 0 1194 542" role="img" aria-label={t("Map of the AWS services. The steps below say the same in words.")}>
        <rect className="region" x="208" y="4" width="779" height="430" rx="18" />
        <text className="where" x="965" y="28" textAnchor="end">{t("AWS, Mumbai region")}</text>
        {lines.map(([id, [path]]) => <path key={id} d={path} className={step(id) ? "on" : ""} />)}
        {Object.entries(NODES).map(([id, [x, y, name, job, outside]]) => (
          <g key={id} className={outside ? "outside" : ""} transform={`translate(${x} ${y})`}>
            <rect width={outside ? OUTSIDE : WIDE} height={TALL} rx="12" />
            <text x="18" y="37">{t(name)}</text><text className="job" x="18" y="62">{t(job)}</text>
          </g>
        ))}
        {lines.map(([id, [, x, y]]) => steps.some(s => s.lines[0] === id) && <g key={id} className="number" transform={`translate(${x} ${y})`}><circle r="13" /><text y="5.500" textAnchor="middle">{step(id)}</text></g>)}
      </svg>
    </div>
  );
}

export function Footer() {
  const { t } = useText(), [seen, setSeen] = useState("Watcher status unavailable."), cloud = !!apiBase(), [flow, setFlow] = useState(1);
  useEffect(() => {
    if (!cloud) return;
    let active = true, timer: number;
    const look = async () => {
      if (!document.hidden) {
        const { lastWatcherRun } = await call<{ lastWatcherRun?: number }>("GET", "/health").catch(() => ({ lastWatcherRun: undefined }));
        if (!active) return;
        const ago = Math.round(Date.now() / 1000 - (lastWatcherRun ?? 0));
        setSeen(!lastWatcherRun || ago < 0 ? "Watcher status unavailable."
          : ago < 120 ? `Last check ${ago} s ago` : `Last check ${Math.round(ago / 60)} min ago`);
      }
      timer = window.setTimeout(look, 15_000);
    };
    look();
    return () => { active = false; clearTimeout(timer); };
  }, [cloud]);
  return (
    <footer id="aws" className="solid" tabIndex={-1}>
      <h2 className="huge">{t(cloud ? "Runs on AWS" : "Built for AWS")}</h2>
      <p className="intro">{t("A warning is only useful if it comes while you are on the train, with this page closed. So AWS keeps watch, and no server has to run all night.")}</p>
      <p className="seen">{cloud ? <><b>{t("Watcher on AWS:")}</b> {t(seen)}</> : t("This copy runs on a laptop, without AWS. The map shows the version we deploy.")}</p>
      <div className="flows" role="group" aria-label={t("Choose what to follow")}>
        {FLOWS.map(({ title }, i) => <button key={title} type="button" className="quiet" aria-pressed={flow === i} onClick={() => setFlow(i)}>{t(title)}</button>)}
      </div>
      <Diagram flow={flow} />
      <div className="key cloud-key"><span><i className="box" />{t("AWS service")}</span><span><i className="box out" />{t("Outside AWS")}</span><span><i className="path" />{t("The steps you picked")}</span></div>
      <ol className="steps">{FLOWS[flow].steps.map(({ name, text }) => <li key={name}><h3>{t(name)}</h3><p>{t(text)}</p></li>)}</ol>
      <p className="sources">{t("AWS SAM, an open-source tool, creates all of this from one file.")} <a href={`${REPO}template.yaml`}>{t("See that file")}</a>, <a href={`${REPO}ARCHITECTURE.md`}>{t("read the full architecture")}</a>.</p>
    </footer>
  );
}
