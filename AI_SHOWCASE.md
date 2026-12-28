# Junie built a feature about data it was never allowed to see

*How WebStorm and Junie were used to build Bull Run. For the bonus prize, Best AI-Powered Workflow Story. By Boopathi Raja, a team of one.*

Bull Run studies an opponent's past VALORANT matches and writes a game plan for the next one. I decide what it should do, and AI tools write the code. That goes wrong quickly if nobody checks the AI, so the work is split:

| Who | Job |
|---|---|
| **Junie 26.12** (command line) | Built one whole feature with its tests, in a copy of the project that holds no match data. |
| **WebStorm 2026.3** | Read the code the AI tools had written. Full inspections from the command line, and changed files through its MCP server. |
| Claude Code | Wrote most of the code, from my directions. Also wrote Junie's brief and reviewed what came back. |
| Me | What to build, what to drop, and what goes public. On the first day this was a quiz about opponents. I asked for a strategist instead. |

## First, keep the data away from the agents

The match data is licensed for this hackathon only. An agent that can open every file can also print one or send it somewhere. So three things went into the repository before any JetBrains AI tool did any work:

- [`.idea/`](.idea/read-the-round.iml) marks the data folder as excluded. WebStorm does not index or search it.
- [`.aiignore`](.aiignore) lists the data for the JetBrains AI tools.
- [`.junie/AGENTS.md`](.junie/AGENTS.md) holds Junie's rules: what it may never open, no new packages, no commits, and the two checks that must pass.

That was still not enough. Junie asks before it opens a file listed in `.aiignore`, but in Brave mode it does not ask. So for a run with nobody watching, Junie got its own copy of the code, with no data in it or next to it:

```
git worktree add -b junie ~/junie/read-the-round
```

Its first task was a single question: what must you never open, and which two checks must pass? It answered both correctly and changed no files. Then it got real work.

## The feature: when has a habit stopped?

A plan says "expect this player's first smoke from here". Today it has not come from there. When should the team stop waiting for it?

The answer has to be counted from the matches, so that part was done outside Junie, in [`prep/spots.ts`](prep/spots.ts). After three misses in a row, in later matches:

| The player's habit | The plan said | They went back to it |
|---|---|---|
| Where they throw their first smoke from (89 rounds) | 58% | **25%** |
| Where they set up on defence (121 rounds) | 58% | 49% |

A smoke spot can be dropped. A set-up spot has become a coin flip. The app has to say those two things differently.

Junie never got the matches. The brief gave it the rule, the shape of the data and the exact sentences the coach should read. Three parts of the brief did most of the work:

> In a round `key` means they were there, `!key` means they had the chance and were somewhere else, neither means nobody saw it. A round without either does not count and does not break a run.

> Tests in tests/today.test.ts, on invented data only: runs, unseen rounds, the wrong side, null `F.today.spots`, both wordings, the order of the lines, and that existing behaviour is unchanged.

> [...] tell me what you changed, what you decided yourself and what you could not check.

## What Junie did in 16 minutes

This comes from its session log.

1. It read the rules and the files involved, and checked that the data folder really was not there.
2. It wrote three tests first and ran them. All three failed, as they should: the rule did not exist yet.
3. It wrote the rule. This is its code, and it is still in the app unchanged:

   ```ts
   export function stopped(spots: TodaySpot[], F: ForecastFile, side: Side, seen: string[][]) {
     return spots.filter(s => (s.kind === 'smokeAtk' ? 'atk' : 'def') === side).map(spot => {
       let yes = 0, n = 0, misses = 0;
       for (const r of seen) { if (r.includes(spot.key)) { yes++; n++; misses = 0; } else if (r.includes(`!${spot.key}`)) { n++; misses++; } }
       return { spot, yes, n, misses, stopped: F.today.spots != null && misses >= F.today.spots.after };
     });
   }
   ```

4. It looked for trouble the brief had not mentioned. In code nearby it saw habit names with a `|` in them, and the old click handler cut its text at every `|`. A click would have been stored under half a name. Junie put a `|` into its test names and fixed the handler. We counted later: none of the 2,825 names on the cards has one. That is the price of working without the data, and here it was one line of extra care.
5. It added a fourth test that clicks a button through its three states and replays a past match.
6. It ran the type check and all the tests. Clean: 159 passed, and one was skipped because it needs the data.

The most useful line was the last one of its report: *"The data-dependent test and visual browser appearance were not checked."* That told us where to look.

## What the review changed

Claude Code read the change, ran the checks again and went through Junie's session log: 11 commands, all of them checks and diffs, and no path outside the copy. Then the feature was tried in the app on real matches. Three things changed:

- In a replay nothing can be clicked, but the help text still talked about "a second click".
- A stopped row had no colour, although other rows that change do.
- The printed card did not have the rule. The brief had forgotten it, so that one was our mistake.

The result is commit [`508aad7`](https://github.com/JrKrishh/bull-run/commit/508aad7).

## WebStorm reads what the AI wrote

WebStorm can inspect a whole project without opening a window, so anyone who has it can repeat this:

```
webstorm64.exe inspect <project> <project>\.idea\inspectionProfiles\Project_Default.xml <output folder> -v2
```

**The first run, 25 December: 176 findings.** 43 were about grammar in comments and texts. The other 133 were in the code, and each one was looked up.

- **23 were fixed** ([`5d38906`](https://github.com/JrKrishh/bull-run/commit/5d38906)). The round search asked for a time and never used it. "Which place is nearest" was written twice. Two functions had no caller.
- **7 were left**, each for a reason.
- **146 were switched off**, because those checks misread HTML inside TypeScript or were about grammar. The list is in the committed [profile](.idea/inspectionProfiles/Project_Default.xml), so the next run shows only what matters.

**While working, from 26 December.** With WebStorm open, its MCP server let Claude Code ask for an inspection of the files it had just changed. Before trusting a "nothing found", we gave it a file with two planted mistakes. It caught the unused constant and missed the wrong return type. So the TypeScript compiler stayed in the routine next to it.

**Again after a long night, 28 December: 3 new findings.** Two new screens had been written overnight. In two places the AI had written something the project already had: the search for the nearest floor, and the rule for which character a player really used. Both now exist once.

Both full runs found the same weakness: the AI tools had written something twice. The tests cannot see that, because both copies work. WebStorm can.

**Once more over the finished project, 28 December in the evening.** No copied code any more. Ten notes were left, and each was looked up: five are from the seven left on the first run, and five are false alarms. Four of those are about the stand-ins for browser parts in the test Junie wrote.

The app, the tests and the data prep also have WebStorm run configurations in [`.run/`](.run).

## See it in the demo

The feature Junie built is on the timeout card, with real rounds behind it:

1. Open [bull-run-demo.pages.dev](https://bull-run-demo.pages.dev) and set the map to **Split**.
2. On the game plan, open **Timeout** and press **They defend**.
3. In the list beside it, choose the replay against FlyQuest Red from May 2026.
4. Press **Next round** seven times. After the third miss in a row the row says "stopped", and the card tells you what to stop expecting.

## What I would do again

1. **Give the agent a copy without the secret**, not only a rule about the secret.
2. **Count first, then write the brief.** Junie needed the rule and the shape of the data. It did not need the data.
3. **Ask what it could not check.** The review starts there.
4. **Read the noisy checks once, switch them off, and commit that list.**
5. **Test the checker** with a mistake you planted yourself.

The app treats its own AI the same way. A language model writes the calls in a game plan, and code checks each one against the evidence. In its latest run it wrote 2,002 calls, and 179 were thrown away.

## What this story does not claim

- The first version, on 24 December, was built before WebStorm and Junie came in. They joined the next night.
- Junie built one feature. Most of the code was written with Claude Code.
- JetBrains Air was not used.

The full log, with dates: [docs/jetbrains.md](docs/jetbrains.md). The app: [bull-run-demo.pages.dev](https://bull-run-demo.pages.dev), open until 3 February 2027.
