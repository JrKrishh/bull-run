// The judges' demo: one real series on two maps, as plain files that need no server. It packs only the matches those game
// plans rest on. What the app would count from every team's matches is worked out here, and only the results go in; so
// does what the trained model says, never the model. Writes local-data/demo/ (git-ignored). `npm run demo`
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { netsIn } from './ahead.ts';
import { loadCallouts, rounds, sitesOf, type Callout } from './round.ts';
import { loadMomentFiles } from './train.ts';
import { packFor, planFor } from '../server/strategist.ts';
import { callTimes, ENOUGH, known, say, type Said } from '../src/ahead.ts';
import { five, often, places, plantsOf, type After } from '../src/after.ts';
import { ofKey, ways, type Characters, type Phase, type UsedFile, type Way } from '../src/agents.ts';
import { context, rules, SAID } from '../src/coach.ts';
import type { Deck, ForecastFile, GameFile, Index, NookFile } from '../src/data.ts';
import { plainPlan } from '../src/gameplan.ts';
import { ROW, STEP, zones, type Moments } from '../src/moments.ts';
import { ask, placeIn, standing } from '../src/net.ts';
import { playbook } from '../src/playbook.ts';
import { abilitiesOf, BUYS, clearing, clearKey, forGun, operator, readyKey, SORTS, type Utility } from '../src/utility.ts';

/** Cloud9 GC against SEN Otters, 17 August 2026: the first and the third map of the series. */
const TEAMS = ['3429', '55796'], MAPS = ['lotus', 'split'];
/** More matches than this is no small excerpt any more: stop. */
const MOST = 25;
export interface Packed { all: number; packed: number; maps: Record<string, { all: number; packed: number }> }

const OUT = path.resolve('local-data'), DEMO = path.join(OUT, 'demo'), read = <T>(f: string): T => JSON.parse(readFileSync(path.join(OUT, f), 'utf8'));
const short = (_: string, v: unknown) => (typeof v === 'number' && !Number.isInteger(v) ? +v.toFixed(10) : v);   // shorter ones tip a percentage over now and then

/** Positions of the packed matches only. The others keep their place in the list, empty: a match's number says how many came before it. */
export function fewMoments(M: Moments, ids: Set<string>): Moments {
  const mine = new Set(M.games.flatMap((g, i) => (ids.has(`${g[0]}-${g[1]}`) ? [i] : []))), kept = M.rounds.filter(r => mine.has(r.g)), at = new Uint8Array(kept.reduce((a, r) => a + r.k * ROW, 0)); let from = 0;
  const rounds = kept.map(r => { at.set(M.at.subarray(r.from * ROW, (r.from + r.k) * ROW), from * ROW); const q = { ...r, from }; from += r.k; return q; }), names = new Set(kept.flatMap(r => [r.atk, r.def]));
  return { min: M.min, games: M.games.map((g, i) => (mine.has(i) ? g : ['', 0, ''])), teams: Object.fromEntries(Object.entries(M.teams).filter(([id]) => names.has(id))), rounds, at };
}
/** What the Playbook shows for these teams, counted from everybody's matches: every side, ability, buy and choice of matches, for all five players at any time. */
export function fewUtility(U: Utility, ids: Set<string>, teams: string[], cs: Callout[]): Utility {
  const mine = new Set(U.games.flatMap((g, i) => (ids.has(`${g.id}-${g.n}`) ? [i] : []))), none = U.games.findIndex((_, i) => !mine.has(i)), names = new Set([...mine].flatMap(i => U.games[i].teams)), ready: Record<string, unknown> = {};
  for (const team of teams) {
    const their = U.games.filter(g => g.teams.includes(team)), picks = [{ last: 16 }, { last: 5 }, {}, ...[...new Set(their.map(g => g.patch))].map(patch => ({ patch }))];
    for (const side of ['atk', 'def'] as const) for (const pick of picks) {
      const q = { team, side, who: null, from: -99, to: 999, ...pick }; ready[readyKey('set', { ...q, buy: 'all' })] = playbook(U, q);
      for (const buy of ['all', ...BUYS] as const) { ready[readyKey('op', { ...q, buy })] = operator(U, { ...q, buy }, sitesOf(cs)); ready[readyKey('odin', { ...q, buy })] = operator(forGun(U, 'odin'), { ...q, buy }, sitesOf(cs)); for (const [sort] of SORTS) ready[readyKey(sort, { ...q, buy })] = abilitiesOf(U, { ...q, buy }, sort); }
      if (side === 'def') for (const buy of ['all', ...BUYS] as const) for (const k of ready[readyKey('trap', { ...q, buy })] as ReturnType<typeof abilitiesOf>) for (const s of k.spots) { const key = clearKey(team, s); if (!ready[key]) { const c = clearing(U, team, s); ready[key] = { ...c, throws: c.throws.map(t => ({ ...t, seen: t.seen.filter(([r]) => mine.has(U.rounds[r].g)) })) }; } }
    }
  }
  return {
    teams: Object.fromEntries(Object.entries(U.teams).filter(([id]) => names.has(id))), abilities: U.abilities, games: U.games.map((g, i) => (mine.has(i) ? g : { id: '', n: 0, date: '', patch: '', teams: ['', ''], names: [], agents: [] })),
    rounds: U.rounds.map(r => (mine.has(r.g) ? r : { g: none, n: 0, atk: 0, buy: [] as unknown as Utility['rounds'][number]['buy'], op: [-1, -1] })), fights: [], casts: new Int16Array(0), ready,
  };
}
/** The spots with the counts of these teams only; what all teams did stays a number. */
export const fewNooks = (f: NookFile, teams: string[]): NookFile => { const only = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).filter(([id]) => teams.includes(id))); return { ...f, teams: only(f.teams), spots: f.spots.map(s => ({ ...s, t: only(s.t) })) }; };
/** Plants and what was thrown at them, of the packed matches only. What the check says about timing stays a number from all of them. */
export function fewAfter(A: After, ids: Set<string>, of: string[]): After {
  const g = new Map(A.games.flatMap((q, i) => (ids.has(`${q.id}-${q.n}`) ? [i] : [])).map((i, k) => [i, k])), p = new Map(A.plants.flatMap((q, i) => (g.has(q.g) ? [i] : [])).map((i, k) => [i, k])), names = new Set([...g.keys()].flatMap(i => A.games[i].teams)), ours = new Set(of.flatMap(t => five(A, t).names)), sites = [...new Set(A.plants.map(q => q.site))].sort();
  // Where things are thrown at the spike from needs everybody's matches: counted here, with the names of these ten players only.
  const ready = { often: often(A, null), plants: Object.fromEntries(sites.map(s => [s, plantsOf(A, { team: null, site: s }).length])), places: sites.flatMap(s => places(A, plantsOf(A, { team: null, site: s }))).filter(q => q.n >= 2 || q.who.some(([n]) => ours.has(n))).map(q => ({
    ...q, teams: [], who: q.who.map(([n, c]): [string, number] => [ours.has(n) ? n : '', c]), seen: q.seen.flatMap(([i, n, t]): [number, number, number][] => (g.has(i) ? [[g.get(i)!, n, t]] : [])), show: { ...q.show, p: p.get(q.show.p) ?? -1 } })) };
  return { ready, teams: Object.fromEntries(Object.entries(A.teams).filter(([id]) => names.has(id))), games: [...g.keys()].map(i => A.games[i]), plants: [...p.keys()].map(i => ({ ...A.plants[i], g: g.get(A.plants[i].g)! })), throws: A.throws.flatMap(t => (p.has(t.p) ? [{ ...t, p: p.get(t.p)! }] : [])), check: A.check, own: Object.fromEntries(of.map(t => [t, (A.own?.[t] ?? []).filter(([n]) => ours.has(n))])) };
}
/** What "Characters" shows of these five on this map, for every character, side, stretch and site; the rounds to watch are the packed ones. */
export function fewUsed(F: UsedFile, ids: Set<string>, sites: string[]): UsedFile {
  const mine = F.games.map(g => ids.has(`${g.id}-${g.n}`)), ready: Record<string, Way[]> = {};
  for (const k of new Set(F.used.map(u => `${u[0]} ${u[1]}`))) { const [who, agent] = [+k.slice(0, 1), k.slice(2)]; for (const side of ['atk', 'def'] as const) for (const phase of ['open', 'in', 'after'] as Phase[]) for (const site of ['', ...sites]) { const l = ways(F, { who, agent, side, phase, site: site || undefined }); if (l.length) ready[ofKey(who, agent, side, phase, site)] = l.filter((w, i) => i < 12 || w.k >= 2).map(w => ({ ...w, seen: w.seen.filter(q => mine[q[0]]) })); } }
  return { games: F.games.map((g, i) => (mine[i] ? g : { id: '', n: 0, date: '', team: { id: '', name: '' }, opp: '' })), used: [], of: {}, ready };
}
/** What "Call the match" says about `team` in this match, at every moment it stops at. The same steps as in src/match.ts. */
export function callsOf(g: any, M: Moments, cs: Callout[], team: string, netOf: ReturnType<typeof netsIn>): NonNullable<GameFile['calls']>[string] | null {
  const before = M.games.findIndex(q => q[0] === g.seriesId && q[1] === g.gameNumber); if (before < ENOUGH) return null;
  const zone = zones(M, cs), sites = sitesOf(cs), net = netOf(g.map, before), place = net && placeIn(net, g.map, { zone, min: M.min, sites }, cs.length), at: Record<string, Record<string, Said>> = {};
  for (const { r, A, D } of rounds(g)) {
    const R = M.rounds.find(q => q.g === before && q.n === r.n); if (!R) continue; const slots = [...A, ...D], b4 = standing(M, g, r as any, before, slots); at[r.n] = {};
    for (const t of callTimes(r, place ? r.len - 1000 : Math.min(R.k * STEP * 1000, 95000))) {
      const s = say(M, R, known(M, r, slots, t), r.atk === team ? 'atk' : 'def', sites, team, before, zone, net && place ? ask(net, place, g, r as any, t, b4) : null);
      at[r.n][t] = { moves: s.moves.map(m => ({ ...m, to: m.to.slice(0, 3).map(({ z, p }) => ({ z, p })) })), hit: s.hit && { ...s.hit, found: { like: [], usual: [] as unknown as Float64Array, seen: s.hit.found.seen, sites: s.hit.found.sites } } };
    }
  }
  return { model: !!place, at };
}

/** Working out what "Call the match" says takes nearly all of the time. `--same-calls` takes it from the demo that is there: only when the matches, the positions and the model are the same as then. */
async function pack(same = process.argv.includes('--same-calls')): Promise<void> {
  const kept = new Map<string, GameFile['calls']>(), dir = path.join(DEMO, 'data/games'); if (same) for (const f of readdirSync(dir)) kept.set(f.replace('.json', ''), (JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as GameFile).calls);
  await (await import('vite')).build({ mode: 'demo', base: './', logLevel: 'warn', build: { outDir: DEMO, emptyOutDir: true } });
  const put = (f: string, o: unknown) => { const to = path.join(DEMO, 'data', f); mkdirSync(path.dirname(to), { recursive: true }); if (o instanceof Uint8Array) writeFileSync(to, o); else writeFileSync(to, JSON.stringify(o, short)); }, copy = (f: string) => { const to = path.join(DEMO, 'data', f); mkdirSync(path.dirname(to), { recursive: true }); copyFileSync(path.join(OUT, f), to); };
  const index = read<Index>('index.json'), all = loadMomentFiles(OUT), callouts = loadCallouts(OUT), netOf = netsIn(path.join(OUT, 'net')), info: Packed = { all: readdirSync(path.join(OUT, 'games')).filter(f => f.endsWith('.json')).length, packed: 0, maps: {} };
  put('index.json', { built: index.built, maps: MAPS, teams: TEAMS.map(id => { const t = index.teams.find(x => x.id === id)!; return { ...t, events: t.events.slice(-1), maps: Object.fromEntries(MAPS.map(m => [m, t.maps[m]])) }; }) });
  put('forecast.json', { ...read<ForecastFile>('forecast.json'), finder: null });   // that check is about a search through every match, which the demo cannot do
  for (const f of ['model.json', 'ahead.json', 'utility/check.json', 'utility/plays.json', 'flight.json', 'agents/check.json']) copy(f); for (const id of TEAMS) { const c = read<Characters>(`agents/${id}.json`); put(`agents/${id}.json`, { five: c.five.map(p => ({ ...p, picks: Object.fromEntries(MAPS.map(m => [m, p.picks[m] ?? []])) })) }); } put('net/blocks.json', []);
  for (const map of MAPS) {
    const cs = callouts.get(map)!, M = all.get(map)!, decks = TEAMS.map(id => read<Deck>(`decks/${id}__${map}.json`)), ids = new Set(decks.flatMap(d => d.games.map(g => `${g.seriesId}-${g.gameNumber}`)));
    info.packed += ids.size; info.maps[map] = { all: M.games.length, packed: ids.size }; if (info.packed > MOST) throw new Error(`${info.packed} matches: too many for a demo`);
    copy(`maps/${map}.json`); put(`nooks/${map}.json`, fewNooks(read<NookFile>(`nooks/${map}.json`), TEAMS)); for (const id of TEAMS) for (const d of ['decks', 'spots', 'profiles']) copy(`${d}/${id}__${map}.json`);
    const sites = [...new Set(sitesOf(cs).map(c => c.sup))]; put(`after/${map}.json`, fewAfter(read<After>(`after/${map}.json`), ids, TEAMS)); for (const id of TEAMS) put(`agents/${id}__${map}.json`, fewUsed(read<UsedFile>(`agents/${id}__${map}.json`), ids, sites));
    const op = read<Record<string, unknown>>(`utility/${map}.op.json`); put(`utility/${map}.op.json`, Object.fromEntries(TEAMS.flatMap(t => (op[t] ? [[t, op[t]]] : []))));
    const { at, ...few } = fewMoments(M, ids); put(`moments/${map}.json`, few); put(`moments/${map}.bin`, at);
    const { casts, ...book } = fewUtility({ ...read<Utility>(`utility/${map}.json`), casts: new Int16Array(new Uint8Array(readFileSync(path.join(OUT, `utility/${map}.bin`))).buffer) }, ids, TEAMS, cs); put(`utility/${map}.json`, book); put(`utility/${map}.bin`, new Uint8Array(casts.buffer));
    for (const id of ids) {
      const g = read<any>(`games/${id}.json`), calls = kept.get(id) ?? Object.fromEntries(decks.filter(d => d.games.some(q => `${q.seriesId}-${q.gameNumber}` === id)).flatMap(d => { const c = callsOf(g, M, cs, d.team.id, netOf); return c ? [[d.team.id, c]] : []; }));
      put(`games/${id}.json`, { players: g.players.map(({ name, team, agent }: GameFile['players'][number]) => ({ name, team, agent })), rounds: g.rounds, calls }); if (existsSync(path.join(OUT, `setups/${id}.json`))) copy(`setups/${id}.json`); else put(`setups/${id}.json`, null);
    }
    for (const [us, them] of [TEAMS, [...TEAMS].reverse()]) { const plan = ['claude', 'gpu', 'local'].map(w => planFor(us, them, map, w)).find(p => p); const to = path.join(DEMO, 'data/plans'); mkdirSync(to, { recursive: true }); writeFileSync(path.join(to, `${us}-${them}__${map}.json`), plan ? `${JSON.stringify({ plan })}\n` : '');
      const K = packFor(us, them, map); put(`ask/${us}-${them}__${map}.json`, { system: rules(K), context: context(K, plan?.calls ?? plainPlan(K).calls), schema: SAID }); }   // what the model behind prep/gate.js is told
    console.log(map, info.maps[map]);
  }
  put('demo.json', info);
  const page = path.join(DEMO, 'index.html'); writeFileSync(page, readFileSync(page, 'utf8').replace('</title>', '</title>\n  <meta name="robots" content="noindex, nofollow" />')); writeFileSync(path.join(DEMO, 'robots.txt'), 'User-agent: *\nDisallow: /\n'); copyFileSync('prep/gate.js', path.join(DEMO, '_worker.js'));
  writeFileSync(path.join(OUT, 'wrangler.jsonc'), `${JSON.stringify({ name: 'bull-run-demo', pages_build_output_dir: './demo', compatibility_date: '2026-06-20', ai: { binding: 'AI' } }, null, 2)}\n`);   // read by `wrangler pages deploy`, run from local-data
  writeFileSync(path.join(DEMO, 'NOTICE.txt'), `Bull Run, demo for the judges and organizers of "Sky's The Limit" 2026 (Cloud9 x JetBrains).\n\nThe files in data/ are derived from ${info.packed} of the ${info.all.toLocaleString('en')} matches in the hackathon's data set.\nMatch data: Copyright (c) GRID eSports GmbH and Riot Games, Inc. Ability data: Copyright (c) 2026 Cloud9 Esports, Inc. All rights reserved.\nThey are shown under the hackathon's data licence (section 4b) for judging only. Do not copy or reuse them.\nThe licence ends with the judging: this demo has to be taken offline then.\n`);
  const size = (d: string): number => readdirSync(d, { withFileTypes: true }).reduce((a, e) => a + (e.isDirectory() ? size(path.join(d, e.name)) : statSync(path.join(d, e.name)).size), 0); console.log(`${info.packed} of ${info.all} matches, ${(size(DEMO) / 1e6).toFixed(1)} MB in ${path.relative('.', DEMO)}`);
}
if (import.meta.main) await pack();
