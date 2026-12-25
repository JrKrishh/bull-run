import { describe, expect, it } from 'vitest';
import { checkPlaybook } from '../prep/playbook.ts';
import { hits, playbook, ran, RULES } from '../src/playbook.ts';
import { ABILITIES, type Utility } from '../src/utility.ts';

const names = Object.keys(ABILITIES), five = ['sova', 'omen', 'breach', 'viper', 'jett'];
type Throw = [round: number, slot: number, ability: string, s: number, x: number, y: number, a?: number];
/** T attacks every round of its matches against U; V plays U too. Six gun rounds a match unless `buy` says otherwise. */
function build(matches: { teams: [string, string]; agents?: string[] }[], rows: Throw[], more: (r: number) => Partial<Utility['rounds'][number]> = () => ({}), each = 6): Utility {
  const U: Utility = { teams: { T: 'T', U: 'U', V: 'V' }, abilities: names, games: [], rounds: [], fights: [], casts: Int16Array.from([...rows].sort((a, b) => a[0] - b[0]).flatMap(([r, s, ab, t, x, y, a]) => [r, s | (names.indexOf(ab) << 4), t * 10, x / 10, y / 10, Math.round((a ?? 0) * 1000)])) };
  matches.forEach((m, g) => { U.games.push({ id: `s${g}`, n: 1, date: '2026-01-10', patch: '12.0', teams: m.teams, names: ['a', 'b', 'c', 'd', 'e', 'v', 'w', 'x', 'y', 'z'], agents: [...(m.agents ?? five), ...five] }); for (let n = 1; n <= each; n++) U.rounds.push({ g, n, atk: 0, buy: ['full', 'full'], op: [-1, -1], ...more(U.rounds.length) }); });
  return U;
}
const T = { teams: ['T', 'U'] as [string, string] }, V = { teams: ['V', 'U'] as [string, string] }, ask = { team: 'T', side: 'atk' as const };
/** Recon, smoke and quake from one place, a second apart, thrown a little differently every time. */
const set = (r: number): Throw[] => [[r, 0, 'recon-bolt', 1, 100 * (r % 3), 0], [r, 1, 'dark-cover', 3, 0, 100 * (r % 2)], [r, 2, 'fault-line', 5, 200, 200]];

describe('set plays', () => {
  const U = build([T, T, ...Array(8).fill(V)], [...[0, 2, 4, 7, 9].flatMap(set), ...set(20), [1, 0, 'recon-bolt', 1, 9000, 9000], [3, 1, 'dark-cover', 30, 0, 0]], r => ({ site: r === 9 ? undefined : r % 2 ? 'B' : 'A', won: r < 3 ? 1 : 0 })), { plays: [p], ...B } = playbook(U, ask);
  it('finds the abilities that come together, in the order they are thrown', () => {
    expect(B.rounds).toBe(12); expect(p.pieces.map(q => [q.ability, q.who, q.t])).toEqual([['recon-bolt', 'a', 1], ['dark-cover', 'b', 3], ['fault-line', 'c', 5]]); expect([p.k, p.n, p.games]).toEqual([5, 12, 2]); expect(p.seen).toEqual([9, 7, 4, 2, 0]);
  });
  it('sets it beside other teams with the same agents, and expects less than was seen', () => { expect(p.usual).toBeCloseTo(1 / 48); expect(p.p).toBeLessThan(5 / 12); expect(p.p).toBeGreaterThan(p.usual!); });
  it('counts where those rounds went, who won them, and what followed the first two', () => { expect(p.sites).toEqual({ A: 3, B: 1, '-': 1 }); expect(p.won).toBe(2); expect(p.rest).toEqual({ k: 5, n: 5 }); });
  it('is not a play if the same three come a minute into the round, or apart', () => {
    const late = build([T, T], [0, 2, 4, 7, 9].flatMap(r => set(r).map(([a, b, c, t, x, y]) => [a, b, c, t + 60, x, y] as Throw))); expect(playbook(late, ask).plays).toEqual([]);
    const apart = build([T, T], [...[0, 1, 2].map(r => set(r)[0]), ...[4, 5, 6].map(r => set(r)[1]), ...[8, 9, 10].map(r => set(r)[2])]); expect(playbook(apart, ask).plays).toEqual([]);
  });
  it('leaves out pistol and eco rounds, and what is thrown in nearly every round', () => {
    expect(playbook(build([T, T], [0, 2, 4, 7, 9].flatMap(set), r => (r < 5 ? { buy: ['eco', 'full'] } : {})), ask).plays).toEqual([]);
    const every = playbook(build([T, T], [...Array(12).keys()].flatMap(set)), ask); expect(every.plays).toEqual([]); expect(every.always.map(q => q.ability)).toEqual(['recon-bolt', 'dark-cover', 'fault-line']);
  });
  it('asks for more rounds from two abilities than from three', () => { const two = (n: number) => playbook(build([T, T, T], [...Array(n).keys()].flatMap(r => set(3 * r).slice(0, 2))), ask).plays.length; expect(two(5)).toBe(0); expect(two(6)).toBe(1); });
  it('counts only rounds with the agents it needs', () => { const S = build([T, T, { ...T, agents: ['cypher', 'omen', 'breach', 'viper', 'jett'] }], [0, 2, 4, 7, 9].flatMap(set)); expect(playbook(S, ask).plays[0].n).toBe(12); });
  it('lets one ability of four be missing, none of three', () => { expect([ran(3, 4), ran(2, 3), ran(3, 3), ran(2, 2), ran(1, 2)]).toEqual([true, false, true, true, false]); });
  it('tells a throw in another direction or at another time apart', () => { const c = { r: 0, s: 0, ab: 1, t: 1, x: 0, y: 0, a: 0 }, q = { ab: 1, x: 0, y: 0, a: 0, t: 1, placed: false }; expect([hits([q], [c]), hits([q], [{ ...c, a: 3 }]), hits([{ ...q, placed: true }], [{ ...c, a: 3 }]), hits([q], [{ ...c, t: 1 + RULES.late + 1 }])]).toEqual([1, 0, 1, 0]); });
});

describe('the check on later matches', () => {
  it('never looks at the match it is asked about', () => {
    const past = [T, T, T, T], rows = [0, 2, 4, 7, 9, 13, 15, 19, 21].flatMap(set), quiet = build([...past, T], rows), loud = build([...past, T], [...rows, ...[24, 25, 26, 27].flatMap(set)]), a = checkPlaybook(new Map([['m', quiet]]), 0.8, 1), b = checkPlaybook(new Map([['m', loud]]), 0.8, 1);
    expect(a.teams).toBeGreaterThan(0); expect(b.said).toBe(a.said); expect(b.rounds).toBe(a.rounds);
    const at = (U: Utility) => playbook(U, { ...ask, upto: 4 }).plays[0]; expect(at(loud)).toEqual(at(quiet));
  });
});
