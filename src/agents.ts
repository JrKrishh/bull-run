// "Characters": who each player picks, what they do with each ability and when, and what they buy. The counting shared by
// the builder (prep/agents.ts) and the screen (src/charview.ts). A result with one character is only a count: in later
// matches it did not come again. How often and when they use an ability did, so that comes with what to expect next.
import type { Side } from './spots.ts';
import { ABILITIES } from './utility.ts';

/** open: the first 20 s. in: attack: from 10 s before the site is hit until the plant; defence: the same stretch, as they come. after: once the spike is down. */
export type Phase = 'open' | 'in' | 'after';
export const PHASES: Record<Side, Record<Phase, string>> = { atk: { open: 'Opening', in: 'Going in', after: 'After the plant' }, def: { open: 'Opening', in: 'As they come', after: 'Retake' } };
/** The same stretches in the middle of a sentence. */
export const THEN: Record<Side, Record<Phase, string>> = { atk: { open: 'early on attack', in: 'going into a site', after: 'after their plant' }, def: { open: 'early on defence', in: 'as a hit comes in', after: 'in the retake' } };
export const WHEN: Record<Phase, (at: number) => string> = { open: at => (at < 0 ? 'before the barriers drop' : `${Math.round(at)} s in`), in: at => (Math.abs(at) < 0.75 ? 'as they arrive' : at < 0 ? `${Math.round(-at)} s before they arrive` : `${Math.round(at)} s after they arrive`), after: at => `${Math.round(at)} s after the plant` };
/** One ability in one stretch: used in k of n such rounds they were alive for; usual: by everybody else on this character; expect: what to plan on; stands: far enough from the usual to say so. at: seconds, the middle one: into the round, from the hit, or after the plant. */
export interface Use { ab: string; side: Side; phase: Phase; k: number; n: number; usual: number; expect: number; stands: boolean; at: number | null; usualAt: number | null }
export interface Character { agent: string; maps: number; won: number; rounds: number; roundsWon: number; kills: number; deaths: number; last: string; use: Use[] }
export interface Person { id: string; name: string; maps: number; characters: Character[]; /** What they picked on each map, oldest first. */ picks: Record<string, string[]>; /** Guns held at the start of full-buy rounds. */ buys: [gun: string, rounds: number][] }
export interface Characters { five: Person[] }
/** One use on one map: who (index in the five), the ability, where from and which way, where it came down if that is known, and when. */
export type Used = [who: number, agent: string, ab: string, side: Side, phase: Phase, site: string, g: number, n: number, t: number, rel: number, x: number, y: number, dx: number, dy: number, lx: number | null, ly: number | null];
export interface UsedFile { games: { id: string; n: number; date: string; team: { id: string; name: string }; opp: string }[]; used: Used[]; /** Rounds of each stretch they were alive for: who, character, side, phase, site: rounds. */ of: Record<string, number>; /** Counted beforehand, for the judges' demo, which holds few matches: the answer to every question, instead of `used`. */ ready?: Record<string, Way[]> }
export interface AgentsCheck {
  /** After the same pick so many times running on a map: how often it came again. */
  again: { run: number; early: number; late: number; n: number }[];
  /** Gaps of ten points or more from the others, on later matches: how far they were said to be and were, and how many were on the side said. */
  use: { claims: number; said: number; was: number; same: number };
  /** Results with one character against the same player's others, earlier against later matches: how much alike, -1 to 1. */
  results: { pairs: number; rounds: number; fights: number };
  /** Things done from the same place in at least three rounds and 30% of them, on the player's next match there with the same character: the share said, and how often it came again. */
  ways: Record<Phase, { claims: number; rounds: number; said: number; was: number }>;
  /** Openers (below), counted in half of the rounds or more: in how many rounds of the next match it came again, in earlier matches and in later ones. */
  first: { claims: number; rounds: number; said: number; early: number; late: number };
  /** Players whose most bought gun was the same in later matches. */
  guns: { players: number; same: number };
}
/** How many times running they have picked the last one here, and what that was worth later. */
export function next(p: Person, map: string, C: AgentsCheck): { agent: string; run: number; maps: number; p: number } | null {
  const l = p.picks[map]; if (!l?.length) return null; const agent = l.at(-1)!; let run = 1; while (run < l.length && l[l.length - 1 - run] === agent) run++;
  return { agent, run, maps: l.length, p: (C.again.filter(a => a.run <= run).at(-1) ?? C.again[0]).late };
}
export const ofKey = (who: number, agent: string, side: Side, phase: Phase, site: string) => [who, agent, side, phase, site].join(' ');

const SAME = 400, alike = (a: Used, x: number, y: number, dx: number, dy: number) => Math.hypot(a[10] - x, a[11] - y) <= SAME && a[12] * dx + a[13] * dy > 0.77 * Math.hypot(a[12], a[13]) * Math.hypot(dx, dy);
/** Is this use that way again? */
export const again = (u: Used, w: Way) => u[2] === w.ab && (!w.site || u[5] === w.site) && alike(u, w.x, w.y, w.dx, w.dy);
/** The same thing done from the same place: ability, where from, how often, and the rounds. */
export interface Way { ab: string; site: string; x: number; y: number; dx: number; dy: number; lx: number | null; ly: number | null; k: number; of: number; rel: number; seen: [g: number, n: number, t: number][] }
export function ways(F: UsedFile, q: { who: number; agent: string; side: Side; phase: Phase; site?: string }): Way[] {
  if (F.ready) return F.ready[ofKey(q.who, q.agent, q.side, q.phase, q.site ?? '')] ?? [];
  const l = F.used.filter(u => u[0] === q.who && u[1] === q.agent && u[3] === q.side && u[4] === q.phase && (!q.site || u[5] === q.site)), by = new Map<string, Used[]>(), out: Way[] = [], mid = (a: number[]) => a.slice().sort((x, y) => x - y)[a.length >> 1];
  for (const u of l) { const k = q.phase === 'open' ? u[2] : `${u[5]} ${u[2]}`, v = by.get(k); if (v) v.push(u); else by.set(k, [u]); }
  for (let [, left] of by) while (left.length) {
    let best: Used[] = [], c = left[0]; for (const u of left) { const v = left.filter(w => alike(w, u[10], u[11], u[12], u[13])); if (v.length > best.length) { best = v; c = u; } }
    if (!best.length) best = [c]; const rounds = new Set(best.map(u => `${u[6]}:${u[7]}`)).size, landed = best.filter(u => u[14] != null), site = q.phase === 'open' ? '' : c[5];
    out.push({ ab: c[2], site, x: c[10], y: c[11], dx: c[12], dy: c[13], lx: landed.length ? mid(landed.map(u => u[14]!)) : null, ly: landed.length ? mid(landed.map(u => u[15]!)) : null, k: rounds, of: F.of[ofKey(q.who, q.agent, q.side, q.phase, site || (q.site ?? ''))] ?? F.of[ofKey(q.who, q.agent, q.side, q.phase, '')] ?? rounds, rel: mid(best.map(u => u[9])), seen: best.filter((u, i) => best.findIndex(w => w[6] === u[6] && w[7] === u[7]) === i).map(u => [u[6], u[7], u[8]] as [number, number, number]).reverse() });
    const gone = new Set(best); left = left.filter(u => !gone.has(u));
  }
  return out.sort((a, b) => b.k - a.k);
}

/** Recon, a flash or something thrown to hold people up, from the same place early in the round, often enough to plan on. Smokes and set-ups have habits of their own (prep/positions.ts, prep/deck.ts). */
export const opener = (w: Way) => /^(?:recon|stall|flash)$/.test(ABILITIES[w.ab]?.sort ?? '') && w.k >= 5 && w.k / w.of >= 0.5;
