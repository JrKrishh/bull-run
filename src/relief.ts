// The measured shape of a map (prep/shape.ts) as triangles: level floors, ramps, boxes, low cover, and walls cut off above
// head height so that one can look in. Everything stays in map centimetres (x, y, up); src/stage.ts turns and lights it.
import { ShapeUtils, Vector2 } from 'three';
import type { Shape } from './data.ts';

type P = [number, number];
/** What a triangle belongs to; the painter (src/paint.ts) gives each its own look. */
export const FLOOR = 0, SLOPE = 1, BOX = 2, WALL = 3, ROOF = 4, SITE = 5;
/** at: x, y, up in cm. kind: one of the above. side: for upright faces the distance to both ends and to the ground (cm); -1 for the rest. */
export interface Relief { at: number[]; kind: number[]; side: number[]; edges: number[] }
/** How far above the floor beside them walls are cut off, cm. */
export const CUT = 270;

export const inside = ([x, y]: P, r: P[]) => { let on = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [a, b] = r[i], [c, d] = r[j]; if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) on = !on; } return on; };
const area = (l: P[]) => l.reduce((s, p, i) => { const q = l[(i + 1) % l.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
/** Outer rings, each with the holes that lie in it (in the smallest one, where they are nested). */
export function nest(rings: P[][]): { ring: P[]; holes: P[][] }[] {
  const out = rings.filter(r => area(r) > 0).map(ring => ({ ring, holes: [] as P[][] })).sort((a, b) => area(a.ring) - area(b.ring));
  for (const h of rings) if (area(h) < 0) out.find(o => -area(h) < area(o.ring) && h.filter(p => inside(p, o.ring)).length > h.length / 2)?.holes.push(h); return out;
}

/** A ring moved `d` to its left, corners kept sharp (not beyond two and a half times that). */
const shift = (l: P[], d: number): P[] => l.map((p, k) => { const a = l[(k + l.length - 1) % l.length], b = l[(k + 1) % l.length], U = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1, V = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1, x = -(p[1] - a[1]) / U - (b[1] - p[1]) / V, y = (p[0] - a[0]) / U + (b[0] - p[0]) / V, M = Math.max(0.65, x * x + y * y); return [p[0] + (x * 2 * d) / M, p[1] + (y * 2 * d) / M]; });

/** The floor's height at a place, or null where there is none; nothing is blended across a step. */
export function ground(s: Shape) {
  const b = Uint8Array.from(atob(s.height), c => c.charCodeAt(0)), H = new Int16Array(b.buffer), { w, h, cell } = s;
  const at = (i: number, j: number) => (i >= 0 && j >= 0 && i < w && j < h && H[j * w + i] ? H[j * w + i] - 10000 : null);
  const height = (x: number, y: number) => {
    const u = (x - s.x) / cell - 0.5, v = (y - s.y) / cell - 0.5, own = at(Math.round(u), Math.round(v)); if (own == null) return null;
    const i = Math.floor(u), j = Math.floor(v), a = u - i, c = v - j; let sum = 0, all = 0; for (const [p, q, k] of [[i, j, (1 - a) * (1 - c)], [i + 1, j, a * (1 - c)], [i, j + 1, (1 - a) * c], [i + 1, j + 1, a * c]]) { const z = at(p, q); if (z != null && Math.abs(z - own) < 25) { sum += z * k; all += k; } } return all ? sum / all : own;
  };
  return { H, at, height };
}

/** near: the height of the floor nearest to a place; roof: where walls there are cut off. */
export function relief(s: Shape, near: (x: number, y: number) => number, roof: (x: number, y: number) => number): Relief {
  const { w, h, cell } = s, { at } = ground(s), o: Relief = { at: [], kind: [], side: [], edges: [] }; let low = Infinity; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) low = Math.min(low, at(i, j) ?? Infinity); const base = low - 80;
  const corner = (x: number, y: number, z: number, k: number, a = -1, b = -1, up = -1) => { o.at.push(x, y, z); o.kind.push(k); o.side.push(a, b, up); };
  const top = (ring: P[], holes: P[][], z: (x: number, y: number) => number, k: number, up?: (x: number, y: number) => number) => { const v = (r: P[]) => r.map(p => new Vector2(...p)), all = [ring, ...holes].flat(); for (const f of ShapeUtils.triangulateShape(v(ring), holes.map(v))) for (const n of turn(f.map(q => all[q])) ? f : [f[0], f[2], f[1]]) { const [x, y] = all[n]; corner(x, y, z(x, y), k, -1, -1, up ? up(x, y) : -1); } };
  const turn = ([a, b, c]: P[]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0;
  /** Upright faces along a ring, seen from its right. foot: the ground they stand on; line: draw the upper edge. */
  const sides = (ring: P[], z: (x: number, y: number) => number, foot: (x: number, y: number) => number, k: number, step = 1e9, line = false, closed = true) => ring.forEach(([ax, ay], n) => {
    if (!closed && n === ring.length - 1) return;
    const [bx, by] = ring[(n + 1) % ring.length], L = Math.hypot(bx - ax, by - ay), m = Math.max(1, Math.ceil(L / step));
    for (let q = 0; q < m; q++) { const p = [q / m, (q + 1) / m].map(t => { const x = ax + (bx - ax) * t, y = ay + (by - ay) * t; return { x, y, t: t * L, z: z(x, y), f: foot(x, y) }; }), [a, b] = p; for (const [c, up] of [[a, 0], [b, 0], [b, 1], [a, 0], [b, 1], [a, 1]] as const) corner(c.x, c.y, up ? c.z : Math.min(base, c.f), k, c.t, L - c.t, (up ? c.z : Math.min(base, c.f)) - c.f); if (line) o.edges.push(a.x, a.y, a.z, b.x, b.y, b.z); }
  });

  for (const r of s.regions) {
    if (!r.plane && r.z == null) continue; const z = r.plane ? (x: number, y: number) => r.plane![0] * x + r.plane![1] * y + r.plane![2] : () => r.z!, k = r.k === 'box' ? BOX : r.k === 'slope' ? SLOPE : FLOOR;
    for (const { ring, holes } of nest(r.rings)) if (k === BOX) top(ring, holes, z, k); else top(shift(ring, -8), holes.map(l => shift(l, -8)), z, k);   // a little over the edge: no cracks between neighbours
    if (k === BOX) for (const l of r.rings) sides(l, z, (x, y) => Math.min(near(x, y), r.z! - 30), BOX, 1e9, true);
    // The edges one can fall from; where the ground goes on level, or a wall stands, there is nothing to see.
    else for (const l of r.rings) l.forEach(([ax, ay], n) => {
      const [bx, by] = l[(n + 1) % l.length], L = Math.hypot(bx - ax, by - ay), m = Math.max(1, Math.round(L / 50)), p = (t: number): P => [ax + (bx - ax) * t, ay + (by - ay) * t]; let from = -1;
      for (let q = 0; q <= m; q++) { const [x, y] = p((q + 0.5) / m), g = q < m ? at(Math.floor((x + ((by - ay) / L) * 25 - s.x) / cell), Math.floor((y - ((bx - ax) / L) * 25 - s.y) / cell)) : null, drop = g != null && z(x, y) - g > 12; if (drop && from < 0) from = q / m; if (!drop && from >= 0) { sides([p(from), p(q / m)], z, (x, y) => z(x, y) - 120, FLOOR, 1e9, true, false); from = -1; } }
    });
  }
  // Squares that lie under one of the clean shapes, row by row.
  const under = new Uint8Array(w * h); for (const r of s.regions) if (r.z != null || r.plane) for (let j = 0; j < h; j++) { const y = s.y + (j + 0.5) * cell, x: number[] = []; for (const l of r.rings) for (let n = 0; n < l.length; n++) { const [a, b] = l[n], [c, d] = l[(n + 1) % l.length]; if (b > y !== d > y) x.push(a + ((c - a) * (y - b)) / (d - b)); } x.sort((a, b) => a - b); for (let n = 0; n + 1 < x.length; n += 2) for (let i = Math.max(0, Math.ceil((x[n] - s.x) / cell)); i < Math.min(w, Math.floor((x[n + 1] - s.x) / cell)); i++) under[j * w + i] = 1; }
  // Under the clean shapes lies the ground as measured, square by square: it fills the cracks between them and is what uneven ground looks like.
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let z = at(i, j); if (z == null) continue; let even = true, floor = z; for (let c = -2; c <= 2; c++) for (let a = -2; a <= 2; a++) { const q = at(i + a, j + c); if (q == null || Math.abs(q - z) > 3) even = false; if (q != null && Math.abs(a) < 2 && Math.abs(c) < 2) floor = Math.min(floor, q); } if (even && [-1, 0, 1].every(c => under[(j + c) * w + i - 1] && under[(j + c) * w + i] && under[(j + c) * w + i + 1])) continue; if (under[j * w + i] && z - floor > 40) z = floor;
    const c = ([[0, 0], [1, 0], [1, 1], [0, 1]] as P[]).map(([a, b]) => { let sum = 0, n = 0, least = z!; for (const [p, q] of [[a - 1, b - 1], [a, b - 1], [a - 1, b], [a, b]]) { const v = at(i + p, j + q); if (v != null && Math.abs(v - z!) < 30) { sum += v; n++; least = Math.min(least, v); } } return [s.x + (i + a) * cell, s.y + (j + b) * cell, under[j * w + i] ? least - 3 : (n ? sum / n : z!) - 1] as const; });
    for (const n of [0, 1, 2, 0, 2, 3]) corner(...c[n], FLOOR);
  }
  // Walls: straight along their upper edge from corner to corner, never lower than somebody standing beside them.
  const cutAt = new Map<string, number>(), key = (x: number, y: number) => `${x},${y}`, wall = (r: P[]) => {
    const l = r.flatMap(([ax, ay], n) => { const [bx, by] = r[(n + 1) % r.length], m = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 1200)); return Array.from({ length: m }, (_, q): P => [ax + ((bx - ax) * q) / m, ay + ((by - ay) * q) / m]); }), H = l.map(([x, y]) => Math.round(roof(x, y) / 50) * 50);
    l.forEach(([ax, ay], n) => { const e = (n + 1) % l.length, [bx, by] = l[e], m = Math.ceil(Math.hypot(bx - ax, by - ay) / 100); let lack = 0; for (let q = 0; q <= m; q++) { const t = q / Math.max(1, m); lack = Math.max(lack, near(ax + (bx - ax) * t, ay + (by - ay) * t) + CUT - 50 - H[n] - (H[e] - H[n]) * t); } if (lack > 0) { lack = Math.ceil(lack / 50) * 50; H[n] += lack; H[e] += lack; } }); l.forEach((p, n) => cutAt.set(key(...p), H[n])); return l;
  }, cut = (x: number, y: number) => cutAt.get(key(x, y))!;
  const hull = s.hull.map(wall), turned = s.outline.map(r => wall([...r].reverse()));
  for (const { ring, holes } of nest([...hull, ...turned])) top(ring, holes, cut, ROOF, () => CUT);
  for (const r of turned) sides(r, cut, near, WALL, 1e9, true); for (const r of hull) sides(r, cut, () => base, ROOF);
  for (const q of s.solids) { const z = () => q.top ?? q.foot + CUT, k = q.top != null ? BOX : WALL; top(q.ring, [], z, q.top != null ? BOX : ROOF, () => (q.top != null ? -1 : CUT)); sides(q.ring, z, () => q.foot, k, 1e9, true); }
  // The ground marked for the spike: a line painted on the floor, half a metre at a time, up and down with it, but not over the boxes that stand on it.
  for (const q of s.sites ?? []) { const inner = shift(q.ring, 14), n = q.ring.length, usual = q.ring.map(([x, y]) => near(x, y)).sort((a, b) => a - b)[n >> 1]; q.ring.forEach((p, k) => {
    const e = (k + 1) % n, m = Math.max(1, Math.ceil(Math.hypot(q.ring[e][0] - p[0], q.ring[e][1] - p[1]) / 50)), on = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    for (let c = 0; c < m; c++) { const [t, u] = [c / m, (c + 1) / m], mid = near(...on(p, q.ring[e], (t + u) / 2)); if (mid > usual + 60) continue; const z = (v: P) => { const h = near(...v); return (Math.abs(h - mid) < 30 ? h : mid) + 3; }, [a, b] = [on(p, q.ring[e], t), on(p, q.ring[e], u)], [d, f] = [on(inner[k], inner[e], t), on(inner[k], inner[e], u)]; for (const v of [a, b, f, a, f, d]) corner(v[0], v[1], z(v), SITE); }
  }); }
  return o;
}

/** How closed in every square is, 0 (a deep corner) to 255 (open): what light finds its way there. */
export function shade(s: Shape): Uint8Array {
  const { w, h, cell } = s, { H } = ground(s), out = new Uint8Array(w * h), dirs = Array.from({ length: 8 }, (_, k) => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)]), far = [1, 2, 4, 7, 11];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const n = j * w + i; if (!H[n]) continue; let sum = 0; for (const [a, b] of dirs) { let up = 0; for (const r of far) { const x = Math.round(i + a * r), y = Math.round(j + b * r), q = x >= 0 && y >= 0 && x < w && y < h ? H[y * w + x] : 0, rise = q ? q - H[n] : CUT; if (rise > 0) up = Math.max(up, rise / Math.hypot(rise, r * cell)); } sum += up * up; } out[n] = Math.max(1, Math.round(255 * (1 - (sum / 8) * 0.8))); }
  for (let r = 0; r < 3; r++) { const was = out.slice(); for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) { const n = j * w + i; if (!was[n]) out[n] = Math.max(was[n - 1], was[n + 1], was[n - w], was[n + w]); } }
  return out;
}
/** For every square, the closest one with a floor (heights `H`, 0: none), by steps. */
export function closest(H: ArrayLike<number>, w: number): Int32Array {
  const N = H.length, near = new Int32Array(N).fill(-1); let wave: number[] = []; for (let n = 0; n < N; n++) if (H[n]) { near[n] = n; wave.push(n); }
  while (wave.length) { const o: number[] = []; for (const n of wave) { const i = n % w; for (const q of [i ? n - 1 : -1, i < w - 1 ? n + 1 : -1, n - w, n + w]) if (q >= 0 && q < N && near[q] < 0) { near[q] = near[n]; o.push(q); } } wave = o; }
  return near;
}
