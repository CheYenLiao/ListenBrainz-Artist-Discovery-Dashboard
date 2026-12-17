# Reach vs. Replay | Artist Discovery Dashboard

[Explore the team dashboard](https://reach-replay.vercel.app/dashboard/)

Which artists have a small audience that keeps coming back? Reach vs. Replay combines ListenBrainz listening data with MusicBrainz genre tags to help music scouts shortlist artists for a closer listen.

**Try it:** Choose alternative rock, enable the lower-reach filter, and compare two artists with similar reach. Open their track lists to see whether repeat listening is concentrated in a single song or spread across the catalog.

## Reading the metrics

| Metric | What it tells a scout |
| --- | --- |
| Reach | How broad is the recorded audience? |
| Replay | How many listens are recorded per listener on average? |
| Track count | How much of the artist’s catalog is represented in the data? |

A high replay average can come from a handful of frequent listeners. Check the audience size and track breakdown before shortlisting an artist. These historical counts alone cannot establish growth or predict a breakout.

## My contributions

**Che-Yen Liao (Polly) · USC Marshall, MS in Business Analytics**

I worked on the Python dashboard backend, data validation, and search testing as part of the Musician Digger team for USC DSO 576.

- Built backend logic and tests for artist and track summaries. The dashboard dataset covered 3,628 artists and 96,220 distinct recordings.
- Audited genre filtering by independently calculating the expected artist–recording pairs for alternative rock with the lower-reach filter off. All 5,555 expected pairs matched the result, with no duplicates. This checked whether artists with multiple tags were counted more than once.
- Tested the collaboration map with exact names, partial names, and unmatched queries. I checked whether typing a name could change the selected artist before the user chose a suggestion.

## Run the dashboard locally

Use Node.js 24.x with npm to build the site and Python 3 to serve it. The build uses the processed data included in this repository.

From the repository root, run these commands in Windows PowerShell.

```powershell
npm.cmd run build
python -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open [the local dashboard](http://127.0.0.1:8000/dashboard/). Press Ctrl+C in PowerShell to stop the server.

The build checks for eight data files in `processed/reach_replay/` and recreates `dist/`. It does not rerun the Python data pipeline.

## Explore the code

| Path | Purpose |
| --- | --- |
| [cleaning_script.py](cleaning_script.py) | Clean source records |
| [cleaning_rules.md](cleaning_rules.md) | Document cleaning decisions |
| [build_reach_replay_data.py](build_reach_replay_data.py) | Prepare data for the dashboard |
| [dashboard/](dashboard/) | Explore the interactive interface |
| [tests/](tests/) | Review Python tests |
| [scripts/build-site.mjs](scripts/build-site.mjs) | Build the static site |

## Credits

This portfolio version presents a collaborative USC DSO 576 project by the Musician Digger team. The implementation and live demo reflect the team's combined work.

Data sources include [ListenBrainz](https://listenbrainz.org/) and [MusicBrainz](https://musicbrainz.org/).
