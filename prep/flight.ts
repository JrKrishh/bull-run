// How each thing that is thrown flies: speed, pull and bounce are fitted to throws that hurt somebody (where the victims
// stood is where it came down, give or take the size of the fire), on the first 70% of the matches, and tried on the rest.
// Writes local-data/flight.json { specs, bolt, check }. Needs prep/throws.ts and the measured maps. `node prep/flight.ts`, ~2 min.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { bolts, field, fly, RADIUS, type Bolt, type Field, type Flights, type Spec } from '../src/flight.ts';
import type { MapData } from '../src/data.ts';
import type { Game } from './extract.ts';
import type { Throws } from './throws.ts';

/** How long after the cast somebody may be hurt by it, s. If two casts could have done it, neither is used. */
const LATE: Record<string, number> = { 'snake-bite': 14, incendiary: 14, nanoswarm: 200, 'mosh-pit': 10, 'frag-ment': 12, 'hot-hands': 12, 'paint-shells': 8, 'special-delivery': 8, 'shock-bolt': 8 };
/** The fire of Phoenix comes down after a second and a half in the air, wherever it is then. */
const AIR: Record<string, number> = { 'hot-hands': 1.5 };
export interface Shot { ab: string; map: string; key: string; p: [number, number, number]; d: [number, number, number]; gap: number; x: number; y: number; after: number }

/** Throws that hurt somebody, in the order they were played: from where, along which aim, and where the first victim stood in the first second. */
export function shots(games = 'local-data/games/', throws = 'local-data/throws/'): Shot[] {
  const out: Shot[] = [];
  for (const f of readdirSync(throws)) {
    const g = JSON.parse(readFileSync(games + f, 'utf8')) as Game, T = JSON.parse(readFileSync(throws + f, 'utf8')) as Throws;
    for (const r of g.rounds) {
      const q = T.rounds[r.n], by = new Map<Game['rounds'][0]['casts'][0], typeof q.hurt>(); if (!q) continue;
      for (const h of q.hurt) { if (!LATE[h[3]]) continue; const c = r.casts.filter(c => c.s === h[1] && c.ab === h[3] && c.t <= h[0] && c.t > h[0] - LATE[h[3]] * 1000); if (c.length === 1) { const l = by.get(c[0]); if (l) l.push(h); else by.set(c[0], [h]); } }
      for (const [c, l] of by) {
        if (c.q !== 'ok' || !(c.dx || c.dy)) continue; const bolt = c.ab === 'shock-bolt', first = l.filter(h => h[0] <= l[0][0] + (bolt ? 60 : 1200) && (bolt || h[2] === l[0][2])), m = q.moves.find(m => m[1] === c.s && Math.abs(m[0] - c.t) < 5);
        out.push({ ab: c.ab, map: g.map, key: `${g.startedAt} ${f} ${String(r.n).padStart(2, '0')}`, p: [c.x, c.y, c.z], d: [c.dx, c.dy, c.dz], gap: m?.[5] ?? 0, x: first.reduce((s, h) => s + h[7], 0) / first.length, y: first.reduce((s, h) => s + h[8], 0) / first.length, after: (l[0][0] - c.t) / 1000 });
      }
    }
  }
  return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

const maps = new Map<string, Field>(); const on = (m: string) => { let f = maps.get(m); if (!f) maps.set(m, f = field((JSON.parse(readFileSync(`local-data/maps/${m}.json`, 'utf8')) as MapData).shape!)); return f; };
export const steep = (d: ArrayLike<number>) => (Math.asin(Math.max(-1, Math.min(1, d[2]))) * 180) / Math.PI;
const off = (s: Shot, x: number, y: number) => Math.hypot(x - s.x, y - s.y) / 100;
/** Turn one number after the other, in ever smaller steps, for as long as it helps. */
function descend(q: number[], by: number[], loss: (q: number[]) => number, rounds: number): [number[], number] {
  let l = loss(q); by = by.slice(); for (let r = 0; r < rounds; r++) { for (let i = 0; i < q.length; i++) for (const s of [1, -1]) for (;;) { const n = q.slice(); n[i] += s * by[i]; const m = loss(n); if (m >= l - 1e-5) break; l = m; q = n; } by = by.map(v => v * 0.58); } return [q, l];
}
const STEPS = [-10, 0, 10, 20, 45, 91], bin = (s: Shot) => STEPS.findIndex(v => steep(s.d) < v);
/** At most so many of each steepness, and the rare high ones count for more: else the fit is about level throws only. */
function fair(l: Shot[], most: number): { s: Shot; w: number }[] { const by = STEPS.map((_, b) => l.filter(s => bin(s) === b)).map(q => q.filter((_, i) => i % Math.max(1, Math.ceil(q.length / most)) === 0)); return by.flatMap(q => q.map(s => ({ s, w: 1 / Math.sqrt(Math.max(20, q.length)) }))); }

function fit(ab: string, early: Shot[]): Spec {
  const S = fair(early, 300), all = S.reduce((s, q) => s + q.w, 0), spec = (q: number[]): Spec => ({ v: q[0], g: q[1], up: q[2], h: 150, back: q[3], slide: q[4], ...(AIR[ab] ? { air: AIR[ab] } : {}) });
  const loss = (q: number[]) => (q[0] < 5 || q[1] < 2 || q[3] < 0 || q[3] > 0.9 || q[4] < 0 ? 99 : S.reduce((s, { s: x, w }) => { const l = fly(on(x.map), spec(q), x.p, x.d); return s + w * Math.min(10, off(x, l.x, l.y)); }, 0) / all);
  let best: number[] = [], bl = Infinity; for (const v of [14, 19, 25]) for (const g of [5, 6.5, 8.3, 10]) for (const u of [0, 3]) { const q = [v, g, u, 0.4, 0.1], l = loss(q); if (l < bl) { bl = l; best = q; } }
  return spec(descend(best, [3, 1.5, 2, 0.2, 0.15], loss, 9)[0]);
}
/** Sova's bolts: how long the bow was drawn and how often it bounces are not in the data, but where and when it hit narrows it down. */
function fitBolt(early: Shot[]): Bolt {
  const S = early.filter((_, i) => i % Math.max(1, Math.floor(early.length / 290)) === 0), of = (q: number[]): Bolt => ({ v: q[0], more: q[1], g: q[2], up: q[3], h: 150, back: q[4], slide: 0, late: q[5] });
  const loss = (q: number[]) => (q[0] < 5 || q[1] < 0 || q[2] < 2 || q[4] < 0.1 || q[4] > 1 ? 9 : S.reduce((s, x) => s + Math.min(...bolts(on(x.map), of(q), x.p, x.d).map(l => Math.min(1, off(x, l.x, l.y) / 8) + Math.min(1, Math.abs(x.after - l.t - q[5]) / 0.3))), 0) / S.length);
  let best: number[] = [], bl = Infinity; for (const q of [[12, 3, 8, 3, 0.6, 0], [10, 10, 7, 0, 0.6, 0], [18, 0.5, 8, 3, 0.6, 0]]) { const [r, l] = descend(q, [3, 2, 1.5, 1.5, 0.15, 0.08], loss, 5); if (l < bl) { bl = l; best = r; } } return of(best);
}
const share = (l: number[], within: number) => l.filter(v => v <= within).length / Math.max(1, l.length), middle = (l: number[]) => l.slice().sort((a, b) => a - b)[l.length >> 1];
/** What the app would have said without any of this: as far along the aim as this ability usually hurts somebody. */
function check(ab: string, early: Shot[], late: Shot[], S: Spec): Flights['check'][string] {
  const usual = middle(early.map(s => off(s, s.p[0], s.p[1]))), plain = (s: Shot) => { const l = Math.hypot(s.d[0], s.d[1]) || 1; return off(s, s.p[0] + (s.d[0] / l) * usual * 100, s.p[1] + (s.d[1] / l) * usual * 100); }, ours = (s: Shot) => { const l = fly(on(s.map), S, s.p, s.d); return off(s, l.x, l.y); }, r = RADIUS[ab];
  const row = (l: Shot[]) => { const a = l.map(ours), b = l.map(plain); return { n: l.length, middle: middle(a), inside: share(a, r), near: share(a, r + 2), plain: share(b, r) }; }, slow = late.filter(s => s.gap >= 400), fast = late.filter(s => s.gap < 400), high = fast.filter(s => steep(s.d) >= 45); return { ...row(fast), ...(high.length > 9 ? { high: row(high) } : {}), ...(slow.length > 19 ? { slow: row(slow) } : {}) };
}

if (!isMainThread) { const { ab, early, late } = workerData as { ab: string; early: Shot[]; late: Shot[] }, ok = early.filter(s => s.gap < 400);
  if (ab === 'shock-bolt') { const B = fitBolt(ok), L = late.filter(s => s.gap < 400), hit = (turn: number) => share(L.map(s => { const c = Math.cos(turn), q = Math.sin(turn), d = [s.d[0] * c - s.d[1] * q, s.d[0] * q + s.d[1] * c, s.d[2]]; return bolts(on(s.map), B, s.p, d).some(l => off(s, l.x, l.y) <= 4.5 && Math.abs(s.after - l.t - B.late) <= 0.15) ? 0 : 1; }), 0); parentPort!.postMessage({ ab, B, check: { n: L.length, inside: hit(0), luck: (hit(0.7) + hit(-0.7)) / 2 } }); }
  else { const S = fit(ab, ok); parentPort!.postMessage({ ab, S, check: check(ab, ok, late, S) }); } }
else if (import.meta.main) {
  const t = Date.now(), all = shots(), keys = [...new Set(all.map(s => s.key.slice(0, -3)))], cut = keys[Math.floor(keys.length * 0.7)], F: Flights = { specs: {}, bolt: null, check: {} };
  await Promise.all(Object.keys(LATE).map(ab => new Promise<void>((ok, no) => { const l = all.filter(s => s.ab === ab), w = new Worker(new URL(import.meta.url), { workerData: { ab, early: l.filter(s => s.key < cut), late: l.filter(s => s.key >= cut) } }); w.on('error', no); w.on('message', m => { if (m.B) F.bolt = m.B; else F.specs[ab] = m.S; F.check[ab] = m.check; ok(); }); })));
  mkdirSync('local-data', { recursive: true }); writeFileSync('local-data/flight.json', JSON.stringify(F, null, 1)); const pc = (v: number) => `${Math.round(100 * v)}%`;
  for (const [ab, c] of Object.entries(F.check)) { const s = F.specs[ab]; console.log(ab.padEnd(17), s ? `${s.v.toFixed(1)} m/s, falls ${s.g.toFixed(1)}, up ${s.up.toFixed(1)}, back ${s.back.toFixed(2)}, slide ${s.slide.toFixed(2)}` : JSON.stringify(F.bolt), '\n   later:', c.n, 'inside', pc(c.inside), c.near != null ? `(2 m around it ${pc(c.near)}), without the flight ${pc(c.plain!)}, middle ${c.middle!.toFixed(1)} m` : `by luck ${pc(c.luck!)}`, c.high ? `| thrown high: ${c.high.n}, inside ${pc(c.high.inside)}, without ${pc(c.high.plain)}` : '', c.slow ? `| one look a second: ${c.slow.n}, inside ${pc(c.slow.inside)}` : ''); }
  console.log(`${all.length} throws that hurt, ${((Date.now() - t) / 1000).toFixed(0)} s`);
}
