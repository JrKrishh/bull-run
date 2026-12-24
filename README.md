# Read the Round

**A training game that turns an opponent's real VALORANT rounds into drills, so Cloud9's players walk into the match already knowing the opponent's habits.**

Every scouting tool hands the coach a report. Read the Round puts the report into the players' heads:

1. **Watch** a real round of the opponent, replayed from above on a map drawn only from where pros have stood (GRID positions, no Riot artwork).
2. **It pauses** just before the moment that gives the round away.
3. **Make your read:** which site they hit, where a player will be in 10 seconds, which way they are about to shoot, where their Operator takes its first fight, or where their sentinel sets the trap.
4. **See the habit:** the answer, plus how often the team does the same thing, with the round count ("From this look they went B in 9 of 12 rounds"), and a glow over every round behind it.
5. **Beat the model:** a prediction model makes the same read, having only seen earlier matches. You see its odds and its reasons, and who was right.
6. **Spaced repetition:** habits you miss come back sooner, and so do the kinds of rounds that keep fooling you. **My reads** tells you why you miss ("You call A too often"). The **coach board** shows which player has learned which habit before match day.

**Match card** is the one page for the pre-match talk: the few habits to plan around, what is really theirs and not every team's, and what only looks strong. Its big number is what to expect **next match**, not what was counted (see below).

**Match-day test** answers "is the practice working?". The team's latest games never appear in practice. Each player reads ten rounds from them before practising and ten different ones after, with no answers shown. The coach board adds the roster up and only calls it a gain when luck is unlikely.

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

**Short on time?** `npm run prep:quick` reads only the four events Cloud9 played in (115 of 857 series, about 4 min on 8 cores). Everything works, with fewer teams and a less experienced model. `npm run prep` later continues from there.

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

## Past rates fade, so we forecast the next match

Scouting reports say "A in 9 of 11 rounds, 82%". We checked what happens next: every habit with at least five rounds behind it, for every team and map, against that team's next match on that map (`prep/forecast.ts`, last 30% of matches).

| Habits shown as 70% or more | Said | Next match |
|---|---|---|
| Plain count, as scouting reports print it | 82% | **69%** |
| Read the Round's forecast | 81% | **80%** |

The forecast counts recent matches more, treats rounds of one match as partly the same evidence, and pulls small samples toward what every team does there. How strongly was chosen per kind of habit on the 40–70% stretch. The plain count is worst for "which site on this buy" (says 80%, comes true 54%) and best for "which site after this utility" (86%, 80%).

## What went with stopping a hit

Counter advice is usually a rule of thumb. We measured 17,061 full-buy hits, with player numbers, money and timing held equal, and only call it "holds" when the early 70% of matches and the later 30% agree (`prep/counter.ts`).

| Around the hit | Change in the defence's chance: early, later | |
|---|---|---|
| One more player alive than them | +25, +27 points | holds |
| Nobody over 45 m away, compared with everybody | +9, +10 | holds |
| Everybody 15 m or more apart, compared with nobody | +6, +10 | holds |
| Each ability used toward the site as they arrive | +1.9, +1.4 | holds |
| One more defender on the site when they arrive | +2.1, +1.5 | not proven |
| Each ability used toward it earlier in the round | −0.3, +0.2 | no effect |

These things went together with winning. That is not proof that they cause it.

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

- TypeScript for both the data prep (run directly by Node 24) and the app (Vite).
- **WebStorm 2026.3** (JetBrains): TODO before submitting, say what it was really used for.
- Claude Code as the coding agent.

## Licence

MIT, Boopathi Raja. See [LICENSE](LICENSE).
