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
  (rounds: snapshots of all 10 positions, casts with aim, kills, gun hits, plant, loadouts, spike carrier).
- `prep/aggregate.ts` — maps (density raster + callouts + minimap orientation), decks per team per map
  (drills: site / op / trap), `index.json`.
- `prep/round.ts` — shared round helpers (callouts, positions, pauses, landing estimate).
- `prep/model.ts` / `prep/predict.ts` / `prep/strategy.ts` — online models, run in date order, predict first and learn
  after the match; writes `profiles/` and `model.json`, and hands site reads + where-next/aim drills to aggregate.
- `prep/forecast.ts` — what a habit is worth next match (`habits` in each deck; checked in `forecast.json`).
- `prep/counter.ts` — what the defence had in place when it stopped a hit (logistic regression, early and later matches).
- `prep/build.ts` — parallel cached extraction (`local-data/games/.done-v3/`, bump on format change) then aggregate (~6 min).
  `--aggregate-only`, `--quick` (Cloud9's events only).
- `src/` — Vite + TypeScript app, no framework. `mapview.ts` draws the map, `replay.ts` interpolates
  positions, `habits.ts` counts the evidence, `srs.ts` profiles + Leitner boxes (localStorage), `drill.ts` one drill,
  `card.ts` the match card, `matchday.ts` the before/after test (the deck's latest `held` games are never in practice),
  `players.ts` player files, `reads.ts` + `tendencies.ts` the user's own reads and the model table, `main.ts` the rest.

## Rules learned on 24 Dec
- Never let a prediction see its own match (test: `no peeking`). Tune only on the 40-70% stretch, never on the last 30%.
- Never print a past rate as if it will hold: 82% habits came true 69% of the time in the next match. Show `Habit.p`.
- A player's own history adds ~0 to 10-second movement, aim and gun-fight predictions. Do not claim otherwise in text.
- Players are "they" in every text: this data is largely Game Changers.
- Buy phases are longer than 30 s in rounds 1 and 13, overtime and after timeouts: times before the barriers drop are
  re-based when the freeze end is known (`setFreezeEnd`). Missing this put buy-phase utility 40-60 s into the round.
- GRID `pickedUp-item` / `dropped-item` only cover the spike, never guns.

## Data facts (checked 24 Dec)
- Positions are NOT a continuous track: every ability/damage event's `seriesState` carries all ten players'
  positions, about one snapshot per 1-3 s, gaps up to ~10 s early in a round.
- GRID x/y = game world coordinates = valorant-api callout coordinates (Corrode plants sit on its A/B Site callouts).
- VCT Americas data is 2025 only (1 Hz movement); Game Changers 2026 is 5 Hz. Cloud9 = team id 79.
- One series takes ~8 s to extract with chunked reads (readline was 5x slower).
