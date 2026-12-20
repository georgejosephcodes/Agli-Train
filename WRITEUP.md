# Agli Train: project writeup

On winter nights in north India, a late first train can cost you your second one. Railway apps tell you how late a train is now. They do not tell you whether you will still make your connection, or when to stop hoping and plan for a later train.

Agli Train answers that for any two trains with enough public records. Take 12003 from Lucknow into New Delhi, then 20156 to Indore: 12003 arrived too late for a 15 minute change on 17 of 31 nights in January 2024.

**What it does.** Enter two train numbers. The app reads their run history, finds where you can change, and shows how often past winter nights would have let you make it. Where arrivals are recorded, it estimates the earliest departure that would have worked in at least 90% of the historical arrival and change-time combinations. When watching a trip, the passenger sees the chance, the last station report and a time to decide by. The demo pair also lists backup trains. A fresh report can trigger an email for trips started with the alert code.

**The hard part is when to speak.** A report from Kanpur leaves hours of uncertainty. A report from Ghaziabad leaves minutes. Agli Train looks at what past winter nights did from the same station and shows that whole range. When reports stop, it says "Lost contact" instead of inventing a number.

**A page you can read at a glance.** Behind the numbers stands a 3D rail yard built from the records. Every past winter night is one coach, parked at the time the train came in: blue if you would have made the change, orange if not. The fog thickens as your chance falls, and the signal turns amber or red. The page works in English and Hindi.

**Does it work?** We set the rule on winter 2023–24 for the 12003 and 20156 connection. We ran the winter 2024–25 evaluation twice. After the first run, we stopped sending alerts based on silence alone, reducing false alarms from 2 to 1. The final rule caught 8 of 9 missed connections with 1 false alarm in 79 other nights. A plain "under 10 minutes spare" rule caught all 9 with 20 false alarms. The same rule tuned to this route caught 8 of 9 with 3 false alarms.

**Who it is for.** Anyone who changes trains in north India between December and February: students going home, families with luggage, older passengers who need more time between platforms. Before booking, it shows whether the change is realistic. On the way, it says when to plan for a later train.

**Where AWS fits.** A warning is only useful if it arrives while the passenger is on the train, with the page closed. So the watching runs on AWS, and no server has to run all night.

- **EventBridge Scheduler** wakes the watcher every minute.
- **Lambda** runs two functions. The watcher judges every trip. The other one answers the page.
- **DynamoDB** keeps trips, alerts, pair history and live reports. A conditional write claims each alert before it is sent, so a repeated run does not send it twice.
- **SNS** sends the email to one confirmed address, for trips started with the alert code.
- **API Gateway** takes requests from the page and limits their rate. **Amplify** hosts the page.
- **AWS SAM**, an open-source tool, creates all of this from one file, `template.yaml`.

The "On AWS" section of the page shows this as a map with two paths to follow. `ARCHITECTURE.md` has the details.

**What we learned.** Our first count of missed nights was too high, because the data measured delay against an old timetable and listed some dates twice. Checking the clock times fixed it. Testing also showed that feeds often skip a station, so silence alone is not a good reason to alarm someone.

**Live or replay.** It can follow tonight's trains through the RailCore API, within its free daily limit, or replay a real past night so the full story can be seen at any hour.

**Next.** Testing the rule on more connections, later trains for every pair, and station names in Hindi.

Built with Python, React, TypeScript and React Three Fiber.

## AI tools used

Claude Code (Anthropic) helped write the code, tests and documentation, and edited the demo video. The video's voice is AI-generated with Kokoro-82M. The app itself uses no AI model: it counts real past train records.
