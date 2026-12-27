// The real shape of a map, measured from the matches and from nothing else (no game files, no Riot artwork):
//   walls   a player is 84 cm wide, so the wall is 42 cm beyond the last place anybody's middle ever was;
//   floors  the ability log has the exact height of every caster; only those with their feet on the ground count;
//   cover   an island nobody can walk through, low if shots that hit went over its middle as often as past it.
// Written into local-data/maps/<map>.json as `shape`. On its own: node prep/shape.ts [map ...]
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { zstdDecompressSync } from 'node:zlib';
import type { MapData, Region, Shape, Solid } from '../src/data.ts';
import { EYE } from '../src/sight.ts';
import { DATA_DIR } from './grid.ts';
import type { Game } from './extract.ts';

/** Half the width of a player (cm), and the squares everything is worked out on. */
export const BODY = 42, C = 10;
/** From a player's logged height (their feet) to the middle of whoever is hit. */
export const CHEST = 110;
export interface Points { flat: Float32Array; z: Float32Array; hits: Float32Array; lifts?: Float32Array; plants?: Float32Array }
type P = [number, number];
const pack = (l: Int16Array) => Buffer.from(l.buffer, l.byteOffset, l.byteLength).toString('base64');

/** Distance of every square to the nearest marked one, in squares. */
export function away(on: (n: number) => boolean, w: number, h: number): Float32Array {
  const INF = 1e12, f = new Float64Array(w * h), out = new Float32Array(w * h), L = Math.max(w, h), a = new Float64Array(L), v = new Int32Array(L), z = new Float64Array(L + 1);
  for (let n = 0; n < w * h; n++) f[n] = on(n) ? 0 : INF;
  const line = (len: number, get: (q: number) => number, set: (q: number, d: number) => void) => {
    for (let q = 0; q < len; q++) a[q] = get(q); let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < len; q++) { let s = (a[q] + q * q - a[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]); while (s <= z[k]) { k--; s = (a[q] + q * q - a[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]); } k++; v[k] = q; z[k] = s; z[k + 1] = INF; }
    k = 0; for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; set(q, (q - v[k]) ** 2 + a[v[k]]); }
  };
  for (let i = 0; i < w; i++) line(h, q => f[q * w + i], (q, d) => { f[q * w + i] = d; });
  for (let j = 0; j < h; j++) line(w, q => f[j * w + q], (q, d) => { out[j * w + q] = Math.sqrt(d); });
  return out;
}

/** Connected patches of the marked squares; 0 is unmarked. */
export function patches(on: (n: number) => boolean, w: number, h: number, same: (a: number, b: number) => boolean = () => true): { id: Int32Array; size: number[] } {
  const id = new Int32Array(w * h), size = [0], stack: number[] = [];
  for (let s = 0; s < w * h; s++) if (!id[s] && on(s)) {
    const k = size.length; size.push(0); id[s] = k; stack.push(s);
    while (stack.length) { const n = stack.pop()!, i = n % w, j = (n - i) / w; size[k]++; const go = (q: number) => { if (!id[q] && on(q) && same(n, q)) { id[q] = k; stack.push(q); } }; if (i) go(n - 1); if (i < w - 1) go(n + 1); if (j) go(n - w); if (j < h - 1) go(n + w); }
  }
  return { id, size };
}

/** The borders of the marked squares as closed lines along the squares' sides, marked side on the left. In squares. */
export function borders(on: (i: number, j: number) => boolean, w: number, h: number): P[][] {
  const next = new Map<number, number[]>(), W = w + 1, add = (a: number, b: number) => { const l = next.get(a); if (l) l.push(b); else next.set(a, [b]); };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (on(i, j)) {
    const n = j * W + i; if (j === 0 || !on(i, j - 1)) add(n, n + 1); if (i === w - 1 || !on(i + 1, j)) add(n + 1, n + 1 + W); if (j === h - 1 || !on(i, j + 1)) add(n + 1 + W, n + W); if (i === 0 || !on(i - 1, j)) add(n + W, n);
  }
  const out: P[][] = [];
  for (const [from] of next) while (next.get(from)?.length) {
    const l: P[] = []; let n = from, dx = 0, dy = 0;
    do { l.push([n % W, Math.floor(n / W)]); const o = next.get(n)!; let k = 0; if (o.length > 1) k = Math.max(0, o.findIndex(q => (q % W) - (n % W) === -dy && Math.floor(q / W) - Math.floor(n / W) === dx)); const q = o.splice(k, 1)[0]; dx = (q % W) - (n % W); dy = Math.floor(q / W) - Math.floor(n / W); n = q; } while (n !== from);
    out.push(l);
  }
  return out;
}

export const area = (l: P[]) => l.reduce((s, p, i) => { const q = l[(i + 1) % l.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
const far = (p: P, a: P, b: P) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); return L ? Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / L : Math.hypot(p[0] - a[0], p[1] - a[1]); };
/** Which corners of a closed line are needed to stay within `tol` of it. */
function corners(l: P[], tol: number): number[] {
  const N = l.length; let a = 0, b = 0, best = -1; for (let k = 0; k < N; k++) { const d = Math.hypot(l[k][0] - l[0][0], l[k][1] - l[0][1]); if (d > best) { best = d; a = k; } } best = -1; for (let k = 0; k < N; k++) { const d = Math.hypot(l[k][0] - l[a][0], l[k][1] - l[a][1]); if (d > best) { best = d; b = k; } }
  if (a > b) [a, b] = [b, a]; const keep = new Set([a, b]), go = (s: number, e: number) => { let m = -1, w = tol; for (let k = s + 1; k < e; k++) { const d = far(l[k % N], l[s % N], l[e % N]); if (d > w) { w = d; m = k; } } if (m >= 0) { keep.add(m % N); go(s, m); go(m, e); } };
  go(a, b); go(b, a + N); return [...keep].sort((x, y) => x - y);
}

/** Walls stand on a 50 cm grid wherever the map makers could help it. */
export const lattice = (v: number) => { for (const [by, near] of [[50, 8], [25, 6]]) { const s = Math.round(v / by) * by; if (Math.abs(v - s) <= near) return s; } return Math.round(v / 5) * 5; };

/** A ragged border (cm) as what was built there: straight sides put on the grid, square corners, plain slants. */
export function straighten(raw: P[], tol = 13): P[] {
  const at = corners(raw, tol), N = raw.length; if (at.length < 3) return raw;
  type E = { k: 'h' | 'v' | 'd'; c: number; a: P; b: P; len: number };
  let e: E[] = at.map((s, n) => {
    const t = at[(n + 1) % at.length], a = raw[s], b = raw[t], dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1]), len = Math.hypot(dx, dy), k: E['k'] = dy <= Math.max(11, dx * 0.1) && dx >= 38 ? 'h' : dx <= Math.max(11, dy * 0.1) && dy >= 38 ? 'v' : 'd';
    let c = 0; if (k !== 'd') { const ax = k === 'h' ? 1 : 0, m = (t - s + N) % N, l: number[] = []; for (let q = 0; q <= m; q++) { const p = raw[(s + q) % N]; if (Math.hypot(p[0] - a[0], p[1] - a[1]) >= Math.min(50, len * 0.3) && Math.hypot(p[0] - b[0], p[1] - b[1]) >= Math.min(50, len * 0.3)) l.push(p[ax]); } l.sort((x, y) => x - y); c = l.length ? l[l.length >> 1] : (a[ax] + b[ax]) / 2; }
    return { k, c, a, b, len };
  });
  if (!e.some(x => x.k !== 'd')) return at.map(k => raw[k]);
  // A room's square corner looks round, as nobody's middle can get into it: short slants between two straight sides go.
  for (let n = 0; n < e.length && e.length > 3; ) {
    if (e[n].k !== 'd') { n++; continue; } let m = n; while (e[(m + 1) % e.length].k === 'd' && m - n < e.length) m++; const p = e[(n - 1 + e.length) % e.length], q = e[(m + 1) % e.length];
    if (p !== q && Math.hypot(e[m % e.length].b[0] - e[n].a[0], e[m % e.length].b[1] - e[n].a[1]) <= 68) { const drop = new Set(Array.from({ length: m - n + 1 }, (_, k) => e[(n + k) % e.length])); e = e.filter(x => !drop.has(x)); n = Math.max(0, n - 1); } else n = m + 1;
  }
  // Two sides in a row that lie in one line are one side.
  for (let n = 0; n < e.length && e.length > 3; ) { const p = e[n], q = e[(n + 1) % e.length]; if (p !== q && p.k !== 'd' && p.k === q.k && Math.abs(p.c - q.c) <= 14) { e[n] = { ...p, c: (p.c * p.len + q.c * q.len) / (p.len + q.len), b: q.b, len: p.len + q.len }; e.splice((n + 1) % e.length, 1); n = Math.max(0, n - 1); } else n++; }
  for (const x of e) if (x.k !== 'd') x.c = lattice(x.c);
  const out: P[] = []; for (let n = 0; n < e.length; n++) {
    const p = e[n], q = e[(n + 1) % e.length], s = p.b, on = (x: E, r: P): P => (x.k === 'h' ? [r[0], x.c] : x.k === 'v' ? [x.c, r[1]] : r);
    if (p.k === 'd' && q.k === 'd') out.push(s); else if (p.k !== 'd' && q.k !== 'd' && p.k !== q.k) out.push(p.k === 'v' ? [p.c, q.c] : [q.c, p.c]);
    else if (p.k === q.k) { const m = p.k === 'h' ? 0 : 1, c = lattice((s[m] + q.a[m]) / 2); out.push(m ? [p.c, c] : [c, p.c], m ? [q.c, c] : [c, q.c]); }
    else { const d = p.k === 'd' ? p : q, x = p.k === 'd' ? q : p, i = x.k === 'h' ? 1 : 0, run = d.b[i] - d.a[i], r = Math.abs(run) > 1 ? (x.c - d.a[i]) / run : 0, m: P = [d.a[0] + (d.b[0] - d.a[0]) * r, d.a[1] + (d.b[1] - d.a[1]) * r], t = on(x, p.k === 'd' ? q.a : s); m[i] = x.c; out.push(Math.hypot(m[0] - s[0], m[1] - s[1]) < 70 ? m : t); }
  }
  const tidy = out.map(p => p.map(Math.round) as P).filter((p, k, l) => { const q = l[(k + 1) % l.length]; return p[0] !== q[0] || p[1] !== q[1]; }), want = area(raw), got = area(tidy);
  return tidy.length >= 3 && Math.abs(got - want) <= Math.max(4000, Math.abs(want) * 0.12) ? tidy : at.map(k => raw[k]);
}

/** Floors too: a height logged a hair above a multiple of 25 cm is that height. */
export const even = (z: number) => { const v = z - 0.25, s = Math.round(v / 25) * 25; return Math.abs(v - s) <= 4 ? s : v; };
/** Middle value of a list. */
const mid = (l: number[]) => [...l].sort((a, b) => a - b)[l.length >> 1];

/** The tight fence around points, inside on the left. */
export function hullOf(l: P[]): P[] {
  const p = [...l].sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (q: P[]) => { const o: P[] = []; for (const c of q) { while (o.length > 1 && (o.at(-1)![0] - o.at(-2)![0]) * (c[1] - o.at(-2)![1]) - (o.at(-1)![1] - o.at(-2)![1]) * (c[0] - o.at(-2)![0]) <= 0) o.pop(); o.push(c); } o.pop(); return o; }; return [...half(p), ...half([...p].reverse())];
}

export function shape(b: { min: { x: number; y: number }; max: { x: number; y: number } }, p: Points): Shape {
  const x0 = Math.floor(b.min.x / 50) * 50 - 250, y0 = Math.floor(b.min.y / 50) * 50 - 250, w = Math.ceil((b.max.x + 250 - x0) / C), h = Math.ceil((b.max.y + 250 - y0) / C), N = w * h, sq = (x: number, y: number) => { const i = Math.floor((x - x0) / C), j = Math.floor((y - y0) / C); return i >= 0 && j >= 0 && i < w && j < h ? j * w + i : -1; };
  const cnt = new Uint16Array(N); for (let k = 0; k < p.flat.length; k += 2) { const n = sq(p.flat[k], p.flat[k + 1]); if (n >= 0 && cnt[n] < 65535) cnt[n]++; } for (let k = 0; k < p.z.length; k += 3) { const n = sq(p.z[k], p.z[k + 1]); if (n >= 0 && cnt[n] < 65535) cnt[n]++; }

  // 1. The floor: everything a player's body covered. Stray points outside the map make tiny patches: gone.
  const R = BODY / C, d = away(n => cnt[n] > 0, w, h), free = new Uint8Array(N); for (let n = 0; n < N; n++) free[n] = +(d[n] <= R);
  const part = patches(n => !!free[n], w, h); for (let n = 0; n < N; n++) if (free[n] && part.size[part.id[n]] * C * C < 15e4) { free[n] = 0; cnt[n] = 0; }
  // How often this neighbourhood (2 m square) was visited, a square metre: a gap where few ever went proves nothing.
  const sum = new Float64Array((w + 1) * (h + 1)), sumF = new Float64Array((w + 1) * (h + 1)); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const n = j * w + i, q = (j + 1) * (w + 1) + i + 1; sum[q] = cnt[n] + sum[q - 1] + sum[q - w - 1] - sum[q - w - 2]; sumF[q] = free[n] + sumF[q - 1] + sumF[q - w - 1] - sumF[q - w - 2]; }
  const box = (S: Float64Array, i: number, j: number, r: number) => { const a = Math.max(0, i - r), c = Math.min(w, i + r + 1), e = Math.max(0, j - r), f = Math.min(h, j + r + 1); return S[f * (w + 1) + c] - S[e * (w + 1) + c] - S[f * (w + 1) + a] + S[e * (w + 1) + a]; };
  const busy = (n: number) => { const i = n % w, j = (n - i) / w, a = box(sumF, i, j, 10); return a ? (box(sum, i, j, 10) / a) * 100 : 0; };
  const wide = away(n => !!free[n], w, h), back = away(n => wide[n] > 8, w, h); for (let n = 0; n < N; n++) if (!free[n] && back[n] > 8 && busy(n) < 7) free[n] = 1;   // closed by 80 cm where hardly anybody went
  const gap = patches(n => !free[n], w, h), rim = new Set<number>(); for (let i = 0; i < w; i++) { rim.add(gap.id[i]); rim.add(gap.id[N - 1 - i]); } for (let j = 0; j < h; j++) { rim.add(gap.id[j * w]); rim.add(gap.id[j * w + w - 1]); }
  { const seen = new Map<number, number[]>(); for (let n = 0; n < N; n++) if (!free[n] && !rim.has(gap.id[n]) && gap.size[gap.id[n]] < 400) (seen.get(gap.id[n]) ?? seen.set(gap.id[n], []).get(gap.id[n])!).push(n); for (const l of seen.values()) { const side = Math.sqrt(l.length) * C + 2 * BODY; if (busy(l[l.length >> 1]) * (side / 100) ** 2 < 14) for (const n of l) free[n] = 1; } }

  const thick = away(n => !!free[n], w, h), shell = patches(n => !free[n], w, h), most = new Float32Array(shell.size.length); for (let n = 0; n < N; n++) if (!free[n]) most[shell.id[n]] = Math.max(most[shell.id[n]], thick[n]);
  const crumb = (n: number) => !free[n] && most[shell.id[n]] <= 2.5; const crumbs: number[] = []; for (let n = 0; n < N; n++) if (crumb(n)) crumbs.push(n);
  // 2. How high it is. The commonest height in each square; without one, that of the nearest that has one, never through a wall.
  const by = new Map<number, number[]>(); for (let k = 0; k < p.z.length; k += 3) { const n = sq(p.z[k], p.z[k + 1]); if (n >= 0 && free[n]) { const i = n % w, j = (n - i) / w, q = (j >> 1) * w + (i >> 1); const l = by.get(q); if (l) l.push(p.z[k + 2]); else by.set(q, [p.z[k + 2]]); } }
  const known = new Map<number, [number, number]>(); for (const [q, l] of by) { l.sort((a, c) => a - c); let best = 0, at = l[0]; for (let s = 0, e = 0; s < l.length; s++) { while (e < l.length && l[e] - l[s] <= 3) e++; if (e - s > best) { best = e - s; at = l[(s + e) >> 1]; } } known.set(q, [at, best]); }
  const odd: number[] = []; for (const [q, [z, k]] of known) { const l: number[] = []; for (let a = -3; a <= 3; a++) for (let c = -3; c <= 3; c++) { const o = known.get(q + a * w + c); if (o && (a || c)) for (let r = 0; r < Math.min(6, o[1]); r++) l.push(o[0]); } if (k < 3 && l.length > 12 && l.filter(v => Math.abs(v - z) < 25).length < 3) odd.push(q); } for (const q of odd) known.delete(q);   // somebody on a wall of ice, or on a rope
  const H = new Float32Array(N).fill(NaN); let wave: number[] = []; for (const [q, [z]] of known) { const i = (q % w) * 2, j = Math.floor(q / w) * 2; for (const n of [j * w + i, j * w + i + 1, (j + 1) * w + i, (j + 1) * w + i + 1]) if (n < N && free[n] && Number.isNaN(H[n])) { H[n] = z; wave.push(n); } }
  const sure = Uint8Array.from(H, v => +!Number.isNaN(v)), step = (n: number, go: (q: number) => void) => { const i = n % w; if (i) go(n - 1); if (i < w - 1) go(n + 1); if (n >= w) go(n - w); if (n < N - w) go(n + w); };
  while (wave.length) { const o: number[] = []; for (const n of wave) step(n, q => { if (free[q] && Number.isNaN(H[q])) { H[q] = H[n]; o.push(q); } }); wave = o; } for (let n = 0; n < N; n++) if (free[n] && Number.isNaN(H[n])) free[n] = 0;
  // An edge one can fall from: whoever stands below comes within 42 cm of it, so what they cover is the lower floor.
  { const r = Math.floor(R), low = H.slice(); for (let n = 0; n < N; n++) if (sure[n]) { const i = n % w, j = (n - i) / w, z = H[n]; for (let c = Math.max(0, j - r); c <= Math.min(h - 1, j + r); c++) for (let a = Math.max(0, i - r); a <= Math.min(w - 1, i + r); a++) { const q = c * w + a; if (free[q] && H[q] > z + 40 && z < low[q] && (a - i) ** 2 + (c - j) ** 2 <= R * R) low[q] = z; } } H.set(low); }

  // 3. Level floors, each at one height, and what slopes between them.
  const level = new Uint8Array(N); for (let n = 0; n < N; n++) if (free[n]) { const i = n % w, j = (n - i) / w; let lo = Infinity, hi = -Infinity; for (let c = -3; c <= 3; c++) for (let a = -3; a <= 3; a++) { const q = (j + c) * w + i + a; if (i + a >= 0 && i + a < w && j + c >= 0 && j + c < h && free[q] && Math.abs(H[q] - H[n]) < 28) { lo = Math.min(lo, H[q]); hi = Math.max(hi, H[q]); } } level[n] = +(hi - lo <= 3.2); }
  const flat = patches(n => !!level[n], w, h, (a, c) => Math.abs(H[a] - H[c]) <= 2.2), id = new Int32Array(N), Z = [0]; { const l: number[][] = flat.size.map(() => []); for (let n = 0; n < N; n++) if (flat.id[n] && flat.size[flat.id[n]] >= 16) l[flat.id[n]].push(H[n]); const now = new Map<number, number>(); l.forEach((v, k) => { if (v.length) { now.set(k, Z.length); Z.push(even(mid(v))); } }); for (let n = 0; n < N; n++) id[n] = now.get(flat.id[n]) ?? 0; }
  let edge: number[] = []; for (let n = 0; n < N; n++) if (id[n]) edge.push(n); while (edge.length) { const o: number[] = []; for (const n of edge) step(n, q => { if (free[q] && !id[q] && Math.abs(H[q] - Z[id[n]]) <= 4) { id[q] = id[n]; o.push(q); } }); edge = o; }
  const slope = patches(n => !!free[n] && !id[n], w, h, (a, c) => Math.abs(H[a] - H[c]) <= 25), first = Z.length; slope.size.forEach((s, k) => { if (k) Z.push(NaN); }); for (let n = 0; n < N; n++) if (slope.id[n]) id[n] = first + slope.id[n] - 1;
  const root = Z.map((_, k) => k), top = (k: number): number => { while (root[k] !== k) k = root[k] = root[root[k]]; return k; };
  for (let n = 0; n < N; n++) if (id[n]) for (const q of [n + 1, n + w]) if (q < N && id[q] && (q !== n + 1 || q % w)) { const a = top(id[n]), c = top(id[q]); if (a !== c && Math.abs(Z[a] - Z[c]) <= 5) root[Math.max(a, c)] = Math.min(a, c); } for (let n = 0; n < N; n++) id[n] = top(id[n]);
  const size = new Int32Array(Z.length), seen = new Int32Array(Z.length); for (let n = 0; n < N; n++) size[id[n]]++; for (const [q, l] of by) { const i = (q % w) * 2, j = Math.floor(q / w) * 2, n = j * w + i; if (n < N && id[n] && known.has(q)) seen[id[n]] += l.length; }
  // Crumbs go to the neighbour nearest in height: too small, or hardly anybody ever stood there.
  const crumbly = (k: number) => size[k] < 60 || (size[k] < 150 && (Number.isNaN(Z[k]) || seen[k] < 8)); for (let round = 0; round < 40; round++) { let moved = 0; for (let n = 0; n < N; n++) if (id[n] && crumbly(id[n])) { let to = 0, best = Infinity; step(n, q => { if (id[q] && id[q] !== id[n] && !crumbly(id[q])) { const v = Math.abs(H[q] - H[n]); if (v < best) { best = v; to = id[q]; } } }); if (to) { id[n] = to; H[n] = Number.isNaN(Z[to]) ? H[n] : Z[to]; moved++; } } if (!moved) break; }
  // A small level bit beside a slope, hardly higher or lower, is a part of the slope.
  { const touch = new Map<number, Map<number, number>>(); for (let n = 0; n < N; n++) if (id[n] && !Number.isNaN(Z[id[n]]) && size[id[n]] < 500) step(n, q => { if (id[q] && id[q] !== id[n] && Math.abs(H[q] - H[n]) < 12) { const m = touch.get(id[n]) ?? touch.set(id[n], new Map()).get(id[n])!; m.set(id[q], (m.get(id[q]) ?? 0) + 1); } }); const to = new Map<number, number>(); for (const [k, m] of touch) { const [q] = [...m].filter(([c]) => size[c] > size[k]).sort((a, c) => c[1] - a[1])[0] ?? []; if (q) to.set(k, q); } const end = (k: number) => { const seen = new Set<number>(); while (to.has(k) && !seen.has(k)) { seen.add(k); k = to.get(k)!; } return k; }; for (let n = 0; n < N; n++) if (to.has(id[n])) id[n] = end(id[n]); }
  // What is left over in a ring around the top of a box is the box.
  for (let round = 0, l = crumbs; l.length && round < 8; round++) { const o: number[] = [], got: [number, number][] = []; for (const n of l) { let to = 0, z = -Infinity, ground = Infinity; step(n, q => { if (id[q]) { ground = Math.min(ground, H[q]); if (H[q] > z) { z = H[q]; to = id[q]; } } }); if (to && round < 7 && (z - ground > 30 || round > 0)) got.push([n, to]); else o.push(n); } if (!got.length) break; for (const [n, to] of got) { id[n] = to; free[n] = 1; let z = 0; step(n, q => { if (id[q] === to && H[q] > z) z = H[q]; }); H[n] = Number.isNaN(Z[to]) ? z : Z[to]; } l = o; }
  for (let round = 0; round < 3; round++) { const o = id.slice(); for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) { const n = j * w + i; if (!id[n]) continue; const votes = new Map<number, number>(); for (let c = -1; c <= 1; c++) for (let a = -1; a <= 1; a++) { const q = id[n + c * w + a]; if (q) votes.set(q, (votes.get(q) ?? 0) + 1); } const [top, v] = [...votes].sort((a, c) => c[1] - a[1])[0]; if (top !== id[n] && v >= 5) o[n] = top; } id.set(o); }
  for (let n = 0; n < N; n++) if (id[n] && !Number.isNaN(Z[id[n]])) H[n] = Z[id[n]];

  // Uneven ground: the middle height of the 70 cm around, then evened out.
  for (let round = 0; round < 2; round++) { const o = H.slice(); for (let n = 0; n < N; n++) if (id[n] && Number.isNaN(Z[id[n]])) { const i = n % w, j = (n - i) / w, l: number[] = []; for (let c = -3; c <= 3; c++) for (let a = -3; a <= 3; a++) { const q = n + c * w + a; if (i + a >= 0 && i + a < w && j + c >= 0 && j + c < h && id[q] === id[n]) l.push(H[q]); } o[n] = mid(l); } H.set(o); }
  for (let round = 0; round < 6; round++) { const o = H.slice(); for (let n = 0; n < N; n++) if (id[n] && Number.isNaN(Z[id[n]])) { let v = H[n], k = 1; step(n, q => { if (id[q] && Math.abs(H[q] - H[n]) < 25) { v += H[q]; k++; } }); o[n] = v / k; } H.set(o); }

  const cm = (l: P[]): P[] => l.map(([x, y]) => [x0 + x * C, y0 + y * C]), regions: Region[] = [];
  const spans = () => { const o = new Map<number, [number, number, number, number]>(); for (let n = 0; n < N; n++) if (id[n]) { const i = n % w, j = (n - i) / w, s = o.get(id[n]); if (s) { s[0] = Math.min(s[0], i); s[1] = Math.max(s[1], i); s[2] = Math.min(s[2], j); s[3] = Math.max(s[3], j); } else o.set(id[n], [i, i, j, j]); } return o; };
  // Small and higher than everything around it: a box somebody stood on. Nobody stands on all of its rim, so where a rectangle nearly fits, it is one.
  const boxes = new Set<number>(); for (const [k, [a, c, e, f]] of spans()) {
    if (Number.isNaN(Z[k])) continue; const l: P[] = []; let up = 0, all = 0; for (let j = e; j <= f; j++) for (let i = a; i <= c; i++) { const n = j * w + i; if (id[n] === k) { l.push([i, j]); step(n, q => { if (id[q] && id[q] !== k) { all++; if (Z[k] - H[q] >= 35) up++; } }); } } if (l.length * C * C >= 16e4 || !all || up / all <= 0.85) continue; boxes.add(k);
    let best = { cost: Infinity, area: 0, on: (_x: number, _y: number) => false }; for (let deg = 0; deg < 90; deg += 5) { const u = Math.cos((deg * Math.PI) / 180), v = Math.sin((deg * Math.PI) / 180), X = l.map(([x, y]) => x * u + y * v), Y = l.map(([x, y]) => y * u - x * v), x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y), size = (x1 - x0 + 1) * (y1 - y0 + 1), cost = size * (deg ? 1.08 : 1); if (cost < best.cost) { const t = Math.sqrt(Math.min(1, (l.length * 1.05) / size)) / 2, mx = (x0 + x1) / 2, my = (y0 + y1) / 2, hx = (x1 - x0 + 1) * t, hy = (y1 - y0 + 1) * t; best = { cost, area: size, on: (x, y) => Math.abs(x * u + y * v - mx) <= hx && Math.abs(y * u - x * v - my) <= hy }; } }
    if (l.length / best.area < 0.72) continue; let gone = l.filter(([i, j]) => !best.on(i, j)).map(([i, j]) => j * w + i); for (let j = e; j <= f; j++) for (let i = a; i <= c; i++) { const n = j * w + i; if (id[n] && id[n] !== k && H[n] < Z[k] && best.on(i, j)) { id[n] = k; H[n] = Z[k]; } }
    while (gone.length) { const left: number[] = []; for (const n of gone) { let to = 0, z = 0; step(n, q => { if (id[q] && id[q] !== k && H[q] < Z[k] && !to) { to = id[q]; z = H[q]; } }); if (to) { id[n] = to; H[n] = z; } else left.push(n); } if (left.length === gone.length) break; gone = left; }
  }
  const span = spans();
  /** A ramp as z = ax + by + c, if that is what it is (stairs are ramps to the feet). */
  const plane = (k: number, [a, c, e, f]: [number, number, number, number]): [number, number, number] | null => {
    let m = 0, sx = 0, sy = 0, sz = 0, xx = 0, xy = 0, yy = 0, xz = 0, yz = 0; const each = (go: (x: number, y: number, z: number) => void) => { for (let j = e; j <= f; j++) for (let i = a; i <= c; i++) { const n = j * w + i; if (id[n] === k) go(i, j, H[n]); } };
    each((x, y, z) => { m++; sx += x; sy += y; sz += z; }); sx /= m; sy /= m; sz /= m; each((x, y, z) => { const u = x - sx, v = y - sy, q = z - sz; xx += u * u; xy += u * v; yy += v * v; xz += u * q; yz += v * q; }); const D = xx * yy - xy * xy; if (D < 1e-6) return null;
    const A = (xz * yy - yz * xy) / D, B = (yz * xx - xz * xy) / D; let off = 0; each((x, y, z) => { off += (z - (sz + A * (x - sx) + B * (y - sy))) ** 2; }); if (Math.sqrt(off / m) > 7) return null;
    return [A / C, B / C, sz - A * sx - B * sy - (A / C) * x0 - (B / C) * y0 - (A + B) / 2];
  };
  /** Rings around the squares of a kind: the outer ones, each with the holes inside it left out. */
  const rings = (on: (i: number, j: number) => boolean, [a, c, e, f]: [number, number, number, number], tol = 13): P[][] => borders((i, j) => on(i + a, j + e), c - a + 1, f - e + 1).map(l => straighten(cm(l.map(([x, y]) => [x + a, y + e])), tol)).filter(l => Math.abs(area(l)) >= 900);
  for (const [k, s] of span) {
    const z = Z[k], l = rings((i, j) => id[j * w + i] === k, s); if (!l.length) continue;
    const flatly = Number.isNaN(z) ? plane(k, s) : null;
    regions.push(Number.isNaN(z) ? { k: 'slope', z: null, rings: l, ...(flatly ? { plane: flatly } : {}) } : { k: boxes.has(k) ? 'box' : 'floor', z: Math.round(z), rings: l });
  }

  // 4. What stands in between. Shots that hit somebody show how low it must be.
  const over = new Uint16Array(N), tops: (number[] | undefined)[] = new Array(N), S = 2;
  for (let k = 0; k < p.hits.length; k += 4) { const [ax, ay, vx, vy] = p.hits.subarray(k, k + 4), a = sq(ax, ay), v = sq(vx, vy), L = Math.hypot(vx - ax, vy - ay); if (a < 0 || v < 0 || !free[a] || !free[v] || L < 200) continue; const za = H[a] + EYE, zv = H[v] + CHEST; for (let t = 60; t < L - 60; t += C * S) { const n = sq(ax + ((vx - ax) * t) / L, ay + ((vy - ay) * t) / L); if (n < 0) continue; if (over[n] < 65535) over[n]++; if (!free[n]) (tops[n] ??= []).push(za + ((zv - za) * t) / L); } }
  const solids: Solid[] = [], isle = patches(n => !free[n], w, h), outside = new Set([isle.id[0], isle.id[w - 1], isle.id[N - w], isle.id[N - 1]]), where = new Map<number, number[]>(); for (let n = 0; n < N; n++) if (!free[n] && !outside.has(isle.id[n]) && isle.size[isle.id[n]] < 6000) (where.get(isle.id[n]) ?? where.set(isle.id[n], []).get(isle.id[n])!).push(n);
  const deep = away(n => !!free[n], w, h), own = new Set<number>();
  for (const l of where.values()) {
    let i0 = w, i1 = 0, j0 = h, j1 = 0; for (const n of l) { const i = n % w, j = (n - i) / w; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); } const mine = new Set(l), ring = borders((i, j) => mine.has((j + j0) * w + i + i0), i1 - i0 + 1, j1 - j0 + 1).map(r => cm(r.map(([x, y]) => [x + i0, y + j0]))).sort((a, c) => Math.abs(area(c)) - Math.abs(area(a)))[0], A = Math.abs(area(ring));
    if (A < 900) continue; const core = Math.max(...l.map(n => deep[n])), inner = l.filter(n => deep[n] >= core * 0.7), near: number[] = [], ground: number[] = []; for (let j = Math.max(0, j0 - 12); j <= Math.min(h - 1, j1 + 12); j++) for (let i = Math.max(0, i0 - 12); i <= Math.min(w - 1, i1 + 12); i++) { const n = j * w + i; if (free[n]) { ground.push(H[n]); if ((i < i0 - 5 || i > i1 + 5 || j < j0 - 5 || j > j1 + 5)) near.push(over[n]); } }
    if (!ground.length) continue; const g = mid(ground), mean = (q: number[]) => q.reduce((s, v) => s + v, 0) / Math.max(1, q.length), crossed = mean(inner.map(n => over[n])), round = mean(near), line = inner.flatMap(n => tops[n] ?? []).sort((a, c) => a - c), low = round >= 2 && crossed / round >= 0.45 && line.length >= 12;
    const len = ring.reduce((s, q, k) => { const r = ring[(k + 1) % ring.length]; return s + Math.abs(q[0] - r[0]) + Math.abs(q[1] - r[1]); }, 0), disc = Math.abs((i1 - i0) - (j1 - j0)) <= 3 && Math.abs(A / ((i1 - i0 + 1) * (j1 - j0 + 1) * C * C) - Math.PI / 4) < 0.05 && len < 1400;
    own.add(isle.id[l[0]]); solids.push({ top: low ? Math.round(Math.max(60, Math.min(190, line[Math.floor(line.length * 0.1)] - g)) + g) : null, foot: Math.round(g), ring: straighten(ring), ...(disc ? { round: true } : {}) });
  }

  // 5. The outline of all floor, and the outside of the walls around it: 1.6 m further, corners kept square.
  const reach = (l: Uint8Array, r: number) => { let a = l; for (const [di, dj] of [[1, 0], [0, 1]]) { const o = new Uint8Array(N); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (a[j * w + i]) for (let q = -r; q <= r; q++) { const x = i + di * q, y = j + dj * q; if (x >= 0 && y >= 0 && x < w && y < h) o[y * w + x] = 1; } a = o; } return a; }, wall = reach(free, 16), hull = rings((i, j) => !!wall[j * w + i], [0, w - 1, 0, h - 1]).filter(l => area(l) > 0);
  const all = rings((i, j) => !!free[j * w + i] || own.has(isle.id[j * w + i]), [0, w - 1, 0, h - 1]), half = (n: number) => n >> 1, hw = half(w), hh = half(h), hi = new Int16Array(hw * hh); for (let j = 0; j < hh; j++) for (let i = 0; i < hw; i++) { const l = [j * 2 * w + i * 2, j * 2 * w + i * 2 + 1, (j * 2 + 1) * w + i * 2, (j * 2 + 1) * w + i * 2 + 1].filter(n => free[n]).map(n => H[n]); hi[j * hw + i] = l.length >= 2 ? Math.max(1, Math.round(mid(l) + 10000)) : 0; }
  // 6. Ropes: several people going straight up or down on one spot. Where the spike went down: the ground painted for it.
  const ropes: NonNullable<Shape['ropes']> = [], up = new Map<string, number[][]>(), L = p.lifts ?? []; for (let k = 0; k < L.length; k += 3) { const q = `${Math.round(L[k] / 100)},${Math.round(L[k + 1] / 100)}`; (up.get(q) ?? up.set(q, []).get(q)!).push([L[k], L[k + 1], L[k + 2]]); }
  for (const l of [...up.values()].sort((a, c) => c.length - a.length)) { const z = l.map(q => q[2]).sort((a, c) => a - c), x = mid(l.map(q => q[0])), y = mid(l.map(q => q[1])); if (l.length >= 10 && z.at(-1)! - z[0] >= 150 && !ropes.some(o => Math.hypot(o[0] - x, o[1] - y) < 200)) ropes.push([Math.round(x), Math.round(y), Math.round(z[0]), Math.round(z.at(-1)! + 120)]); }
  const T = p.plants ?? [], put = new Uint8Array(N), sites: NonNullable<Shape['sites']> = []; for (let k = 0; k < T.length; k += 2) { const n = sq(T[k], T[k + 1]); if (n >= 0) put[n] = 1; }
  if (T.length) {
    const near = away(n => !!put[n], w, h), zone = patches(n => near[n] <= 25, w, h), got = new Map<number, P[]>(); for (let n = 0; n < N; n++) if (put[n]) (got.get(zone.id[n]) ?? got.set(zone.id[n], []).get(zone.id[n])!).push([n % w, Math.floor(n / w)]);
    for (const l of got.values()) if (l.length >= Math.max(8, T.length / 100)) { const ring = hullOf(l), low = mid(l.map(([i, j]) => H[j * w + i])); for (const r of rings((i, j) => { const n = j * w + i; return (!!free[n] || own.has(isle.id[n])) && (!free[n] || Math.abs(H[n] - low) < 150) && ring.every(([ax, ay], k) => { const [bx, by] = ring[(k + 1) % ring.length]; return (bx - ax) * (j - ay) - (by - ay) * (i - ax) >= -4 * Math.hypot(bx - ax, by - ay); }); }, [0, w - 1, 0, h - 1], 40)) if (area(r) > 4e4) sites.push({ name: '', ring: r }); }
  }
  return { ropes, sites, x: x0, y: y0, cell: C * 2, w: hw, h: hh, height: pack(hi), regions, solids, outline: all, hull };
}

/** Every position, every exact height of somebody on the ground, and every shot that hit, per map. */
export function gather(out: string, maps?: Set<string>, take: (date: string) => boolean = () => true): Map<string, Points & { bounds: Game['bounds'] }> {
  class List { a = new Float32Array(1 << 16); n = 0; put(...v: number[]) { if (this.n + v.length > this.a.length) { const b = new Float32Array(this.a.length * 2); b.set(this.a); this.a = b; } for (const x of v) this.a[this.n++] = x; } get all() { return this.a.slice(0, this.n); } }
  const of = new Map<string, { bounds: Game['bounds']; flat: List; z: List; hits: List; lifts: List; plants: List }>(), games = new Map<string, string>(), series = new Set<string>(), dir = path.join(out, 'games');
  for (const f of readdirSync(dir).filter(x => x.endsWith('.json'))) {
    const g = JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as Game; if (!g.bounds?.min || (maps && !maps.has(g.map)) || !take(g.startedAt)) continue; games.set(g.gameId, g.map); series.add(g.seriesId); const m = of.get(g.map) ?? of.set(g.map, { bounds: g.bounds, flat: new List(), z: new List(), hits: new List(), lifts: new List(), plants: new List() }).get(g.map)!;
    for (const r of g.rounds) { let was: (number | null)[] | null = null; for (const s of r.snaps) { for (let k = 1; k < 21; k += 2) if (s[k] != null && !(was && was[k] === s[k] && was[k + 1] === s[k + 1])) m.flat.put(s[k]!, s[k + 1]!); was = s; } for (const x of r.hits) m.hits.put(x.ax, x.ay, x.vx, x.vy); if (r.plant) m.plants.put(r.plant.x, r.plant.y); }
  }
  for (const s of series) { const f = path.join(DATA_DIR, 'val-ability-supplements', `${s}.jsonl.zst`); if (existsSync(f)) for (const l of zstdDecompressSync(readFileSync(f)).toString().split('\n')) if (l) { const c = JSON.parse(l), m = of.get(games.get(c.game_id) ?? ''); if (m) for (const q of [c.frame_before, c.frame_after]) if (q?.position) { const v = q.velocity, at = q.position; if (Math.abs(v.z) < 1) m.z.put(at.x, at.y, at.z); else if (Math.abs(v.z) > 50 && Math.hypot(v.x, v.y) < 5) m.lifts.put(at.x, at.y, at.z); } } }
  return new Map([...of].map(([k, m]) => [k, { bounds: m.bounds, flat: m.flat.all, z: m.z.all, hits: m.hits.all, lifts: m.lifts.all, plants: m.plants.all }]));
}

if (import.meta.main) {
  const out = path.resolve('local-data'), want = process.argv.slice(2); mkdirSync(path.join(out, 'maps'), { recursive: true });
  for (const [map, p] of gather(out, want.length ? new Set(want) : undefined)) { const t = Date.now(), f = path.join(out, 'maps', `${map}.json`), s = shape(p.bounds, p), m = JSON.parse(readFileSync(f, 'utf8')) as MapData, spots = m.callouts.filter(c => / Site$/.test(c.name)); for (const q of s.sites!) { const x = q.ring.reduce((a, c) => a + c[0], 0) / q.ring.length, y = q.ring.reduce((a, c) => a + c[1], 0) / q.ring.length; q.name = [...spots].sort((a, c) => Math.hypot(a.x - x, a.y - y) - Math.hypot(c.x - x, c.y - y))[0]?.sup ?? ''; } m.shape = s; writeFileSync(f, JSON.stringify(m)); const n = (k: string) => s.regions.filter(r => r.k === k).length; console.log(map, `${n('floor')} floors, ${n('slope')} slopes, ${n('box')} boxes, ${s.solids.filter(x => x.top != null).length} low and ${s.solids.filter(x => x.top == null).length} tall islands, ${s.ropes!.length} ropes, sites ${s.sites!.map(q => q.name).join('')}, ${(JSON.stringify(s).length / 1e3).toFixed(0)} kB, ${((Date.now() - t) / 1000).toFixed(1)} s`); }
}
