# What the JetBrains tools did here

## WebStorm 2026.3.2: inspections over the whole project

Run from the command line, so anyone with WebStorm can repeat it (close WebStorm first):

```
webstorm64.exe inspect <project> <project>\.idea\inspectionProfiles\Project_Default.xml <output folder> -v2
```

**25 Dec 2026, first run with WebStorm's own settings: 176 findings** (133 in the code, 43 about grammar and style in comments and in this repository's texts). Every one of the 133 was looked up in the code.

| | Findings | What they were |
|---|---|---|
| Fixed | 23 | The round search took a time it never used. Two functions nobody called. "Which place is nearest" was written twice, once for the data prep and once for the app. The 3D figures' speeds were divided by 1. Six fields that never change are now read-only. Five search patterns are shorter. |
| Left, for a reason | 7 | Two variables called `y` that really hold what they should, an `await` that is not needed because the promise is returned, a local `http://` address, a helper used only by a fake server in a test, one line that two screens share. |
| Switched off | 146 | Checks that misread the page templates (`${...}` inside HTML and CSS), call styles unused that a template uses, or take our `$` for jQuery. The grammar check is off as well. |

The second run, with those checks switched off, shows the 7 that are left. The switched-off list is in `.idea/inspectionProfiles/Project_Default.xml`.

## WebStorm 2026.3.2: its MCP server, for inspections while it is open

**26 Dec 2026.** With the project open and Settings > MCP Server switched on, WebStorm's `lint_files` checked the seven files the "habit has stopped" change touched: nothing found. Over all 78 code, style and page files it showed six notes, all from the list of seven above. A file with planted mistakes was tried first, to be sure that "nothing" means nothing: the unused constant was found, the wrong return type was not. So `npx tsc --noEmit` stays the type check. Later that day it checked the ten files of the judges' demo (`npm run demo`): nothing found.

**26 Dec 2026, evening, the simpler layout.** `lint_files` over the 11 TypeScript files the new menu, matchup bar and overview touched, one file at a time: nothing found. (All 11 in one call ran into the time limit.)

**27 Dec 2026, the measured map and the Spots screen.** `lint_files` over the 15 new or changed TypeScript files: one note, on a loop in `prep/nooks.ts` that was harder to read than it had to be. Rewritten.

**27 Dec 2026, the walk into a site.** `lint_files` over the nine changed TypeScript files (`prep/nooks.ts`, `prep/mapcheck.ts`, `src/walk.ts`, `src/walkview.ts`, `src/nooks.ts`, `src/gameplan.ts`, `src/plan.ts`, `src/stage.ts`, `tests/nooks.test.ts`), warnings and up: nothing found. A few lines in `src/walkview.ts`, `src/nooks.ts`, `src/gameplan.ts` and the tests changed later that day, with WebStorm closed, and were not inspected again.

## Junie 26.12.2 (command line): the "this habit has stopped" line on the timeout card

**26 Dec 2026.** Junie wrote the card's side of it from a written brief: the rule that counts misses (`stopped` in `src/today.ts`), what the card then says, the tick button with three states and the replay of past matches (`src/timeout.ts`), and four tests. It took 16 minutes in one run and passed the type check and all tests. How many misses it takes was measured separately (`prep/spots.ts`), because Junie never sees the match data.

It worked in a copy of the code that has no match data in it or beside it. Its session log was checked afterwards: 11 commands, all of them checks and diffs, and no path outside that copy.

Changed in review: in a replay, where nothing can be ticked, the note now explains the × instead of talking about a second click; a stopped row is coloured like the other rows that changed; the rule was added to the printed card.

## Project settings kept in the repository

- `.run/`: run configurations for the app, the tests and the data prep.
- `.idea/`: the GRID data and everything built from it (`local-data/`) are excluded folders, so WebStorm neither indexes nor searches them.
- `.aiignore` and `.junie/AGENTS.md`: the JetBrains AI tools are told to stay out of the licensed data, and unattended runs belong in a copy of the code that has no data in it.

**28 Dec 2026, "After the plant" and "Characters".** The command-line inspection again, over the whole project, with WebStorm closed (3 min). Three new findings, all in that night's code and all fixed: the search for the nearest floor was written a second time in `src/flight.ts` (now `closest` in `src/relief.ts`), the rule for which agent a player really used a second time in `prep/agents.ts` (now `played` in `prep/utility.ts`), and one variable was not needed. After the two rewrites the built files were the same, byte for byte.

**28 Dec 2026, evening, the finished project.** The command-line inspection once more, WebStorm closed (2.5 min). No copied code is left. Ten notes, each looked up, nothing changed. Five are from the list of seven above; the shared line that made up the other two no longer shows. Five are false alarms that were there the night before too: four about the stand-ins for browser parts in Junie's test (`tests/today.test.ts`), one about a text in `src/demo.ts` that is looked up by the screen's name.
