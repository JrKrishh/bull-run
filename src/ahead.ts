// What will they do next? From where everybody is now (and was four seconds ago): find the earlier moments in which a
// player stood there, came from there, and had teammates and opponents in similar places, and see where they were ten
// seconds later. The site comes from the whole rounds that looked like this one. Nothing after the moment itself is read,
// and only earlier matches are searched. The app and its check (prep/ahead.ts) use this same file.
// Tried and dropped: earlier rounds of the same match, the team's own rounds counting more, who carries the spike, utility.
import { find, next, ROW, STEP, UNSEEN, weight, type Found, type Moments } from './moments.ts';

/** Fewer earlier matches on a map than this are too few to call from. */
export const ENOUGH = 20;
export const AHEAD = 10;   // seconds: how far ahead, and at least this long between calls
type Cell = [number, number];
/** Slots: the five attackers, then the five defenders. at: where they were last seen, at most six seconds ago; was: four seconds before, if known; both in cells. */
export interface Now { t: number; alive: boolean[]; at: (Cell | null)[]; was: (Cell | null)[] }
/** One player's next ten seconds. to: the likeliest places with their chance; x, y: where most of the look-alikes ended up close together, in cells. */
export interface Move { slot: number; from: number; to: { z: number; p: number }[]; x: number; y: number; n: number }
export interface Hit { sites: { site: string; p: number }[]; soon: number; found: Found }

type Rows = { snaps: (number | null)[][]; kills: { t: number; v: number }[] };
/** Where everybody was last seen by `t` (ms). Later rows are never read: the feed has gaps, and sliding towards the next row would give the future away. */
export function known(M: Pick<Moments, 'min'>, r: Rows, slots: number[], t: number): Now {
  const last = (s: number, by: number, old: number): Cell | null => {
    let b: (number | null)[] | null = null; for (const q of r.snaps) { if ((q[0] as number) > by) break; if (q[1 + s * 2] != null) b = q; }
    return b && by - (b[0] as number) <= old ? [((b[1 + s * 2] as number) - M.min.x) / 100, ((b[2 + s * 2] as number) - M.min.y) / 100] : null;
  };
  const alive = slots.map(s => !r.kills.some(k => k.v === s && k.t <= t));
  return { t, alive, at: slots.map((s, i) => (alive[i] ? last(s, t, 6000) : null)), was: slots.map((s, i) => (alive[i] ? last(s, t - 4000, 8000) : null)) };
}
/** When to call, in ms: at the start and every ten seconds after, up to `end`. The feed has gaps: a call waits until everybody was seen in the last two seconds. */
export function callTimes(r: Pick<Rows, 'snaps'>, end: number): number[] {
  const out: number[] = []; let due = 0;
  for (const q of r.snaps) { const t = Math.max(due, q[0] as number); if ((q[0] as number) < due - 2000) continue; if (t >= end) break; out.push(t); due = t + AHEAD * 1000; }
  return out;
}
/** Where a player really was at `t` (ms): the row nearest to it, 2.5 s off at most; null if nobody was seen then, they were dead or the round was over. Only for the score, never for a call. */
export function came(M: Pick<Moments, 'min'>, r: Rows & { len: number }, s: number, t: number): Cell | null {
  if (t >= r.len || r.kills.some(k => k.v === s && k.t <= t)) return null; let b: (number | null)[] | null = null, off = 2501;
  for (const q of r.snaps) { const d = Math.abs((q[0] as number) - t); if (q[1 + s * 2] != null && d < off) { off = d; b = q; } }
  return b && [((b[1 + s * 2] as number) - M.min.x) / 100, ((b[2 + s * 2] as number) - M.min.y) / 100];
}
export const zoneOf = (zone: Uint8Array, c: Cell) => { const f = (v: number) => Math.max(0, Math.min(UNSEEN - 1, Math.floor(v))); return zone[f(c[1]) * 256 + f(c[0])]; };

/** Chosen on the 40-70% stretch. Squared metres between two moments: this player's place, heading, the clock, the nearest teammate and opponent for each of theirs. sigma: how fast a look-alike loses weight; width: how close together the ends have to be. */
const LIKE = { near: 144, heading: 0.7, clock: 0.7, sigma: 8, width: 7, keep: 500, steps: 3 };
/** A call given at least this chance is drawn as a sure one. */
export const SURE = 0.55;
/** Look-alikes promise too much: said 65%, came 52%. This line, fitted on the same stretch, makes the chance one to print. */
const honest = (p: number) => 0.78 * p + 0.03;

/** Where each player of one side will be in ten seconds. upto: only matches before this one. Up to the plant only: the stored rounds end there. */
export function moves(M: Moments, now: Now, side: 'atk' | 'def', upto: number, zone: Uint8Array): Move[] {
  const o = side === 'atk' ? 0 : 5, e = 5 - o, five = [0, 1, 2, 3, 4], me = five.map(i => o + i).filter(i => now.at[i]), st = now.t / 1000 / STEP, far = (AHEAD / STEP) * ROW, back = (4 / STEP) * ROW;
  type Row = { d: number; b: number; j: number }; const rows: Row[][] = me.map(() => []), cut = me.map(() => Infinity), best = (l: Row[]) => { l.sort((a, b) => a.d - b.d); if (l.length > LIKE.keep) l.length = LIKE.keep; return l; }, P = me.map(i => { const p = now.at[i]!, w = now.was[i]; return w ? [p[0], p[1], p[0] - w[0], p[1] - w[1]] : p; });   // place, and heading if known
  for (const r of M.rounds) {
    if (r.g >= upto) break;
    for (let s = Math.max(4 / STEP, Math.floor(st) - LIKE.steps); s <= Math.min(r.k - 1 - AHEAD / STEP, Math.ceil(st) + LIKE.steps); s++) {
      const b = (r.from + s) * ROW + 1, clock = LIKE.clock * ((s - st) * STEP) ** 2;
      for (let j = 0; j < 5; j++) {
        const k = b + (o + j) * 2, x = M.at[k], y = M.at[k + 1]; if (x >= UNSEEN || M.at[k + far] >= UNSEEN) continue; const px = M.at[k - back], py = M.at[k - back + 1];
        for (let m = 0; m < P.length; m++) {
          const p = P[m], dx = x + 0.5 - p[0], dy = y + 0.5 - p[1], d = dx * dx + dy * dy; if (d > LIKE.near) continue;
          const hx = x - px - p[2], hy = y - py - p[3], v = d + (p.length < 4 ? 0 : LIKE.heading * (px >= UNSEEN ? 18 : hx * hx + hy * hy)) + clock; if (v >= cut[m]) continue;
          const l = rows[m]; l.push({ d: v, b, j }); if (l.length === 8 * LIKE.keep) cut[m] = best(l)[LIKE.keep - 1].d;
        }
      }
    }
  }
  /** How far off the others were: for each one now, the nearest one then, 20 m at most. */
  const others = (b: number, from: number, list: Cell[], skip: number) => {
    let sum = 0; for (const c of list) { let best = 400; for (let j = 0; j < 5; j++) { const k = b + (from + j) * 2; if (j === skip || M.at[k] >= UNSEEN) continue; best = Math.min(best, (M.at[k] + 0.5 - c[0]) ** 2 + (M.at[k + 1] + 0.5 - c[1]) ** 2); } sum += best; } return list.length ? sum / list.length : 0;
  };
  const foes = five.map(i => now.at[e + i]).filter(c => c != null);
  return me.flatMap((i, m) => {
    const mates = five.map(j => o + j).filter(j => j !== i).map(j => now.at[j]).filter(c => c != null), near = best(rows[m]); if (near.length < 20) return [];
    const D = near.map(q => q.d + others(q.b, o, mates, q.j) + others(q.b, e, foes, -1)), least = Math.min(...D), end = near.map((q, k) => ({ x: M.at[q.b + (o + q.j) * 2 + far] + 0.5, y: M.at[q.b + (o + q.j) * 2 + far + 1] + 0.5, w: Math.exp((least - D[k]) / (2 * LIKE.sigma ** 2)) }));
    const by = new Map<number, number>(); let all = 0; for (const q of end) { const z = zoneOf(zone, [q.x, q.y]); by.set(z, (by.get(z) ?? 0) + q.w); all += q.w; }
    const top = end.sort((a, b) => b.w - a.w).slice(0, 80), thick = (q: { x: number; y: number }) => top.reduce((s, c) => s + c.w * Math.exp(-((q.x - c.x) ** 2 + (q.y - c.y) ** 2) / (2 * LIKE.width ** 2)), 0), to = top.map(q => ({ q, v: thick(q) })).reduce((a, b) => (b.v > a.v ? b : a)).q;
    return [{ slot: i, from: zoneOf(zone, now.at[i]!), to: [...by].map(([z, w]) => ({ z, p: honest(w / all) })).sort((a, b) => b.p - a.p).slice(0, 5), x: to.x, y: to.y, n: near.length }];
  });
}

/** Fitted on the 40-70% stretch. SITE: how much the look-alike rounds count, and each fifth of the defenders within 25 m of it. SOON: nothing, the look-alikes, the third attacker's distance to the nearest site (10 m), minutes gone, attackers and defenders alive (fifths). */
const SITE = [1.24, -1.36], SOON = [1.41, 0.99, -0.32, 0.69, 0.86, -1.36];
/** Which site they get three players onto (or plant at), if any, and the chance that it happens in the next ten seconds. */
export function hit(M: Moments, now: Now, sites: { sup: string; x: number; y: number }[], team: string, upto: number, zone: Uint8Array): Hit | null {
  const A = now.at.slice(0, 5).filter(c => c != null), D = now.at.slice(5).filter(c => c != null), them = now.alive.slice(0, 5).filter(Boolean).length, us = now.alive.slice(5).filter(Boolean).length, step = Math.round(now.t / 1000 / STEP); if (!A.length || !us) return null;
  const f = find(M, { side: 'atk', step, spots: A.map(c => [c[0] - 0.5, c[1] - 0.5]), them, us, team, upto }, zone); if (f.seen < 100) return null;
  const go = next(M, f, step), none = go.find(q => q.site === '-')?.p ?? 0, S = sites.map(s => ({ site: s.sup, x: (s.x - M.min.x) / 100, y: (s.y - M.min.y) / 100 })), off = (c: Cell, s: { x: number; y: number }) => Math.hypot(c[0] - s.x, c[1] - s.y);
  const e = S.map(s => Math.exp(SITE[0] * Math.log((go.find(q => q.site === s.site)?.p ?? 0) / (1 - none + 1e-6) + 0.02) + (SITE[1] * D.filter(c => off(c, s) < 25).length) / 5)), sum = e.reduce((a, b) => a + b, 0);
  let w = 0, sw = 0; for (const l of f.like) { const r = M.rounds[l.r], v = weight(l, { sigma: 8, usual: 2, own: 4 }), d = r.hit == null ? 99 : r.hit - l.s * STEP; w += v; if (d > 0 && d <= AHEAD) sw += v; }
  const ps = w ? sw / w : 0, third = Math.min(...S.map(s => { const d = A.map(c => off(c, s) / 10).sort((a, b) => a - b); return d[Math.min(2, d.length - 1)]; })), x = [1, Math.log((ps + 0.02) / (1.02 - ps)), third, now.t / 60000, them / 5, us / 5];
  return { sites: S.map((s, i) => ({ site: s.site, p: e[i] / sum })).sort((a, b) => b.p - a.p), soon: 1 / (1 + Math.exp(-x.reduce((a, v, i) => a + v * SOON[i], 0))), found: f };
}
