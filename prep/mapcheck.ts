// Is the measured map right, and what is said about places on it? Four checks against the matches, a few minutes: node --max-old-space-size=8000 prep/mapcheck.ts [map ...]
//   later   a map measured from the first 70% of the matches: do players in the rest stay on its floor, at its heights?
//   shots   is there a clear line between shooter and target of real gun hits, against players the same distance apart who were not in a fight?
//           Positions are those last logged, so somebody stepping out is still a step behind the corner: the line may shift by up to 1.6 m.
//   hidden  do fights at hiding spots start closer than at camp spots that are seen from afar?
//   again   a team's own camp spots on defence, said before each match of the last 30%: did they come back, against what a usual team does?
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { MapData, NookFile } from '../src/data.ts';
import { HIDDEN } from '../src/nooks.ts';
import { sight, type Sight } from '../src/sight.ts';
import { atLeast, expected, gatherSpots, stays, theirs } from './nooks.ts';
import { listGames, type GameRef } from './predict.ts';
import { rounds } from './round.ts';
import { gather, shape } from './shape.ts';

type Line = [number, number, number, number];
const out = path.resolve('local-data'), far = (l: Line) => Math.hypot(l[2] - l[0], l[3] - l[1]), mid = (l: number[]) => [...l].sort((a, b) => a - b)[l.length >> 1] ?? NaN, pc = (n: number, of: number, d = 0) => `${((100 * n) / Math.max(1, of)).toFixed(d)}%`;

function later(map: string, games: GameRef[]) {
  const cut = games[Math.floor(games.length * 0.7)].startedAt, only = new Set([map]), a = gather(out, only, d => d < cut).get(map)!, b = gather(out, only, d => d >= cut).get(map)!, S = sight(shape(a.bounds, a)); let on = 0, near = 0, high = 0;
  for (let k = 0; k < b.flat.length; k += 2) on += +(S.floor(S.square(b.flat[k], b.flat[k + 1])) != null); for (let k = 0; k < b.z.length; k += 3) { const z = S.floor(S.square(b.z[k], b.z[k + 1])); if (z != null) { high++; near += +(Math.abs(z - b.z[k + 2]) <= 30); } } return { n: b.flat.length / 2, on, high, near };
}
/** The smallest step to the side (either end, cm) that clears the line. */
const shift = (S: Sight, l: Line) => { const d = far(l), x = -(l[3] - l[1]) / d, y = (l[2] - l[0]) / d; for (const w of [0, 40, 80, 120, 160]) for (const a of w ? [0, -w, w] : [0]) for (const b of w ? [0, -w, w] : [0]) if (S.sees(l[0] + x * a, l[1] + y * a, l[2] + x * b, l[3] + y * b)) return w; return Infinity; };
function shots(S: Sight, games: GameRef[]) {
  const all: Line[] = []; for (const g of games) for (const r of g.load().rounds) for (const h of r.hits) { const l: Line = [h.ax, h.ay, h.vx, h.vy]; if (h.a !== h.v && far(l) >= 200 && S.floor(S.square(h.ax, h.ay)) != null && S.floor(S.square(h.vx, h.vy)) != null) all.push(l); }
  const step = Math.max(1, Math.floor(all.length / 6000)), real = all.filter((_, k) => k % step === 0), mixed = real.flatMap((a, k): Line[] => { for (let t = 1; t < 300; t++) { const b = real[(k + t * 37) % real.length], l: Line = [a[0], a[1], b[2], b[3]]; if (Math.abs(far(l) - far(a)) < 200) return [l]; } return []; }), clear = (l: Line[]) => l.filter(x => shift(S, x) <= 160).length; return { all: all.length, n: real.length, real: clear(real), m: mixed.length, mixed: clear(mixed) };
}
function hidden(f: NookFile, games: GameRef[]) {
  const spots = f.spots.filter(s => s.k === 'camp' && s.v === 'def' && s.see != null), at: { hide: number[]; open: number[] } = { hide: [], open: [] };
  for (const ref of games) for (const { r, D } of rounds(ref.load())) for (const s of D) for (const q of stays(r, s, 3000, Math.min(r.plant?.t ?? Infinity, r.len))) { const o = spots.find(o => Math.hypot(o.x - q.at[0], o.y - q.at[1]) <= 110), h = o && r.hits.find(h => (h.a === s || h.v === s) && h.t >= q.from && h.t <= q.to + 1500); if (h && o.see! <= HIDDEN) at.hide.push(Math.hypot(h.ax - h.vx, h.ay - h.vy) / 100); else if (h && o.see! > 9) at.open.push(Math.hypot(h.ax - h.vx, h.ay - h.vy) / 100); } return at;
}

function again(games: GameRef[]) {
  type Stay = { n: number; team: string; who: string; at: [number, number] }; const all = games.map(ref => { const g = ref.load(), l: Stay[] = [], base = new Map<string, number>(); for (const { r, D } of rounds(g)) { const team = g.players[D[0]].team; base.set(team, (base.get(team) ?? 0) + 1); for (const s of D) for (const q of stays(r, s, 3000, Math.min(r.plant?.t ?? Infinity, r.len))) l.push({ n: r.n, team, who: g.players[s].id, at: q.at }); } return { l, base, now: new Set(g.players.map(p => p.id)) }; });
  const cut = Math.floor(all.length * 0.7), was = all.slice(0, cut).flatMap((g, i) => g.l.map(s => ({ g: i, t: 0, name: '', ...s }))), base = all.slice(0, cut).reduce((s, g) => s + [...g.base.values()].reduce((a, b) => a + b, 0), 0), o = { claims: 0, rounds: 0, said: 0, came: 0, usual: 0, once: 0, onceSaid: 0, onceUsual: 0 };
  for (const q of gatherSpots(was, 110, Math.max(6, Math.round(base * 0.003)), 45)) {
    const x = mid(q.map(d => d.at[0])), y = mid(q.map(d => d.at[1])), usual = new Set(q.map(d => `${d.g}:${d.n}`)).size / base, here = all.map(g => g.l.filter(s => Math.hypot(s.at[0] - x, s.at[1] - y) <= 110));
    for (let i = cut; i < all.length; i++) for (const [team, n] of all[i].base) {
      const days = all.slice(0, i).flatMap((g, j) => { const m = g.base.get(team); return m ? [{ n: m, k: new Set(here[j].filter(s => s.team === team && all[i].now.has(s.who)).map(s => s.n)).size }] : []; }), p = expected(days, usual); if (days.length < 2 || !theirs(p, usual)) continue;
      const k = new Set(here[i].filter(s => s.team === team).map(s => s.n)).size; o.claims++; o.rounds += n; o.said += p * n; o.came += k; o.usual += usual * n; o.once += +(k > 0); o.onceSaid += atLeast(p, n); o.onceUsual += atLeast(usual, n);
    }
  } return o;
}

const want = process.argv.slice(2), index = JSON.parse(readFileSync(path.join(out, 'index.json'), 'utf8')) as { maps: string[] }, by = new Map<string, GameRef[]>(); for (const g of listGames(out)) { const m = g.load().map; (by.get(m) ?? by.set(m, []).get(m)!).push(g); }
const T = { n: 0, on: 0, high: 0, near: 0, all: 0, rn: 0, real: 0, m: 0, mixed: 0, hide: [] as number[], open: [] as number[] }, C = { claims: 0, rounds: 0, said: 0, came: 0, usual: 0, once: 0, onceSaid: 0, onceUsual: 0 }, back = (c: typeof C) => `   coming back: ${c.claims} said, in a round ${pc(c.said, c.rounds, 1)} said, ${pc(c.came, c.rounds, 1)} came, ${pc(c.usual, c.rounds, 1)} usual; once in the match ${pc(c.onceSaid, c.claims)} said, ${pc(c.once, c.claims)} came, ${pc(c.onceUsual, c.claims)} usual`, close = (l: number[]) => pc(l.filter(d => d <= 8).length, l.length);
const say = (name: string, a: { n: number; on: number; high: number; near: number }, s: { all: number; n: number; real: number; m: number; mixed: number }, h: { hide: number[]; open: number[] }) => console.log(`${name}: ${a.n} later places ${pc(a.on, a.n, 2)} on the floor, heights within 30 cm ${pc(a.near, a.high)} | ${s.all} hits, clear line ${pc(s.real, s.n)}, not in a fight ${pc(s.mixed, s.m)} | fights at hiding spots ${h.hide.length}, middle ${mid(h.hide).toFixed(1)} m, within 8 m ${close(h.hide)}; at open ones ${h.open.length}, ${mid(h.open).toFixed(1)} m, ${close(h.open)}`);
for (const map of want.length ? want : index.maps) {
  const games = by.get(map) ?? [], m = JSON.parse(readFileSync(path.join(out, 'maps', `${map}.json`), 'utf8')) as MapData, f = path.join(out, 'nooks', `${map}.json`); if (!m.shape || !existsSync(f)) continue;
  const S = sight(m.shape), a = later(map, games), s = shots(S, games), h = hidden(JSON.parse(readFileSync(f, 'utf8')), games); say(map, a, s, h); const c = again(games); console.log(back(c)); for (const k of Object.keys(C) as (keyof typeof C)[]) C[k] += c[k];
  T.n += a.n; T.on += a.on; T.high += a.high; T.near += a.near; T.all += s.all; T.rn += s.n; T.real += s.real; T.m += s.m; T.mixed += s.mixed; T.hide.push(...h.hide); T.open.push(...h.open);
}
say('all', T, { all: T.all, n: T.rn, real: T.real, m: T.m, mixed: T.mixed }, T); console.log(back(C));
