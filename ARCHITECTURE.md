# Architecture

Agli Train tells a passenger whether a late first train will still make the connection to the second one. It runs fully on serverless AWS services in the Mumbai region (`ap-south-1`). There is no server to look after, no trained model and no AI service.

## The whole system

```mermaid
flowchart LR
    P([Passenger]) --> AM

    subgraph AWS["AWS, ap-south-1"]
        AM["Amplify<br/>hosts the page"]
        GW["API Gateway<br/>HTTP API"]
        API["API Lambda<br/>backend/api.py"]
        DB[("DynamoDB<br/>one table")]
        EV["EventBridge Scheduler<br/>every minute"]
        W["Watcher Lambda<br/>backend/watcher.py"]
        SNS["SNS topic"]
    end

    P -->|"page calls the API"| GW --> API
    API <-->|"trips, odds, alerts"| DB
    EV --> W
    W <-->|"read trips, claim alerts"| DB
    W -->|"at risk"| SNS --> M([Email inbox])

    HF["Public run history<br/>Hugging Face"] -->|"a new pair of trains"| API
    RC["RailCore API<br/>live reports"] -->|"live trips only"| W
```

There are two separate paths. The **API Lambda** answers the page when a passenger does something. The **watcher Lambda** runs every minute by itself, so an alert goes out even when the page is closed. They share only the DynamoDB table and the same rules in `backend/core.py`.

## What each service does

| Service | Job | Why this one | Defined in |
|---|---|---|---|
| EventBridge Scheduler | Starts the watcher every minute | No server has to stay awake to keep time | `template.yaml`, `EveryMinute` |
| Lambda, watcher | Reads reports, works out the chance, decides whether to alert | Runs for a moment, then stops | `backend/watcher.py` |
| Lambda, API | Shows odds, and starts, reads, changes or stops a trip | Runs only when asked | `backend/api.py` |
| DynamoDB | Keeps trips, alerts, pair history and live reports | Conditional writes stop double alerts, and old items expire | `backend/store.py` |
| SNS | Sends the alert email | The recipient must confirm the address first | `template.yaml`, `Topic` |
| API Gateway | Public address of the API | Limits the request rate | `template.yaml`, `Api` |
| Amplify | Hosts the page | Gives a public link | `template.yaml`, `Site` |

SAM and CloudFormation create all of these from `template.yaml`. S3 holds the uploaded Lambda code, and IAM limits what each function may do.

## Checking a connection

```mermaid
sequenceDiagram
    actor P as Passenger
    participant A as API Lambda
    participant D as DynamoDB
    participant H as Run history

    P->>A: GET /pairs/12555/12002
    A->>D: Is this pair saved?
    alt Saved
        D-->>A: Tables for the pair
    else New pair
        A->>H: Download the history of both trains
        H-->>A: Records of past runs
        A->>A: Find the station, add past winter delays to today's timetable
        A->>D: Save the tables for two days
    end
    A-->>P: Chance, past nights, safer departure
```

API Gateway sits between the passenger and the Lambda. It is left out here to keep the picture small. The pair 12003 then 20156 skips all of this, because its tables ship with the code. The function also keeps recent pairs in memory. `backend/pairs.py` does this work.

With fewer than 10 recorded winter nights, the answer is an explanation and no odds.

## Watching a trip and sending one email

```mermaid
sequenceDiagram
    participant E as EventBridge
    participant W as Watcher Lambda
    participant R as RailCore
    participant D as DynamoDB
    participant S as SNS

    E->>W: Every minute
    W->>D: Read active trips
    opt Live trip and a report is due
        W->>R: Ask for both trains
        R-->>W: Station reports
        W->>D: Save the reports
    end
    loop Each trip, each new moment
        W->>W: Work out the chance and state
        opt Alert needed and trip started with the alert code
            W->>D: Claim this alert (conditional write)
            alt Claim accepted
                W->>S: Publish the email
                alt Published
                    W->>D: Mark the alert as sent
                else Publishing failed
                    W->>D: Release the claim, so the next run tries again
                end
            else Already claimed
                W->>W: Do not send again
            end
        end
    end
    W->>D: Save the trips and the time of this run
```

**Why the claim matters.** A scheduled run can be repeated or can overlap another one. DynamoDB accepts the claim only if that alert does not exist yet, so only one run sends it.

**Why trips have a version number.** The passenger can change the trip while the watcher is judging it. A save works only if nobody else saved first, so neither overwrites the other.

**Replay uses the same path.** A replay plays a real past night at one minute per second, through the same watcher, rules, claim and email. Only the source of the reports differs. A replay uses only nights before the one it plays.

## Deciding when to alert

This is the hard part of the brief: reports are patchy, and the time to change platforms varies.

```mermaid
flowchart TD
    A["Last station report"] --> X{"Train cancelled, partly<br/>cancelled or diverted?"}
    X -->|yes| XD["Disrupted<br/>shown on the page, no email"]
    X -->|no| G{"Second train due<br/>to have left?"}
    G -->|yes| GD["Departed<br/>show later trains"]
    G -->|no| L{"Live feed answering, and<br/>10 or more past nights fit?"}
    L -->|no| LC["Lost contact<br/>no percentage, no email"]
    L -->|yes| C["Chance = share of past arrivals and<br/>change times that reach the second train"]
    C --> T{"How high is it?"}
    T -->|"80% or more"| OK["On track"]
    T -->|"25% to 79%"| TI["Tight"]
    T -->|"under 25%"| R["At risk"]
    R --> F{"New station report, and that<br/>report alone gives under 25%?"}
    F -->|no| SC["Change the page only"]
    F -->|yes| Q{"Already warned<br/>about this risk?"}
    Q -->|yes| SC
    Q -->|no| SEND["Alert: page, and email<br/>with the alert code"]
```

- **Silence counts against the passenger, carefully.** When a station should have reported and has not, nights that no longer fit are dropped. Silence can lower the chance on the page but never raise it, and it never sends an email by itself.
- **Change time is a range.** "With luggage" means 15 to 30 minutes, not one number. The passenger can also enter 5 to 120 minutes.
- **One warning per risk.** A new warning is possible only after two different stations report that the trip is on track again.

The functions are `assess` and `step` in `backend/core.py`. They are pure: no clock, network or database, so every rule can be tested directly. Results on a winter the rule had not seen are in the [README](README.md#does-it-work).

## The database

One DynamoDB table, with a partition key `pk` and a sort key `sk`. Each item holds its content as JSON text in `data`.

| `pk` | `sk` | Content | Removed |
|---|---|---|---|
| `TRIP#<id>` | `META` | One watched trip, with its version number | After 2 days, or when stopped |
| `TRIP#<id>` | `ALERT#<station>` | One alert, waiting or sent | After 2 days, or when stopped |
| `ACTIVE` | `TRIP#<id>` | List of trips the watcher must check | When the second train leaves, or when stopped |
| `PAIR` | `<first>-<second>-<station>` | Tables for a pair of trains | After 2 days |
| `LIVE` | `RUN` | Latest RailCore reports and today's request count | Reports after 23 hours |
| `HEALTH` | `WATCHER` | Time of the last watcher run | Replaced every minute |

DynamoDB deletes expired items by itself, some time after they expire. The watcher removes the live reports, because RailCore allows them to be kept for 24 hours only.

On a laptop, `MemoryStore` offers the same functions as `DynamoStore`, so the app runs without AWS.

## The API

| Request | Purpose | Limit per second |
|---|---|---|
| `GET /pairs/{first}/{second}` | Odds for two trains | 2 |
| `GET /pairs/{first}/{second}/{hub}` | Odds when changing at another station | 2 |
| `POST /trips` | Start watching | 2 |
| `GET /trips/{id}` | Current state, asked every 3 seconds in a replay and 20 when live | 50 |
| `PATCH /trips/{id}` | Change the walking time, or skip ahead in a replay | 50 |
| `DELETE /trips/{id}` | Stop watching | 50 |
| `GET /health` | Time of the last watcher run | 50 |

## Safety and cost

- **No account needed.** Anyone can check a connection or play a replay. A trip has a random, unguessable address. Anyone who has that address can change or stop the trip.
- **Email goes to one confirmed address**, chosen at deployment, and only for trips started with the alert code. Strangers cannot use the app to send email.
- **Small permissions.** Both functions can reach only this table. Only the watcher can publish to the topic.
- **The RailCore key** is given to the watcher only and is never sent to the page.
- **Limited live requests.** The watcher asks RailCore at most 80 times a day, and all passengers of a pair share the answers.
- **Pay per use.** Lambda and DynamoDB are billed by use, so an idle app costs very little.

## Deployment

```mermaid
flowchart LR
    D["./deploy.sh<br/>in CloudShell"] --> S["sam deploy"]
    S --> C["CloudFormation creates<br/>API, Lambdas, table,<br/>schedule, topic, site"]
    C --> B["npm builds the page"]
    B --> U["API address is written<br/>to config.js"]
    U --> A["Page is uploaded<br/>to Amplify"]
    A --> H["Check /health and<br/>print the page link"]
```

Running the script again updates the app and keeps the email address and alert code.

## Known limits

- Alerts reach one email address. Letting each passenger confirm their own address is the next step.
- Later trains are named only for 12003 then 20156. Other pairs show a safer departure time.
- If the watcher stops in the middle of publishing, that alert can stay waiting and is not sent.
- A cancelled train shows on the page but sends no email.
- The alert rule was tested on one connection only.
