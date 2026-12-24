# Read the Round — notes for agents

Cloud9 x JetBrains "Sky's The Limit" 2026, Category 1 (VALORANT scouting). Deadline **13 Jan 2027 00:30 IST**.
Owner: Boopathi Raja (credit name). Port 5400 (`npm run dev`).

## Hard rules
- **GRID data is licensed for this hackathon only. Never commit it or anything built from it.** Data lives at
  `../stl-grid-data`; everything derived goes in `local-data/` (git-ignored). Check before any push:
  `git ls-files | grep -Ei '\.(zst|jsonl)$|local-data|stl-grid-data'` must print nothing.
- No Riot artwork: the map floor is drawn from position density; agent badges are text tags; callout names come
  from the community table (valorant-api.com, fetched at prep time, not committed).
- A JetBrains tool must be genuinely used (WebStorm installed at `C:\Users\BCE\Apps\WebStorm-2026.3.2`).
  Commit `.idea/` (minus workspace.xml) as evidence.
- Commit only when Yang asks. No AI attribution lines.

## Layout
- `prep/extract.ts` — one series feed (+ ability supplement) -> `local-data/games/<series>-<game>.json`
  (rounds: snapshots of all 10 positions, casts with aim, kills, plant, loadouts, Operator pickups).
- `prep/aggregate.ts` — maps (density raster + callouts + minimap orientation), decks per team per map
  (drills: site / op / trap), `index.json`.
- `prep/build.ts` — parallel cached extraction (`local-data/games/.done/`) then aggregate. `--aggregate-only`.
- `src/` — Vite + TypeScript app, no framework. `mapview.ts` draws the map, `replay.ts` interpolates
  positions, `habits.ts` counts the evidence, `srs.ts` profiles + Leitner boxes (localStorage), `main.ts` screens.

## Data facts (checked 24 Dec)
- Positions are NOT a continuous track: every ability/damage event's `seriesState` carries all ten players'
  positions, about one snapshot per 1-3 s, gaps up to ~10 s early in a round.
- GRID x/y = game world coordinates = valorant-api callout coordinates (Corrode plants sit on its A/B Site callouts).
- VCT Americas data is 2025 only (1 Hz movement); Game Changers 2026 is 5 Hz. Cloud9 = team id 79.
- One series takes ~8 s to extract with chunked reads (readline was 5x slower).
