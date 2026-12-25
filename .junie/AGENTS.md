# Read the Round: notes for Junie

Read `CLAUDE.md` in the project root first: it has the layout and the rules of the project. These come on top.

## Never
- Never open, copy, print or upload anything under `local-data/` or `../stl-grid-data`. It is licensed GRID data.
- No Brave mode in this folder: it skips the `.aiignore` question. An unattended run (`junie --task`) works in a
  second copy of the code that has no data in it or beside it: `git worktree add -b junie ~/junie/read-the-round`.
- Do not commit and do not push. Leave the change in the working tree for review.
- Do not add packages. The app has one dependency (`three`).

## How to work
- Node 24 runs the TypeScript as it is; there is no build step for `prep/` and `server/`.
- Checks: `npx tsc --noEmit`, then `npm test`. Both must pass. Tests that need the data skip themselves without it.
- Write the test first when you fix a bug: `tests/` has one file per part of the app.
- Keep a change as small as the task. No new abstractions for something used once.
- A number the app prints comes from counted rounds. Never write one into the text by hand.
