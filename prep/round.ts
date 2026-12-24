// Shared helpers for reading one extracted round: callouts, positions, pauses, utility direction.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Game, Round } from './extract.ts';

export const CELL = 50; // cm per raster cell
export const PLACEABLE = new Set(['trapwire', 'spycam', 'alarmbot', 'turret', 'trademark', 'sonic-sensor', 'shear', 'razorvine', 'barrier-mesh']);

export interface Callout { name: string; sup: string; x: number; y: number }

// Minimap orientation per map: u = y * xMul + xAdd, v = x * yMul + yAdd (u, v in 0..1, as players see the map).
export const transforms = new Map<string, { xMul: number; yMul: number; xAdd: number; yAdd: number }>();

export function loadCallouts(out: string): Map<string, Callout[]> {
  const f = path.join(out, 'ref', 'valorant-api-maps.json');
  const res = new Map<string, Callout[]>();
  if (!existsSync(f)) { console.warn('no callout table (local-data/ref/valorant-api-maps.json): sites will be unnamed'); return res; }
  for (const m of JSON.parse(readFileSync(f, 'utf8')).data) {
    if (!m.callouts?.length) continue;
    transforms.set(String(m.displayName).toLowerCase(), { xMul: m.xMultiplier, yMul: m.yMultiplier, xAdd: m.xScalarToAdd, yAdd: m.yScalarToAdd });
    res.set(String(m.displayName).toLowerCase(), m.callouts.map((c: any) => ({
      name: `${c.superRegionName} ${c.regionName}`.replace(/^Mid Mid/, 'Mid').trim(), sup: c.superRegionName, x: c.location.x, y: c.location.y,
    })));
  }
  return res;
}

export const nearest = (cs: Callout[], x: number, y: number) => {
  let best = cs[0], bd = Infinity;
  for (const c of cs) { const d = (c.x - x) ** 2 + (c.y - y) ** 2; if (d < bd) { bd = d; best = c; } }
  return best;
};
export const sitesOf = (cs: Callout[]) => cs.filter(c => / Site$/.test(c.name));

export function econ(r: Round, slots: number[]): 'pistol' | 'eco' | 'force' | 'full' {
  if (r.n === 1 || r.n === 13) return 'pistol';
  const avg = slots.reduce((a, s) => a + (r.load[s] ?? 0), 0) / slots.length;
  return avg < 1000 ? 'eco' : avg < 3000 ? 'force' : 'full';
}

// The snapshot position nearest to t.
// before = only snapshots at or before t (what a viewer frozen at t has seen).
export function posAt(r: Round, s: number, t: number, before = false): [number, number] | null {
  let best: [number, number] | null = null, bt = Infinity;
  for (const sn of r.snaps) {
    const x = sn[1 + s * 2], y = sn[2 + s * 2];
    if (x == null || y == null) continue;
    if (before && (sn[0] as number) > t) continue;
    const d = Math.abs((sn[0] as number) - t);
    if (d < bt) { bt = d; best = [x, y]; }
  }
  return best;
}
export const deathTime = (r: Round, s: number) => r.kills.find(k => k.v === s)?.t ?? Infinity;

// When are the attackers on the site they later planted? First snapshot with 3+ living attackers within 18 m of it.
export function commitTime(r: Round, atk: number[], site: { x: number; y: number }, radius = 1800): number | null {
  for (const sn of r.snaps) {
    const t = sn[0] as number;
    if (t < 3000) continue;
    let n = 0;
    for (const s of atk) {
      if (deathTime(r, s) <= t) continue;
      const x = sn[1 + s * 2], y = sn[2 + s * 2];
      if (x != null && y != null && Math.hypot(x - site.x, y - site.y) < radius) n++;
    }
    if (n >= 3) return t;
  }
  return null;
}

export function trim(r: Round, from: number, to: number) {
  return {
    snaps: r.snaps.filter(s => (s[0] as number) >= from && (s[0] as number) <= to),
    casts: r.casts.filter(c => c.t >= from && c.t <= to && c.sl !== 'PASSIVE'),
    kills: r.kills.filter(k => k.t <= to),
    shots: r.hits.filter(h => h.t >= 0 && h.t <= to).map(h => ({ t: h.t, s: h.a, x: h.ax, y: h.ay })), // who gave their spot away by shooting
  };
}

/** Position near t, only if a snapshot exists within tol ms of it. */
export function posNear(r: Round, s: number, t: number, tol = 1500): [number, number] | null {
  let best: [number, number] | null = null, bt = tol + 1;
  for (const sn of r.snaps) {
    const dt = (sn[0] as number) - t;
    if (dt > tol) break;
    const x = sn[1 + s * 2], y = sn[2 + s * 2];
    if (x != null && y != null && Math.abs(dt) < bt) { bt = Math.abs(dt); best = [x, y]; }
  }
  return best;
}

/** When a "which site" drill pauses: ~12 s before the plant, before three of them reach the site, never before 0:05. */
export function sitePause(r: Round, atk: number[], site: { x: number; y: number }): number {
  const plant = r.plant!.t, ct = commitTime(r, atk, site);
  return Math.max(5000, Math.min(plant - 12000, ct != null ? ct - 1000 : Infinity, plant - 5000));
}

/** Which area each visible piece of attack utility was sent toward (15 m along the aim), up to t. */
export function utilityToward(r: Round, atk: number[], cs: Callout[], t: number): { t: number; s: number; sup: string }[] {
  const out: { t: number; s: number; sup: string }[] = [];
  for (const c of r.casts) {
    if (!atk.includes(c.s) || c.t < 0 || c.t > t || c.sl === 'PASSIVE') continue;
    const hl = Math.hypot(c.dx, c.dy) || 1;
    out.push({ t: c.t, s: c.s, sup: nearest(cs, c.x + (c.dx / hl) * 1500, c.y + (c.dy / hl) * 1500).sup });
  }
  return out;
}

/** The early look of an attack: which area most of its utility went toward, if any. */
export function lookOf(util: { sup: string }[]): string {
  if (!util.length) return 'no utility yet';
  const n = new Map<string, number>();
  for (const u of util) if (u.sup !== 'Attacker Side') n.set(u.sup, (n.get(u.sup) ?? 0) + 1);
  const top = [...n].sort((a, b) => b[1] - a[1])[0];
  return top && top[1] >= 2 && top[1] / util.length >= 0.6 ? `utility toward ${top[0]}` : 'utility split';
}

/** Where an Operator player takes the first fight (in the first 45 s), or where they stand at 0:20 if there is none. */
export function opFight(r: Round, holder: number): { x: number; y: number; t: number; how: 'kill' | 'death' | 'held' } | null {
  const k = r.kills.find(q => (q.k === holder || q.v === holder) && q.t <= 45000);
  if (k) return k.k === holder ? { x: k.kx, y: k.ky, t: k.t, how: 'kill' } : { x: k.vx, y: k.vy, t: k.t, how: 'death' };
  const at = posAt(r, holder, 20000);
  return at ? { x: at[0], y: at[1], t: 20000, how: 'held' } : null;
}

/** A sentinel's first placement of each ability, set before or just after the barriers drop. */
export function traps(r: Round, def: number[]): Round['casts'] {
  const seen = new Set<string>();
  return r.casts.filter(c => {
    if (!def.includes(c.s) || !PLACEABLE.has(c.ab) || c.t > 15000 || c.q === 'missing_both' || c.q === 'grid-only') return false;
    const k = `${c.s}:${c.ab}`; if (seen.has(k)) return false; seen.add(k); return true;
  });
}

// Where placed utility ends up. GRID gives where the caster stood and aimed, not where it landed, so follow the
// aim: stop at the first wall (edge of where anyone has stood), where an aim pointing down meets the floor
// from eye height, or at the ability's reach, whichever is nearest.
const REACH: Record<string, number> = { trapwire: 1000, spycam: 1500, shear: 1000, 'barrier-mesh': 400, 'sonic-sensor': 1000, alarmbot: 800, turret: 800, trademark: 800, razorvine: 1500 };
export type Raster = { b: any; w: number; h: number; c: Uint32Array };
export function landing(R: Raster | undefined, c: { x: number; y: number; dx: number; dy: number; dz: number; ab: string }): [number, number] {
  const hl = Math.hypot(c.dx, c.dy);
  if (!R || hl < 0.05) return [c.x, c.y];
  const ux = c.dx / hl, uy = c.dy / hl;
  let reach = REACH[c.ab] ?? 800;
  if (c.dz < -0.05) reach = Math.min(reach, (160 * hl) / -c.dz);
  const walk = (x: number, y: number) => {
    const i = Math.floor((x - R.b.min.x) / CELL), j = Math.floor((y - R.b.min.y) / CELL);
    return i >= 0 && j >= 0 && i < R.w && j < R.h && R.c[j * R.w + i] >= 2;
  };
  let d = 0;
  for (let step = 25; d + step <= reach; d += step) if (!walk(c.x + ux * (d + step), c.y + uy * (d + step))) break;
  return [Math.round(c.x + ux * d), Math.round(c.y + uy * d)];
}

/** Rounds with five on each side and a winner. */
export function* rounds(g: Game): Generator<{ r: Round; A: number[]; D: number[]; def: string }> {
  for (const r of g.rounds) {
    const A = g.players.flatMap((p, i) => (p.team === r.atk ? [i] : [])), D = g.players.flatMap((p, i) => (p.team !== r.atk ? [i] : []));
    if (r.win && A.length === 5 && D.length === 5) yield { r, A, D, def: g.players[D[0]].team };
  }
}
