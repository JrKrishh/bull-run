// Who can see whom on the measured map (prep/shape.ts): eyes 1.5 m above the ground, walls all the way up, low cover and
// ledges as high as they are. Doors, windows and what hangs overhead are not in the data, so not here either.
import type { Shape } from './data.ts';
import { ground, inside } from './relief.ts';

export const EYE = 150;   // cm
const RAYS = 2400;
export interface Sight { w: number; h: number; cell: number; x: number; y: number; square(x: number, y: number): number; floor(n: number): number | null; sees(ax: number, ay: number, bx: number, by: number): boolean; sweep(x: number, y: number, far?: number): Uint8Array }

export function sight(s: Shape): Sight {
  const { w, h, cell } = s, { H } = ground(s), top = Float32Array.from(H, v => (v ? v - 10000 : Infinity));
  for (const q of s.solids) if (q.top != null) { const X = q.ring.map(p => p[0]), Y = q.ring.map(p => p[1]); for (let j = Math.floor((Math.min(...Y) - s.y) / cell); j <= (Math.max(...Y) - s.y) / cell; j++) for (let i = Math.floor((Math.min(...X) - s.x) / cell); i <= (Math.max(...X) - s.x) / cell; i++) if (!H[j * w + i] && inside([s.x + (i + 0.5) * cell, s.y + (j + 0.5) * cell], q.ring)) top[j * w + i] = q.top; }
  const square = (x: number, y: number) => { const i = Math.floor((x - s.x) / cell), j = Math.floor((y - s.y) / cell); return i >= 0 && j >= 0 && i < w && j < h ? j * w + i : -1; }, floor = (n: number) => (n >= 0 && H[n] ? H[n] - 10000 : null);
  return {
    w, h, cell, x: s.x, y: s.y, square, floor,
    sees(ax, ay, bx, by) {
      const a = floor(square(ax, ay)), b = floor(square(bx, by)); if (a == null || b == null) return false; const L = Math.hypot(bx - ax, by - ay), m = Math.ceil(L / (cell / 2));
      for (let k = 1; k < m; k++) { const t = k / m; if (t * L < 30 || (1 - t) * L < 30) continue; const n = square(ax + (bx - ax) * t, ay + (by - ay) * t); if (n < 0 || top[n] > a + EYE + (b - a) * t) return false; } return true;
    },
    /** Every square where somebody standing could be seen from here (and see back). */
    sweep(x, y, far = 6000) {
      const out = new Uint8Array(w * h), z = floor(square(x, y)); if (z == null) return out; const eye = z + EYE, u = (x - s.x) / cell, v = (y - s.y) / cell, m = far / cell;
      for (let r = 0; r < RAYS; r++) { const c = Math.cos((r / RAYS) * 2 * Math.PI), q = Math.sin((r / RAYS) * 2 * Math.PI); let up = -Infinity; for (let d = 0; d < m; d++) { const i = Math.floor(u + c * d), j = Math.floor(v + q * d); if (i < 0 || j < 0 || i >= w || j >= h) break; const n = j * w + i, t = top[n]; if (t === Infinity) break; const e = Math.max(1, d) * cell; if (H[n] && (t + EYE - eye) / e >= up) out[n] = 1; if (d * cell > 30) up = Math.max(up, (t - eye) / e); } }
      return out;
    },
  };
}
