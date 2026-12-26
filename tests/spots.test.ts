// When a player's own place counts as over for today, on invented data only.
import { describe, expect, it } from 'vitest';
import type { Game, Round } from '../prep/extract.ts';
import { over, places, rare, type Chance } from '../prep/spots.ts';

describe('how many misses it takes', () => {
  let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  /** 1000 matches of 10 chances; `back`: how likely they are there after so many misses running. */
  const played = (back: (miss: number, smoke: boolean) => number): Chance[] => Array.from({ length: 1000 }, (_, gi) => [false, true].flatMap(smoke => { let miss = 0; return Array.from({ length: 10 }, () => { const v = rnd() < back(miss, smoke) ? 1 : 0, o = { gi, smoke, plan: 0.6, miss, v, who: `${gi}${smoke}` }; miss = v ? 0 : miss + 1; return o; }); })).flat();
  it('takes the first run after which they are clearly back less than half the time', () => {
    const f = over(played(m => (m < 2 ? 0.6 : 0.2)), 1000)!; expect(f.after).toBe(2); expect(f.kinds.start.holds).toBe(true); expect(f.kinds.smoke.came).toBeLessThan(0.3); expect(f.kinds.start.plan).toBe(0.6);
  });
  it('checks set-ups and smokes apart: one may not hold', () => { const f = over(played((m, smoke) => (m < 2 ? 0.6 : smoke ? 0.1 : 0.5)), 1000)!; expect(f.kinds.smoke.holds).toBe(true); expect(f.kinds.start.holds).toBe(false); });
  it('says nothing when a miss means nothing', () => expect(over(played(() => 0.6), 1000)).toBeNull());
  it('does not trust few chances, or many from a single match', () => {
    const one = (n: number, who: (i: number) => string) => Array.from({ length: n }, (_, i): Chance => ({ gi: 0, smoke: false, plan: 0.6, miss: 3, v: i % 5 ? 0 : 1, who: who(i) }));
    expect(rare(one(30, i => `${i}`))).toBe(false); expect(rare(one(200, i => `${i}`))).toBe(true);
    expect(rare([...one(100, () => 'a').map(o => ({ ...o, v: 0 })), ...one(60, () => 'b').map(o => ({ ...o, v: 1 }))])).toBe(false);   // 37%, but it is two matches
  });
});

describe('the places on the card', () => {
  const cs = [{ name: 'A Site', sup: 'A', x: 0, y: 0 }, { name: 'B Site', sup: 'B', x: 9000, y: 0 }], P = Array.from({ length: 10 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, agent: i ? 'jett' : 'sage', team: i < 5 ? 'T' : 'U' }));
  // T defends; P0 stands at x in each round, the others of both teams far off. Round 4 is not a full buy.
  const game = (i: number, xs: number[]): Game => ({ seriesId: `${i}`, gameNumber: 1, map: 'm', startedAt: `2026-01-0${i}`, event: '', patch: '', bounds: null as never, teams: [{ id: 'T', name: 'T' }, { id: 'U', name: 'U' }], players: P,
    rounds: xs.map((x, j) => ({ n: j + 2, fe: 0, len: 9e4, atk: 'U', win: 'T', winType: null, snaps: [[3000, x, 0, ...Array(9).fill([9000, 0]).flat()]], casts: [], kills: [], plant: null, defuse: null, load: Array(10).fill(j === 2 ? 800 : 4500), gun: Array(10).fill('vandal'), hits: [], spike: [] }) as unknown as Round) }) as unknown as Game;
  const xs = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 9000, 0, 9000]], L = places(xs.map((x, i) => ({ id: `${i + 1}-1`, startedAt: `${i}`, gameNumber: 1, load: () => game(i + 1, x) })), new Map([['m', cs]]));
  const me = { id: 'p0', name: 'P0', agent: 'sage' }, of = L.of('T', 'm', [me], ['4-1', '1-1']);
  it('expects from earlier matches only', () => { expect(of.games[1].spots).toEqual([]); expect(of.games[0].spots.find(s => s.who === 'P0')).toMatchObject({ key: 'start:P0', kind: 'start', what: 'sage', out: 'A Site' }); });
  it('tells "there" from "somewhere else", in full-buy rounds only', () => { const saw = (n: number) => of.games[0].saw.get(n)?.filter(k => k.endsWith(':P0')); expect([2, 3, 4, 5].map(saw)).toEqual([['start:P0'], ['!start:P0'], undefined, ['!start:P0']]); });
  it('names only who plays next, with the agent they play', () => { expect(of.spots.map(s => s.key)).toEqual(['start:P0']); expect(L.of('T', 'm', [{ ...me, agent: 'omen' }], []).spots).toEqual([]); });
});
