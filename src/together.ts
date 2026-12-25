// "All rounds": many rounds of one team on one map and one clock. The counting, apart from the screen (src/rounds.ts).
import type { GameFile } from './data.ts';
import { playersAt } from './replay.ts';
import type { Way } from './terrain.ts';

/** The round clock that is shown, and how often a place is kept, both in ms. */
export const SPAN = 100000, EVERY = 500;
/** Fewer rounds than this are shown, but no share is worked out from them. */
export const FEW = 5;
export type Buy = 'pistol' | 'eco' | 'force' | 'full';
type Round = GameFile['rounds'][number];

/** What a side bought, as in prep/round.ts: the average worth of what its players carry. */
export function buyOf(r: Pick<Round, 'n' | 'load'>, slots: number[]): Buy {
  if (r.n === 1 || r.n === 13) return 'pistol'; const each = slots.reduce((a, s) => a + (r.load[s] ?? 0), 0) / slots.length; return each < 1000 ? 'eco' : each < 3000 ? 'force' : 'full';
}

/** Where some players are every half second, x and y one after the other; nothing (NaN) once they are dead or the round is over. */
export function track(players: { name: string; agent: string; us: boolean }[], r: Pick<Round, 'snaps' | 'kills' | 'len'>, slots: number[], path?: (ax: number, ay: number, bx: number, by: number) => Way): Float32Array {
  const steps = SPAN / EVERY + 1, out = new Float32Array(steps * slots.length * 2).fill(NaN);
  for (let k = 0; k < steps && k * EVERY <= r.len; k++) { const at = playersAt({ players, snaps: r.snaps, kills: r.kills }, k * EVERY, path); slots.forEach((s, i) => { const p = at.find(q => q.s === s); if (p?.alive) { out[(k * slots.length + i) * 2] = p.x; out[(k * slots.length + i) * 2 + 1] = p.y; } }); }
  return out;
}
/** The place of player `i` of `many` at `t`, between two kept ones. */
export function spotAt(way: Float32Array, many: number, i: number, t: number): [number, number] | null {
  const f = Math.max(0, Math.min(SPAN, t)) / EVERY, k = Math.floor(f), a = (k * many + i) * 2, b = a + many * 2, x = way[a], y = way[a + 1]; if (Number.isNaN(x)) return null;
  return b < way.length && !Number.isNaN(way[b]) ? [x + (way[b] - x) * (f - k), y + (way[b + 1] - y) * (f - k)] : [x, y];
}

/** One round for the count: where its players are now (nothing for the dead) and the site that was hit in it. */
export interface Now { at: ([number, number] | null)[]; site: string | null }
/** rounds: which rounds have somebody there; players: how many in all of them; sites: what was hit in those rounds. */
export interface Area { z: number; rounds: number[]; players: number; sites: Record<string, number> }
/** Who is where, over all these rounds: the areas with somebody in most rounds first. */
export function areas(now: Now[], zone: (x: number, y: number) => number): Area[] {
  const by = new Map<number, Area>();
  now.forEach((r, k) => { const here = new Set<number>(); for (const p of r.at) if (p) { const z = zone(...p), a = by.get(z) ?? { z, rounds: [], players: 0, sites: {} }; by.set(z, a); a.players++; if (!here.has(z)) { here.add(z); a.rounds.push(k); if (r.site) a.sites[r.site] = (a.sites[r.site] ?? 0) + 1; } } });
  return [...by.values()].sort((a, b) => b.rounds.length - a.rounds.length || b.players - a.players);
}
/** The site that came most often, out of the rounds in which one was hit; nothing from too few. */
export function mostly(sites: Record<string, number>): { site: string; k: number; n: number } | null {
  const l = Object.entries(sites).sort((a, b) => b[1] - a[1]), n = l.reduce((a, x) => a + x[1], 0); return n >= FEW ? { site: l[0][0], k: l[0][1], n } : null;
}
