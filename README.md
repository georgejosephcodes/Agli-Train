# Agli Train

**Will you catch your next train?** Enter two Indian train numbers. When enough history is available, Agli Train ("next train" in Hindi) finds where you can change and shows how often past winter nights would have let you make it. It can then watch the trip live or replay a real night. Trips started with the alert code can send risk emails.

Built for the WeMakeDevs x AWS Winter Hacks, on the "Fog Mode" idea.

## The problem

One example, which we also used to test the alert rule.

Train 12003 from Lucknow is due at New Delhi at 22:35. Train 20156 to Indore leaves at 23:25. In public records from September 2023 to July 2025, 12003 arrived after 23:10, too late for a 15 minute change:

| | December to February | Other months |
|---|---|---|
| Nights observed | 178 | 493 |
| Too late for 20156 | **32 (18%)** | 39 (8%) |

In January 2024 it was 17 nights of 31. The next direct train in our list leaves almost a day later.

## How it decides

There is no trained model and no AI service. The app counts what happened on real past winter nights.

1. Take the last reported station and time.
2. Add how long each past winter night took from there. This gives a spread of possible arrivals.
3. If the next station should have reported by now, drop the nights that no longer fit. With fewer than 10 left, say "Lost contact" and show no percentage.
4. The chance is the share of arrival and change-time combinations that reach the second train.
5. With a valid alert code, email when a fresh station report puts the chance below 25%. Two distinct on-track reports re-arm the alert. Feeds often skip a station, so silence alone changes the screen.

A replay uses only nights before the one being replayed.

## Any two trains

1. The API downloads the run history of both trains, usually in 1 to 3 seconds, and keeps the result for two days.
2. It finds stations where the first train arrives and the second one goes on, and picks a sensible wait. The passenger can choose another station.
3. Delays from past winters are added to the current timetable, because timetables change over the years.
4. Many trains have no recorded arrival at their last stop, for example 12951 at New Delhi. There we carry the delay at the last recorded stop forward and mark the result as an estimate. Such pairs cannot be replayed or watched.

With fewer than 10 recorded winter nights the app gives no odds.

The result also names a safer choice: the earliest departure that 90% of past winter nights would have reached. Each recorded night is drawn as one window of a train coach, blue if there was enough time and orange if not.

## Live and replay

- **Tonight, live** follows tonight's trains through the [RailCore API](https://railcore.tech/docs). The watcher asks every 10 minutes, only while somebody is watching, and at most 80 times a day. Pairs other than 12003 and 20156 share 25 of those. One set of requests serves every passenger of a pair. If the feed stops answering for 25 minutes, the page says "Lost contact".
- **Replay** plays a real past night at one minute per second, so the whole story can be seen at any hour.

## Does it work?

The rule was set on winter 2023–24 and tested on winter 2024–25 (88 nights, 9 missed connections, 15 minute change, 20156 on time).

| Rule | Misses caught | False alarms |
|---|---|---|
| Agli Train | 8 of 9 | 1 of 79 |
| Alert when under 10 minutes spare | 9 of 9 | 20 of 79 |
| Same rule, tuned to this route | 8 of 9 | 3 of 79 |

Nine misses is a small test, and a tuned simple rule alerts about as well. We do not claim to beat it. We ran the test winter twice: after the first run we stopped alerting on silence alone, which changed false alarms from 2 to 1.

Reproduce it with `python3 analysis/backtest.py`.

## The page

The page is a React and TypeScript app. The rail yard behind it is the data, drawn in 3D with React Three Fiber. Each coach is one recorded winter night, parked on the siding for the time the train came in. Blue coaches left enough time to change, orange ones did not, and the yellow train between them is the one to catch. Point at a coach to see its date and arrival. Change your walking time and the coaches regroup. Scrolling the front page flies the camera through the same yard, step by step. During a watched trip the yard follows the same live range as the chart. The fog thickens as the chance falls, and the signal shows the state.

The page says all of this in words too, in English or Hindi. The 3D code loads separately, after the page works. Without WebGL or with data saver on, a flat drawing takes its place. The yard lowers its own detail on slow devices (add `?quality=low`, `medium` or `high` to the address to fix it) and holds still for people who ask for reduced motion.

## AWS

```mermaid
flowchart LR
    Page["Amplify page"] --> GW["API Gateway"] --> API["API Lambda"] <--> DB[("DynamoDB")]
    EV["EventBridge Scheduler<br/>every minute"] --> W["Watcher Lambda"] <--> DB
    W --> SNS["SNS email"]
    History["Run history"] --> API
    RailCore["RailCore live reports"] --> W
```

[ARCHITECTURE.md](ARCHITECTURE.md) explains every service, the alert decision and the database.

DynamoDB uses a conditional write to let one watcher claim each alert before publishing it to SNS. Publish failures can be retried. If the watcher stops during publishing, the alert can stay pending.

## Run it on a laptop

Needs Python 3.11 or newer, and Node 22.12 or newer to build the page.

```
(cd frontend && npm ci && npm run build)
python3 local_server.py                  # open http://localhost:8000
python3 -m unittest discover -s tests
(cd frontend && npm test)
```

To work on the page, keep `local_server.py` running and start `npm run dev` in `frontend`.

Emails are printed in the terminal. The local alert code is `local`.

For live trains, create a free RailCore key and put `RAILCORE_KEY=...` in a file named `.env`. Git ignores that file.

## Deploy to AWS

Open CloudShell in `ap-south-1`, clone this repository and run:

```
./deploy.sh
```

It builds the page with npm, so CloudShell needs Node 22.12 or newer (`node -v`). It asks for an email address and an optional RailCore key, then prints the page address and an alert code. Only trips started with that code send email. Click the confirmation link AWS sends. If the very first deploy fails, run `sam delete --stack-name agli-train --region ap-south-1` before trying again. The same command removes everything afterwards.

## Limits

- The alert rule was tested on one connection only. Other pairs use it untested.
- The app does not know which days a train runs, or changes between two stations of one city.
- Later trains are listed only for 12003 and 20156.
- Live reports come from a third party and can be late, missing or wrong. Confirm with the station.
- The history is from winter nights, so live chances are meant for December to February.
- History comes from a third party. New Delhi recorded 12003 for two winters only, and the odds use those 178 nights. For four more winters the page shows estimates from Ghaziabad, the stop before: its arrival plus the usual 44 minutes. Checked across winters on 174 nights with both records, the estimate was right 170 times for a 15 minute change. Estimates are marked and never counted.
- The second train is assumed to leave on time unless a live report says otherwise.
- The named change times are our estimates, not measurements. Passengers can enter their own, 5 to 120 minutes.
- Delays are winter delays from any cause. We do not claim fog caused them.
- Later trains come from the timetable. Seats are not checked.

## Credits

- Live reports: [RailCore](https://railcore.tech), free plan, for evaluation and personal projects. RailCore is not affiliated with Indian Railways.
- Run history: [yadavsaurabh/indian-railways-runs](https://huggingface.co/datasets/yadavsaurabh/indian-railways-runs), GPL-3.0. This project uses the same licence.
- Station names: [datameet/railways](https://github.com/datameet/railways).
- [React](https://react.dev), [three.js](https://threejs.org), [React Three Fiber](https://github.com/pmndrs/react-three-fiber) with drei and postprocessing, and [Motion](https://motion.dev), all MIT or zlib.
- The [Anek](https://github.com/EkType/Anek) fonts for Latin and Devanagari, OFL 1.1. The 3D models are made in code.
