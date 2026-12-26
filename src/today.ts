// The timeout card: what today's rounds may change in the plan. How fast each thing overrules the plan was measured on
// earlier matches (prep/today.ts): their traps after a round or two, the Operator after one, the site they hit never.
import type { Deck, ForecastFile, TodaySpot } from './data.ts';

const whole = (v: number) => `${Math.round(100 * v)}%`;
export type Kind = keyof ForecastFile['today']['kinds'];
export type Side = 'atk' | 'def';   // what they are doing
/** One thing to tick: `op`, `opAtk`, `trap:A` or `site:A`. */
export const kindOf = (key: string) => key.split(':')[0] as Kind;
export const siteOf = (key: string) => key.split(':')[1] ?? '';
export const keysOf = (deck: Deck, side: Side) => Object.keys(deck.today.plan).filter(k => (/^(?:site|opAtk)/.test(k) ? 'atk' : 'def') === side);

/** How today overrules the plan. The plan counts as `k` rounds; today counts every round so far, or only the last one
 *  (then `k` differs for a last round without it and with it). null: today says nothing. */
export type Rule = { last: boolean; k: [number, number] } | null;
export const now = (plan: number, q: Rule, yes: number, n: number, last: boolean) => { if (!q || !n) return plan; const k = q.k[last ? 1 : 0]; return q.last ? (plan * k + (last ? 1 : 0)) / (k + 1) : (plan * k + yes) / (k + n); };

/** The same rule in words, for a card on paper. Counting: "2 of 3" is the least that is enough, "0 of 1" the most that still says drop it. */
export function turns(plan: number, q: Rule): string {
  if (!q) return ''; const up = plan < 0.5, over = (y: number, n: number) => (now(plan, q, y, n, up) >= 0.5) === up, rounds = [1, 2, 3, 4, 5, 6, 7, 8];
  if (q.last) return over(up ? 1 : 0, 1) ? (up ? 'Seen last round: expect it' : 'Not seen last round: drop it') : '';
  const l = rounds.flatMap(i => { const y = up ? i : i - 1, m = rounds.filter(n => n >= y && over(y, n)), n = up ? m.at(-1) : m[0]; return n ? [`${y} of ${n}`] : []; }).slice(0, 2);
  return l.length ? `${up ? 'Expect it' : 'Drop it'} at ${l.join(' or ')}` : '';
}

export interface Line { key: string; plan: number; now: number; yes: number; n: number; last: boolean | null; turn: 'up' | 'down' | null }
/** Every thing on the card with what today did to it. `seen`: for each full-buy round so far, the keys that were seen. What the plan has no number for is left out: today's plan must never fill in for one made before a past match. */
export function read(deck: Deck, F: ForecastFile, side: Side, seen: string[][], plan = deck.today.plan): Line[] {
  return keysOf(deck, side).filter(k => k in plan).map(key => {
    const q = F.today.kinds[kindOf(key)], p = plan[key], yes = seen.filter(r => r.includes(key)).length, last = !!seen.at(-1)?.includes(key), v = now(p, q.rule, yes, seen.length, last);
    return { key, plan: p, now: v, yes, n: seen.length, last: q.rule?.last ? last : null, turn: p < 0.5 && v >= 0.5 && q.up.holds ? 'up' : p >= 0.5 && v < 0.5 && q.down.holds ? 'down' : null };
  });
}

/** The site they hit in each of the last two full-buy rounds, if it was the same one. */
export function twice(seen: string[][]): string | null {
  const l = seen.map(r => r.find(k => k.startsWith('site:'))).filter(k => k != null), [a, b] = l.slice(-2);
  return a && a === b ? siteOf(a) : null;
}

/** Count only the rounds in which the player's place was seen. */
export function stopped(spots: TodaySpot[], F: ForecastFile, side: Side, seen: string[][]) {
  return spots.filter(s => (s.kind === 'smokeAtk' ? 'atk' : 'def') === side).map(spot => {
    let yes = 0, n = 0, misses = 0;
    for (const r of seen) { if (r.includes(spot.key)) { yes++; n++; misses = 0; } else if (r.includes(`!${spot.key}`)) { n++; misses++; } }
    return { spot, yes, n, misses, stopped: F.today.spots != null && misses >= F.today.spots.after };
  });
}

/** What to say in the timeout, most important first. */
export function lines(deck: Deck, F: ForecastFile, side: Side, seen: string[][], plan = deck.today.plan, spots: TodaySpot[] = []): { kind: 'change' | 'leave'; text: string; why: string }[] {
  const L = read(deck, F, side, seen, plan), again = F.today.kinds.site.again.late, s = side === 'atk' ? twice(seen) : null, of = (l: Line) => `${l.last == null ? `Seen in ${l.yes} of ${l.n} rounds` : l.last ? `They had it last round, and then it comes back ${whole(F.today.kinds[kindOf(l.key)].up.came)} of the time` : `They did not have it last round, and then it comes ${whole(F.today.kinds[kindOf(l.key)].down.came)} of the time`}. The plan said ${whole(l.plan)}, now ${whole(l.now)}.`;
  const sure = (l: Line) => F.today.kinds[kindOf(l.key)].up.came >= 0.55, thing = (l: Line) => (kindOf(l.key) === 'trap' ? `a trap on ${siteOf(l.key)}` : kindOf(l.key) === 'op' ? 'their Operator on defence' : 'an Operator when they attack');
  return [
    ...L.filter(l => l.turn).sort((a, b) => Math.abs(b.now - b.plan) - Math.abs(a.now - a.plan)).map(l => ({ kind: 'change' as const, text: l.turn === 'up' ? `${sure(l) ? 'Expect' : 'Be ready for'} ${thing(l)}.` : `Stop expecting ${thing(l)}.`, why: of(l) })),
    ...stopped(spots, F, side, seen).filter(s => s.stopped).map(({ spot, misses }) => { const q = F.today.spots!.kinds[spot.kind === 'start' ? 'start' : 'smoke']; return { kind: 'change' as const, text: q.holds ? (spot.kind === 'start' ? `Stop expecting ${spot.who} to set up at ${spot.out}.` : `Stop expecting the first smoke of ${spot.who} from ${spot.out}.`) : `Do not count on ${spot.who} at ${spot.out} any more.`, why: `Not there the last ${misses} times. After that they were back ${whole(q.came)} of the time; the plan said ${whole(spot.p)}.` }; }),
    ...(s ? [{ kind: 'leave' as const, text: `Two hits on ${s} running: do not move people to ${s} for it.`, why: `After two hits on one site teams go there again ${whole(again.came)} of the time. The plan alone says ${whole(again.plan)}.` }] : []),
  ];
}
