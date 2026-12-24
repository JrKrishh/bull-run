// "Rounds like this one": put down the opponents you can see, and find the earlier rounds with somebody in those places
// at that time. From them: where the others were, and which site was hit. The app and its check (prep/moments.ts) use
// this same file. Tried and dropped: walking distance instead of straight lines (no better).
import type { Callout } from './data.ts';

/** Positions are in 1 m cells, one row of 21 bytes each 2 s until the plant: time, five attackers, five defenders (x, y). */
export const STEP = 2, ROW = 21, DEAD = 255, UNSEEN = 254;
/** g: match in date order; site and hit (seconds): where and when they had three on a site; from, k: rows in `at`. */
export interface MomentRound { g: number; n: number; atk: string; def: string; win: number; site: string | null; hit: number | null; from: number; k: number }
export interface Moments { min: { x: number; y: number }; games: [string, number, string][]; teams: Record<string, string>; rounds: MomentRound[]; at: Uint8Array }
/** step: time in steps; spots: the ones you see, in cells; them, us: players alive; skip: a match to leave out; upto: only matches before this one. */
export interface Ask { side: 'atk' | 'def'; step: number; spots: [number, number][]; them: number; us: number; team?: string; skip?: number; upto?: number }
/** v: how far off it is, in square metres per player seen, plus a little for time and players alive; rest: where the others were. */
export interface Like { r: number; s: number; v: number; rest: [number, number][]; own: boolean }
export interface Found { like: Like[]; usual: Float64Array; sites: Record<string, number>; seen: number }

/** Chosen on the 40-70% stretch: sigma in metres, how many rounds the usual counts for, and how many one of their own rounds counts for. */
const WHERE = { sigma: 6, usual: 3, own: 2 }, NEXT = { sigma: 8, usual: 2, own: 4 }, KEEP = 250, FAR = 900;
/** Close enough to call it the same situation: about 6 m off for each player seen. */
export const CLOSE = 36;
const first = (side: Ask['side']) => (side === 'atk' ? 0 : 5);
export const cell = (M: Moments, r: MomentRound, s: number, i: number): [number, number] => { const o = (r.from + s) * ROW + 1 + i * 2; return [M.at[o], M.at[o + 1]]; };
export const toCell = (M: Moments, x: number, y: number): [number, number] => [(x - M.min.x) / 100 - 0.5, (y - M.min.y) / 100 - 0.5];
export const toWorld = (M: Moments, c: [number, number]) => ({ x: M.min.x + (c[0] + 0.5) * 100, y: M.min.y + (c[1] + 0.5) * 100 });

/** The nearest callout of every cell. */
export function zones(M: Moments, cs: Callout[]): Uint8Array {
  const z = new Uint8Array(65536);
  for (let y = 0; y < UNSEEN; y++) for (let x = 0; x < UNSEEN; x++) { const p = toWorld(M, [x, y]); let b = 0, bd = Infinity; cs.forEach((c, i) => { const d = (c.x - p.x) ** 2 + (c.y - p.y) ** 2; if (d < bd) { bd = d; b = i; } }); z[y * 256 + x] = b; }
  return z;
}

/** The living players of one side, those nearest to a living enemy first: the ones you would see. */
export function front(M: Moments, r: MomentRound, s: number, side: Ask['side']): [number, number][] {
  const of = (o: number) => [0, 1, 2, 3, 4].map(i => cell(M, r, s, o + i)).filter(p => p[0] < UNSEEN), mine = of(first(side)), foe = of(5 - first(side)), near = (p: [number, number]) => Math.min(...foe.map(q => Math.hypot(p[0] - q[0], p[1] - q[1])));
  return mine.sort((a, b) => near(a) - near(b));
}
export const alive = (M: Moments, r: MomentRound, s: number, side: Ask['side']) => [0, 1, 2, 3, 4].filter(i => cell(M, r, s, first(side) + i)[0] !== DEAD).length;

export function find(M: Moments, a: Ask, zone: Uint8Array): Found {
  const o = first(a.side), e = 5 - o, n = a.spots.length, D = a.spots.map(() => new Float64Array(5)), like: Like[] = [], usual = new Float64Array(256), sites: Record<string, number> = {}; let seen = 0;
  // The cheapest way to give every spot its own player.
  let best = 0, pick: number[] = []; const now: number[] = [];
  const give = (j: number, used: number, sum: number) => { if (sum >= best) return; if (j === n) { best = sum; pick = [...now]; return; } for (let i = 0; i < 5; i++) if (!(used & (1 << i))) { now[j] = i; give(j + 1, used | (1 << i), sum + D[j][i]); } };
  for (let ri = 0; ri < M.rounds.length; ri++) {
    const r = M.rounds[ri]; if (a.upto != null && r.g >= a.upto) break; if (r.g === a.skip) continue;
    let v = FAR, at = -1, who: number[] = [];
    for (let s = Math.max(0, a.step - 3); s <= Math.min(r.k - 1, a.step + 3); s++) {
      const b = (r.from + s) * ROW + 1; let lost = 0, gone = 0; for (let i = 0; i < 5; i++) { if (M.at[b + (o + i) * 2] === DEAD) lost++; if (M.at[b + (e + i) * 2] === DEAD) gone++; }
      if (lost !== 5 - a.them) continue;
      if (s === a.step) { for (let i = 0; i < 5; i++) { const x = M.at[b + (o + i) * 2]; if (x < UNSEEN) { usual[zone[M.at[b + (o + i) * 2 + 1] * 256 + x]]++; seen++; } } const k = r.site ?? '-'; sites[k] = (sites[k] ?? 0) + 1; }
      if (!n) continue;
      const extra = (STEP * (s - a.step)) ** 2 + 9 * Math.abs(gone - (5 - a.us)); let least = 0;
      for (let j = 0; j < n; j++) { let m = Infinity; for (let i = 0; i < 5; i++) { const x = M.at[b + (o + i) * 2], y = M.at[b + (o + i) * 2 + 1], d = x >= UNSEEN ? 1e4 : Math.min(3600, (x - a.spots[j][0]) ** 2 + (y - a.spots[j][1]) ** 2); D[j][i] = d; if (d < m) m = d; } least += m; }
      if (least / n + extra >= v) continue;
      best = (v - extra) * n; pick = []; give(0, 0, 0); if (pick.length) { v = best / n + extra; at = s; who = pick; }
    }
    if (at >= 0) like.push({ r: ri, s: at, v, own: (a.side === 'atk' ? r.atk : r.def) === a.team, rest: [0, 1, 2, 3, 4].filter(i => !who.includes(i)).map(i => cell(M, r, at, o + i)).filter(p => p[0] < UNSEEN) });
  }
  return { like: like.sort((p, q) => p.v - q.v).slice(0, KEEP), usual, sites, seen };
}

export const weight = (l: Like, q = WHERE) => Math.exp(-l.v / (2 * q.sigma * q.sigma)) * (l.own ? q.own : 1);
/** The chance that any one of the others is in each callout, most likely first. */
export function others(f: Found, zone: Uint8Array): { z: number; p: number }[] {
  const p = Float64Array.from(f.usual, v => (f.seen ? (WHERE.usual * v) / f.seen : 0));
  for (const l of f.like) for (const c of l.rest) p[zone[c[1] * 256 + c[0]]] += weight(l) / l.rest.length;
  const sum = p.reduce((a, b) => a + b, 0) || 1; return [...p].map((v, z) => ({ z, p: v / sum })).filter(q => q.p > 0).sort((a, b) => b.p - a.p);
}
/** Which site they get three players onto (or plant at), "-" for none, and how many seconds from now it usually takes. */
export function next(M: Moments, f: Found, step: number): { site: string; p: number; secs: number | null }[] {
  const n = Object.values(f.sites).reduce((a, b) => a + b, 0) || 1, p: Record<string, number> = Object.fromEntries(Object.entries(f.sites).map(([k, v]) => [k, (NEXT.usual * v) / n])), when: Record<string, [number, number][]> = {};
  for (const l of f.like) { const r = M.rounds[l.r], k = r.site ?? '-', w = weight(l, NEXT); p[k] = (p[k] ?? 0) + w; if (r.hit != null && r.hit > l.s * STEP) (when[k] ??= []).push([r.hit - l.s * STEP, w]); }
  const sum = Object.values(p).reduce((a, b) => a + b, 0) || 1, mid = (l: [number, number][] = []) => { const all = l.reduce((a, q) => a + q[1], 0); let a = 0; for (const [t, w] of l.sort((x, y) => x[0] - y[0])) if ((a += w) >= all / 2) return Math.round(t); return null; };
  return Object.entries(p).map(([site, v]) => ({ site, p: v / sum, secs: mid(when[site]) })).sort((a, b) => b.p - a.p);
}
