// How high is the floor? The ability log has the exact height of every caster, so each square of a map gets the middle
// height of the casts made there; squares without enough casts ask their neighbours. Used to draw the maps in 3D.
// On its own (adds the heights to local-data/maps/ without a full rebuild): node prep/heights.ts
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { listGames } from './predict.ts';
import type { Cast } from './extract.ts';

/** A cast with a real height: without the ability supplement the feed has none, and no view either. */
export const hasHeight = (c: Pick<Cast, 'dx' | 'dy' | 'dz'>) => !!(c.dx || c.dy || c.dz);

/** Heights in cm, one per square; 0 where there is no floor. at: [square, height, square, height, ...]. */
export function floors(w: number, h: number, floor: (i: number) => boolean, at: number[]): Int16Array {
  const by = new Map<number, number[]>(), out = new Int16Array(w * h), mid = (l: number[]) => l.sort((a, b) => a - b)[l.length >> 1]; for (let k = 0; k < at.length; k += 2) (by.get(at[k]) ?? by.set(at[k], []).get(at[k])!).push(at[k + 1]);
  const near = (n: number, r: number) => { const l: number[] = [], i = n % w, j = Math.floor(n / w); for (let b = Math.max(0, j - r); b <= Math.min(h - 1, j + r); b++) for (let a = Math.max(0, i - r); a <= Math.min(w - 1, i + r); a++) l.push(...(by.get(b * w + a) ?? [])); return l; };
  for (let n = 0; n < w * h; n++) if (floor(n)) for (let r = 0; r <= 12; r++) { const l = near(n, r); if (l.length >= 5 || (r === 12 && l.length)) { out[n] = mid(l); break; } }
  // One odd square among even ones is somebody in the air: the middle of the nine.
  const flat = out.slice(); for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) { const n = j * w + i; if (!floor(n)) continue; const l: number[] = []; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (floor(n + b * w + a)) l.push(out[n + b * w + a]); flat[n] = mid(l); }
  return flat;
}
export const pack = (l: Int16Array) => Buffer.from(l.buffer, l.byteOffset, l.byteLength).toString('base64');

if (import.meta.main) {
  const out = path.resolve('local-data'), dir = path.join(out, 'maps'), maps = new Map(readdirSync(dir).map(f => [f.slice(0, -5), { m: JSON.parse(readFileSync(path.join(dir, f), 'utf8')), at: [] as number[] }]));
  for (const ref of listGames(out)) { const g = ref.load(), q = maps.get(g.map); if (!q) continue; const { m, at } = q; for (const r of g.rounds) for (const c of r.casts) if (hasHeight(c)) { const i = Math.floor((c.x - m.bounds.min.x) / m.cell), j = Math.floor((c.y - m.bounds.min.y) / m.cell); if (i >= 0 && j >= 0 && i < m.w && j < m.h) at.push(j * m.w + i, c.z); } }
  for (const [name, { m, at }] of maps) { const den = Buffer.from(m.density, 'base64'), l = floors(m.w, m.h, i => den[i] > 0, at); m.height = pack(l); writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(m)); const on = [...l].filter((_, i) => den[i] > 0).sort((a, b) => a - b); console.log(name, `${m.w}x${m.h}`, on.length, 'floor squares', at.length / 2, 'casts, from', on[Math.floor(on.length * 0.01)], 'to', on[Math.floor(on.length * 0.99)]); }
}
