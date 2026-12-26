// "Set plays": abilities that a team throws together, from the same spots at the same time, in round after round. One ability
// is a habit; three at once were rehearsed. The counting, apart from the screen (src/utilityview.ts) and the check on later
// matches (prep/playbook.ts). Only the opening counts: what is thrown for the hit itself hardly ever comes back as a set.
import { ABILITIES, cast, expect, PLACED, readyKey, roundsOf, WIDE, type Cast, type Setting, type Side, type Utility } from './utility.ts';

/** near (cm), late (s): how far off a throw may be and still count; open: the opening, in seconds; least: rounds a play must be seen in; worth: rounds times abilities after the first, so that two abilities need more rounds than five (asking for a second match as well was tried: worse); rare: how often others do it, when too few had these agents. */
export interface PlayRules { near: number; late: number; open: number; least: number; worth: number; rare: number; set: Setting }
/** Picked on the 40-70% stretch of the matches, checked on the last 30% (prep/playbook.ts). */
export const RULES: PlayRules = { near: 700, late: 7, open: 20, least: 3, worth: 6, rare: 0.03, set: { strength: 10, fade: 0.8, same: 0.2 } };
/** An ability seen in this share of rounds is not part of a play: it is thrown whatever the play is. */
const ALWAYS = 0.6, MOST = 6, ENOUGH = 40;

/** One ability of a play: where it is thrown from (placed ones: where it ends up), which way, and the usual second. */
export interface Piece { ab: number; ability: string; agent: string; who: string; x: number; y: number; a: number; t: number; placed: boolean; k: number }
export interface SetPlay {
  pieces: Piece[];                 // in the order they are thrown
  k: number; n: number;            // rounds with it, of gun rounds with these agents
  games: number;                   // matches it was seen in
  usual: number | null;            // how often other teams with these agents do the same
  p: number;                       // what to expect next match, per gun round
  rest: { k: number; n: number };  // rounds with its first two abilities, and how many of them became the play
  sites: Record<string, number>;   // where those rounds went ("-": no site hit)
  won: number;                     // of those rounds, by this team
  seen: number[];                  // rounds, newest first
}
export interface Playbook { rounds: number; games: number[]; always: Piece[]; plays: SetPlay[] }
export interface PlayAsk { team: string; side: Side; last?: number; upto?: number; patch?: string; five?: string }

const turn = (a: number, b: number) => { const d = Math.abs(a - b) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; };
const clock = (t: number) => Math.max(-3, t);   // everything put down before the barriers drop is "before the round"
type Spot = Pick<Piece, 'ab' | 'x' | 'y' | 'a' | 't' | 'placed'>;
const fits = (p: Spot, c: Cast, R: PlayRules) => c.ab === p.ab && Math.hypot(c.x - p.x, c.y - p.y) <= R.near && (p.placed || turn(c.a, p.a) <= Math.PI / 4) && Math.abs(clock(c.t) - p.t) <= R.late;
/** Most of its abilities came, two at the least: one may be missing when somebody is dead or has none left. */
export const ran = (hit: number, size: number) => hit >= 2 && hit >= Math.ceil(size * 0.7);

/** The opening casts of every round, attackers' and defenders' apart. */
const openings = new WeakMap<Utility, Map<number, Cast[][]>>();
export function openingOf(U: Utility, side: Side, open: number): Cast[][] {
  const at = open * 2 + (side === 'atk' ? 0 : 1); let by = openings.get(U); if (!by) openings.set(U, (by = new Map())); let l = by.get(at);
  if (!l) { l = U.rounds.map(() => []); for (let i = 0; i < U.casts.length / WIDE; i++) { const c = cast(U, i); if (c.t <= open && ((c.s < 5) === (U.rounds[c.r].atk === 0)) === (side === 'atk')) l[c.r].push(c); } by.set(at, l); }
  return l;
}
const slots = (U: Utility, r: number, side: Side) => ((side === 'atk') === (U.rounds[r].atk === 0) ? 0 : 5);
const gun = (U: Utility, r: number, side: Side) => { const b = U.rounds[r].buy[side === 'atk' ? 0 : 1]; return b === 'full' || b === 'force'; };
const agentsIn = (U: Utility, r: number, side: Side) => { const i = slots(U, r, side); return U.games[U.rounds[r].g].agents.slice(i, i + 5); };

/** Groups throws of one ability that belong together: most rounds first. */
function piecesOf(U: Utility, rounds: number[], casts: Cast[][], R: PlayRules): (Piece & { in: Set<number> })[] {
  const by = new Map<number, Cast[]>(), out: (Piece & { in: Set<number> })[] = []; for (const r of rounds) for (const c of casts[r]) { const l = by.get(c.ab); if (l) l.push(c); else by.set(c.ab, [c]); }
  for (const [ab, all] of by) {
    const ability = U.abilities[ab], placed = PLACED.has(ability); let left = all;
    for (;;) {
      let best: Cast[] = [], most = 0; for (const c of left) { const l = left.filter(d => fits({ ...c, t: clock(c.t), placed }, d, R)), k = new Set(l.map(d => d.r)).size; if (k > most) { most = k; best = l; } }
      if (most < R.least) break; const n = best.length, ts = best.map(c => clock(c.t)).sort((a, b) => a - b), names = new Map<string, number>(); for (const c of best) { const w = U.games[U.rounds[c.r].g].names[c.s]; names.set(w, (names.get(w) ?? 0) + 1); }
      const p = { ab, ability, agent: ABILITIES[ability].agent, who: [...names].sort((a, b) => b[1] - a[1])[0][0], x: best.reduce((a, c) => a + c.x, 0) / n, y: best.reduce((a, c) => a + c.y, 0) / n, a: Math.atan2(best.reduce((a, c) => a + Math.sin(c.a), 0), best.reduce((a, c) => a + Math.cos(c.a), 0)), t: ts[n >> 1], placed, k: most };
      out.push({ ...p, in: new Set(rounds.filter(r => casts[r].some(c => fits(p, c, R)))) }); const gone = new Set(best); left = left.filter(c => !gone.has(c));
    }
  }
  return out.sort((a, b) => b.k - a.k);
}

/** How much more often than other teams: the plays that are theirs come first. */
const over = (p: SetPlay, R: PlayRules) => p.p - (p.usual ?? R.rare);
/** Rounds in which these pieces came, by how many of them. */
export const hits = (pieces: Spot[], opening: Cast[], R = RULES) => pieces.filter(p => opening.some(c => fits(p, c, R))).length;

export function playbook(U: Utility, q: PlayAsk, R = RULES): Playbook {
  if (U.ready) return U.ready[readyKey('set', { ...q, buy: 'all' })] as Playbook;
  const all = roundsOf(U, { ...q, buy: 'all', who: null, from: -99, to: 999 }), casts = openingOf(U, q.side, R.open), mine = all.mine.filter(r => gun(U, r, q.side)), found = piecesOf(U, mine, casts, R).slice(0, 60), often = found.filter(p => p.in.size / mine.length >= ALWAYS), use = found.filter(p => p.in.size / mine.length < ALWAYS), plays: SetPlay[] = [];
  let free = new Set(mine); const others = all.others.filter(r => gun(U, r, q.side));
  const bare = ({ in: _, ...p }: Piece & { in: Set<number> }): Piece => p;
  while (plays.length < MOST) {
    // Grow every pair by the ability that keeps the most rounds; keep the set that explains most throws.
    let best: typeof use = [], score = 0;
    for (let i = 0; i < use.length; i++) for (let j = i + 1; j < use.length; j++) {
      let l = [use[i], use[j]], rs = [...free].filter(r => l.every(p => p.in.has(r))); if (rs.length < R.least) continue;
      for (;;) { let next: (typeof use)[number] | null = null, keep: number[] = []; for (const p of use) if (!l.includes(p)) { const k = rs.filter(r => p.in.has(r)); if (k.length > keep.length) { keep = k; next = p; } } if (!next || keep.length < R.least || (rs.length * (l.length - 1) >= R.worth && keep.length * l.length < rs.length * (l.length - 1))) break; l = [...l, next]; rs = keep; }
      const s = rs.length * (l.length - 1); if (s >= R.worth && s > score && new Set(l.map(p => p.ab)).size > 1) { score = s; best = l; }
    }
    if (!best.length) break;
    const pieces = [...best].sort((a, b) => a.t - b.t || b.k - a.k), took = (r: number) => ran(pieces.filter(p => p.in.has(r)).length, pieces.length), need = new Set(pieces.map(p => p.agent)), can = (r: number) => { const a = agentsIn(U, r, q.side); return [...need].every(x => a.includes(x)); };
    const of = mine.filter(can), seen = of.filter(took), o = others.filter(can), usual = o.length >= ENOUGH ? o.filter(r => ran(hits(pieces, casts[r], R), pieces.length)).length / o.length : null, first = of.filter(r => pieces.slice(0, 2).every(p => p.in.has(r)));
    for (const r of seen) free.delete(r); free = new Set([...free].filter(r => !best.every(p => p.in.has(r)))); if (seen.length < R.least) continue;
    const sites: Record<string, number> = {}; for (const r of seen) { const s = U.rounds[r].site ?? '-'; sites[s] = (sites[s] ?? 0) + 1; }
    const per = all.games.map(g => ({ k: seen.filter(r => U.rounds[r].g === g).length, n: of.filter(r => U.rounds[r].g === g).length }));
    plays.push({ pieces: pieces.map(bare), k: seen.length, n: of.length, games: per.filter(g => g.k).length, usual, p: expect(per, usual ?? R.rare, R.set), rest: { k: first.filter(r => pieces.slice(2).some(p => p.in.has(r))).length, n: first.length }, sites, won: seen.filter(r => (U.rounds[r].won === 1) === (q.side === 'atk')).length, seen: seen.sort((a, b) => b - a) });
  }
  return { rounds: mine.length, games: all.games, always: often.map(bare).sort((a, b) => a.t - b.t), plays: plays.sort((a, b) => over(b, R) - over(a, R) || b.k - a.k) };
}

/** What came of the plays in the next match (prep/playbook.ts). again: plays seen at least once more, others: what other teams would give;
 *  rest: once the first two abilities came, how often another one followed (usual: without them); shown: how often a play came in a round
 *  after it had been shown in that match, and before (said: what was expected of the same plays); site: on attack, the site it went to most, and the team's usual one; won: rounds with it, and without. */
export interface PlaybookCheck {
  teams: number; plays: number; rounds: number; said: number; was: number; usual: number; again: number; others: number;
  rest: { n: number; was: number; usual: number }; shown: { n: number; said: number; was: number; before: number; beforeSaid: number }; site: { n: number; play: number; team: number }; won: { n: number; was: number; other: number };
}
