// The places that matter on a map, counted from real rounds and measured on the real shape (prep/shape.ts):
//   camp    where somebody stayed for five seconds or more: defending, or guarding the spike after a plant;
//   hide    a camp spot that those who walk up to it only see from a few metres away;
//   peek    where somebody walked out into a fight with a player who stood still; bare: with nothing thrown first;
//   caught  where a kill came from while the victim was walking the other way;
//   late    for every bit of floor where the other side does stand: how close people get before they can see them there;
//   again   how likely a team's own camp spot is to come back next match, on defence, said only where it did hold up later;
//   walks   the most typical real ways into each site, for the walk through it (src/walkview.ts).
// Writes local-data/nooks/<map>.json. On its own: node prep/nooks.ts [map ...]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Deck, MapData, Nook, NookFile, NookView, Shape, Walk } from '../src/data.ts';
import { inside } from '../src/relief.ts';
import { sight, type Sight } from '../src/sight.ts';
import type { Round } from './extract.ts';
import { duels } from './positions.ts';
import { listGames, type GameRef } from './predict.ts';
import { deathTime, loadCallouts, nearest, rounds, type Callout } from './round.ts';

type P = [number, number];
const STAY = 5000, NEAR = 800, SEEN = 12, dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]), mid = (l: number[]) => [...l].sort((a, b) => a - b)[l.length >> 1];
/** One thing one player did in one round. g: number of the match in date order. */
interface Did { g: number; n: number; t: number; who: string; name: string; team: string; at: P; to?: P; kills?: number; won?: boolean; bare?: boolean }

/** Where a player stood for five seconds or longer: every sighting within a metre of the first, at both ends of the time. */
export function stays(r: Pick<Round, 'snaps' | 'kills'>, s: number, from: number, to: number): { at: P; from: number; to: number }[] {
  const out: { at: P; from: number; to: number }[] = [], end = Math.min(to, deathTime(r as Round, s)); let l: [number, number, number][] = [];
  const done = () => { if (l.length > 1 && l.at(-1)![0] - l[0][0] >= STAY) out.push({ at: [mid(l.map(q => q[1])), mid(l.map(q => q[2]))], from: l[0][0], to: l.at(-1)![0] }); l = []; };
  for (const q of r.snaps) { const t = q[0]!, x = q[1 + 2 * s], y = q[2 + 2 * s]; if (t < from || t > end || x == null || y == null) continue; if (l.length && Math.hypot(x - l[0][1], y - l[0][2]) > 100) done(); l.push([t, x, y]); } done(); return out;
}

/** Was the victim walking away from the killer? Their last known place 0.4 to 3.5 seconds before says which way they went. */
export function turned(r: Pick<Round, 'snaps' | 'hits'>, k: Round['kills'][number]): boolean {
  if (r.hits.some(h => h.a === k.v && h.v === k.k && h.t <= k.t && h.t > k.t - 3000)) return false; let was: P | null = null;
  for (const q of r.snaps) { const dt = k.t - q[0]!; if (dt < 400) break; const x = q[1 + 2 * k.v], y = q[2 + 2 * k.v]; if (dt <= 3500 && x != null && y != null) was = [x, y]; } if (!was) return false;
  const a = [k.vx - was[0], k.vy - was[1]], b = [k.kx - k.vx, k.ky - k.vy], A = Math.hypot(...a), B = Math.hypot(...b); return A >= 150 && B >= 300 && B <= 4000 && (a[0] * b[0] + a[1] * b[1]) / (A * B) < -0.17;
}

/** The busiest places first, each with everything within `r` of it (and, for pairs, with ends within `R`); what is taken is gone for the next. */
export function gatherSpots(l: Did[], r: number, least: number, most: number, R = 0): Did[][] {
  const out: Did[][] = []; let left = l; while (out.length < most && left.length >= least) {
    const by = new Map<string, number>(); for (const d of left) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = `${Math.round(d.at[0] / 50) + a},${Math.round(d.at[1] / 50) + b}`; by.set(k, (by.get(k) ?? 0) + (a || b ? 1 : 2)); }
    const [[k]] = [...by].sort((a, b) => b[1] - a[1]); let c = k.split(',').map(v => Number(v) * 50) as P, q = left.filter(d => dist(d.at, c) <= r); for (let n = 0; n < 3 && q.length; n++) { c = [mid(q.map(d => d.at[0])), mid(q.map(d => d.at[1]))]; q = left.filter(d => dist(d.at, c) <= r); }
    if (!q.length) { left = left.filter(d => Math.round(d.at[0] / 50) !== Number(k.split(',')[0])); continue; } const all = new Set(q);
    if (R) while (q.length >= least && out.length < most) { let best: Did[] = []; for (const d of q.length > 60 ? q.filter((_, n) => n % Math.ceil(q.length / 60) === 0) : q) { const near = q.filter(e => dist(e.to!, d.to!) <= R); if (near.length > best.length) best = near; } if (best.length < least) break; out.push(best); const gone = new Set(best); q = q.filter(d => !gone.has(d)); }
    else if (q.length >= least) out.push(q);
    left = left.filter(d => !all.has(d));
  }
  return out;
}

/** Real ways through the map, a point every 60 cm; sightings too far apart in time are not joined. */
export function track(r: Pick<Round, 'snaps' | 'kills'>, s: number, from: number, to: number, on: (x: number, y: number) => boolean): P[] {
  const out: P[] = [], end = Math.min(to, deathTime(r as Round, s)); let was: [number, number, number] | null = null;
  for (const q of r.snaps) { const t = q[0]!, x = q[1 + 2 * s], y = q[2 + 2 * s]; if (t < from || t > end || x == null || y == null) continue; if (was && t - was[0] <= 5000) { const m = Math.ceil(dist([was[1], was[2]], [x, y]) / 60); for (let k = 1; k <= m; k++) { const p: P = [was[1] + ((x - was[1]) * k) / m, was[2] + ((y - was[2]) * k) / m]; if (on(...p)) out.push(p); } } else out.push([x, y]); was = [t, x, y]; } return out;
}
/** Coming along this way, where does this spot come into view for good? Null: never came close, never saw it, or saw it from where the way starts, so that nobody knows since when. */
export function firstSight(way: P[], c: P, sees: (p: P) => boolean): P | null {
  let from = -1; for (let k = 0; k < way.length; k++) { if (!sees(way[k])) from = -1; else if (from < 0) from = k; if (from >= 0 && dist(way[k], c) <= NEAR) return from ? way[from] : null; } return null;
}

/** How often to expect a camp spot in a round: what today's players did in the team's last matches here (n rounds, k with one of them there, oldest first), pulled toward the usual team. Chosen on the 40-70% stretch; prep/mapcheck.ts checks it on the rest. After a plant nothing came back, so there it is never said. */
export const CAMP = { pull: 80, fade: 0.8, keep: 16, times: 2, least: 0.03 };
export function expected(days: { n: number; k: number }[], usual: number): number { let k = 0, n = 0; days.slice(-CAMP.keep).reverse().forEach((d, age) => { const w = CAMP.fade ** age; k += w * d.k; n += w * d.n; }); return (k + CAMP.pull * usual) / (n + CAMP.pull); }
/** Their own: at least twice what a usual team does, and often enough to matter. */
export const theirs = (p: number, usual: number) => p >= CAMP.least && p >= CAMP.times * usual;
/** At least once in that many rounds. */
export const atLeast = (p: number, rounds: number) => 1 - (1 - p) ** rounds;

const BACK = [8, 16, 24, 32, 42, 52], LONG = 75, INTO = 6;   // steps of 60 cm before the plant zone where ways are compared; how much of a way is kept before and after its edge
interface Way { f: P[]; a: P[]; k: number; whole: boolean }
/** The last 45 m of a way into a plant zone, or null when it never reaches one from far enough away. */
export function wayIn(w: P[], sites: NonNullable<Shape['sites']>): { site: string; way: Way } | null {
  let k = 0, site = ''; for (; k < w.length && !site; k++) site = sites.find(q => inside(w[k], q.ring))?.name ?? ''; k--; if (!site || k < 30) return null;
  const a = w.slice(Math.max(0, k - LONG), k + INTO); return { site, way: { f: BACK.map(b => w[Math.max(0, k - b)]), a, k: Math.min(k, LONG), whole: a.every((p, i) => !i || dist(p, a[i - 1]) <= 75) } };
}
/** The busiest ways first, each shown by the one real walk that is closest to all others like it. */
export function typical(all: Way[], most = 4, share = 0.06): { way: Way; n: number; of: number }[] {
  const every = <T,>(l: T[], n: number) => (l.length <= n ? l : l.filter((_, i) => i % Math.ceil(l.length / n) === 0)), off = (a: Way, b: Way) => a.f.reduce((s, p, i) => s + dist(p, b.f[i]), 0) / BACK.length, out: { way: Way; n: number; of: number }[] = []; let left = every(all, 2500); const of = left.length;
  while (out.length < most) {
    let best: Way[] = []; for (const q of every(left.filter(w => w.whole), 250)) { const near = left.filter(p => off(p, q) <= 450); if (near.length > best.length) best = near; } if (!best.length || best.length < of * share) break;
    const some = every(best, 200), sum = (q: Way) => some.reduce((s, p) => s + off(p, q), 0), [way] = best.filter(w => w.whole).slice(0, 200).map(w => [w, sum(w)] as const).sort((a, b) => a[1] - b[1])[0]; out.push({ way, n: best.length, of }); const gone = new Set(best); left = left.filter(w => !gone.has(w));
  } return out;
}
/** Corners rounded off as long as that stays on the floor, and a point every 50 cm. */
export function smooth(a: P[], on: (x: number, y: number) => boolean): P[] {
  const s = a.map((p, i): P => { const l = a.slice(Math.max(0, i - 2), i + 3), q: P = [l.reduce((s, e) => s + e[0], 0) / l.length, l.reduce((s, e) => s + e[1], 0) / l.length]; return i && i < a.length - 1 && on(...q) ? q : p; }), out: P[] = [s[0]]; let left = 50;
  for (let i = 1; i < s.length; i++) { let from = s[i - 1], d = dist(from, s[i]); while (d >= left) { from = [from[0] + ((s[i][0] - from[0]) * left) / d, from[1] + ((s[i][1] - from[1]) * left) / d]; out.push(from); d = dist(from, s[i]); left = 50; } left -= d; } return out;
}
/** What to call a way: the places about 40 m and 15 m before the plant zone. */
const called = (cs: Callout[], w: Way) => { const at = (b: number) => nearest(cs, ...w.a[Math.max(0, w.k - b)]).name, [a, b] = [at(65), at(24)]; return a === b || / Site$/.test(b) ? a : `${a}, ${b}`; };

/** For every bit of floor (60 cm squares) with somebody `there` often enough: the middle distance at which these ways first see it, in decimetres; 0: nobody stands there, or nobody came by. */
function lateness(S: Sight, ways: P[][], there: (x: number, y: number) => boolean): { w: number; h: number; d: Uint8Array } {
  const w = Math.floor(S.w / 3), h = Math.floor(S.h / 3), N = w * h, got: number[][] = Array.from({ length: N }, () => []), at = (n: number) => ((Math.floor(n / w) * 3 + 1) * S.w + (n % w) * 3 + 1), cells: number[] = []; for (let n = 0; n < N; n++) if (S.floor(at(n)) != null && there(S.x + ((n % w) * 3 + 1.5) * S.cell, S.y + (Math.floor(n / w) * 3 + 1.5) * S.cell)) cells.push(n);
  for (const way of ways) { const from = new Float32Array(N), done = new Uint8Array(N), open = new Uint8Array(N); way.forEach((p, k) => { if (k % 2) return; const V = S.sweep(...p, 4000); for (const n of cells) { if (done[n]) continue; const q = at(n); if (!V[q]) { from[n] = open[n] = 0; continue; } if (!k) open[n] = 1; const d = dist(p, [S.x + ((n % w) * 3 + 1.5) * S.cell, S.y + (Math.floor(n / w) * 3 + 1.5) * S.cell]); from[n] ||= d; if (d <= NEAR) { done[n] = 1; if (!open[n]) got[n].push(from[n]); } } }); }
  return { w, h, d: Uint8Array.from(got, l => (l.length >= 6 ? Math.max(1, Math.min(255, Math.round(mid(l) / 10))) : 0)) };
}

/** games: those played on this map, in date order; last: which of them each team's deck holds, newest first. */
export function nooks(games: GameRef[], cs: Callout[], shape: Shape, last: Map<string, string[]>, today = new Map<string, Set<string>>()): NookFile {
  const S = sight(shape), on = (x: number, y: number) => S.floor(S.square(x, y)) != null, did: Record<string, Did[]> = {}, ways: Record<'def' | 'post', P[][]> = { def: [], post: [] }, base: Record<NookView, number> = { def: 0, atk: 0, post: 0 }, been = { def: new Map<string, number>(), post: new Map<string, number>() }, of: { id: string; base: Record<string, Record<NookView, number>> }[] = [];
  const put = (k: string, d: Did) => (did[k] ??= []).push(d);
  games.forEach(ref => {
    const g = ref.load(), gi = of.length, mine: Record<string, Record<NookView, number>> = {}; of.push({ id: `${g.seriesId}-${g.gameNumber}`, base: mine }); const fought = new Map<number, [number, number, number][]>(), me = (s: number) => ({ who: g.players[s].id, name: g.players[s].name, team: g.players[s].team });
    for (const { r, A, D } of rounds(g)) {
      const plant = r.plant?.t ?? Infinity, d = g.players[D[0]].team, a = g.players[A[0]].team, one = (v: NookView, team: string) => { base[v]++; ((mine[team] ??= { def: 0, atk: 0, post: 0 }))[v]++; }; one('def', d); one('atk', a); if (r.plant) one('post', a);
      const camp = (v: 'def' | 'post', l: number[], from: number, to: number) => { for (const s of l) for (const q of stays(r, s, from, to)) put(`camp ${v}`, { g: gi, n: r.n, t: q.from, ...me(s), at: q.at, kills: r.kills.filter(k => k.k === s && k.v !== s && k.t >= q.from && k.t <= q.to + 1500).length, to: (h => (h ? [h.vx, h.vy] as P : undefined))(r.hits.find(h => h.a === s && h.t >= q.from && h.t <= q.to + 1500)) }); };
      const seen = (v: 'def' | 'post', l: number[], from: number, to: number) => { const once = new Set<string>(); for (const s of l) { const end = Math.min(to, deathTime(r, s)); for (const q of r.snaps) if (q[0]! >= from && q[0]! <= end && q[1 + 2 * s] != null) once.add(`${Math.floor(q[1 + 2 * s]! / 100)},${Math.floor(q[2 + 2 * s]! / 100)}`); } for (const k of once) been[v].set(k, (been[v].get(k) ?? 0) + 1); };
      seen('def', D, 3000, Math.min(plant, r.len)); if (r.plant) seen('post', A, plant, r.len);
      camp('def', D, 3000, Math.min(plant, r.len)); if (r.plant) camp('post', A, plant, r.len);
      for (const s of A) { const w = track(r, s, 0, Math.min(plant, r.len), on); if (w.length > 20) ways.def.push(w); } if (r.plant) for (const s of D) { const w = track(r, s, plant - 5000, r.len, on); if (w.length > 20) ways.post.push(w); }
      for (const q of duels(r, A, D, fought)) for (const [x, y, v, won] of [[q.a, q.b, 'atk', 'a'], [q.b, q.a, 'def', 'b']] as const) if (x.move === 'peek' && y.move === 'hold') put(`peek ${v}`, { g: gi, n: r.n, t: q.t, ...me(x.s), at: x.at, to: y.at, bare: !x.used, ...(q.won ? { won: q.won === won } : {}) });
      for (const k of r.kills) if (k.t >= 0 && k.k >= 0 && A.includes(k.k) !== A.includes(k.v) && turned(r, k)) put(`caught ${k.t >= plant ? (A.includes(k.k) ? 'post' : 'none') : A.includes(k.k) ? 'atk' : 'def'}`, { g: gi, n: r.n, t: k.t, ...me(k.k), at: [k.kx, k.ky], to: [k.vx, k.vy] });
    }
  });
  const number = new Map(of.map((q, n) => [q.id, n])), decks = new Map([...last].map(([team, ids]) => [team, new Map(ids.flatMap((id, k) => (number.has(id) ? [[number.get(id)!, k] as const] : [])))])), some = <T,>(l: T[], n: number) => (l.length <= n ? l : Array.from({ length: n }, (_, k) => l[Math.floor((k * l.length) / n)]));
  const spots: Nook[] = [], tried = { def: some(ways.def, 6000), post: some(ways.post, 6000) };
  for (const [key, l] of Object.entries(did)) {
    const [k, v] = key.split(' ') as [Nook['k'], NookView]; if (!(v in base)) continue; const least = Math.max(6, Math.round(base[v] * (k === 'camp' ? 0.003 : 0.0015)));
    for (const q of gatherSpots(l, k === 'camp' ? 110 : 250, least, k === 'camp' ? 45 : 30, k === 'camp' ? 0 : 900)) {
      const once = new Set(q.map(d => `${d.g}:${d.n}`)), x = Math.round(mid(q.map(d => d.at[0]))), y = Math.round(mid(q.map(d => d.at[1]))), ends = q.flatMap(d => (d.to ? [d.to] : [])), o: Nook = { k, v, x, y, out: nearest(cs, x, y).name, n: once.size, t: {} };
      if (ends.length >= 3) { let c: P = [mid(ends.map(e => e[0])), mid(ends.map(e => e[1]))]; if (k !== 'camp') { const off = (d: Did) => dist(d.at, [x, y]) + dist(d.to!, c), real = q.reduce((a, b) => (off(b) < off(a) ? b : a)); o.x = Math.round(real.at[0]); o.y = Math.round(real.at[1]); c = real.to!; } o.tx = Math.round(c[0]); o.ty = Math.round(c[1]); o.to = nearest(cs, ...c).name; }
      if (k === 'camp') { const V = S.sweep(x, y), sees = (p: P) => { const n = S.square(...p); return n >= 0 && !!V[n]; }, first = tried[v as 'def' | 'post'].flatMap(w => { const p = firstSight(w, [x, y], sees); return p ? [p] : []; }), far = first.map(p => dist(p, [x, y]) / 100); o.kills = q.reduce((s, d) => s + d.kills!, 0); if (far.length >= 15) { o.see = +mid(far).toFixed(1); o.came = far.length; const l = some(first.filter((_, n) => Math.abs(far[n] - o.see!) <= 1.5), 120), [p] = l.map(p => [p, l.filter(e => dist(e, p) <= 150).length] as const).sort((a, b) => b[1] - a[1])[0]; o.fx = Math.round(p[0]); o.fy = Math.round(p[1]); } }
      if (k === 'peek') { const known = q.filter(d => d.won != null); o.won = [known.filter(d => d.won).length, known.length]; o.bare = q.filter(d => d.bare).length; }
      for (const [team, deck] of decks) { const t = q.filter(d => d.team === team && deck.has(d.g)); if (!t.length) continue; const who = new Map<string, number>(), rs = new Map<string, Did>(); for (const d of t) { const key = `${d.g}:${d.n}`; if (!rs.has(key)) rs.set(key, d); who.set(d.name, (who.get(d.name) ?? 0) + 1); } o.t[team] = { n: rs.size, who: [...who].sort((a, b) => b[1] - a[1]).slice(0, 3), seen: [...rs.values()].map(d => [deck.get(d.g)!, d.n, Math.round(d.at[0]), Math.round(d.at[1]), d.t] as [number, number, number, number, number]).sort((a, b) => a[0] - b[0] || b[1] - a[1]).slice(0, SEEN) }; }
      if (k === 'camp' && v === 'def') for (const team of Object.keys(o.t)) {
        const mine = q.filter(d => d.team === team && today.get(team)?.has(d.name)), days = of.flatMap((g, i) => { const n = g.base[team]?.def; return n ? [{ n, k: new Set(mine.filter(d => d.g === i).map(d => d.n)).size }] : []; }), usual = once.size / base.def, p = expected(days, usual), len = days.reduce((s, d) => s + d.n, 0) / Math.max(1, days.length);
        if (days.length > 1 && theirs(p, usual)) o.t[team].again = [+atLeast(p, len).toFixed(2), +atLeast(usual, len).toFixed(2)];
      }
      spots.push(o);
    }
  }
  const teams = Object.fromEntries([...decks].map(([team, deck]) => { const b: Record<NookView, number> = { def: 0, atk: 0, post: 0 }; for (const n of deck.keys()) for (const v of ['def', 'atk', 'post'] as const) b[v] += of[n].base[team]?.[v] ?? 0; return [team, b]; }));
  const there = (v: 'def' | 'post') => (x: number, y: number) => { let n = 0; for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) n += been[v].get(`${Math.floor(x / 100) + a},${Math.floor(y / 100) + b}`) ?? 0; return n >= base[v] * 0.02; };
  const def = lateness(S, some(ways.def.filter(w => w.length > 60), 160), there('def')), post = lateness(S, some(ways.post.filter(w => w.length > 40), 160), there('post')), walks: Walk[] = [], b64 = (d: Uint8Array) => Buffer.from(d).toString('base64');
  for (const v of ['def', 'post'] as const) for (const site of [...new Set((shape.sites ?? []).map(q => q.name))].sort()) for (const q of typical(ways[v].flatMap(w => { const o = wayIn(w, shape.sites!); return o?.site === site ? [o.way] : []; }))) {
    const p = smooth(q.way.a, on), edge = p.findIndex(e => shape.sites!.some(s => s.name === site && inside(e, s.ring))); walks.push({ v, site, name: called(cs, q.way), n: q.n, of: q.of, in: edge < 0 ? p.length - 1 : edge, p: p.flatMap(e => [Math.round(e[0]), Math.round(e[1])]) });
  }
  return { base, teams, spots, walks, late: { w: def.w, h: def.h, def: b64(def.d), post: b64(post.d) } };
}

/** Which matches each team's deck on this map holds, newest first, and who plays for them today. */
const decksOf = (out: string, map: string) => { const index = JSON.parse(readFileSync(path.join(out, 'index.json'), 'utf8')) as { teams: { id: string; maps: Record<string, unknown> }[] }, last = new Map<string, string[]>(), today = new Map<string, Set<string>>(); for (const t of index.teams) { const f = path.join(out, 'decks', `${t.id}__${map}.json`); if (!t.maps[map] || !existsSync(f)) continue; const d = JSON.parse(readFileSync(f, 'utf8')) as Deck; last.set(t.id, d.games.map(g => `${g.seriesId}-${g.gameNumber}`)); today.set(t.id, new Set(d.roster.map(p => p.name))); } return { last, today }; };

export function writeNooks(out: string, maps: string[]) {
  const cs = loadCallouts(out), of = new Map<string, GameRef[]>(); for (const g of listGames(out)) { const map = g.load().map, l = of.get(map); if (l) l.push(g); else of.set(map, [g]); } mkdirSync(path.join(out, 'nooks'), { recursive: true });
  for (const map of maps) { const t = Date.now(), m = JSON.parse(readFileSync(path.join(out, 'maps', `${map}.json`), 'utf8')) as MapData; if (!m.shape || !cs.get(map)) continue; const { last, today } = decksOf(out, map), o = nooks(of.get(map) ?? [], cs.get(map)!, m.shape, last, today), text = JSON.stringify(o); writeFileSync(path.join(out, 'nooks', `${map}.json`), text); const n = (k: string, v: string) => o.spots.filter(s => s.k === k && s.v === v).length; console.log(map, `camp ${n('camp', 'def')}+${n('camp', 'post')}, hidden ${o.spots.filter(s => (s.see ?? 99) <= 8).length}, peeks ${n('peek', 'atk')}+${n('peek', 'def')}, caught ${n('caught', 'atk')}+${n('caught', 'def')}+${n('caught', 'post')}, ways in ${o.walks!.map(w => `${w.v === 'def' ? '' : 'retake '}${w.site}: ${w.name}`).join('; ')}, coming back ${o.spots.reduce((s, q) => s + Object.values(q.t).filter(t => t.again).length, 0)}, ${(text.length / 1e3).toFixed(0)} kB, ${((Date.now() - t) / 1000).toFixed(0)} s`); }
}
if (import.meta.main) { const out = path.resolve('local-data'), want = process.argv.slice(2); writeNooks(out, want.length ? want : (JSON.parse(readFileSync(path.join(out, 'index.json'), 'utf8')) as { maps: string[] }).maps); }
