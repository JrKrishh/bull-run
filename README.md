# Read the Round

**A training game that turns an opponent's real VALORANT rounds into drills, so Cloud9's players walk into the match already knowing the opponent's habits.**

Every scouting tool hands the coach a report. Read the Round puts the report into the players' heads:

1. **Watch** a real round of the opponent, replayed from above on a map drawn only from where pros have stood (GRID positions, no Riot artwork).
2. **It pauses** just before the moment that gives the round away.
3. **Make your read:** which site they hit, where a player will be in 10 seconds, which way they are about to shoot, where their Operator takes its first fight, or where their sentinel sets the trap.
4. **See the habit:** the answer, plus how often the team does the same thing, with the round count ("From this look they went B in 9 of 12 rounds"), and a glow over every round behind it.
5. **Beat the model:** a prediction model makes the same read, having only seen earlier matches. You see its odds and its reasons, and who was right.
6. **Spaced repetition:** habits you miss come back sooner, and so do the kinds of rounds that keep fooling you. **My reads** tells you why you miss ("You call A too often"). The **coach board** shows which player has learned which habit before match day.

**Player files** open up one opponent on one map: where they set up, move, aim and die, how they do with each gun, and the team's strategies. Click the map to ask "if they are here, what next?".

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
npm run prep     # reads ../stl-grid-data, writes local-data/ (35 to 60 min on 8 cores the first time; after that 6 to 8 min)
npm run dev      # http://localhost:5400
```

Set `STL_DATA_DIR` if the data lives elsewhere. `npm run prep` also downloads the community callout table (place names and minimap orientation) from valorant-api.com once.

## What is in the data, and what is inferred

| Shown | From |
|---|---|
| Player positions in the replay | GRID `seriesState` snapshots: every ability and damage event carries all ten players' positions (about one snapshot every 1 to 3 s). Between snapshots a dot holds, then slides over the last 1.2 s. |
| Utility and aim arrows | GRID `player-used-ability` joined to the ability supplement (exact caster position and aim at the cast). |
| Where placed utility landed | **Estimated**: follow the caster's aim to the first wall (the edge of where anyone has ever stood), the floor (aim pointing down, from eye height) or the ability's reach. GRID does not record landing spots. |
| "Which site" pause | About 12 s before the plant, always before three living attackers are within 18 m of the site, never before 0:05. Only rounds with a plant are used. |
| Operator answer | Where the defending team's Operator holder got their first kill or died, in the first 45 s; otherwise where they stood at 0:20. |
| Callout names, site letters | The callout table, matched to GRID coordinates (they share the game's coordinate frame). |
| Map floor | Every position, cast and kill on that map across all 857 series, drawn as a density raster. |
| Aim direction | The line from shooter to victim at the first hit of each gun fight, and the caster's view at each ability. GRID has no continuous aim. |
| Gun record | Fights that ended in a kill, with the gun each player last hit someone with that round (else the one they bought: GRID logs no gun pickups). |
| Strategy names | Plain rules in `prep/strategy.ts` on positions and utility: fast hit, execute, late execute, split, fake or rotate, no site hit. |

## How good are the predictions?

Every match is predicted from earlier matches only, in date order (`prep/predict.ts`). Settings were chosen on the 40–70% stretch; the numbers below are the last 30% (603 maps from 27 Feb 2026), which no choice was based on. The app shows the live table under **My reads**.

| Prediction | Right | What it has to beat |
|---|---|---|
| Which site (rounds that ended in a plant, paused about 12 s before it, from only what a defender could see) | **83.2%** | 73.5% following their utility, 46.9% the team's usual site |
| Same, at a fixed 20 s into the round | 61.5% | 46.5% the team's usual site |
| Direction of the next gun fight, within 30° | **59.5%** | 44.9% from the callout alone |
| Exact callout where a defender sets up | 32.8% (top three: 61.6%) | 28.7% usual for that agent |
| Exact callout 10 s later | 39.3% (top three: 72.5%) | 34.7% "stays put" |
| Who wins a gun fight | 57.5% | 56.3% from the guns alone |
| Strategy of the next attack | 28.6% | 28.1% the most common one: **no real skill** |

What we learned, including what did not work: a player's own past added **nothing measurable** to the next-10-seconds and aim predictions once the exact spot, agent, heading and teammates were known. It helps a little for setups, where earlier rounds of the same match help most. A player's record with one particular gun did not predict who wins, so the app only calls a gun better when luck is unlikely, and says so.

Every habit sentence shows its sample size. Decks use the team's last 16 games on the map.

## Data licence

The GRID data is licensed only for this hackathon. This repository contains no data. `local-data/` (round replays, decks, rasters built from the data) is git-ignored. Run `git ls-files | grep -Ei '\.(zst|jsonl)$|local-data|stl-grid-data'` before pushing: it must print nothing.

## Built with

- **WebStorm 2026.3** (JetBrains): the IDE for the whole project, TypeScript for both the data prep (run directly by Node 24) and the app (Vite).
- Claude Code as the coding agent.

## Licence

MIT, Boopathi Raja. See [LICENSE](LICENSE).
