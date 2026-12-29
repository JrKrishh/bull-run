// How attackers get past a trap: which throws really came down on one, what was sent toward it just before the first of them
// walked up, and what helped that first player. GRID logs the aim, not the landing, and most things aimed at a trap come down
// 15 m away from it; so a throw counts only when its worked-out flight (src/flight.ts) ends on the trap.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Cast, Round } from './extract.ts';
import { deathTime, econ, landing, traps, type Raster } from './round.ts';
import type { MapData } from '../src/data.ts';
import { bolts, field, fly, RADIUS, type Field, type Flights } from '../src/flight.ts';
import { ABILITIES, type ClearCheck, type Effect } from '../src/utility.ts';

/** Where a throw may have come down, cm; nothing for one that cannot be worked out. */
export type Lands = (map: string, c: Cast) => [number, number][];
export function landsOf(out: string): Lands {
  let F: Flights; try { F = JSON.parse(readFileSync(path.join(out, 'flight.json'), 'utf8')) as Flights; } catch { return () => []; }
  const maps = new Map<string, Field | null>(), on = (m: string) => { if (!maps.has(m)) { let f: Field | null = null; try { f = field((JSON.parse(readFileSync(path.join(out, 'maps', `${m}.json`), 'utf8')) as MapData).shape!); } catch { /* not measured */ } maps.set(m, f); } return maps.get(m)!; };
  return (map, c) => { const M = on(map), S = F.specs[c.ab], p = [c.x, c.y, c.z], d = [c.dx, c.dy, c.dz]; if (!M) return []; if (c.ab === 'shock-bolt') return F.bolt ? bolts(M, F.bolt, p, d).map(b => [b.x, b.y]) : []; if (!S) return []; const f = fly(M, S, p, d); return f.roof ? [] : [[f.x, f.y]]; };
}

/** A throw at a trap: the cast, where the trap stood, and whether it came down on it or was only sent that way. */
/** off: how far from the trap it came down, or for something sent toward it, how far past the trap its line goes (cm). */
export interface Sent { c: Cast; x: number; y: number; lands: boolean; off: number }
/** The first attacker within 5 m of a trap that was still where it was put. near: attackers within 18 m, guard: defenders within 20 m. */
export interface WalkUp { x: number; y: number; ab: string; t: number; s: number; owner: boolean; a: number; d: number; near: number; guard: number; full: boolean; hit: boolean; died: boolean; traded: boolean; won: boolean }

export function trapWork(r: Round, A: number[], D: number[], map: string, R: Raster | undefined, lands: Lands): { walks: WalkUp[]; sent: Sent[] } {
  const end = r.plant?.t ?? r.len, walks: WalkUp[] = [], sent = new Map<Cast, Sent>(), dead = new Map([...A, ...D].map(s => [s, deathTime(r, s)]));
  const ways = new Map([...A, ...D].map(s => { const l: [number, number, number][] = []; for (const n of r.snaps) { const t = n[0] as number, x = n[1 + s * 2], y = n[2 + s * 2]; if (t >= 0 && t <= Math.min(end, dead.get(s)!) && x != null && y != null) l.push([t, x, y]); } const k = r.kills.find(q => q.v === s); if (k && k.t <= end) l.push([k.t, k.vx, k.vy]); return [s, l] as const; }));
  const at = (s: number, t: number): [number, number] | null => { const l = ways.get(s)!, i = l.findIndex(p => p[0] >= t); if (i < 0) { const z = l.at(-1); return z && t - z[0] < 3000 ? [z[1], z[2]] : null; } if (!i) return [l[0][1], l[0][2]]; const a = l[i - 1], b = l[i], u = (t - a[0]) / Math.max(1, b[0] - a[0]); return [a[1] + u * (b[1] - a[1]), a[2] + u * (b[2] - a[2])]; };
  const down = new Map<Cast, [number, number][]>(), thrown = r.casts.filter(c => A.includes(c.s) && ABILITIES[c.ab] && c.sl !== 'PASSIVE' && c.q === 'ok' && c.t > 0 && c.t < end);
  const keep = (c: Cast, x: number, y: number, isOn: boolean, off: number) => { const was = sent.get(c); if (!was || (isOn && !was.lands) || (isOn === was.lands && off < was.off)) sent.set(c, { c, x, y, lands: isOn, off }); };
  for (const c of traps(r, D)) {
    const [px, py] = landing(R, c), moved = r.casts.find(q => q.s === c.s && q.ab === c.ab && q.t > 15000)?.t ?? Infinity, gone = Math.min(moved, dead.get(c.s)!), far = (x: number, y: number) => Math.hypot(x - px, y - py); let t = Infinity, who = -1, hit = false;
    for (const s of A) { const l = ways.get(s)!; for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i]; if (b[0] - a[0] > 6000) continue; const dx = b[1] - a[1], dy = b[2] - a[2], q = dx * dx + dy * dy, u = q ? Math.max(0, Math.min(1, ((px - a[1]) * dx + (py - a[2]) * dy) / q)) : 0; if (far(a[1] + u * dx, a[2] + u * dy) >= 500) continue; const w = a[0] + u * (b[0] - a[0]); if (w > 3000 && w < t) { t = w; who = s; } break; } }
    for (const q of thrown) {
      if (q.t < c.t || q.t > gone) continue; const hl = Math.hypot(q.dx, q.dy) || 1, vx = px - q.x, vy = py - q.y, dist = Math.hypot(vx, vy), along = (vx * q.dx + vy * q.dy) / hl, off = Math.abs(vx * q.dy - vy * q.dx) / hl;
      if (RADIUS[q.ab] && dist < 6000 && (dist < 1000 || along > dist * 0.7)) { let l = down.get(q); if (!l) down.set(q, (l = lands(map, q))); const d = l.length ? Math.min(...l.map(p => far(p[0], p[1]))) : Infinity; if (d <= 100 * (RADIUS[q.ab] + 1)) { keep(q, px, py, true, d); if (q.t < t - 300) hit = true; } }
      const sort = ABILITIES[q.ab].sort; if ((sort === 'recon' || sort === 'flash') && q.t > t - 10000 && q.t < t + 300 && dist > 500 && dist < 3500 && along > 0 && off < 500) keep(q, px, py, false, off);
    }
    if (who < 0 || t > moved || t >= end) continue;
    const alive = (l: number[]) => l.filter(s => dead.get(s)! > t - 1), close = (l: number[], m: number) => alive(l).filter(s => { const p = at(s, t); return p && far(...p) < m; }).length, k = r.kills.find(q => q.v === who && q.t < t + 6000);
    walks.push({ x: px, y: py, ab: c.ab, t, s: who, owner: dead.get(c.s)! > t, a: alive(A).length, d: alive(D).length, near: close(A, 1800), guard: close(D, 2000), full: econ(r, A) === 'full', hit, died: !!k, traded: !!k && r.kills.some(q => q.v === k.k && q.t > k.t && q.t < k.t + 4000), won: r.win === r.atk });
  }
  return { walks, sent: [...sent.values()] };
}

/** With and without something, among cases that are otherwise alike (`like`): the shares, the gap in points and its 95% margin, and the gap in the earlier and the later half of the matches. held: the same way in both halves and more than chance. */
export function effect<T>(rows: T[], has: (r: T) => boolean, came: (r: T) => boolean, like: (r: T) => string): Effect {
  const of = (l: T[]) => {
    const by = new Map<string, [T[], T[]]>(); for (const r of l) { const k = like(r); let g = by.get(k); if (!g) by.set(k, (g = [[], []])); g[has(r) ? 1 : 0].push(r); }
    let W = 0, V = 0, w1 = 0, w0 = 0, n = 0; for (const [no, yes] of by.values()) { if (!no.length || !yes.length) continue; const w = (no.length * yes.length) / (no.length + yes.length), a = yes.filter(came).length, b = no.filter(came).length, p = (a + b) / (no.length + yes.length); W += w; V += w * p * (1 - p); w1 += (w * a) / yes.length; w0 += (w * b) / no.length; n += yes.length; }
    return W ? { n, yes: w1 / W, no: w0 / W, gap: (100 * (w1 - w0)) / W, err: (196 * Math.sqrt(V)) / W } : { n: 0, yes: 0, no: 0, gap: 0, err: 99 };
  };
  const h = rows.length >> 1, all = of(rows), halves = [of(rows.slice(0, h)).gap, of(rows.slice(h)).gap] as [number, number], r = (v: number, k: number) => +v.toFixed(k);
  return { n: all.n, yes: r(all.yes, 3), no: r(all.no, 3), gap: r(all.gap, 1), err: r(all.err, 1), halves: [r(halves[0], 1), r(halves[1], 1)], held: Math.abs(all.gap) > all.err && halves.every(g => g * all.gap > 0) };
}
/** rows: in the order of the matches. */
export function clearCheck(rows: (WalkUp & { map: string })[]): ClearCheck {
  const time = (w: WalkUp) => Math.min(3, Math.floor(w.t / 25000)), down = rows.filter(w => w.d < 5 && w.a >= 3), met = rows.filter(w => w.owner && w.guard > 0), alike = (w: WalkUp & { map: string }) => [w.map, w.ab, w.a, w.d, w.full, Math.min(4, w.near)].join(), even = (w: WalkUp & { map: string }) => [w.map, w.a, w.d, w.full].join(), owner = (w: WalkUp) => [w.ab, w.a, w.d, time(w)].join();
  return { walks: rows.length, owner: { died: effect(down, w => !w.owner, w => w.died, owner), won: effect(down, w => !w.owner, w => w.won, owner) }, close: { traded: effect(met.filter(w => w.died), w => w.near >= 3, w => w.traded, even), won: effect(met, w => w.near >= 3, w => w.won, even) }, landed: { died: effect(met, w => w.hit, w => w.died, alike), won: effect(met, w => w.hit, w => w.won, alike) } };
}
