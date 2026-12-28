# Bull Run — notes for agents

Called "Read the Round" until 26 Dec 2026. The folder on Yang's laptop, the WebStorm module and the browser's storage keys (`read-the-round.*`) keep the old name on purpose: renaming the keys would lose saved practice.

Cloud9 x JetBrains "Sky's The Limit" 2026, Category 1 (VALORANT scouting). Deadline **13 Jan 2027 00:30 IST**.
Owner: Boopathi Raja (credit name). Port 5400 (`npm run dev`).

## Hard rules
- **GRID data is licensed for this hackathon only. Never commit it or anything built from it.** Data lives at
  `../stl-grid-data`; everything derived goes in `local-data/` (git-ignored). Check before any push:
  `git ls-files | grep -Ei '\.(zst|jsonl)$|local-data|stl-grid-data'` must print nothing.
- No Riot artwork: the map floor is drawn from position density; agent badges are text tags; callout names come
  from the community table (valorant-api.com, fetched at prep time, not committed).
- A JetBrains tool must be genuinely used (WebStorm installed at `C:\Users\BCE\Apps\WebStorm-2026.3.2`).
  Commit `.idea/` (minus workspace.xml) as evidence, and write every real use into `docs/jetbrains.md`, never one that did not happen.
  Its inspections run without a sign-in and with WebStorm closed (4-6 min): set `WEBIDE_PROPERTIES` to `local-data/ws/idea.properties`, then
  `inspect.bat <project> <project>\.idea\inspectionProfiles\Project_Default.xml <output> -v2` with Windows paths. Known and fine: 7 findings.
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
- `prep/plays.ts` — every piece of advice the strategist may give, measured (within match and side, early vs later) and the follow-the-plan test. `rules` / `review`: the same plays as yes-or-no rules, and a team's own record on them (the "Your rounds" tab).
- `prep/style.ts` — 12 team traits against the map's usual; `lean` learns in date order, `held` checks the claims the app prints. `stands` is set only when that direction came true later.
- `prep/roles.ts` — who fights first, enters first, comes late, has the Operator, against others on the agent.
- `prep/positions.ts` + `src/spots.ts` + `src/players.ts` — holds, crosshairs, peeks, smokes, entries per player for both teams (`local-data/spots/<team>__<map>.json`), the wording and what is personal (`personal`), the Players screen. Fights come from `duels`; `forecast.json` has `ways` (how a player fights, checked), `lines` (direction and range from each spot, everybody's fights) and `linesCheck`.
- `prep/utility.ts` + `src/utility.ts` + `src/utilityview.ts` — the "Playbook" screen (menu name; in the code still `utility`), single abilities and the Operator: every cast and Operator round of every team, one file per map (`local-data/utility/<map>.json|bin`, six Int16 a cast), the counting (shared by the app and its check), the screen. Alone: `node --max-old-space-size=6000 prep/utility.ts`, ~100 s, with the check on later matches (`check.json`). New agent or ability: add it to `OF` in `src/utility.ts`.
- `src/playbook.ts` + `src/playsview.ts` + `prep/playbook.ts` — "Set plays", the first tab of the Playbook: abilities that come together in the opening (`RULES`), worked out in the app from the same files; the page with its clock; the check (`node prep/playbook.ts`, ~1 min, writes `local-data/utility/plays.json`; with a stretch and `near=500 worth=8` it tries other rules and writes nothing).
- `prep/spots.ts` — a player's own place that stopped today (`today.spots` in `forecast.json` and in the decks; `!key` in a tape = had the chance, was elsewhere). `stopped` in `src/today.ts` reads it for the card.
- `prep/today.ts` + `src/today.ts` + `src/timeout.ts` — the timeout card: how far today's rounds may overrule the plan (`Trust.rule`: all of today, or only the last round; null = never), the rule itself (shared by prep and app), the tab, the replay of a real match and the printed page (`.sheet`, same styles on screen and paper).
- `prep/moments.ts` + `src/moments.ts` + `src/finder.ts` — "Where are they?": positions each 2 s up to the plant (`local-data/moments/<map>.bin`, 21 bytes a row), the search (shared by the app and its check), the screen. `aim()` opens it on a moment of any watched round. The check is `finder` in `forecast.json`.
- `src/ahead.ts` + `prep/ahead.ts` + `src/match.ts` — "Call the match": the ten-second and site calls (`known` → `moves`, `hit`; shared by the app and its check), the check on later matches (`local-data/ahead.json`; alone: `node --max-old-space-size=6000 prep/ahead.ts`, ~5 min), the screen. Set-up calls come from `prep/predict.ts` (`local-data/setups/`).
- `src/net.ts` + `prep/train.ts` + `prep/net.py` — the trained model behind "Call the match" (`npm run train`, needs Python with PyTorch, a 4 GB card is enough, ~2 h; not part of `npm run prep`; on this laptop the Python with CUDA is `~/.cache/biohub-gpu/venv-cu126`, not `python`). To try another one: `net.py walk out=local-data/net-new`, then `node prep/ahead.ts --mix net=local-data/net-new` on the 40-70% stretch, and only then once without `--mix`. `describe` turns a moment into 384 numbers and is the only place that does (training set and app both use it); `think` is the network in plain TypeScript, the same sums as `Net.forward` in `net.py` (`tests/net.test.ts` compares them when `local-data/net/check.json` is there). `local-data/net/<k>.bin` is trained on the matches before the k-th cut; `blocks.json` says from which match on each may be asked (`unseen`). `join` / `joinHit` in `src/ahead.ts` mix it with the search (`MIX`, fitted with `node prep/ahead.ts --mix`). Without `local-data/net/` the search calls alone. Change `describe`, the agent or gun lists, or the callouts, and everything has to be trained again.
- `src/gameplan.ts` — shared by app and server: evidence list, the plan without AI (`plainPlan`), the checker (`problems`), what sets the opponent apart (`different`), the evidence for a question (`search`).
- `server/strategist.ts` — Vite plugin, `/api/strategist`: Claude CLI composes phase by phase (`writePhase`); a small Ollama model only explains the built-in calls one by one (`explain`), because it invents tactics when it composes. Checker, one repair, else the built-in call stands (`Call.plain`). Cached in `local-data/plans/`; saved calls cite evidence by name (`nameOf`), so a rebuild or new evidence does not lose them. Renaming an evidence `key` does.
- `server/gpu.ts` + `prep/plans.ts` — `npm run plans -- --gpu`: one Hugging Face job (vLLM, Qwen3.6 27B, A100) writes all Cloud9 plans, cancelled in `finally` (`tests/gpu.test.ts`, faked network). A force-killed process cannot cancel: the job then runs until its one-hour limit, so stop it by hand. It costs money (about $1 for all 169 plans): ask Yang before a run, and read the first few plans while it writes. `--fresh` rewrites; writing stops after 30 minutes and what is left keeps its last plan. Saved plans are checked again on every read, and a summary that is not one (`goodIdea`) gives way to the built-in summary: read the model's output, not only the pass counts.
- `prep/demo.ts` + `src/demo.ts` — `npm run demo`: the judges' demo, a static build in `local-data/demo/` (one series, two maps, 20 matches). `src/demo.ts` is only in that build (`MODE === 'demo'`): it answers for the server and words the line under the menu. What needs every match is counted at packing time: `Utility.ready` (looked up in `abilitiesOf`, `operator`, `playbook`) and `GameFile.calls` (used by `src/match.ts`; both sides call `say` in `src/ahead.ts`). A new screen or filter that reads other teams' data needs the same, or the demo shows it empty. Licence: never commit it, show it only for judging, take it offline when the judging ends, ask Yang before putting it anywhere. "Where are they?" really searches only the packed matches there, so its check figures are left out. It is hosted at https://bull-run-demo.pages.dev (Cloudflare Pages, project `bull-run-demo`); upload again with `npx wrangler pages deploy local-data/demo --project-name bull-run-demo --branch main`, only at Yang's word. `prep/gate.js` goes along as `_worker.js` and answers 410 to everything from the end of the judging on: never upload without it, and delete the project after the judging.
- `src/plan.ts` home screen: `glance()` is its first tab, the short version (what is different about them, one call per part of the round); the asides (`ASIDE`) are opened from it. `src/watch.ts` replays the rounds behind a call.
- `src/matchup.ts` — the one team / opponent / map choice, in the header, read by every screen (`settle`). A screen never gets its own picker for these.
- `src/brief.ts` + `src/briefing.ts` — "Brief the team": the plan as slides (pure, tested: which evidence is filmed, which round, which seconds) and the screen over the plan's own map (`MapView.fly`). It adds no words of its own. `drawRound` / `clockAt` in `src/watch.ts` draw a round for both screens; `over` in `src/replay.ts` is where a round ends (the plant can come after the last kill).
- `prep/throws.ts` → `local-data/throws/` (exact aim, hurt events, defuse starts of every round) → `prep/flight.ts` → `local-data/flight.json` (`src/flight.ts`: one simulator for prep and app; fitted on the first 70%, checked on the rest, 20 s) → `prep/after.ts` → `local-data/after/<map>.json` (plants, throws, where each came down and how we know, `check`). The screen "After the plant" is `src/afterview.ts`, its counting `src/after.ts` (tested). Order matters, and all of it needs `prep/shape.ts` first.
- `prep/agents.ts` → `local-data/agents/` (`<team>.json` picks, uses, guns; `<team>__<map>.json` every use with place and aim; `check.json`), `src/agents.ts` (counting, tested), `src/charview.ts` (the screen "Characters"). Alone: `node --max-old-space-size=8000 prep/agents.ts`, 25 s.
- `More` in `src/gameplan.ts`: what the plan takes from those two: `picks`, `open:`, `use:`, `throw:`, `swarm:`, `land`. App (`loadMore`), server (`packFor`) and demo must read the same files, or the ids of a saved plan point at other lines.
- `prep/thin.ts` — the check that killed "their weak site" (alone, 5 s).
- `prep/build.ts` — parallel cached extraction (`local-data/games/.done-v4/`, bump on format change) then aggregate (~6 min).
  `--aggregate-only`, `--quick` (Cloud9's events only).
- `src/together.ts` + `src/rounds.ts` — "All rounds": many rounds on one clock, the counting (tested) and the screen; pegs are one instanced mesh (`Stage.crowd`), figures only for the one round that is singled out.
- `prep/shape.ts` → `shape` in `local-data/maps/*.json`: the map measured from the matches (walls 42 cm beyond where anybody's middle ever was, exact floor heights from the ability supplement, boxes, ramps, low cover, ropes, plant zones). Alone: `node --max-old-space-size=8000 prep/shape.ts [map]`, 3 min for all. `aggregate` rewrites the map files without it, so `build.ts` runs it, then the spots, afterwards. One height per place: a floor under another one is not drawn. Roofs, windows and wall heights are not in the data; walls are cut at `CUT`.
- `src/relief.ts` (shape to triangles) + `src/paint.ts` (colours, one shader) + `src/terrain.ts` (height, floor, `walker` around the walls) + `src/stage.ts` (the three.js scene with figures, one for the whole app, loaded only when 3D is on; `eye` is the view from a spot, `mark` colours the floor). Screens never talk to it: `MapView` draws the same calls on a clear layer above it. A `dot` with an `id` becomes a figure that walks; the round clock `t` drives it, so a paused round stands still.
- `prep/nooks.ts` → `local-data/nooks/<map>.json`, `src/sight.ts` (who can see whom on the shape), `src/nooks.ts` (order and words, tested), `src/nooksview.ts` (the screen "Spots"): camp spots, hiding spots, blind spots, blind peeks. Counts only; the one chance on it is `again` (a team's own defence spot, `expected`/`theirs`), which held up on the last 30%; after a plant nothing did. `walks` in the same file are real ways into each site; `src/walk.ts` (checking order, tested) and `src/walkview.ts` (the screen "Walk in"). `buildPack` turns `again` spots into `camp:` evidence, last among theirs so that older ids stay. Alone 15 min for all maps. `prep/mapcheck.ts` checks shape and spots against the matches; run it after changing either.
- `src/` — Vite + TypeScript app, no framework. `mapview.ts` draws the map, `replay.ts` fills in
  positions between sightings, `habits.ts` counts the evidence, `srs.ts` profiles + Leitner boxes (localStorage), `drill.ts` one drill,
  `matchday.ts` the before/after test (the deck's latest `held` games are never in practice),
  `reads.ts` + `tendencies.ts` the user's own reads and the model table, `main.ts` the menu (`SCREENS`, `GROUPS`, the address after `#`), practice and the coach board. A new screen goes into `SCREENS`, and calls `visit()` before it loads and asks it before it shows, or a slow screen lands on top of the next one.

## Rules learned on 24 Dec
- The AI reads `Evidence.brief` (no numbers); the app prints `Evidence.text`. Never let the model be the source of a number.
- New advice goes into `PLAYS` and gets measured first. Site win rates per opponent do not carry over: never say "their B is weak".
- Positions in `moments/*.bin` and in the replay move toward the next sighting. As look-alikes from earlier matches they are fine; as "now" they give the future away. "Now" is `known()` in `src/ahead.ts`, from the game file's rows up to that second.
- After a player swap GRID lists 11 or 12 players, the ones who left as `inactive`. Until 25 Dec `extract.ts` skipped those games and wrote their rounds over the game before: 62 of 2,075 lost. `npm run prep` now ends its reading with "missing here: 0"; if not, stop and look. Models in `local-data/net` know their matches by number per map (`blocks.json`): when matches are added in the middle, move those numbers by date or train again.
- For a past match use `today.games[i].before` only. Never fill a missing number from `today.plan`: it already knows that match (7% of the numbers were filled in like that until 25 Dec).
- Do not join GRID data with streams or any other source about a named player: licence 3(e) forbids it without Cloud9's written permission.
- Never let a prediction see its own match (test: `no peeking`). Tune only on the 40-70% stretch, never on the last 30%.
- Never print a past rate as if it will hold: 82% habits came true 69% of the time in the next match. Show `Habit.p`.
- A player's own history adds ~0 to 10-second movement, aim and gun-fight predictions. Do not claim otherwise in text.
- A trade is likelier with a teammate close, but winning more rounds with it is not proven: never list it under "works".
- A player's place missed three times running: say "stop expecting" only for the first smoke (25% came back), "do not count on" for a set-up (49%, a coin flip). Never say it about a team habit: those came back as planned (26 Dec).
- Today's rounds beat the plan only for traps, the Operator and a player's place that stopped. Never tell a coach to follow the site, fakes, lurks or first fights of the current match, and never say a timeout wins the next round.
- Where and when an opponent leaves a site thin is not theirs: their own past picks no better than the map's usual (`prep/thin.ts`, 25 Dec). Do not build a "test your hit against their rounds" that recommends a site or time.
- Never guess the site from where defenders stand: the nearest site is a better guess. Hidden defenders are only a hint.
- Set-up, first smoke spot and place in their own hit are personal habits. Crosshair direction, peeks, entries, defensive holds and after-plant spots follow the map: show the count and the usual, never a forecast for the player, and never call a spot the best one.
- When a team's Operator fights and how far forward it stands is not theirs (a gap of 16 points was 1 the next time, 25 Dec). Show it as past, next to the usual. Who carries it, how often it is bought and where utility goes do last.
- Set plays of the opening do last (25 Dec: said 11.6%, came 12.0%, others 5.4%). How a team reacts does not: rotations, retake speed, distance after the plant, plant spots. Do not build a rotation or retake profile of a team, never promise the site from a play (53% against 44%), and never say a set play wins more rounds (attack: no; defence: +5 and +4 points, not proven).
- Where a throw came down is worked out (28 Dec), never recorded: say "worked out from where they stood and aimed". Bolts have twelve possible flights: say "likely".
- Results by character do not carry over (28 Dec): a count, never a reason to ban or expect. Picks do (84% after six in a row). Openers from the same place come again in 39% of rounds, the way into a site in 21%: only openers go into the plan.
- A tap does not draw the throw (11%, a long hold the same), and a throw onto the spike barely changes who wins: never sell either as a round winner.
- There is no crosshair track and no smoke landing in GRID. Never write as if there were.
- A name in the evidence can look like advice ("rushia" is not "rush"): run the checker over every built-in plan after changing `TESTED` or a wording.
- Saved AI plans do not know later evidence. `planFor` adds the built-in calls for it, marked `added`: a plan stores the kinds it was written from (`sorts`); `LATER` stands in for plans saved before that existed. `PLACES`: if the AI leaves crosshairs, smokes or places in a hit out, the built-in call about them stays.
- A crosshair has two places. An ability goes to where the opponent stands, never to where they look: that is where our own players come from. `problems` checks it.
- "Hit fast after the first kill" looks strong (+9 to +11 points) but is not fair evidence: teams that lose the next fight never reach a site. Do not add it to `PLAYS` without a fair comparison.
- A team that was slow to hit is not slow later: only "sooner" may be said.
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
