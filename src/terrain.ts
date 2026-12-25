// The shape of a map, worked out from data only: the floor is everywhere pros were seen standing, its height is where they
// stood when they used an ability (prep/heights.ts), and a wall goes up wherever the floor ends. No Riot artwork.
import type { MapData } from './data.ts';

const WALL = 230, RIM = 5;   // cm above the floor beside it; how far the solid goes on outside the floor, in squares
const bytes = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

/** The floor with thin gaps between samples closed: grown by one square, then shrunk by one. */
export function floorMask(d: ArrayLike<number>, w: number, h: number): Uint8Array {
  const any = (l: ArrayLike<number>, i: number, j: number, want: boolean) => { for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = i + a, y = j + b, on = x >= 0 && y >= 0 && x < w && y < h && !!l[y * w + x]; if (on === want) return true; } return false; };
  const grown = Uint8Array.from({ length: w * h }, (_, n) => +any(d, n % w, Math.floor(n / w), true)); return Uint8Array.from({ length: w * h }, (_, n) => +(!!d[n] || !any(grown, n % w, Math.floor(n / w), false)));
}

/** Flat lists for the drawing: three numbers a corner (squares along x and y, height in cm), three corners a triangle. */
export interface Mesh { at: number[]; tint: number[] }
export interface Terrain {
  /** Is there floor at this place (cm)? */
  on(x: number, y: number): boolean;
  /** Height of the floor there, or of the floor nearest to it, in cm. */
  height(x: number, y: number): number;
  low: number; high: number; floor: Mesh; walls: Mesh; top: Mesh; edges: number[];
}

/** One square of a field: the part where it is above a half as a polygon, and the lines along its border. Corners go round. */
function cut(v: number[], c: [number, number][], area: (p: [number, number][]) => void, line: (a: [number, number], b: [number, number]) => void) {
  const p: [number, number][] = [], edge: boolean[] = [];
  for (let k = 0; k < 4; k++) { const a = v[k], b = v[(k + 1) % 4], A = c[k], B = c[(k + 1) % 4]; if (a > 0.5) { p.push(A); edge.push(false); } if (a > 0.5 !== b > 0.5) { const s = (0.5 - a) / (b - a); p.push([A[0] + (B[0] - A[0]) * s, A[1] + (B[1] - A[1]) * s]); edge.push(true); } }
  if (p.length < 3) return; area(p); p.forEach((q, k) => { const n = (k + 1) % p.length; if (edge[k] && edge[n]) line(q, p[n]); });
}

export function terrain(m: MapData): Terrain {
  const { w, h, cell, bounds } = m, N = w * h, d = bytes(m.density), mask = floorMask(d, w, h), given = m.height ? new Int16Array(bytes(m.height).buffer) : new Int16Array(N);
  const blur = (l: ArrayLike<number>, r: number) => { let a = Float32Array.from(l); for (const [dx, dy] of [[1, 0], [0, 1]]) { const o = new Float32Array(N); for (let n = 0; n < N; n++) { const i = n % w, j = Math.floor(n / w); let s = 0; for (let k = -r; k <= r; k++) { const x = Math.max(0, Math.min(w - 1, i + dx * k)), y = Math.max(0, Math.min(h - 1, j + dy * k)); s += a[y * w + x]; } o[n] = s / (2 * r + 1); } a = o; } return a; };
  // Heights spread outward from the floor, so that a wall standing beside it knows where to start.
  const H = Float32Array.from(given), far = new Int16Array(N).fill(-1); let wave: number[] = []; for (let n = 0; n < N; n++) if (d[n]) { far[n] = 0; wave.push(n); }
  const step = (n: number, go: (q: number) => void) => { const i = n % w, j = Math.floor(n / w); if (i) go(n - 1); if (i < w - 1) go(n + 1); if (j) go(n - w); if (j < h - 1) go(n + w); };
  for (let r = 1; wave.length; r++) { const next = new Map<number, [number, number]>(); for (const n of wave) step(n, q => { if (far[q] < 0) { const s = next.get(q) ?? [0, 0]; s[0] += H[n]; s[1]++; next.set(q, s); } }); for (const [q, [s, k]] of next) { far[q] = r; H[q] = s / k; } wave = [...next.keys()]; }
  // Even out what is nearly level, keep every real step.
  for (let round = 0; round < 2; round++) { const o = H.slice(); for (let n = 0; n < N; n++) { let s = H[n], k = 1; step(n, q => { if (Math.abs(H[q] - H[n]) < 45) { s += H[q]; k++; } }); o[n] = s / k; } H.set(o); }
  // Outside: what can be reached from the border of the picture without crossing the floor. Everything else that is no floor is a pillar or a building.
  const out = new Uint8Array(N); let q: number[] = []; for (let n = 0; n < N; n++) if ((n % w === 0 || n % w === w - 1 || n < w || n >= N - w) && !mask[n]) { out[n] = 1; q.push(n); } while (q.length) { const l: number[] = []; for (const n of q) step(n, k => { if (!out[k] && !mask[k]) { out[k] = 1; l.push(k); } }); q = l; }
  const f = blur(mask, 1), solid = blur(Uint8Array.from({ length: N }, (_, n) => +(!out[n] || far[n] <= RIM)), 2), shade = blur(mask, 3), T = blur(H, 4).map(v => v + WALL);
  const at = (l: ArrayLike<number>, x: number, y: number) => { const i = Math.max(0, Math.min(w - 2, Math.floor(x))), j = Math.max(0, Math.min(h - 2, Math.floor(y))), a = Math.max(0, Math.min(1, x - i)), b = Math.max(0, Math.min(1, y - j)), n = j * w + i; return (l[n] * (1 - a) + l[n + 1] * a) * (1 - b) + (l[n + w] * (1 - a) + l[n + w + 1] * a) * b; };
  let low = Infinity, high = -Infinity; for (let n = 0; n < N; n++) if (d[n]) { low = Math.min(low, H[n]); high = Math.max(high, H[n]); } if (low > high) low = high = 0;
  const floor: Mesh = { at: [], tint: [] }, walls: Mesh = { at: [], tint: [] }, top: Mesh = { at: [], tint: [] }, edges: number[] = [], base = low - 400, roof = (x: number, y: number) => Math.max(at(T, x, y), at(H, x, y) + 120);
  const fan = (to: Mesh, p: [number, number][], z: (x: number, y: number) => number, tint: (x: number, y: number) => number) => { for (let k = 1; k + 1 < p.length; k++) for (const c of [p[0], p[k], p[k + 1]]) { to.at.push(c[0], c[1], z(...c)); to.tint.push(tint(...c)); } };
  /** An upright face from a to b; the side it is seen from is on its left. */
  const face = (a: [number, number], b: [number, number], up: (x: number, y: number) => number, down: (x: number, y: number) => number) => { const c = [[...a, down(...a)], [...b, down(...b)], [...b, up(...b)], [...a, up(...a)]]; for (const k of [0, 1, 2, 0, 2, 3]) { walls.at.push(...c[k]); walls.tint.push(k < 2 ? 0 : 1); } };
  for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
    const n = [j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i], c: [number, number][] = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
    if (n.some(k => f[k] > 0.5)) cut(n.map(k => f[k]), c, p => fan(floor, p, (x, y) => at(H, x, y), (x, y) => Math.min(1, Math.max(0, (at(shade, x, y) - 0.45) / 0.5)) * (0.75 + 0.25 * at(d, x, y) / 255)), (a, b) => { face(a, b, roof, (x, y) => at(H, x, y) - 5); edges.push(...a, roof(...a), ...b, roof(...b), ...a, at(H, ...a) + 3, ...b, at(H, ...b) + 3); });
    if (n.some(k => solid[k] > 0.5 && f[k] < 0.5)) cut(n.map(k => Math.min(1 - f[k], solid[k])), c, p => fan(top, p, roof, () => 1), () => {});
    if (n.some(k => solid[k] > 0.5) && n.some(k => solid[k] <= 0.5)) cut(n.map(k => solid[k]), c, () => {}, (a, b) => face(a, b, roof, () => base));
  }
  const sq = (x: number, y: number): [number, number] => [(x - bounds.min.x) / cell - 0.5, (y - bounds.min.y) / cell - 0.5];
  return { low, high, floor, walls, top, edges, height: (x, y) => at(H, ...sq(x, y)), on: (x, y) => { const i = Math.floor((x - bounds.min.x) / cell), j = Math.floor((y - bounds.min.y) / cell); return i >= 0 && j >= 0 && i < w && j < h && !!mask[j * w + i]; } };
}

export type Way = [x: number, y: number][];
/** How long a way is, in cm, and the place a part of the way along it (0 to 1). */
export const long = (w: Way) => w.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - w[i][0], p[1] - w[i][1]), 0);
export function along(w: Way, part: number): [number, number] {
  let go = long(w) * Math.max(0, Math.min(1, part)); for (let i = 1; i < w.length; i++) { const [a, b] = w[i - 1], [c, d] = w[i], leg = Math.hypot(c - a, d - b); if (go <= leg && leg) return [a + ((c - a) * go) / leg, b + ((d - b) * go) / leg]; go -= leg; } return w.at(-1)!;
}
/** How a player walks from one place to another: straight if nothing is in between, else around the walls. In cm. */
export function walker(m: Pick<MapData, 'w' | 'h' | 'cell' | 'bounds' | 'density'>): (ax: number, ay: number, bx: number, by: number) => Way {
  const { w, h, cell, bounds } = m, mask = floorMask(bytes(m.density), w, h), kept = new Map<string, Way>(), sq = (x: number, y: number) => { const i = Math.floor((x - bounds.min.x) / cell), j = Math.floor((y - bounds.min.y) / cell); return i >= 0 && j >= 0 && i < w && j < h ? j * w + i : -1; };
  const clear = (ax: number, ay: number, bx: number, by: number) => { const n = Math.ceil(Math.hypot(bx - ax, by - ay) / (cell / 2)); for (let k = 1; k < n; k++) { const q = sq(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n); if (q < 0 || !mask[q]) return false; } return true; };
  const mid = (n: number): [number, number] => [bounds.min.x + ((n % w) + 0.5) * cell, bounds.min.y + (Math.floor(n / w) + 0.5) * cell];
  const search = (from: number, to: number): number[] | null => {
    const cost = new Map([[from, 0]]), back = new Map<number, number>(), open: number[][] = [], done = new Set<number>(), tx = to % w, ty = Math.floor(to / w), left = (n: number) => Math.hypot((n % w) - tx, Math.floor(n / w) - ty), put = (n: number, c: number) => { (open[Math.floor(c)] ??= []).push(n); }; put(from, left(from));
    for (let b = 0; b < open.length && done.size < 20000; b++) while (open[b]?.length) {
      const n = open[b].pop()!; if (done.has(n)) continue; done.add(n); if (n === to) { const l = [n]; while (back.has(l[0])) l.unshift(back.get(l[0])!); return l; } const i = n % w, j = Math.floor(n / w), c = cost.get(n)!;
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { if ((!x && !y) || i + x < 0 || j + y < 0 || i + x >= w || j + y >= h) continue; const q = (j + y) * w + i + x; if (!mask[q] || done.has(q) || (x && y && (!mask[j * w + i + x] || !mask[(j + y) * w + i]))) continue; const v = c + (x && y ? Math.SQRT2 : 1); if (v < (cost.get(q) ?? Infinity)) { cost.set(q, v); back.set(q, n); put(q, Math.max(b, v + left(q))); } }
    }
    return null;
  };
  return (ax, ay, bx, by) => {
    if (clear(ax, ay, bx, by)) return [[ax, ay], [bx, by]]; const key = `${ax},${ay},${bx},${by}`, had = kept.get(key); if (had) return had; const a = sq(ax, ay), b = sq(bx, by), l = a >= 0 && b >= 0 && mask[a] && mask[b] ? search(a, b) : null, way: Way = [[ax, ay]];
    if (l) { const p: Way = [...l.slice(1, -1).map(mid), [bx, by]]; for (let k = 0; k < p.length; ) { let n = k; while (n + 1 < p.length && clear(...way.at(-1)!, ...p[n + 1])) n++; way.push(p[n]); k = n + 1; } } else way.push([bx, by]);
    if (kept.size > 5000) kept.clear(); kept.set(key, way); return way;
  };
}
