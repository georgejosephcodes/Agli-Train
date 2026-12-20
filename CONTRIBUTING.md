# Contributing to Agli Train

Bug reports, fixes, translations and better data are all welcome. For anything larger than a small fix, please open an issue first so we can agree on the approach.

## Report a bug

Open an [issue](https://github.com/georgejosephcodes/Agli-Train/issues) with:

- both train numbers, the station where you change, and the change time you chose
- whether it was the odds page, a replay (which night) or a live trip
- what you expected and what you saw, with your browser and device

Never include your alert code, RailCore key or email address.

## Set up

You need Python 3.11 or newer and Node 22.12 or newer. The backend needs no Python packages to run locally, and you do not need an AWS account.

```
git clone https://github.com/georgejosephcodes/Agli-Train.git
cd Agli-Train
(cd frontend && npm ci && npm run build)
python3 local_server.py                  # open http://localhost:8000
```

- **Page:** keep the server running and start `npm run dev` in `frontend`.
- **Backend:** restart `local_server.py` after each change.
- **Test pair:** 12003 then 20156 works offline. Other pairs download their history.
- **Emails** are printed in the terminal. The local alert code is `local`.
- **Live trips** need a free RailCore key as `RAILCORE_KEY=...` in `.env`. Its request quota is small, so use a replay when you can.

## Where things are

| Path | What it holds |
|---|---|
| `backend/core.py` | The rules: chance, states and alerts |
| `backend/pairs.py`, `sources.py` | History and timetable for any two trains |
| `backend/api.py`, `watcher.py` | The two Lambda handlers |
| `backend/live.py`, `store.py` | RailCore reports, and storage in memory or DynamoDB |
| `frontend/src/components/` | The sections of the page |
| `frontend/src/yard/` | The 3D rail yard |
| `frontend/src/lib/` | API types, time handling and Hindi text |
| `analysis/` | Scripts that build the data and test the alert rule |
| `template.yaml`, `deploy.sh` | AWS resources and deployment |

[ARCHITECTURE.md](ARCHITECTURE.md) explains how they work together.

## Rules that matter here

- **Show only real data.** Give a source for every number, and clearly mark estimates on the page.
- **Do not edit generated files by hand.** `analysis/build_tables.py` writes the files in `backend/data/` (except `stations.json`, the station names), and `analysis/backtest.py` writes `frontend/src/lib/backtest.json`.
- **Silence is not good news.** A missing report must never raise the chance or send an alert. With fewer than 10 matching nights, show no percentage.
- **Rerun the backtest if you change the alert rule.** Run `python3 analysis/backtest.py` and put the old and new results in the pull request, even if they got worse. Update the README table if they changed.
- **Keep Hindi in step.** New or changed English text on the page needs an entry in `frontend/src/lib/hi.ts`, where the English sentence is the key. If you do not write Hindi, say so in the pull request.
- **Keep the page usable by everyone.** It must still work with a keyboard, without WebGL and with reduced motion.
- **Avoid new dependencies** unless the change really needs one.

## Before you open a pull request

Run both test suites and the build:

```
python3 -m unittest discover -s tests
(cd frontend && npm test && npm run build)
```

Then:

1. Work on a branch, with one topic per pull request.
2. Add or update a test when you change behaviour.
3. Write short commit messages that say what the change does, such as "Show errors next to the button".
4. In the pull request, say what changed, why, and how you checked it. Add a screenshot for changes to the page.
5. Check that no `.env` file, key or alert code is in your commits.

## Contributions
[VaibhavRajDwivedi](https://github.com/VaibhavRajDwivedi) contributed in deployment on AWS part

## Licence

Agli Train is licensed under [GPL-3.0](LICENSE). By contributing, you agree that your work is shared under the same licence. If you add data, fonts or code from elsewhere, check that its licence allows this and add it to the credits in the README.
