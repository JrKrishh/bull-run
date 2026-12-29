# Bull Run

**An AI strategist for VALORANT. It studies an opponent's past matches, builds your team a game plan, explains every call, and shows you the real rounds behind it.**

**Try it: [bull-run-demo.pages.dev](https://bull-run-demo.pages.dev)**. One real series, Cloud9 GC against SEN Otters on two maps, nothing to install. It closes when the judging ends (3 February 2027), because the match data is licensed for the hackathon only.

Pick your team, the opponent and the map at the top; every page follows that one choice. The first page is the short version: what sets this opponent apart, in up to four numbers, and one thing to do in each part of the round. Behind it is the plan in four parts: when they attack, when you attack, after the plant, and what they can read in *you*.

The menu has four places. **Game plan** says what to do. **Call the match** tests the app on a match that was already played. **Scout** is the evidence: Players, Characters, Spots, Walk in, After the plant, Playbook, All rounds, Where are they? **Practice** is for learning the reads yourself, and starts with one button.

1. **What they will probably do.** Every habit is a forecast for the **next** match, not a count of the past: where their early utility sends them, which way they come in, how soon they hit, who holds the Operator, where each defender sets up, who throws the first smoke and from where.
2. **What works against it.** Before the strategist may recommend anything, that advice was measured on every round in the data, and had to hold in the early matches *and* again in the later ones. Of 26 common pieces of advice, 9 held up. The other 17 are listed as not proven or thrown out, and the strategist may not recommend the ones that were thrown out, such as faking first, splitting, hitting fast, pushing up, moving people early, or hitting the site they lose most.
3. **What sets them apart.** Most habits are everybody's habits. The first page names up to four things this opponent or one of its players does differently from other teams on the map (who takes the first fight, who comes late, whether they have the Operator less than others), what to expect because of it, and the rounds to watch.
4. **An AI that explains it.** A language model gives jobs to your players and says why. A strong model writes the calls itself from the evidence: Claude, if you are signed in to its command line, or an open 27-billion-parameter model on a rented Hugging Face GPU. A small local model through Ollama (free) gets a narrower job: it takes the calls the evidence engine has already worked out, hands out the jobs and explains them.
5. **A fact checker that does not trust the AI.** Every call must cite its evidence. Code then checks each number, player, agent and place against that evidence, refuses an ability in the hands of a player whose character does not have it, refuses thrown-out advice, and refuses claims about the opponent that cite no habit of theirs. A refused call gets one rewrite, then it is thrown away and the built-in call stands. The screen says how many passed.
6. **One click to the proof.** Each call is drawn on the map, and "Watch 12 rounds" replays the real rounds behind it on a 3D map built only from where pros have stood (no Riot artwork). Players run, shoot and fall as they did in the round, with a faint trail behind them; turn the map, zoom in, or click a player to follow them. The flat map is one click away.
7. **Brief the team.** One button turns the plan into a briefing on the whole screen. Call by call, the map flies to the place, the call is written large, and a real round behind it plays with the player it is about ringed in white; a call about what works shows a round your own team lost without it. It runs by itself in about four minutes, or by the arrow keys. Three in four calls have such a round; the rest are general advice and show the map only. We checked all 1,410 clips of the 169 saved plans against their sentences: in 1,405 the kill, the plant, the smoke or the spot it speaks of is inside the seconds that play. The other five show a player holding the Operator without a fight.
8. **Your own rounds.** The same plays, held against your team's last games on the map: how often you did each one, how often every team does, and the rounds you lost without it, ready to watch.
9. **A timeout card.** Tick what the opponent did in each full-buy round, and it says what today changes in the plan and what it does not. It prints as one page with the calls, because players may not use devices in a match and coaches may read from paper. It also watches for a player's own habit that has stopped today. Or replay any of their real matches round by round and watch the card change its mind.
10. **Where are they?** Put down the opponents you can see, set the clock, and the app finds the earlier rounds that looked like that: where the others were, which site was hit and how soon, and the rounds themselves to watch. Any round you are watching can be stopped and searched the same way, and a real moment can show where everybody really was.
11. **All rounds at once.** Every round of one side and buy on one map and one clock, up to 130 at a time, colored by the site that was hit. The side shows in how many rounds somebody stands in each place at that second, and what was hit in those. Single out a player, a place or one round, and go from there to the full replay. It opens on full buys only, because everything at once is a crowd.
12. **Call the match.** Pick a match they have already played and watch it as if it were live. Before each round, and about every ten seconds in it, the app says what they will do next: where each player will be, which site they are going to hit, where the defenders set up, whether there will be an Operator or a trap. Then you watch it happen: a pale figure runs the way each player was said to go, next to the real one. Every call gets a tick or a cross, and the score is kept next to the simplest guess.
13. **Ask it.** "What if they get the Operator?" shows the matching evidence at once. The AI's answer follows, from the same evidence and through the same checker (4 to 10 s with a 4-billion-parameter model on a laptop); one that still fails after a rewrite is not shown. In the online demo Gemma 4 answers, on Cloudflare's free share.

No model installed? The plan still works: the same evidence written out in plain words, and questions find the evidence without AI.

**Players** shows both teams on one map, five at once or one by one: where they set up, where their crosshair points and how far, which areas they peek, where they stand for each smoke and when it goes up, their way into each site, and where they hold as a site is hit and after the plant. Every spot is numbered on the map and opens its real rounds. "Movement and guns" has the rest: where they go next, where they die, how they do with each gun, and the team's strategies. **Practice** turns the opponent's rounds into drills for players who want to learn the reads, with spaced repetition, a model to beat, a before-and-after test and a coach board.

**Characters** answers "who will they pick, and what will they do with it?" For both teams: who each player picks on this map and how often such a pick came again, what they do more or less often than others on the same character, which ability they use from where in the opening, on the way into a site and after the plant (as the others come and in the retake on defence), with the rounds to watch, and which guns they buy, win with and lose with. "All five" puts a team's way into one site in order: this smoke first, then this flash, then the entry. Results by character are shown as a count and nothing more, because they did not carry over.

**Spots** shows the places that matter on the map, for the opponent, for your own team or for all teams, each with how often it was used, by whom, and the real rounds:

- **Camp spots**: where players stay for five seconds or more, on defence and after the plant. The floor they can see from there lights up.
- **Hiding spots**: camp spots that you see only from six metres or less as you walk up.
- **Blind spots**: floor where the other side stands and you see them late, in red, and the places kills came from while the victim was walking the other way.
- **Blind peeks**: where players walked out into somebody who stood still and waited, how often with nothing thrown first, and who won.

"Stand here" puts you in the spot, with the walls around you. "See it walking in" puts you where many first saw it. Where a team's own camp spot has a line in yellow, it is one that is likely to come back: "expect it in 4 of 10 matches, 2 of 10 for a usual team". Only defence gets that line, because after the plant nothing came back.

**Walk in** takes you into a site at head height along a real way in: of all the walks into that site, the one most like the others, with the share of players who come that way. Every place the opponent camps at stands on the map as a figure and shows up when it would come into view. The list beside it is a checking order: "After 23 m: on your left, 5 m away". Red means you see it late, from eight metres or less or behind your back, and the places this way never shows are listed at the end. It works for attacks and for retakes, and for your own team, to see what others can check. The same corners are a call in the game plan, "Clear where they camp".

**After the plant** shows where they plant, what is thrown at the spike and from where, how it flies and how long the ground stays blocked, where Nanoswarms lie, and where each of them waits. "Throw it" plays the flight on the 3D map with a clock, "Stand where they stood" shows the spike from the thrower's place, and the card beside it says when a throw comes, when to let go, and by when a defuse has to start. It also says how often this team does it at all, next to everybody on the map, and which of its players do it elsewhere.

**Playbook** answers "where does their sentinel put the traps, and where does their Operator set up?" It covers 61 abilities in five groups (traps, recon, smokes, stall, flashes) and two guns, the Operator and the Odin, for both teams. Filter by side, buy, player, agents, patch, last games and time in the round. Each spot shows how often it was used, how often other teams with that agent use it, what to expect next match, and the rounds to watch. The page for the guns has who carries it, on which buys, where to expect it as the barriers drop, where they fight first, and when. Players who have left the team are marked.

Under every trap of the defenders stands **how to get past it**: whom to take out first, how many to go in with, and what other teams throw at that same trap, from where. First what your own five can throw, then what other agents could. "Lands on it" is worked out from the aim and the measured map, not from the aim alone: most throws aimed at a trap come down about 15 m away from it. Each way is drawn on the map with its most typical throw, and "Watch" opens the real rounds. The strategist knows it too: ask "How do we get past their Razorvine?"

Its **set plays** are two or more abilities that a team throws together, from the same spots at the same time, in the opening of round after round. Each play is drawn step by step on the map, with a clock you can run and where their five stood in the rounds it was used. Beside it: how often, how often other teams do the same, what to expect next match, how often the rest followed once the first two were out, where it went, which agents it needs, and the real rounds. Look at your own team there too: that is what the opponent can prepare for.

Built for the Cloud9 x JetBrains "Sky's The Limit" 2026 hackathon, Category 1 (VALORANT / Game Changers scouting).

## Run it

You need Node.js 24 or newer and the official hackathon data.

```
hackathon/
├── stl-grid-data/     ← github.com/cloud9esports/stl-hackathon-2026-grid-starter (never committed)
└── bull-run/          ← this repo
```

```
cd bull-run
npm install
npm run prep     # reads ../stl-grid-data, writes local-data/ (35 to 60 min on 8 cores the first time; after that 6 to 11 min)
npm run dev      # http://localhost:5400
```

**The AI writer** is optional. With [Ollama](https://ollama.com) running and any chat model pulled (`ollama pull qwen3:4b`), "Let the AI write it" appears. If the `claude` command line is installed and signed in, it is offered too. `STRATEGIST_MODEL` picks another Ollama model, `STRATEGIST_CLAUDE=off` hides Claude. Plans are kept in `local-data/plans/` until the opponent plays the map again.

`npm run plans` writes the plans for both Cloud9 teams against everyone they share an event with, so the app opens on them. `npm run plans -- --gpu` does it on a Hugging Face GPU: it starts one private job that serves Qwen3.6 27B, writes from this machine, and stops the job when it is done or if anything goes wrong (it stops writing after 30 minutes, and the job has a hard limit of one hour, $2.50 an hour at the time of writing). It needs `hf auth login` and some credit. Name one matchup to write just that: `npm run plans -- --gpu 79 1079 lotus`.

The latest run, on 25 December 2026, took 21 minutes of an A100, about $0.88 at the listed price, for 169 plans. The model wrote 2,002 calls: 1,240 passed the fact checker at once, 583 after one rewrite, and 179 were thrown away. Every plan has at least one call of the model's own built on holds, crosshairs, smokes or how first fights are taken (725 of its 1,856 calls). If it leaves crosshairs, smokes or places in a hit out, the built-in call about them stays in. It is weaker at summing up: 39 of the 169 plans open with the built-in summary, because the model's own did not pass.

Claude and the GPU job get the evidence list only (habit sentences and player names, no rounds); a local model sends nothing anywhere.

**Short on time?** `npm run prep:quick` reads only the four events Cloud9 played in (115 of 857 series, about 4 min on 8 cores). Everything works, with fewer teams and a less experienced model. `npm run prep` later continues from there.

**The trained model** behind "Call the match" is optional too: `npm run train` after `npm run prep`. It needs Python with PyTorch and a graphics card with 4 GB, takes about two hours, and trains only on this machine: the data and the weights never leave it. Without it the app calls the match by search alone.

**A demo for the judges.** `npm run demo` (5 to 13 min, after `npm run prep` and `npm run plans`; `npm run demo -- --same-calls` takes ten seconds and keeps what "Call the match" said, for when only the app, the plans or the Playbook changed) packs one real series into plain files that need no server and none of the original data: Cloud9 GC against SEN Otters on Lotus and Split, 20 of the 2,075 matches, in `local-data/demo/`. `npm run demo:open` shows it at http://localhost:5401, and any other file server does too. All eleven screens work, and a line under the menu says on each what is different from the full version. What the app counts from every team's matches is counted beforehand and only the results go in, and so does what the trained model says: the demo has no other team's rounds and no weights in it. It is made from licensed data like everything in `local-data/`: never commit it, show it for judging only, and take it down when the judging ends.

The demo's four plans (both teams, both maps) were written by Claude Opus 5.6 in a Claude Code session. It got the app's own prompts, answered them as files, and every call went through the same fact checker as any other model's. Questions are answered live: `prep/gate.js` passes them to Gemma 4 26B on Cloudflare Workers AI, together with the packed evidence and the plan. The page sends only the question, checks the answer before showing it, and shows the matching evidence at once either way. It runs on the free daily share and costs nothing; when that is used up, or when the demo runs from plain files as in `npm run demo:open`, questions are looked up in the evidence. To try it with the model, run `npx wrangler pages dev --ai AI` in `local-data/` (it needs a Cloudflare login).

Set `STL_DATA_DIR` if the data lives elsewhere. `npm run prep` also downloads the community callout table (place names and minimap orientation) from valorant-api.com once.

## What is in the data, and what is inferred

| Shown | From |
|---|---|
| Player positions in the replay | GRID `seriesState` snapshots: every ability and damage event carries all ten players' positions (about one snapshot every 1 to 3 s). **Between snapshots the movement is filled in**: the player walks to the next position, around the walls, and arrives when the data says so. After a long gap they wait first and leave as late as a walk allows. In a check on 200 real rounds the filled-in players stood off the floor 0.1% of the time (5.8% with straight lines) at a usual pace of 2.8 m/s. |
| Which way a figure faces, and shots | They look where they aimed at each ability and each hit, and otherwise the way they walk. A line is drawn for each gun hit; GRID does not log misses. |
| Utility and aim arrows | GRID `player-used-ability` joined to the ability supplement (exact caster position and aim at the cast). |
| Where placed utility landed | **Estimated**: follow the caster's aim to the first wall (the edge of where anyone has ever stood), the floor (aim pointing down, from eye height) or the ability's reach. GRID does not record landing spots. |
| "Which site" pause | About 12 s before the plant, always before three living attackers are within 18 m of the site, never before 0:05. Only rounds with a plant are used. |
| Operator answer | Where the defending team's Operator holder got their first kill or died, in the first 45 s; otherwise where they stood at 0:20. |
| Callout names, site letters | The callout table, matched to GRID coordinates (they share the game's coordinate frame). |
| Walls and floor | Measured, not copied: a player is 84 cm wide, so a wall stands 42 cm beyond the last place anybody's middle ever was, across all 857 series. A map with few matches (Summit has three) has gaps in its floor. |
| Heights, ramps, boxes | The ability supplement has the exact height of every caster; only those with their feet on the ground count. Small raised places are drawn as boxes. An island nobody can walk through is low cover if shots that hit went over it. One height per place, so where two floors lie on top of each other only one is drawn. **Not in the data**: roofs, doors, windows and how high a wall is. Walls are cut off a little above head height. |
| What can be seen from a spot | Eyes 1.5 m up on that measured map, walls all the way up, boxes and ledges as high as they are. |
| Aim direction | The line from shooter to victim at the first hit of each gun fight, and the caster's view at each ability. GRID has no continuous aim. |
| Gun record | Fights that ended in a kill, with the gun each player last hit someone with that round (else the one they bought: GRID logs no gun pickups). |
| Way into a site | The callout most attackers near the site had been at six seconds before the hit. |
| Strategy names | Plain rules in `prep/strategy.ts` on positions and utility: fast hit, execute, late execute, split, fake or rotate, no site hit. |

## Is the map right?

`prep/mapcheck.ts` holds the measured map against the matches, all 13 maps:

| Check | Result |
|---|---|
| Map from the first 70% of the matches, players in the rest | 99.91% of 3.6 million later positions are on its floor; 98% of the heights are within 30 cm |
| Real gun hits, shooter to target | 93% have a clear line, against 56% for players the same distance apart who were not in a fight. Positions trail a moving player, so the line may shift by up to 1.6 m |
| Fights at hiding spots | Half of them are closer than 10.5 m (1,572 fights); at camp spots seen from more than 9 m away, 25 m (1,284 fights) |
| Camp spots said to come back, last 30% of the matches | Said in 35% of matches, came in 36%, a usual team 16% (560 claims). Weakest on Pearl, Sunset and Breeze: said 34 to 36%, came 27% |

Summit is the exception: with three matches its floor is not complete, and one later position in four falls beside it.

Counting alone would have been wrong here. Camp spots a team had used at least twice as often as others came back in 3.0% of rounds, where the count said 6.6%. So the app pulls every count toward the usual team, and speaks up only when the result is still twice the usual. After a plant nothing came back, so it says nothing there.

## Past rates fade, so we forecast the next match

Scouting reports say "A in 9 of 11 rounds, 82%". We checked what happens next: every habit with at least five rounds behind it, for every team and map, against that team's next match on that map (`prep/forecast.ts`, last 30% of matches).

| Habits shown as 70% or more | Said | Next match |
|---|---|---|
| Plain count, as scouting reports print it | 82% | **67%** |
| Bull Run's forecast | 80% | **81%** |

The forecast counts recent matches more, treats rounds of one match as partly the same evidence, and pulls small samples toward what every team does there. How strongly was chosen per kind of habit on the 40–70% stretch. The plain count is worst for "which site on this buy" (says 79%, comes true 55%) and "where this player stands as they hit" (80%, 55%), and best for "which site after this utility" (86%, 80%).

## Advice, measured before it is given

`prep/plays.ts` compares rounds inside the same match and side, with players alive, money and time held equal, first on the early 70% of matches and then on the later 30%. Points are the change in the chance to win the round.

| Holds in both | Earlier | Later |
|---|---|---|
| Come at the site from more than one side (each 90° between first and last angle) | +3.9 | +3.3 |
| Keep space between teammates on the site (each 5 m) | +3.9 | +3.0 |
| Hit when fewer defenders are close (each one fewer within 35 m) | +3.7 | +3.1 |
| Have one more defender close when they arrive | +3.5 | +2.8 |
| Save utility for the moment they arrive (each ability) | +2.4 | +1.5 |
| Start the retake inside 20 s | +10.4 | +7.3 |
| Have one more defender close at the plant | +2.3 | +1.4 |
| Defending, use an ability on them just before the first fight | +1.9 | +2.5 |
| Defending, stand still and let them walk into the first fight | +1.7 | +2.9 |

A teammate within 10 m of the first fight makes a trade far more likely (+21 points earlier, +20 to +23 later), but we could not show that it wins more rounds (attacking +1.6 ±1.1 and +2.0 ±1.7, defending +0.1 and +0.4). So it is listed as "not proven", next to playing the planted spike from distance and holding from different spots. An ability just before the first fight on attack is the same: more fights won (+2.6, +1.3), no proof of more rounds (+0.7, 0).

| Thrown out or not proven | Earlier | Later |
|---|---|---|
| Hit the site they lost most often before | −3.4 | +4.6 |
| Hit before 0:30 | +2.8 | −4.8 |
| Show another site first | +0.1 | −0.3 |
| Split into two groups | +0.3 | +0.7 |
| Hit away from their Operator | −1.7 | +2.0 |
| Move people early to the site you expect | −0.1 | +1.1 |
| Use utility toward the site early on defence | +0.2 | +0.4 |
| Attacking, stand still for the first fight | −0.1 | +3.0 |
| Fight from a new spot after you showed one | +1.2 | −2.5 |

**Does following the plan go with winning?** The plays and weights were taken from the early matches only, then every later round was scored by how closely it followed them. The third that followed most, against the third that followed least, inside the same match with the same players alive: **+6.7 ±2.0 points attacking a site, +7.4 ±1.7 defending a hit, +5.1 ±1.5 retaking.**

**The same plays as yes-or-no rules**, for looking back at your own rounds (`rules` and `review` in `prep/plays.ts`). The first seven plays all held in both periods: at most two defenders within 35 m of the site (+6.4, +5.4), two defenders close when they arrive (+6.7, +5.8), the retake inside 20 s (+10.4, +7.3), 5 m between teammates on the site (+4.6, +5.0), more than 60° between the attackers (+3.9, +4.8), utility as they arrive (+4.7, +4.0), somebody within 30 m of the plant (+5.7, +4.4). A team is only told it does less than others when its rounds are enough to say so. This is a look back, not a forecast: teams drift back to the usual.

**Not every scouting line survives.** "They leave B thin late" is a classic. We counted defenders near each site for every ten seconds, and picked the thinnest site and time from the opponent's own past rounds. In their next match 1.89 defenders were there. Picking from what every team does on the map gave 1.90, and any site and time 2.09 (newest 30% of matches, 515 cases, `node prep/thin.ts`). So the app never names a weak site or time of an opponent.

These things go together with winning. That is not proof that they cause it. And this tests the advice, not the AI's wording: no team has played a match with a plan from this tool.

## What makes a team different, and does it last?

We first counted how many of our own 169 Cloud9 plans said anything about the opponent that was not true of every team: 102 did, 67 did not. So `prep/style.ts` and `prep/roles.ts` compare a team with all others on the map, and a player with all others on the agent. A difference may only be shown if differences that large, in that direction, came at least half as strong in later matches (last 30%, at least 200 rounds).

| Said about a player | Any player | Said | Came |
|---|---|---|---|
| Takes the first fight, attacking | 20% | 36% | **34%** |
| Takes the first fight, defending | 20% | 32% | **30%** |
| Is first on the site | 22% | 40% | **39%** |
| Is far away as the others hit | 7% | 18% | **20%** |
| Has the Operator | 5% | 25% | **26%** |

Teams that use more early utility, have fewer Operators, fight earlier or stay closer together kept doing so too. Not everything did: teams that had been slow to hit were not slow in their next matches, and teams that had brought everybody to the hit mostly went back to the usual, so the app says neither. Buying after a lost pistol round and saving after a plant had too few rounds to say. Now all 169 plans name at least one thing that sets the opponent apart, and 153 name four.

## Set plays come back, reactions do not

`prep/playbook.ts` finds every team's set plays in its earlier matches on a map, then looks for them in its next match there (2,490 plays, 22,449 gun rounds, last 30% of matches; the rules were set on the 40–70% stretch).

| Set plays in the next match | Said | Came | For comparison |
|---|---|---|---|
| Rounds with a play the team had shown before | 11.6% | **12.0%** | other teams 5.4% |
| Plays seen at least once more in that match | | **44%** | other teams 29% |
| With its first two abilities out, more of the play followed | | **55%** | 23% without them |
| Rounds after a play had been shown in the same match | 16.6% | **23.7%** | before it was shown: said 9.5%, came 7.0% |
| On attack: the site the play went to most | | **53%** | the team's usual site 44% |

So a play is worth preparing for and worth calling out at the second ability, and once you have seen it today it is likelier still. It is only a hint at the site. Against the same team's other full buys in the same match it wins no more on attack (−4.6 ±4.8 points, then +0.2 ±4.4); on defence it may (+5.4 ±4.5, then +3.7 ±4.1), which is not proven, so the app does not say it. What a team throws for the hit itself hardly ever comes back as a set.

**How a team reacts is not a habit you can plan on.** Tested on the 40–70% stretch and left out: how early defenders rotate, how many come within 8 seconds of the hit, whether they move when two abilities go to the other site, how fast they retake, how far attackers stand off the site after the plant. A team's own past was no better than the usual of the map (correlation with its next match 0.07 or less). Where a team plants and where a player stands after the plant follow the map too: the usual spot was right more often than their own.

## Utility spots last, Operator timing does not

`prep/utility.ts` finds each team's spots in its earlier matches on a map, then looks at its next match there (last 30% of matches, every fourth team and side).

| Said about a team | Said | Next match |
|---|---|---|
| Ability in the same spot, plain count of 60% or more | 82% | **72%** |
| Ability in the same spot, our forecast of 60% or more | 80% | **79%** |
| Spots used clearly more than by other teams (others: 19%) | 40% | **47%** |
| Share of full buys with an Operator, distance from other teams | 15 points | **20 points** |
| When their Operator takes its first fight, distance from other teams | 16 points | **1 point** |
| How often it fights more than 25 m from a site, distance from other teams | 17 points | **2 points** |

So the app says "80% of their Operator fights come in the first 20 seconds" as something that happened, puts the usual next to it, and tells you not to plan on it. Who carries it does last: the player expected to have it had it in 82% of the Operator rounds (we said 66%, so the number on screen is on the careful side).

Where it sets up hardly lasts either. On defence, the likeliest place we name held their Operator in 26% of the next match's Operator rounds (we said 27%), the same as for any team on that map; on attack in 38% (we said 36%, any team 35%). So the page lists the places to check with a careful chance each, leans on what everybody's Operator does there, and says that their old spots are not a promise.

The Odin was tested the same way. How often a team buys it lasts (we said 18 points away from other teams, it was 27), and so does who carries it: the player we named had it in 96% of the next match's Odin rounds (we said 68%). When it fights and where it sets up do not. The strategist brings it up only for a team that buys it at least 10 points more often than others.

## Getting past a trap: what helps and what does not

`prep/clear.ts` looks at every time an attacker was the first to walk up to a defender's trap: 17,760 times. It compares only cases that were otherwise alike: as many alive on each side, and, depending on the question, the same trap, map, buy or time in the round. It calls something proven only if it is clear of chance and the earlier and the later half of the matches agree. The last four rows are about traps whose owner is alive with a defender close by.

| Compared with alike rounds without it | Rounds with it | Without | With | Held in both halves |
|---|---|---|---|---|
| The trap's owner is already dead, not another defender: first attacker in dies | 2,266 | 19% | **16%** | yes |
| The same: round won | 2,266 | 66% | **70%** | yes |
| Three or more go in close together: a first death is traded | 1,251 | 19% | **31%** | yes |
| The same: round won | 4,802 | 46% | 45% | no |
| A throw came down on the trap: first attacker in dies | 645 | 26% | 26% | no |
| The same: round won | 645 | 47% | 45% | no |

So the app says "kill the owner first" and "go in with three or more close", with these numbers. It shows the throws as what teams do, and says next to them that no throw is proven to save the first attacker.

## Holds, crosshairs, peeks, smokes and entries

`prep/positions.ts` asks of each player, on each map and side: from where, toward where, how far, and when? Then the same question as everywhere else here: is that the player, or just the map? Each one was predicted for later matches from the player's own earlier ones and compared with what others do there.

| Stayed with the player, so it gets a forecast | Followed the map, so it is shown as a count next to the usual |
|---|---|
| Where they set up | Where the crosshair points from a spot |
| Where they stand for the first smoke, both sides | Which area they peek |
| Where they stand as their team hits a site | Their way into a site |
| | Where they hold when a site is hit, and after a plant |

For crosshairs the plan therefore uses everybody's fights from that spot. Over 18,258 later fights it said the most likely direction would come 43% of the time, and it came 43%.

How a player fights does carry over. Gaps to others on the same agent, later matches:

| | Said | Came |
|---|---|---|
| Fights with nobody within 12 m, attacking | +12 points | **+15** |
| Same, less than others | −10 | **−10** |
| Sends an ability in just before the fight, attacking | +11 | **+12** |
| Fights from further away, attacking | +1.9 m | **+1.8 m** |
| First smoke later than others, attacking | +3.0 s | **+3.9 s** |

No holding spot won more rounds in both periods, on any of the steps, so the app never names a "best spot". Neither did Phantom against Vandal by distance.

**What the data does not have:** a crosshair track. "Crosshair" and "peek" here are the line and the distance between both players at the first hit of a fight; standing still before it counts as holding, walking into it as a peek. Where a smoke lands is not recorded either, only where the thrower stood, which way they looked, and when. The screen says both.

## Where does a throw come down?

GRID records who threw what, from where and which way they aimed. It does not say where it landed. `prep/flight.ts` works that out: it flies each throw through the measured map, with walls, floor, bounces and fuse, and fits speed, drop and bounce for each ability on the throws that hurt somebody in the first 70% of matches. Then it is asked where the throws of the last 30% came down, and the answer is compared with where the hurt players stood.

| Later throws that hurt somebody | Victim inside the worked-out circle | Within 2 m more | With only the aim and the usual distance |
|---|---|---|---|
| Hot Hands (648) | **66%** | 86% | 33% |
| Incendiary (319) | **66%** | 83% | 21% |
| Snake Bite (1,799) | **62%** | 84% | 24% |
| Special Delivery (324) | **60%** | 76% | 29% |
| Mosh Pit (44) | **55%** | 75% | 39% |
| Nanoswarm (199) | **54%** | 75% | 15% |
| Frag (253) | **54%** | 80% | 24% |
| Paint Shells (1,682) | **47%** | 66% | 20% |

Those later matches are 2026 series, logged five times a second. In the 2025 series a running thrower's position is up to a second old, so those landings are less sure.

Sova's Shock Bolt can be drawn and bounced in twelve ways, and the data does not say which. For 64% of the later hits one of the twelve explains the place and the time; by luck it would be 4%. The screen says for every throw how it knows: somebody was hurt there, worked out, the same throw hurt somebody another time, or only likely.

**What it says about the spike.** Over all teams, a throw onto the spike is 7 times as likely right after a defuse is started, and it comes down 3.4 s after the start (mostly 1.6 to 6.2). It hurt a defender in 80% of cases when the defuser stayed on, in 38% when they had let go. A quick tap does not draw it more often than a long one (11%), so "fake the defuse" is not advice here. And it is not a round winner: attackers won 70% of the rounds with such a throw, and 68% of rounds with the same time and players left.

## Picks and abilities last, results by character do not

| Checked on later matches | |
|---|---|
| The same pick on a map again, after once in a row | 68% |
| After four or five times in a row | 81% |
| After six or more | **84%** |
| Uses an ability more or less than others on the character: said 13 points | **came 10**, on the side said in 79% of 150 |
| Opens half of the rounds or more with the same ability from the same place | came again in 39% of rounds |
| Goes into a site with the same ability from the same place: counted in 43% | came again in 21% |
| Same favourite gun | 161 of 215 players |
| Wins more with one character than with their others | **did not carry over** (rounds −0.11, fights −0.01) |

So the plan uses picks, openers and ability habits, with the number that came true later. The way into a site is shown as film to learn from, with the 21% beside it. A player's win rate with a character is only a count.

## In a timeout, what should change?

A coach gets two 60-second timeouts a map and halftime. Two rulebooks we read ([VCT rules as published for ASCENT 2027](https://ascentlk.com/rulebook), [Esports World Cup 2026](https://cdn.esportsworldcup.com/resources/uploads/EWC_26_VALORANT_Rulebook_0f6e4b0cec.pdf)) set out when coach and players may talk; the first also keeps devices away from players and lets the coach use written or printed material. So `prep/today.ts` asks: when does what you saw today beat the plan made from earlier matches? Full-buy rounds only, latest 30% of matches.

| Seen in two rounds running | Plan alone says | Came again next round |
|---|---|---|
| An Operator on defence | 41% | **73%** |
| An Operator on attack | 22% | **62%** |
| A trap on the same site | 58% | **73%** |
| A hit on the same site | 46% | 44% |
| The same player in their first fight, attacking | 31% | 31% |
| A fake | 28% | 31% |
| Somebody staying far away from the hit | 32% | 37% |
| Their Operator in the same area | 45% | 49% |

So the rules on the card, chosen on the 40–70% stretch: for traps the plan counts as two rounds and every round of today counts as one. For the Operator only the last full-buy round counts: if they had it, the plan counts as one round, if not, as three (four on attack). The site they hit never moves the card, however often they hit it. When the card overruled the plan in the later matches:

| The card said | Rounds | Plan | Card | Came |
|---|---|---|---|---|
| Now expect a trap there | 1,569 | 35% | 65% | **61%** |
| Stop expecting a trap there | 1,055 | 63% | 35% | **38%** |
| Now expect their Operator on defence | 1,972 | 36% | 68% | **70%** |
| Stop expecting it | 411 | 55% | 42% | **39%** |
| Be ready for an Operator on attack | 587 | 17% | 58% | **50%** |
| Stop expecting it | 37 | 55% | 41% | 49%: too few rounds, so the card may not say it |

**When has a player's habit stopped?** A plan says "expect the first smoke of this player from here". What if it has not come from there today? `prep/spots.ts` follows every such place from round to round, full-buy rounds only. On the 40–70% stretch, three misses running was the first point after which a player was back clearly less than half the time. On the later matches, after three misses or more:

| Their place | Rounds | Plan | Back there |
|---|---|---|---|
| Where they throw the first smoke from | 89 | 58% | **25%** |
| Where they set up on defence | 121 | 58% | 49% |

So the card says "stop expecting it" for smokes and only "do not count on it any more" for a set-up, which is then a coin flip. It comes up in about one match in six. Habits of a whole team (which way into a site, which site on which buy) get no such line: after three misses they came back in 59% of the later rounds, and the plan had said 56%.

Two more things we checked. **The pause itself wins nothing we can measure:** the team that lost the last round wins the next one no more often after a timeout (+0.7 ±0.9 points earlier, −0.2 ±1.3 later, 4,890 timeouts found from the clock; the data does not say who called them). **Map win records do not last:** teams that had won 24 points more often on a map than overall won 4 points less often than overall there afterwards (105 cases, ±5), so the app shows no "best maps". Maps that get played are the ones neither team banned, which hides part of any real difference.

## Rounds like this one

Coaches and analysts asked for the [ggViz paper](https://arxiv.org/pdf/2107.06495) (Counter-Strike) said finding the relevant situations is the hardest part of going through matches. So `prep/moments.ts` keeps where everybody stood every two seconds up to the plant, and `src/moments.ts` searches a whole map's rounds in the browser in about 30 ms: same time (within 6 s), as many of them alive, somebody close to every place you marked.

Then we hid players and asked it to find them. One to three players nearest to the fight are shown, the rest are hidden, and only earlier matches are searched. Latest 30% of matches on each map:

| | Usual | "Close by" / nearest site | Search |
|---|---|---|---|
| Hidden attackers in the top three places (4,324) | 38% | 48% | **60%** |
| Site they hit, from the attackers seen (1,472) | 50% | 68% | **74%** |
| Hidden defenders in the top three places (4,732) | 36% | 19% | 41% |

It promised 57% for the first line and 77% for the second, so its percentages can be read as they are. For defenders it is only a hint, and the app says so; from defenders alone it guessed the site worse than "the nearest one" (59% against 66%), so the app does not show that. An opponent has rarely stood in exactly the same places before, so most rounds it finds are other teams'. Their own count double and are shown first.

Tried and dropped: walking distance around walls instead of straight lines (no better), and a team's own earlier pistol rounds as a guide to its next pistol (no better than the map's usual).

## Calling a match before it happens

"Call the match" plays back a real match and speaks first. Two things decide together what it says.

**A trained model** (`src/net.ts`, `prep/net.py`), a small transformer with 1,012,625 weights. It reads the ten players (where they were last seen, from where, agent, gun, worth of their gear, damage taken and dealt, the spike), the latest abilities and kills, the state of the round and which sites this team hit before, and gives a chance to every place on the map for every player, to each site, and to a hit within ten seconds. It was trained on a laptop, one block of matches after the other: whatever it says about a match comes from a version that saw only earlier ones. PyTorch trains it, plain TypeScript runs it, and a test holds the two against each other. Three sizes were tried on the 40–70% stretch: this one beat a model a third as big, and one three times as big began to learn its matches by heart.

**A search through earlier matches.** `src/ahead.ts` takes where everybody was last seen, finds the earlier moments on that map in which a player stood there, came from there and had teammates and opponents in similar places, and looks at where those players were ten seconds later. The site comes from whole rounds that looked like this one, minus a little for each defender standing close to it.

The model counts for 80% of a player's next place, 60% of the site and 90% of the hit; the 40–70% stretch of matches chose that. Without a trained model the search does it alone. The app sees all ten players, as an observer or a coach watching back does; a player in the match sees less.

Two things keep it honest. It uses only matches played before this one, and says so when there are fewer than 20 on the map. And within the round it reads only what had been logged by that second: the feed has gaps, and the replay already walks a player toward their next sighting, so using the replay's positions would have given the future away. Tests change what comes later, and the calls must not move.

Latest 30% of matches, which neither the training nor any setting had seen (`node prep/ahead.ts` repeats this). "Search alone" is what the app did before it had the model:

| Which site they hit, called | Calls | Right | It said | Search alone | Their usual site | Nearest site |
|---|---|---|---|---|---|---|
| In the first 10 s | 477 | **66%** | 72% | 66% | 49% | 54% |
| 10 to 30 s in | 752 | **74%** | 78% | 72% | 48% | 62% |
| 30 to 50 s in | 400 | **81%** | 81% | 75% | 47% | 64% |
| Later | 202 | **88%** | 89% | 83% | 50% | 77% |

| Where a player is ten seconds later (17,887 calls) | Right | Search alone | Simplest guess |
|---|---|---|---|
| First place named | **49%** (it said 50%) | 43% | 36% they stay where they are |
| One of the three places named | **83%** | 77% | 65% the three nearest places |
| Calls drawn as sure ones | **66%** of 6,091 (it said 67%) | 69% of 2,409 | |
| After the plant, first place named (2,612 calls) | **52%** (it said 54%) | not called | 39% they stay where they are |

"They hit a site in the next ten seconds": said 2%, came 1%; said 26%, came 26%; said 76%, came 74%. Where a defender sets up is the model in the next section: one of its three places is right 62% of the time, the usual three 47%.

For the site, the model adds most from about 30 seconds on; before that it is hardly better than the search alone, and it promises 4 to 6 points too much.

So the site is worth listening to, and a single player's next step is a lean, not a promise. A call is only made when somebody has just been seen, because the feed can go quiet for ten seconds; a call nobody can check is not scored. Tried and dropped: earlier rounds of the same match, the team's own rounds counting more, who carries the spike, and utility. None made the search better.

## How good are the predictions?

Every match is predicted from earlier matches only, in date order (`prep/predict.ts`). Settings were chosen on the 40–70% stretch; the numbers below are the last 30% (622 maps from 26 Feb 2026), which no choice was based on. The app shows the live table under **My reads**.

| Prediction | Right | What it has to beat |
|---|---|---|
| Which site (rounds that ended in a plant, paused about 12 s before it, from only what a defender could see) | **83.3%** | 73.6% following their utility, 47.3% the team's usual site |
| Same, at a fixed 20 s into the round | 61.2% | 46.9% the team's usual site |
| Direction of the next gun fight, within 30° | **60.0%** | 45.1% from the callout alone |
| Exact callout where a defender sets up | 32.8% (top three: 61.6%) | 28.9% usual for that agent |
| Exact callout 10 s later | 39.3% (top three: 72.5%) | 34.7% "stays put" |
| Who wins a gun fight | 57.6% | 56.4% from the guns alone |
| Strategy of the next attack | 28.5% | 28.3% the most common one: **no real skill** |

What we learned, including what did not work: a player's own past added **nothing measurable** to the next-10-seconds and aim predictions once the exact spot, agent, heading and teammates were known. It helps a little for setups, where earlier rounds of the same match help most. A player's record with one particular gun did not predict who wins, so the app only calls a gun better when luck is unlikely, and says so.

Two more habits joined the forecast for the game plan, set on the 40–70% stretch and checked on the last 30%: the way into a site (said 74%, came true 78%) and where they stand after a plant (never strong: no team reaches 70%). How much early utility a team uses and how often it buys an Operator carry over to the next match (errors 7 to 10% smaller than guessing the map's average); its timing does a little (3.5%). Win rates per site do not, so the plan never says "their B is weak".

Habit sentences show their sample size. Decks use the team's last 16 games on the map.

## What the fact checker cannot do

It catches wrong numbers, names and places, thrown-out advice and claims without evidence. It does not catch bad reasoning. On the first full plan, a 4-billion-parameter model on a laptop wrote "stay 10 m apart" from evidence that says "within 10 m", and invented habits for its own team. The 27-billion model's first plans with crosshairs told players to throw an ability at the place a defender watches, which is where their own team comes from, instead of the place the defender stands. Those mistakes are now checked for, and the small model no longer composes calls, but it can still explain a true thing badly. The 169 plans of 25 December were written before the checker knew which character has which ability: 10 of their 1,856 calls give one to a player who does not have it. New calls are refused for that. That is why each call shows its evidence and its rounds, and why the plan without AI is always there to compare.

## Data licence

The GRID data is licensed only for this hackathon. This repository contains no data. `local-data/` (round replays, decks, plans, rasters built from the data, the judges' demo) is git-ignored. Run `git ls-files | grep -Ei '\.(zst|jsonl)$|local-data|stl-grid-data'` before pushing: it must print nothing.

## Built with

- TypeScript for both the data prep (run directly by Node 24) and the app (Vite).
- **WebStorm 2026.3** (JetBrains): its inspections over the whole project (176 findings read, 23 fixed) and the run configurations in `.run/`. What it found and what was done about it: [docs/jetbrains.md](docs/jetbrains.md). How WebStorm, Junie and Claude Code worked together: [AI_SHOWCASE.md](AI_SHOWCASE.md).
- [three.js](https://threejs.org) (MIT) for the 3D map. The figure and its movements come from the [Universal Animation Library](https://quaternius.com) by Quaternius (CC0), thinned out for the browser.
- Claude Code as the coding agent.

## Licence

MIT, Boopathi Raja. See [LICENSE](LICENSE).

Bull Run is an independent project made for a hackathon. Riot Games does not endorse or sponsor it. VALORANT is a trademark of Riot Games, Inc.
