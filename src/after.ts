// "After the plant": where they plant, what is thrown at the spike from where, when it comes down and how long it stays,
// and the places a retake has to look at first. The counting, apart from the screen (src/afterview.ts) and the builder
// (prep/after.ts). Where a throw landed is worked out (src/flight.ts) or known from who it hurt, and every throw says which.
import type { Callout } from './data.ts';
import { bolts, fly, RADIUS, type Field, type Flight, type Flights } from './flight.ts';
import type { UGame } from './utility.ts';

/** seen: somebody was hurt there. flight: worked out from the throw. twin: the same throw from the same place hurt somebody there another time. likely: a bolt whose draw and bounces are not in the data, and one of them comes down on the spike. aimed: thrown high and straight at the spike from afar; how far it went is not sure. */
export type How = 'seen' | 'flight' | 'twin' | 'likely' | 'aimed';
/** taps: every start of a defuse, ms after the plant, how long it was held (ms), and what ended it. hold: where each attacker (slots 0-4 of their team) stood eight seconds after the plant. */
export interface Plant { g: number; n: number; atk: 0 | 1; won: 0 | 1; s: number; site: string; x: number; y: number; at: number; taps: [t: number, held: number, end: 'stop' | 'half' | 'done' | 'cut'][]; end: 'defused' | 'exploded' | 'killed'; left: [number, number]; hold: ([number, number] | null)[] }
/** One thing thrown by the attackers after the plant (nanoswarms: from 15 s before it). t: ms after the plant; from: feet, cm; air: seconds in the air; to: where it came down; on: on the spike; tap: ms since a defuse was started, null if none was on; hurt: damage to defenders; went: ms after the plant when it first hurt somebody. */
export interface Thrown { p: number; s: number; ab: string; t: number; from: [number, number, number]; d: [number, number, number]; air: number; to: [number, number] | null; how: How | null; on: boolean; tap: number | null; hurt: number; kills: number; went: number | null }
export interface AfterCheck {
  /** Far throws that come down on the spike, as thrown and with the aim turned away. */
  onSpike: { n: number; hit: number; turned: number };
  /** Throws from more than 15 m away, 20 degrees up or more: how many point within 4 degrees of the spike (by luck: one in 45). */
  high: { n: number; at: number };
  /** In the three seconds after a defuse is started, against the same moments without one: how much likelier a throw onto the spike is, and how often one start draws it from a player who still has it. */
  tap: { times: number; draws: number; n: number; /** The same for starts let go within 1.5 s. */ quick: { n: number; draws: number } };
  /** Throws onto the spike that came down on or after a start: was the defuser still on it, and how often was a defender hurt. */
  stay: { on: number; hurt: number; off: number; offHurt: number };
  /** Rounds the attackers won after a far throw onto the spike, next to rounds with the same time and players left. */
  worth: { n: number; won: number; usual: number };
  /** From the start of the defuse until it comes down on the spike, seconds. */
  land: { n: number; early: number; middle: number; late: number };
  /** On later matches: throws onto the spike from places used before, by anybody / by the same player, and by as many other players' places. */
  known: { n: number; any: number }; own: { n: number; own: number; others: number };
  burn: Record<string, number>;
}
export interface After { teams: Record<string, string>; games: UGame[]; plants: Plant[]; throws: Thrown[]; check: AfterCheck;
  /** Per team: what each player threw onto the spike from afar, on every map (the same in the file of each map). */
  own?: Record<string, [name: string, ab: string, map: string, n: number][]>;
  /** In the judges' demo: the places counted beforehand from everybody's matches, and how many plants each site had (prep/demo.ts). */
  ready?: { places: Place[]; plants: Record<string, number>; often: [number, number] } }

/** Seconds from the plant to the explosion, for a whole defuse and for half of one, which is kept. */
export const FUSE = 45, DEFUSE = 7, HALF = 3.5;
/** How long each one keeps hurting where it came down, s: measured from the last hurt after the landing (prep/after.ts). */
export const burns = (A: Pick<After, 'check'>, ab: string) => A.check.burn[ab] ?? 0;
/** Counted as thrown at the spike from afar, cm; and how close two places are to be the same one. */
export const FAR = 1000, SAME = 400;
export const reaches = (ab: string, cm: number) => cm / 100 <= (RADIUS[ab] ?? 0) + 1;

export interface Want { team: string | null; site: string | null; last?: number }
/** Plants by one team (null: by anybody) at one site, in their latest matches. */
export function plantsOf(A: Pick<After, 'games' | 'plants'>, q: Want): number[] {
  const ok = q.team && q.last ? new Set(A.games.flatMap((g, i) => (g.teams.includes(q.team!) ? [i] : [])).slice(-q.last)) : null;
  return A.plants.flatMap((p, i) => ((!q.site || p.site === q.site) && (!q.team || A.games[p.g].teams[p.atk] === q.team) && (!ok || ok.has(p.g)) ? [i] : []));
}

/** One place somebody throws at the spike from: n throws, the players and teams who did, their rounds (match, round, ms after the plant), and one throw to look at, with the spike it went to. */
export interface Place { ab: string; site: string; x: number; y: number; far: number; n: number; who: [string, number][]; teams: string[]; seen: [g: number, n: number, t: number][]; show: Thrown & { spike: [number, number] }; air: number; hurt: number; /** Seconds after the plant, the middle one. */ t: number; /** How many of them came within four seconds of a defuse start. */ tapped: number }
/** Thrown onto the spike from afar (nanoswarms lie there before). */
export const onto = (A: Pick<After, 'plants'>, t: Thrown) => t.on && t.ab !== 'nanoswarm' && Math.hypot(t.from[0] - A.plants[t.p].x, t.from[1] - A.plants[t.p].y) > FAR;
/** After how many plants on this map somebody did that: one team, or everybody. */
export function often(A: Pick<After, 'games' | 'plants' | 'throws' | 'ready'>, team: string | null): [k: number, n: number] {
  if (!team && A.ready) return A.ready.often; const of = new Set(plantsOf(A, { team, site: null })); return [new Set(A.throws.filter(t => of.has(t.p) && onto(A, t)).map(t => t.p)).size, of.size];
}
const middle = (l: number[]) => l.slice().sort((a, b) => a - b)[l.length >> 1];
/** Throws onto the spike from afar, put together by site, ability and where they were thrown from: the busiest place first. */
export function places(A: Pick<After, 'games' | 'plants' | 'throws'>, of: number[], near = SAME): Place[] {
  const ok = new Set(of), l = A.throws.filter(t => ok.has(t.p) && t.on && Math.hypot(t.from[0] - A.plants[t.p].x, t.from[1] - A.plants[t.p].y) > FAR), by = new Map<string, Thrown[]>(), out: Place[] = [];
  for (const t of l) { const k = `${A.plants[t.p].site} ${t.ab}`, q = by.get(k); if (q) q.push(t); else by.set(k, [t]); }
  for (let [, left] of by) while (left.length) {
    let best: Thrown[] = []; for (const t of left) { const q = left.filter(u => Math.hypot(u.from[0] - t.from[0], u.from[1] - t.from[1]) <= near); if (q.length > best.length) best = q; }
    const p = A.plants[best[0].p], x = middle(best.map(t => t.from[0])), y = middle(best.map(t => t.from[1])), rank: How[] = ['seen', 'flight', 'twin', 'likely', 'aimed'], show = best.slice().sort((a, b) => rank.indexOf(a.how!) - rank.indexOf(b.how!) || b.p - a.p)[0], who = new Map<string, number>(), teams = new Set<string>(); for (const t of best) { const q = A.plants[t.p], g = A.games[q.g], n = g.names[t.s]; who.set(n, (who.get(n) ?? 0) + 1); teams.add(g.teams[q.atk]); }
    out.push({ ab: best[0].ab, site: p.site, x, y, far: middle(best.map(t => Math.hypot(t.from[0] - A.plants[t.p].x, t.from[1] - A.plants[t.p].y))), n: best.length, who: [...who].sort((a, b) => b[1] - a[1]), teams: [...teams], seen: best.map(t => { const q = A.plants[t.p]; return [q.g, q.n, q.at + t.t] as [number, number, number]; }).reverse(), show: { ...show, spike: [A.plants[show.p].x, A.plants[show.p].y] }, air: middle(best.map(t => t.air)), hurt: best.filter(t => t.hurt > 0).length, t: middle(best.map(t => t.t)) / 1000, tapped: best.filter(t => t.tap != null && t.tap <= 4000).length });
    const gone = new Set(best); left = left.filter(t => !gone.has(t));
  }
  return out.sort((a, b) => b.n - a.n || b.hurt - a.hurt);
}

/** The way of one throw through the air, bent so that it ends where it came down and when. Null when that is not known. */
export function wayOf(F: Field, FL: Flights, t: Pick<Thrown, 'ab' | 'from' | 'd' | 'to' | 'air'>): Flight['path'] | null {
  if (!t.to) return null; const S = FL.specs[t.ab], off = (l: Flight) => Math.hypot(l.x - t.to![0], l.y - t.to![1]) + 400 * Math.abs(l.t - t.air), l = S ? fly(F, S, t.from, t.d, { trace: true }) : FL.bolt ? bolts(F, FL.bolt, t.from, t.d, true).sort((a, b) => off(a) - off(b))[0] : null; if (!l) return null;
  const T = l.t || 1, dx = t.to[0] - l.x, dy = t.to[1] - l.y; return l.path.map(([x, y, z, q]) => [x + (dx * q) / T, y + (dy * q) / T, z, (q / T) * Math.max(0.05, t.air)]);
}
/** The five who played this team's latest match on this map, and the agents they had in the last five. */
export function five(A: Pick<After, 'games'>, team: string): { names: string[]; agents: Set<string> } {
  const l = A.games.filter(g => g.teams.includes(team)), at = (g: UGame) => g.teams.indexOf(team) * 5, last = l.at(-1); return { names: last ? last.names.slice(at(last), at(last) + 5) : [], agents: new Set(l.slice(-5).flatMap(g => g.agents.slice(at(g), at(g) + 5))) };
}

/** Where the spike goes down: spots two metres wide, the busiest first, with who plants there. */
export function spots(A: Pick<After, 'games' | 'plants'>, of: number[], near = 200): { x: number; y: number; n: number; who: [string, number][]; list: number[] }[] {
  let left = of.slice(); const out: ReturnType<typeof spots> = [];
  while (left.length) { let best: number[] = []; const from = left.length > 400 ? left.filter((_, i) => i % Math.ceil(left.length / 400) === 0) : left; for (const i of from) { const p = A.plants[i], q = left.filter(k => Math.hypot(A.plants[k].x - p.x, A.plants[k].y - p.y) <= near); if (q.length > best.length) best = q; }
    const who = new Map<string, number>(); for (const i of best) { const p = A.plants[i], n = A.games[p.g].names[p.s]; if (n) who.set(n, (who.get(n) ?? 0) + 1); } out.push({ x: middle(best.map(i => A.plants[i].x)), y: middle(best.map(i => A.plants[i].y)), n: best.length, who: [...who].sort((a, b) => b[1] - a[1]), list: best }); const gone = new Set(best); left = left.filter(i => !gone.has(i)); if (out.length > 11) break; }
  return out;
}

/** What each player does once the spike is down: which abilities, how often per plant they were alive for, and where they stand. */
export function habits(A: Pick<After, 'games' | 'plants' | 'throws'>, of: number[], callouts: Callout[]): { name: string; agent: string; plants: number; planted: number; onto: number; hold: [string, number][]; near: number }[] {
  const by = new Map<string, { name: string; agent: Map<string, number>; plants: number; planted: number; onto: number; hold: Map<string, number>; d: number[] }>(), at = new Map<number, number[]>(); of.forEach(i => at.set(i, []));
  for (const t of A.throws) if (t.on) at.get(t.p)?.push(t.s);
  for (const i of of) { const p = A.plants[i], g = A.games[p.g]; for (let k = 0; k < 5; k++) { const s = p.atk * 5 + k, h = p.hold[k], n = g.names[s]; let q = by.get(n); if (!q) by.set(n, q = { name: n, agent: new Map(), plants: 0, planted: 0, onto: 0, hold: new Map(), d: [] }); q.agent.set(g.agents[s], (q.agent.get(g.agents[s]) ?? 0) + 1); if (p.s === s) q.planted++; if (at.get(i)!.includes(s)) q.onto++; if (!h) continue; q.plants++; q.d.push(Math.hypot(h[0] - p.x, h[1] - p.y) / 100); const c = near(callouts, h[0], h[1]); q.hold.set(c, (q.hold.get(c) ?? 0) + 1); } }
  return [...by.values()].map(q => ({ name: q.name, agent: [...q.agent].sort((a, b) => b[1] - a[1])[0][0], plants: q.plants, planted: q.planted, onto: q.onto, hold: [...q.hold].sort((a, b) => b[1] - a[1]), near: q.d.length ? middle(q.d) : 0 })).sort((a, b) => b.plants - a.plants);
}
export const near = (cs: Callout[], x: number, y: number): string => { let b = '', d = Infinity; for (const c of cs) { const q = Math.hypot(c.x - x, c.y - y); if (q < d) { d = q; b = c.name; } } return b; };
