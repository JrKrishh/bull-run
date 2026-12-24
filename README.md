# Read the Round

**A training game that turns an opponent's real VALORANT rounds into drills, so Cloud9's players walk into the match already knowing the opponent's habits.**

Every scouting tool hands the coach a report. Read the Round puts the report into the players' heads:

1. **Watch** a real round of the opponent, replayed from above on a map drawn only from where pros have stood (GRID positions, no Riot artwork).
2. **It pauses** just before the moment that gives the round away.
3. **Make your read:** which site they hit, where their Operator takes its first fight, or where their sentinel sets the trap.
4. **See the habit:** the answer, plus how often the team does the same thing, with the round count ("From this look they went B in 9 of 12 rounds"), and a glow over every round behind it.
5. **Spaced repetition:** habits you miss come back sooner. The **coach board** shows which player has learned which habit before match day.

Built for the Cloud9 x JetBrains "Sky's The Limit" 2026 hackathon, Category 1 (VALORANT / Game Changers scouting).

## Run it

You need Node.js 24 or newer and the official hackathon data.

```
hackathon/
├── stl-grid-data/     ← github.com/cloud9esports/stl-hackathon-2026-grid-starter (never committed)
└── read-the-round/    ← this repo
```

```
cd read-the-round
npm install
npm run prep     # reads ../stl-grid-data, writes local-data/ (about 40 min on 8 cores the first time, cached after)
npm run dev      # http://localhost:5400
```

Set `STL_DATA_DIR` if the data lives elsewhere. `npm run prep` also downloads the community callout table (place names and minimap orientation) from valorant-api.com once.

## What is in the data, and what is inferred

| Shown | From |
|---|---|
| Player positions in the replay | GRID `seriesState` snapshots: every ability and damage event carries all ten players' positions (about one snapshot every 1 to 3 s). Between snapshots a dot holds, then slides over the last 1.2 s. |
| Utility and aim arrows | GRID `player-used-ability` joined to the ability supplement (exact caster position and aim at the cast). |
| Where placed utility landed | **Estimated**: follow the caster's aim to the first wall (the edge of where anyone has ever stood), the floor (aim pointing down, from eye height) or the ability's reach. GRID does not record landing spots. |
| "Which site" freeze point | 2 s before three living attackers are first inside the area of the site they later planted. |
| Operator answer | Where the defending team's Operator holder got their first kill or died, in the first 45 s; otherwise where they stood at 0:20. |
| Callout names, site letters | The callout table, matched to GRID coordinates (they share the game's coordinate frame). |
| Map floor | Every position, cast and kill on that map across all 857 series, drawn as a density raster. |

Every habit sentence shows its sample size. Decks use the team's last 16 games on the map.

## Data licence

The GRID data is licensed only for this hackathon. This repository contains no data. `local-data/` (round replays, decks, rasters built from the data) is git-ignored. Run `git ls-files | grep -Ei '\.(zst|jsonl)$|local-data|stl-grid-data'` before pushing: it must print nothing.

## Built with

- **WebStorm 2026.3** (JetBrains): the IDE for the whole project, TypeScript for both the data prep (run directly by Node 24) and the app (Vite).
- Claude Code as the coding agent.

## Licence

MIT, Boopathi Raja. See [LICENSE](LICENSE).
