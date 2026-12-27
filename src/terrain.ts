// The ground of a map as measured from the matches (prep/shape.ts): where there is floor, how high it is, and how people
// walk on it. No Riot artwork.
import type { MapData, Shape } from './data.ts';
import { CUT, ground } from './relief.ts';

const bytes = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

/** The floor with thin gaps between samples closed: grown by one square, then shrunk by one. */
export function floorMask(d: ArrayLike<number>, w: number, h: number): Uint8Array {
  const any = (l: ArrayLike<number>, i: number, j: number, want: boolean) => { for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = i + a, y = j + b, on = x >= 0 && y >= 0 && x < w && y < h && !!l[y * w + x]; if (on === want) return true; } return false; };
  const grown = Uint8Array.from({ length: w * h }, (_, n) => +any(d, n % w, Math.floor(n / w), true)); return Uint8Array.from({ length: w * h }, (_, n) => +(!!d[n] || !any(grown, n % w, Math.floor(n / w), false)));
}

export interface Terrain {
  /** Is there floor at this place (cm)? */
  on(x: number, y: number): boolean;
  /** Height of the floor there, or of the floor nearest to it, in cm. */
  height(x: number, y: number): number;
  /** Where the walls near this place are cut off, cm: evenly above the highest floor within a few steps. */
  roof(x: number, y: number): number;
  low: number; high: number; shape: Shape;
}

export function terrain(m: Pick<MapData, 'map' | 'shape'>): Terrain {
  const s = m.shape; if (!s) throw new Error(`No measured shape for ${m.map}: node prep/shape.ts ${m.map}`); const { w, h, cell } = s, { H, at, height } = ground(s), N = w * h, near = new Int32Array(N).fill(-1); let wave: number[] = [], low = Infinity, high = -Infinity;
  for (let n = 0; n < N; n++) if (H[n]) { near[n] = n; wave.push(n); low = Math.min(low, H[n] - 10000); high = Math.max(high, H[n] - 10000); }
  while (wave.length) { const o: number[] = []; for (const n of wave) { const i = n % w; for (const q of [i ? n - 1 : -1, i < w - 1 ? n + 1 : -1, n - w, n + w]) if (q >= 0 && q < N && near[q] < 0) { near[q] = near[n]; o.push(q); } } wave = o; }
  // The cut, on squares of a metre: the highest floor within two of them, evened out.
  const W = Math.ceil((w * cell) / 100) + 1, D = Math.ceil((h * cell) / 100) + 1; let R = new Float32Array(W * D).fill(-Infinity); const spread = (l: Float32Array, r: number, of: (v: number[]) => number) => Float32Array.from(l, (_, n) => { const i = n % W, j = Math.floor(n / W), v: number[] = []; for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) if (i + a >= 0 && j + b >= 0 && i + a < W && j + b < D && a * a + b * b <= r * r + 1) v.push(l[(j + b) * W + i + a]); return of(v); });
  for (let n = 0; n < N; n++) { const z = H[near[n]] - 10000, k = Math.floor((Math.floor(n / w) * cell) / 100) * W + Math.floor(((n % w) * cell) / 100); R[k] = Math.max(R[k], z); } R = R.map(v => (v > -Infinity ? v : low)); R = spread(R, 2, v => Math.max(...v)); for (let r = 0; r < 2; r++) R = spread(R, 1, v => v.reduce((a, b) => a + b, 0) / v.length);
  const sq = (x: number, y: number) => Math.max(0, Math.min(h - 1, Math.floor((y - s.y) / cell))) * w + Math.max(0, Math.min(w - 1, Math.floor((x - s.x) / cell)));
  return {
    shape: s, low, high, on: (x, y) => at(Math.floor((x - s.x) / cell), Math.floor((y - s.y) / cell)) != null, height: (x, y) => height(x, y) ?? H[near[sq(x, y)]] - 10000,
    roof: (x, y) => { const u = Math.max(0, Math.min(W - 1.001, (x - s.x) / 100 - 0.5)), v = Math.max(0, Math.min(D - 1.001, (y - s.y) / 100 - 0.5)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, n = j * W + i; return (R[n] * (1 - a) + R[n + 1] * a) * (1 - b) + (R[n + W] * (1 - a) + R[n + W + 1] * a) * b + CUT; },
  };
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
