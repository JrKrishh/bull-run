// Full prep: extract every VALORANT series (in parallel, cached), then build maps, habits and decks, measure the maps and find their spots.
// Usage: node prep/build.ts [--quick] [--extract-only | --aggregate-only] [--jobs 6]
// --quick reads only the events Cloud9 played in: everything works, with fewer teams and a less experienced model.
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { DATA_DIR, parseCsv } from './grid.ts';
import { aggregate } from './aggregate.ts';

const args = process.argv.slice(2);
const jobs = Number(args[args.indexOf('--jobs') + 1]) || Math.max(1, availableParallelism() - 2);
const OUT = path.resolve('local-data');
const GAMES = path.join(OUT, 'games');
const DONE = path.join(GAMES, '.done-v4'); // bump when extract.ts changes what it writes

async function extractAll() {
  mkdirSync(DONE, { recursive: true });
  let series = parseCsv(readFileSync(path.join(DATA_DIR, 'val', 'series.csv'), 'utf8'));
  if (args.includes('--quick')) { const theirs = new Set(series.filter(s => s.teams.includes('Cloud9')).map(s => s.event)); series = series.filter(s => theirs.has(s.event)); }
  const todo = series.filter(s => !existsSync(path.join(DONE, s.series_id)) && existsSync(path.join(DATA_DIR, s.file)));
  console.log(`series: ${series.length}, to extract: ${todo.length}, jobs: ${jobs}`);
  let next = 0, ok = 0, fail = 0;
  const t0 = Date.now();
  const worker = async () => {
    while (next < todo.length) {
      const s = todo[next++];
      const code = await new Promise<number>(res => {
        const p = spawn(process.execPath, ['prep/extract.ts', s.series_id, GAMES, s.event], { stdio: ['ignore', 'pipe', 'pipe'] });
        let err = '';
        p.stderr.on('data', d => (err += d));
        p.on('close', c => { if (c) console.error(`FAIL ${s.series_id}: ${err.split('\n').slice(-6).join(' | ')}`); res(c ?? 1); });
      });
      if (code === 0) { ok++; writeFileSync(path.join(DONE, s.series_id), ''); } else fail++;
      if ((ok + fail) % 25 === 0) console.log(`${ok + fail}/${todo.length} done (${fail} failed), ${((Date.now() - t0) / 60000).toFixed(1)} min`);
    }
  };
  await Promise.all(Array.from({ length: jobs }, worker));
  console.log(`extracted ${ok}, failed ${fail}, games on disk: ${readdirSync(GAMES).filter(f => f.endsWith('.json')).length}`);
}

/** The data's own list of games against what is on disk. Left out on purpose: second feed sessions and games of fewer than ten rounds. */
function missing() {
  const listed = parseCsv(readFileSync(path.join(DATA_DIR, 'meta', 'games.csv'), 'utf8')).filter(g => g.title === 'val' && g.session === '1' && Number(g.team1_score) + Number(g.team2_score) >= 10 && existsSync(path.join(DONE, g.series_id)));
  const gone = listed.filter(g => !existsSync(path.join(GAMES, `${g.series_id}-${g.game_number}.json`))); console[gone.length ? 'warn' : 'log'](`games listed in the data: ${listed.length}, missing here: ${gone.length}${gone.length ? ` (${gone.slice(0, 10).map(g => `${g.series_id}-${g.game_number}`).join(', ')})` : ''}`);
}

// Callout names and minimap orientation (community table built from the game's files; no Riot art is used).
async function fetchCallouts() {
  const f = path.join(OUT, 'ref', 'valorant-api-maps.json');
  if (existsSync(f)) return;
  mkdirSync(path.dirname(f), { recursive: true });
  try {
    const res = await fetch('https://valorant-api.com/v1/maps');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    writeFileSync(f, await res.text());
  } catch (e) { console.warn(`could not fetch callout names (${e}); maps will have no place names`); }
}

if (!args.includes('--aggregate-only')) { await extractAll(); missing(); }
/** On their own, because they need more memory than Node gives a program by itself. */
const step = (file: string) => new Promise<void>((ok, no) => spawn(process.execPath, ['--max-old-space-size=8000', file], { stdio: 'inherit' }).on('close', c => (c ? no(new Error(`${file} failed`)) : ok())));
if (!args.includes('--extract-only')) { await fetchCallouts(); await aggregate(OUT); await step('prep/shape.ts'); await step('prep/nooks.ts');
  await step('prep/throws.ts'); await step('prep/flight.ts'); await step('prep/utility.ts'); await step('prep/after.ts'); await step('prep/agents.ts'); }   // what was thrown, how it flies, where it came down; and what each character does
