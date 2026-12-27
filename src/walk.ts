// The walk into a site: which camp spots come into view on a real way in, in which order, and where to look for each.
import type { NookFile, Walk } from './data.ts';
import { rowOf, type Row } from './nooks.ts';
import type { Sight } from './sight.ts';

/** A spot coming into view: at which point of the way (50 cm apart), from how far (m), and how far to turn for it (degrees, right is plus). */
export interface Check { row: Row; step: number; far: number; turn: number }
const FAR = 30, SIDE = 12, MOST = 9, COMMON = 5, SAME = 250, AHEAD = 5;   // metres in sight that count, metres from the end that count as in the site, places in all and common ones, one look covers both (cm), points to look ahead

export const points = (w: Walk) => w.p.length / 2;
/** Where somebody is at a point of the way, between two if need be, and which way they walk. */
export function pose(w: Walk, k: number): { x: number; y: number; aim: number } {
  const n = points(w), on = (v: number) => { const i = Math.max(0, Math.min(n - 1, v)), a = Math.min(n - 2, Math.floor(i)), f = i - a; return [w.p[2 * a] + (w.p[2 * a + 2] - w.p[2 * a]) * f, w.p[2 * a + 1] + (w.p[2 * a + 3] - w.p[2 * a + 1]) * f]; };
  const [x, y] = on(k), from = on(Math.min(k, n - 1 - AHEAD)), to = on(Math.min(k, n - 1 - AHEAD) + AHEAD); return { x, y, aim: Math.atan2(to[1] - from[1], to[0] - from[0]) };
}
export const between = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** In the order they come into view, and those near the site that this way never shows. A team's own places go first when there are too many, then the most common ones; of places a step or two apart only the busier one. */
export function clearing(S: Sight, f: NookFile, w: Walk, team: string | null): { seen: Check[]; hidden: Row[] } {
  const n = points(w), end = pose(w, n - 1), seen: Check[] = [], hidden: Row[] = [];
  for (const s of f.spots) {
    if (s.k !== 'camp' || s.v !== w.v) continue; const sees = (k: number) => S.sees(w.p[2 * k], w.p[2 * k + 1], s.x, s.y), row = rowOf(f, s, w.v, team); let step = -1;
    for (let k = 0; k < n - 1 && step < 0; k++) if (Math.hypot(w.p[2 * k] - s.x, w.p[2 * k + 1] - s.y) <= FAR * 100 && sees(k) && sees(k + 1)) step = k;
    if (step >= 0) { const at = pose(w, step), turn = Math.round((between(Math.atan2(s.y - at.y, s.x - at.x) - at.aim) * 180) / Math.PI); if (step || Math.abs(turn) <= 90) seen.push({ row, step, far: Math.hypot(at.x - s.x, at.y - s.y) / 100, turn }); } else if (Math.hypot(end.x - s.x, end.y - s.y) <= SIDE * 100) hidden.push(row);
  }
  const mine = (r: Row) => (team ? r.n >= 2 : true), got: Row[] = [];
  const pick = (l: Row[], most: number) => { const out = new Set<Row>(); let common = 0; for (const r of [...l].sort((a, b) => +mine(b) - +mine(a) || b.n - a.n || b.s.n - a.s.n)) { if (out.size >= most) break; if (got.some(q => Math.hypot(q.s.x - r.s.x, q.s.y - r.s.y) < SAME) || (!mine(r) && ++common > COMMON)) continue; got.push(r); out.add(r); } return out; };
  const a = pick(seen.map(c => c.row), MOST), b = pick(hidden, 4); return { seen: seen.filter(c => a.has(c.row)).sort((p, q) => p.step - q.step || p.far - q.far), hidden: hidden.filter(r => b.has(r)) };
}

/** The names of the ways into one site; a second one by the same place gets a number. */
export const names = (l: Walk[]) => l.map((w, i) => { const n = l.slice(0, i).filter(q => q.name === w.name).length; return n ? `${w.name} (${n + 1})` : w.name; });
/** Where to look: in front, to a side, or over the shoulder. */
export const side = (turn: number) => (Math.abs(turn) <= 20 ? 'straight ahead' : `${Math.abs(turn) > 110 ? 'behind you, ' : 'on your '}${turn > 0 ? 'right' : 'left'}`);
/** Seen only from close by, or behind your back: the ones that kill. */
export const late = (c: Check) => c.step > 0 && (c.far <= 8 || Math.abs(c.turn) > 110);
export const when = (c: Check) => `${c.step ? `After ${Math.round(c.step / 2)} m` : 'From the start'}: ${side(c.turn)}, ${Math.round(c.far)} m away`;
