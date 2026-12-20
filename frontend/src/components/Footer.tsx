import { useEffect, useState } from "react";
import { apiBase, call } from "../lib/api";
import { useText } from "../lib/i18n";

const PARTS = [["EventBridge + Lambda", "Checks trips every minute"], ["DynamoDB", "Saves trips and alerts"], ["SNS", "Sends one email"], ["Amplify + API Gateway", "Serves this page"]] as const;

export function Footer() {
  const { t } = useText(), [seen, setSeen] = useState("Watcher status unavailable."), cloud = !!apiBase();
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
      <h2>{t(cloud ? "Runs on AWS" : "Built for AWS")}</h2>
      <p>{t(cloud ? seen : "This copy runs on a laptop, without AWS.")}</p>
      {cloud && <ol>{PARTS.map(([name, job]) => <li key={name}><b>{name}</b> <span>{t(job)}</span></li>)}</ol>}
    </footer>
  );
}
