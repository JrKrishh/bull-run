// Where a thrown ability comes down. GRID logs where the thrower stood and where they aimed, never where it landed; this
// follows the throw through the measured map instead: a speed, a pull downward, walls it comes back from. The numbers for
// each ability (local-data/flight.json) were fitted to throws that hurt somebody (prep/flight.ts), and checked on later matches.
import type { Shape } from './data.ts';
import { closest, ground, inside } from './relief.ts';

/** v: speed, m/s. g: how fast it falls, m/s². up: what the throw adds straight up, m/s. h: how high above the feet, cm. back: the share of its speed it keeps off a wall. slide: how long it goes on along the floor, s. air: after so many seconds it drops where it is. */
export interface Spec { v: number; g: number; up: number; h: number; back: number; slide: number; air?: number }
/** The map as a throw meets it, on squares: the height of what is there, and whether it is floor (0), a wall (1) or outside the map (2). */
export interface Field { w: number; h: number; cell: number; x: number; y: number; top: Float32Array; wall: Uint8Array }
export interface Flight { x: number; y: number; z: number; t: number; walls: number; /** It stayed on top of a wall, as far as the map goes: do not say where it landed. */ roof: boolean; path: [x: number, y: number, z: number, t: number][] }

/** How far a wall reaches above the floor next to it, cm. Real heights are not in the data: this one fits the throws best. */
export const WALL = 600;

export function field(s: Shape): Field {
  const { w, h, cell } = s, { H } = ground(s), N = w * h, top = new Float32Array(N), wall = new Uint8Array(N), near = closest(H, w);
  for (let n = 0; n < N; n++) if (H[n]) top[n] = H[n] - 10000;
  for (let n = 0; n < N; n++) if (!H[n]) { top[n] = H[near[n]] - 10000; wall[n] = 1; }
  for (const q of s.solids) if (q.top != null) { const X = q.ring.map(p => p[0]), Y = q.ring.map(p => p[1]); for (let j = Math.max(0, Math.floor((Math.min(...Y) - s.y) / cell)); j <= Math.min(h - 1, (Math.max(...Y) - s.y) / cell); j++) for (let i = Math.max(0, Math.floor((Math.min(...X) - s.x) / cell)); i <= Math.min(w - 1, (Math.max(...X) - s.x) / cell); i++) if (wall[j * w + i] && inside([s.x + (i + 0.5) * cell, s.y + (j + 0.5) * cell], q.ring)) { top[j * w + i] = q.top; wall[j * w + i] = 0; } }
  const H2 = s.hull.map(r => ({ r, x: [Math.min(...r.map(p => p[0])), Math.max(...r.map(p => p[0]))], y: [Math.min(...r.map(p => p[1])), Math.max(...r.map(p => p[1]))] }));
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (wall[j * w + i]) { const p: [number, number] = [s.x + (i + 0.5) * cell, s.y + (j + 0.5) * cell]; if (!H2.some(q => p[0] >= q.x[0] && p[0] <= q.x[1] && p[1] >= q.y[0] && p[1] <= q.y[1] && inside(p, q.r))) wall[j * w + i] = 2; }
  return { w, h, cell, x: s.x, y: s.y, top, wall };
}

/** One throw, in steps of 10 ms, from a place (feet, cm) along an aim. bounces: how often it comes back from floor or wall before it goes off (Sova's bolts); without it, it goes off on the floor and nowhere else. */
export function fly(F: Field, S: Spec, p: ArrayLike<number>, d: ArrayLike<number>, o: { trace?: boolean; high?: number; bounces?: number } = {}): Flight {
  const high = o.high ?? WALL, L = Math.hypot(d[0], d[1]) || 1e-6, pitch = Math.atan2(d[2], L), flat = Math.cos(pitch) * S.v * 100, dt = 0.01, path: Flight['path'] = [], bolt = o.bounces != null;
  let x = p[0], y = p[1], z = p[2] + S.h, vx = (d[0] / L) * flat, vy = (d[1] / L) * flat, vz = (Math.sin(pitch) * S.v + S.up) * 100, t = 0, walls = 0, left = o.bounces ?? 1e9, roof = false;
  const at = (a: number, b: number) => { const i = Math.floor((a - F.x) / F.cell), j = Math.floor((b - F.y) / F.cell); return i < 0 || j < 0 || i >= F.w || j >= F.h ? -1 : j * F.w + i; };
  /** Is there something in the way at this height? */
  const shut = (n: number, q: number) => n < 0 || F.wall[n] === 2 || (F.wall[n] ? q < F.top[n] + high - 1 : q < F.top[n] - 40);
  const step = (): boolean => {
    const a = x + vx * dt, b = y + vy * dt; if (!shut(at(a, b), z)) { x = a; y = b; return false; }
    walls++; const sx = shut(at(a, y), z), sy = shut(at(x, b), z), k = S.back; if (sx || !sy) vx *= -k; else vx *= bolt ? k : 0.8; if (sy || !sx) vy *= -k; else vy *= bolt ? k : 0.8; if (bolt) vz *= k; return true;
  };
  if (o.trace) path.push([x, y, z, 0]);
  for (let k = 0; k < 1500; k++) {
    if (step() && --left < 0) break; if (S.air && t >= S.air) { vx = vy = 0; }
    z += vz * dt; vz -= S.g * 100 * dt; t += dt; if (o.trace && k % 5 === 4) path.push([x, y, z, t]); if (vz >= 0) continue;
    const n = at(x, y); if (n < 0) break; const ground = F.top[n] + (F.wall[n] ? high : 0); if (z > ground) continue; z = ground;
    if (bolt) { if (--left < 0) break; vz *= -S.back; vx *= S.back; vy *= S.back; }
    else if (F.wall[n]) { if (vz > -150) { roof = true; break; } vz *= -S.back; vx *= 0.8; vy *= 0.8; walls++; } else break;
  }
  if (!roof && !bolt) for (let s = 0; s < S.slide; s += dt) { step(); vx *= 0.99; vy *= 0.99; }
  if (o.trace) path.push([x, y, z, t]);
  return { x, y, z, t, walls, roof, path };
}

/** Sova's bolts. more: how much faster each of the three marks on the bow makes it, m/s; late: from landing to the hurt, s. */
export interface Bolt extends Spec { more: number; late: number }
/** Every place a bolt shot like this could have gone off: four strengths, none to two bounces. */
export const bolts = (F: Field, B: Bolt, p: ArrayLike<number>, d: ArrayLike<number>, trace = false): (Flight & { drawn: number; bounces: number })[] => [0, 1, 2, 3].flatMap(k => [0, 1, 2].map(b => ({ ...fly(F, { ...B, v: B.v + B.more * k }, p, d, { bounces: b, trace }), drawn: k, bounces: b })));

/** How far from its middle each one hurts, m (the game's own numbers). */
export const RADIUS: Record<string, number> = { 'snake-bite': 4.5, incendiary: 4.5, nanoswarm: 4.5, 'mosh-pit': 6.2, 'frag-ment': 4, 'hot-hands': 4.5, 'paint-shells': 5, 'special-delivery': 5.25, 'shock-bolt': 4 };
interface Row { n: number; middle: number; inside: number; near: number; plain: number }
/** What prep/flight.ts found. check: on matches the numbers were not fitted to: the share that came down where somebody was hurt (inside: within its radius, near: 2 m more, plain: without the flight; luck: with the aim turned away). */
export interface Flights { specs: Record<string, Spec>; bolt: Bolt | null; check: Record<string, { n: number; inside: number } & Partial<Row> & { luck?: number; high?: Row; slow?: Row }> }
