// What the trained model is told about a moment, written once: the training set (prep/train.ts) and the app both build it
// here, so they cannot drift apart. Everything is read from rows logged at or before `t`; nothing later is ever touched.
import { ENOUGH } from './ahead.ts';
import type { GameFile } from './data.ts';
import type { Moments } from './moments.ts';

/** How many numbers a player, an event and the round take (the round's last one is spare). */
export const PLAYER = 26, EVENT = 10, EVENTS = 10, GLOBAL = 24, INPUT = 10 * PLAYER + EVENTS * EVENT + GLOBAL;
export const AGENTS = ['astra', 'breach', 'brimstone', 'chamber', 'clove', 'cypher', 'deadlock', 'fade', 'gekko', 'harbor', 'iso', 'jett', 'kay/o', 'killjoy', 'miks', 'neon', 'omen', 'phoenix', 'raze', 'reyna', 'sage', 'skye', 'sova', 'tejo', 'veto', 'viper', 'vyse', 'waylay', 'yoru'];
export const GUNS = ['classic', 'shorty', 'frenzy', 'ghost', 'sheriff', 'stinger', 'spectre', 'bucky', 'judge', 'ares', 'odin', 'bulldog', 'guardian', 'phantom', 'vandal', 'marshal', 'outlaw', 'operator'];
const SLOTS = ['ABILITY_1', 'ABILITY_2', 'GRENADE', 'ULTIMATE'], LAGS = [2000, 4000, 8000];
const id = (l: string[], v: string) => l.indexOf(v) + 1;   // 0: not in the list

/** The map: its number, where its places start in the list of all maps' places, the place of each 1 m cell, the sites by letter. */
export interface Place { map: number; base: number; zone: Uint8Array; min: { x: number; y: number }; sites: { sup: string; x: number; y: number }[] }
/** Known before the round starts. slots: attackers, then defenders; lead: rounds won by the attackers minus the defenders; today, past: hits on A, B, C by this team earlier in the match, and on this map in earlier matches. */
export interface Before { slots: number[]; lead: number; today: number[]; past: number[] }
type Round = GameFile['rounds'][number];

/** What is known before round `r` of match `match` (its number in the positions file) from the rounds and matches before it. */
export function standing(M: Moments, G: Pick<GameFile, 'rounds'>, r: Round, match: number, slots: number[]): Before {
  const R = M.rounds.find(q => q.g === match && q.n === r.n)!, won = (t: string) => G.rounds.filter(q => q.n < r.n && q.win === t).length, hits = (l: Moments['rounds']) => ['A', 'B', 'C'].map(s => l.filter(q => q.site === s).length), theirs = M.rounds.filter(q => q.atk === r.atk);
  return { slots, lead: won(r.atk) - won(R.def), today: hits(theirs.filter(q => q.g === match && q.n < r.n)), past: hits(theirs.filter(q => q.g < match)) };
}

/** The moment `t` (ms) as numbers, into `out` from `o` on. */
export function describe(G: Pick<GameFile, 'players'>, r: Round, t: number, m: Place, b: Before, out: Float32Array, o = 0): void {
  out.fill(0, o, o + INPUT); const X = (v: number) => (v - m.min.x) / 100, Y = (v: number) => (v - m.min.y) / 100, side = new Map(b.slots.map((s, i) => [s, i < 5 ? 0 : 1]));
  let end = 0; while (end < r.snaps.length && (r.snaps[end][0] as number) <= t) end++;
  /** The last row up to `by` in which slot `s` was seen, `old` ms before it at most. */
  const seen = (s: number, by: number, old: number) => { for (let i = end - 1; i >= 0; i--) { const q = r.snaps[i], at = q[0] as number; if (at > by) continue; if (by - at > old) return null; if (q[1 + s * 2] != null) return q; } return null; };
  b.slots.forEach((s, i) => {
    const p = o + i * PLAYER, dead = r.kills.some(k => k.v === s && k.t <= t); if (dead) return; out[p] = 1;
    out[p + 1] = id(AGENTS, G.players[s].agent); out[p + 2] = id(GUNS, r.gun[s] ?? ''); out[p + 3] = (r.load[s] ?? 0) / 5000;
    let on = false; for (const q of r.spike) { if (q.t > t) continue; if (q.s === s) on = q.on; else if (q.on) on = false; } out[p + 4] = on && !(r.plant && r.plant.t <= t) ? 1 : 0;
    let cast = 30, fight = 30, hurt = 0, dealt = 0; for (const c of r.casts) if (c.s === s && c.t <= t) cast = Math.min(cast, (t - c.t) / 1000); for (const h of r.hits) if (h.t <= t) { if (h.v === s) hurt += h.d; if (h.a === s) dealt += h.d; if (h.v === s || h.a === s) fight = Math.min(fight, (t - h.t) / 1000); }
    out[p + 5] = cast / 30; out[p + 6] = fight / 30; out[p + 7] = Math.min(2, hurt / 100); out[p + 8] = Math.min(5, dealt / 100); out[p + 9] = r.kills.filter(k => k.k === s && k.t <= t).length;
    const q = seen(s, t, 10000); if (!q) return; const x = X(q[1 + s * 2] as number), y = Y(q[2 + s * 2] as number), at = q[0] as number, c = (v: number) => Math.max(0, Math.min(253, Math.floor(v)));
    out[p + 10] = 1; out[p + 11] = x; out[p + 12] = y; out[p + 13] = (t - at) / 10000; out[p + 14] = 1 + m.base + m.zone[c(y) * 256 + c(x)];
    LAGS.forEach((lag, k) => { const w = seen(s, at - lag, 6000); if (!w) return; const dt = (at - (w[0] as number)) / 1000, f = p + 15 + k * 3; out[f] = 1; out[f + 1] = (x - X(w[1 + s * 2] as number)) / dt; out[f + 2] = (y - Y(w[2 + s * 2] as number)) / dt; });
    const n = m.sites.map(z => Math.hypot(X(z.x) - x, Y(z.y) - y) / 50); out[p + 24] = Math.min(...n); out[p + 25] = i < 5 ? 0 : 1;
  });
  // The latest abilities and kills, newest first: type, side, where, which way (a kill: toward the killer), how long ago, whose agent, which ability.
  const ev = [...r.casts.filter(c => c.t <= t && t - c.t <= 25000 && c.sl !== 'PASSIVE').map(c => ({ t: c.t, v: [1, side.get(c.s) ?? 0, X(c.x), Y(c.y), c.dx ?? 0, c.dy ?? 0, (t - c.t) / 25000, id(AGENTS, G.players[c.s]?.agent ?? ''), id(SLOTS, c.sl), 1] })),
    ...r.kills.filter(k => k.t <= t && t - k.t <= 25000).map(k => { const d = Math.hypot(k.kx - k.vx, k.ky - k.vy) || 1, ok = Number.isFinite(d) && k.vx != null; return { t: k.t, v: [2, side.get(k.v) ?? 0, ok ? X(k.vx) : 0, ok ? Y(k.vy) : 0, ok && k.kx != null ? (k.kx - k.vx) / d : 0, ok && k.ky != null ? (k.ky - k.vy) / d : 0, (t - k.t) / 25000, id(AGENTS, G.players[k.v]?.agent ?? ''), 0, ok ? 1 : 0] }; })].sort((a, c) => c.t - a.t).slice(0, EVENTS);
  ev.forEach((e, i) => out.set(e.v, o + 10 * PLAYER + i * EVENT));
  const g = o + 10 * PLAYER + EVENTS * EVENT, plant = r.plant && r.plant.t <= t ? r.plant : null, mean = (l: number[]) => l.reduce((a, s) => a + (r.load[s] ?? 0), 0) / l.length / 5000, share = (l: number[], k: number) => { const n = l[0] + l[1] + l[2]; return [l[0] / (n + k), l[1] / (n + k), l[2] / (n + k), n / (n + k)]; };
  const at = plant ? 1 + 'ABC'.indexOf(m.sites.reduce((a, z) => (Math.hypot(z.x - plant.x, z.y - plant.y) < Math.hypot(a.x - plant.x, a.y - plant.y) ? z : a)).sup) : 0;
  out.set([m.map, t / 100000, plant ? 1 : 0, plant ? (t - plant.t) / 45000 : 0, at, plant ? X(plant.x) : 0, plant ? Y(plant.y) : 0, mean(b.slots.slice(0, 5)), mean(b.slots.slice(5)), r.n / 24, r.n === 1 || r.n === 13 ? 1 : 0, b.lead / 12, ...share(b.today, 2), ...share(b.past, 6),
    b.slots.slice(0, 5).filter(s => !r.kills.some(k => k.v === s && k.t <= t)).length / 5, b.slots.slice(5).filter(s => !r.kills.some(k => k.v === s && k.t <= t)).length / 5, m.sites.length === 3 ? 1 : 0], g);
}

/** A trained model: its shape and its weights by name, as prep/net.py saved them. places: how many places each map has. */
export interface Net { d: number; h: number; layers: number; mix: number; w: Record<string, Float32Array>; maps: { name: string; base: number; places: number; sites: number[] }[] }
/** One model per stretch of matches, trained on the matches before that stretch only. from: the first match on each map (its number in the positions file) it may be asked about, so also how many it learned from there. */
export interface Block { file: string; from: Record<string, number> }
/** The newest model that has not seen this match, nor any later one; null: every model knows it, or knows too little of the map. */
export const unseen = (l: Block[], map: string, match: number): Block | null => l.filter(b => match >= (b.from[map] ?? Infinity) && b.from[map] >= ENOUGH).at(-1) ?? null;
/** The map as the model numbers it; null if it does not know the map, or knew it with other places. */
export function placeIn(N: Net, map: string, p: Omit<Place, 'map' | 'base'>, places: number): Place | null { const i = N.maps.findIndex(m => m.name === map); return i < 0 || N.maps[i].places !== places ? null : { ...p, map: i, base: N.maps[i].base }; }
/** place: the chance of every place of this map, per slot (null: dead or not seen); clouds: the same as round clouds on the ground, in cells (w: share, s: spread squared, never under 7 m); site: A, B, C; soon: they hit a site within ten seconds. */
export interface Thought { place: (Float64Array | null)[]; clouds: ({ w: number; x: number; y: number; s: number }[] | null)[]; site: number[]; soon: number }
const WAVES = [256, 128, 64, 32, 16, 8, 4].map(l => (2 * Math.PI) / l), waves = (x: number, y: number, on: number) => [x, y].flatMap(v => [...WAVES.map(f => on * Math.sin(v * f)), ...WAVES.map(f => on * Math.cos(v * f))]);
const softmax = (l: ArrayLike<number>) => { let m = -Infinity, s = 0; for (let i = 0; i < l.length; i++) m = Math.max(m, l[i]); const o = new Float64Array(l.length); for (let i = 0; i < l.length; i++) s += o[i] = Math.exp(l[i] - m); return o.map(v => v / s); }, sigmoid = (v: number) => 1 / (1 + Math.exp(-v));

const times = (W: Float32Array, b: Float32Array, v: Float32Array, n: number) => {   // weight * v + bias, four numbers at a time
  const k = v.length, e = k - (k % 4), out = new Float32Array(n);
  for (let i = 0, r = 0; i < n; i++, r += k) { let p = 0, q = 0, s = 0, u = 0, j = 0; for (; j < e; j += 4) { p += W[r + j] * v[j]; q += W[r + j + 1] * v[j + 1]; s += W[r + j + 2] * v[j + 2]; u += W[r + j + 3] * v[j + 3]; } for (; j < k; j++) p += W[r + j] * v[j]; out[i] = b[i] + p + q + s + u; }
  return out;
};
/** One moment through the network: the sums of prep/net.py, written out. `x` as describe() made it. */
export function think(N: Net, x: ArrayLike<number>, o = 0): Thought {
  const { d, h, w } = N, T = 1 + 10 + EVENTS, at = (i: number) => x[o + i], add = (to: Float32Array, name: string, row: number) => { const e = w[`${name}.weight`]; for (let i = 0; i < d; i++) to[i] += e[row * d + i]; };
  const linear = (name: string, v: Float32Array | number[], n = d) => times(w[`${name}.weight`], w[`${name}.bias`], v instanceof Float32Array ? v : Float32Array.from(v), n);
  const norm = (name: string, v: Float32Array) => { let m = 0, q = 0; for (let i = 0; i < d; i++) m += v[i]; m /= d; for (let i = 0; i < d; i++) q += (v[i] - m) ** 2; const s = 1 / Math.sqrt(q / d + 1e-5), W = w[`${name}.weight`], b = w[`${name}.bias`], out = new Float32Array(d); for (let i = 0; i < d; i++) out[i] = (v[i] - m) * s * W[i] + b[i]; return out; };
  const g = 10 * PLAYER + EVENTS * EVENT, map = at(g), t: (Float32Array | null)[] = [], f = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => at(from + i));
  const round = linear('g', [...f(g + 1, g + 4), at(g + 5) / 100, at(g + 6) / 100, ...f(g + 7, g + GLOBAL), ...waves(at(g + 5), at(g + 6), at(g + 2))]); add(round, 'at', at(g + 4)); add(round, 'map', map); t.push(round);
  for (let i = 0; i < 10; i++) { const p = i * PLAYER; if (!at(p)) { t.push(null); continue; }
    const v = linear('p', [...f(p + 3, p + 11), at(p + 13), ...f(p + 15, p + 25), at(p + 11) / 100, at(p + 12) / 100, ...waves(at(p + 11), at(p + 12), at(p + 10))]); add(v, 'agent', at(p + 1)); add(v, 'gun', at(p + 2)); add(v, 'zone', at(p + 14)); add(v, 'kind', i < 5 ? 0 : 1); add(v, 'map', map); t.push(v); }
  for (let i = 0; i < EVENTS; i++) { const e = 10 * PLAYER + i * EVENT; if (!at(e)) { t.push(null); continue; }
    const v = linear('e', [...f(e + 4, e + 7), at(e + 9), ...waves(at(e + 2), at(e + 3), at(e + 9))]); add(v, 'agent', at(e + 7)); add(v, 'slot', at(e + 8)); add(v, 'kind', Math.min(5, at(e) * 2 + at(e + 1))); add(v, 'map', map); t.push(v); }
  const D = d / h, scale = 1 / Math.sqrt(D);
  for (let l = 0; l < N.layers; l++) {
    const B = `blocks.${l}`, q = t.map(v => v && linear(`${B}.qkv`, norm(`${B}.n1`, v), 3 * d)), next: (Float32Array | null)[] = [];
    for (let i = 0; i < T; i++) { const v = t[i], a = q[i]; if (!v || !a) { next.push(null); continue; } const mix = new Float32Array(d);
      for (let k = 0; k < h; k++) { const s: number[] = [], who: Float32Array[] = []; for (const b of q) if (b) { let z = 0; for (let j = 0; j < D; j++) z += a[k * D + j] * b[d + k * D + j]; s.push(z * scale); who.push(b); } const p = softmax(s); who.forEach((b, n) => { for (let j = 0; j < D; j++) mix[k * D + j] += p[n] * b[2 * d + k * D + j]; }); }
      const u = linear(`${B}.out`, mix), y = v.map((c, j) => c + u[j]), z = linear(`${B}.b`, linear(`${B}.a`, norm(`${B}.n2`, y), 2 * d).map(c => 0.5 * c * (1 + Math.tanh(Math.sqrt(2 / Math.PI) * (c + 0.044715 * c * c * c))))); next.push(y.map((c, j) => c + z[j])); }
    t.splice(0, T, ...next);
  }
  const c = norm('norm', t[0]!), M = N.maps[map], clouds: Thought['clouds'] = [], s = linear('site', c, 3);
  const place = Array.from({ length: 10 }, (_, i) => {
    const v = t[1 + i], p = i * PLAYER; if (!v || !at(p + 10)) { clouds.push(null); return null; } const q = norm('norm', v), a = linear('where', q, 2 * d), z = new Float64Array(M.places); for (let k = 0; k < M.places; k++) { let e = w.bias[M.base + k]; for (let j = 0; j < d; j++) e += a[j] * w['place.weight'][(M.base + k) * d + j]; z[k] = e; }
    const m = linear('move', q, N.mix * 4), W = softmax(Array.from({ length: N.mix }, (_, k) => m[k * 4])); clouds.push(Array.from({ length: N.mix }, (_, k) => ({ w: W[k], x: at(p + 11) + 10 * m[k * 4 + 1], y: at(p + 12) + 10 * m[k * 4 + 2], s: Math.exp(2 * Math.max(-1, Math.min(3.5, m[k * 4 + 3]))) + 49 }))); return softmax(z);
  });
  return { place, clouds, site: [...softmax([0, 1, 2].map(i => (M.sites.includes(i) ? s[i] : -1e4)))], soon: sigmoid(linear('soon', c, 1)[0]) };
}
/** What the model makes of round `r` at `t` (ms). */
export function ask(N: Net, m: Place, G: Pick<GameFile, 'players'>, r: Round, t: number, b: Before): Thought { const x = new Float32Array(INPUT); describe(G, r, t, m, b, x); return think(N, x); }
/** The file prep/net.py writes: half-precision numbers one after the other; `shape` says whose. */
export function unpack(head: Omit<Net, 'w'> & { shape: [string, number][] }, bytes: ArrayBuffer): Net {
  const b = new Uint16Array(bytes), w: Net['w'] = {}; let i = 0; for (const [name, n] of head.shape) { const a = (w[name] = new Float32Array(n)); for (let k = 0; k < n; k++) { const v = b[i++], e = (v >> 10) & 31, m = v & 1023; a[k] = (v & 32768 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -14 * (m / 1024)); } }
  return { ...head, w };
}
