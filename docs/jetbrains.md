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

## Project settings kept in the repository

- `.run/`: run configurations for the app, the tests and the data prep.
- `.idea/`: the GRID data and everything built from it (`local-data/`) are excluded folders, so WebStorm neither indexes nor searches them.
- `.aiignore` and `.junie/AGENTS.md`: the JetBrains AI tools are told to stay out of the licensed data, and unattended runs belong in a copy of the code that has no data in it.
