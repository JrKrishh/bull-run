import { describe, expect, it } from 'vitest';
import type { Game, Round } from '../prep/extract.ts';
import { utility } from '../prep/utility.ts';
import { abilitiesOf, ABILITIES, cast, expect as next, operator, PLACED, roundsOf, spotsOf, stoodOf, unlike, type Ask, type Utility } from '../src/utility.ts';

const names = Object.keys(ABILITIES), ask: Ask = { team: 'T', side: 'def', buy: 'all', who: null, from: -99, to: 999 };
/** Matches of T against U, then of V against U. T defends every round; row: [round, slot, ability, s, x cm, y cm, radians]. */
function build(matches: { teams: [string, string]; rounds: number; op?: number[]; full?: boolean; five?: string[]; players?: string[] }[], rows: [number, number, string, number, number, number, number][]): Utility {
  const U: Utility = { teams: { T: 'T', U: 'U', V: 'V' }, abilities: names, games: [], rounds: [], fights: [], casts: Int16Array.from(rows.flatMap(([r, s, ab, t, x, y, a]) => [r, s | (names.indexOf(ab) << 4), t * 10, x / 10, y / 10, Math.round(a * 1000)])) };
  matches.forEach((m, g) => { U.games.push({ id: `s${g}`, n: 1, date: `2026-01-${g + 10}`, patch: g ? '12.1' : '12.0', teams: m.teams, names: [...(m.players ?? ['a', 'b', 'c', 'd', 'e']), 'v', 'w', 'x', 'y', 'z'], agents: [...(m.five ?? ['cypher', 'omen', 'jett', 'sova', 'vyse']), 'cypher', 'omen', 'jett', 'sova', 'vyse'] }); for (let n = 1; n <= m.rounds; n++) U.rounds.push({ g, n, atk: 1, buy: ['full', m.full === false ? 'eco' : 'full'], op: [-1, m.op?.[n - 1] ?? -1] }); });
  return U;
}

describe('utility by place', () => {
  // Round 0-9: T. In eight of them a trapwire at the origin, in three a second one 20 m away. Round 10-59: V, in five of them the same spot.
  const rows: Parameters<typeof build>[1] = [...Array(60).keys()].flatMap(r => (r < 10 ? [...(r < 8 ? [[r, 0, 'trapwire', -20, 100 * (r % 3), 0, r] as [number, number, string, number, number, number, number]] : []), ...(r > 6 ? [[r, 0, 'trapwire', -5, 2000, 0, 0] as [number, number, string, number, number, number, number]] : [])] : r < 15 ? [[r, 0, 'trapwire', -20, 0, 0, 0] as [number, number, string, number, number, number, number]] : []));
  const U = build([{ teams: ['T', 'U'], rounds: 5 }, { teams: ['T', 'U'], rounds: 5 }, { teams: ['V', 'U'], rounds: 50 }], rows), [first, second] = spotsOf(U, ask, 'trapwire');
  it('counts rounds, not casts, and sets them beside other teams with the same agent', () => {
    expect([first.k, first.n, first.usual, first.t]).toEqual([8, 10, 0.1, -20]); expect([second.k, second.n, second.usual]).toEqual([3, 10, 0]); expect(unlike(first)).toBe('more'); expect(first.seen[0]).toBe(7);
  });
  it('expects less than was seen, and more than others do', () => { expect(first.p).toBeLessThan(0.8); expect(first.p).toBeGreaterThan(0.1); expect(next([], 0.3)).toBeCloseTo(0.3); });
  it('keeps to the matches, patch, agents, time and player that were asked for', () => {
    expect(roundsOf(U, { ...ask, last: 1 }).mine).toEqual([5, 6, 7, 8, 9]); expect(roundsOf(U, { ...ask, patch: '12.0' }).mine).toEqual([0, 1, 2, 3, 4]); expect(roundsOf(U, { ...ask, five: 'jett omen' }).mine).toEqual([]); expect(roundsOf(U, { ...ask, side: 'atk' }).mine).toEqual([]); expect(roundsOf(U, { ...ask, upto: 1 }).others).toEqual([]);
    expect(spotsOf(U, { ...ask, from: -10 }, 'trapwire').map(s => s.k)).toEqual([3]); expect(abilitiesOf(U, { ...ask, who: 'b' }, 'trap')).toEqual([]); expect(abilitiesOf(U, { ...ask, who: 'a' }, 'trap')).toHaveLength(1);
  });
  it('tells throws from one place in two directions apart; a placed one has no direction', () => {
    const l = [0, 1, 2, 3, 4, 5].flatMap(r => [[r, 1, 'dark-cover', 1, 0, 0, r % 2 ? 0 : 3] as [number, number, string, number, number, number, number]]), S = build([{ teams: ['T', 'U'], rounds: 6 }], l); expect(spotsOf(S, ask, 'dark-cover').map(s => s.k)).toEqual([3, 3]); expect(PLACED.has('dark-cover')).toBe(false);
  });
});

describe('the Operator', () => {
  const U = build([{ teams: ['T', 'U'], rounds: 10, op: [2, 2, 2, 2, 2, 2, 2, 2, -1, -1], players: ['a', 'b', 'gone', 'd', 'e'] }, { teams: ['T', 'U'], rounds: 10, op: [2, 2, 2, 2, 3, -1, -1, -1, -1, -1] }, { teams: ['V', 'U'], rounds: 50, op: Array(10).fill(2) }], []);
  U.fights.push({ r: 0, s: 2, t: 12, x: 0, y: 0, ex: 900, ey: 0, how: 'kill' }, { r: 1, s: 2, t: 30, x: 100, y: 0, ex: 900, ey: 0, how: 'death' }, { r: 10, s: 2, t: 20, x: 9000, y: 0, ex: 9000, ey: 0, how: 'h' });
  const o = operator(U, ask, [{ x: 0, y: 0 }]);
  it('says who has it and how often it is bought, and expects nothing from a player who left', () => {
    expect(o.holders.map(h => [h.name, h.k, h.p == null])).toEqual([['gone', 8, true], ['c', 4, false], ['d', 1, false]]); expect(o.shared).toEqual({ k: 1, n: 2 }); const full = o.buys[3]; expect([full.k, full.n, full.usual]).toEqual([13, 20, 0.2]); expect(full.p).toBeGreaterThan(0.2); expect(full.p).toBeLessThan(0.65);
  });
  it('says where it sets up: mostly what everybody does there, a little of their own', () => {
    const V: Utility = { ...U, rounds: U.rounds.map(r => (r.g === 2 ? { ...r, op: [-1, 2] } : r)), stands: [...[0, 1, 2, 3, 10, 11].map(r => ({ r, s: 2, x: 100 * r, y: 0, at: 'A Main' })), { r: 12, s: 2, x: 5000, y: 0, at: 'Mid' }, { r: 14, s: 1, x: 0, y: 0, at: 'Spawn' }, ...[...Array(50).keys()].map(i => ({ r: 20 + i, s: 2, x: i < 10 ? 0 : 9000, y: 0, at: i < 10 ? 'A Main' : 'B Main' }))] }, { setups: l, stands } = operator(V, ask, []), a = l.find(s => s.name === 'A Main')!, b = l.find(s => s.name === 'B Main')!;
    expect(stands).toHaveLength(7); expect([a.k, a.n, a.usual, a.seen[0]]).toEqual([6, 7, 0.2, 11]); expect(a.p).toBeGreaterThan(0.2); expect(a.p).toBeLessThan(0.55); expect([b.k, b.usual]).toEqual([0, 0.8]); expect(b.p).toBeGreaterThan(a.p); expect(l.every((s, i) => !i || s.p <= l[i - 1].p)).toBe(true);
    const short = stoodOf(V, 'T')!; expect(short.places[0]).toMatchObject({ name: 'B Main', p: b.p }); expect(short.n).toBe(7); expect(stoodOf(U, 'T')).toBeNull();
  });
  it('sorts the first fights by time, by distance to a site and by place', () => { expect(o.times.map(t => t.k)).toEqual([1, 1, 0]); expect(o.none.k).toBe(1); expect(o.forward.k).toBe(1); expect(o.spots).toHaveLength(1); expect(o.spots[0]).toMatchObject({ k: 2, kills: 1, deaths: 1 }); });
});

describe('the files behind it', () => {
  const players = [...Array(10).keys()].map(i => ({ id: `p${i}`, name: `n${i}`, team: i % 2 ? 'B' : 'A', agent: i === 1 ? 'jett' : 'omen' }));
  const c = (t: number, s: number, ab: string, q = 'ok') => ({ t, s, ab, sl: 'ABILITY_1', x: 500, y: 700, z: 0, dx: 0, dy: 1, dz: 0, q });
  const round = { n: 2, atk: 'B', win: 'A', len: 90000, snaps: [[20000, ...players.flatMap(() => [1, 2])]], casts: [...Array(5).fill(c(1000, 1, 'trapwire')), c(2000, 0, 'dark-cover'), c(3000, 0, 'trapwire'), c(4000, 0, 'dark-cover', 'grid-only'), c(61000, 0, 'dark-cover')], kills: [{ t: 9000, k: 1, v: 4, w: 'operator', kx: 1, ky: 2, vx: 3, vy: 4 }], plant: { t: 60000, x: 0, y: 0 }, load: Array(10).fill(4000), gun: players.map((_, i) => (i === 1 ? 'operator' : 'vandal')) } as unknown as Round;
  const game = { seriesId: 's', gameNumber: 1, map: 'm', startedAt: '2026-01-01', event: '', patch: '1', teams: [{ id: 'A', name: 'A' }, { id: 'B', name: 'B' }], players, rounds: [round] } as unknown as Game;
  const U = utility([{ startedAt: '', gameNumber: 1, load: () => game }], () => ({ b: { min: { x: 0, y: 0 } }, w: 100, h: 100, c: new Uint32Array(10000).fill(2) }), new Map([['m', [{ name: 'Mid', sup: '', x: 0, y: 0 }, { name: 'A Site', sup: 'A', x: 9000, y: 9000 }]]])).get('m')!;
  it('puts players in slots by team, and trusts the abilities over a wrong agent name', () => { expect(U.games[0].names.slice(5)).toEqual(['n1', 'n3', 'n5', 'n7', 'n9']); expect(U.games[0].agents[5]).toBe('cypher'); expect(U.rounds[0]).toMatchObject({ atk: 1, op: [5, -1] }); expect(U.fights[0]).toMatchObject({ s: 5, t: 9, how: 'kill', ex: 3 }); });
  it('keeps the casts it can place, before the plant, of the agent who owns the ability', () => { const l = [...Array(U.casts.length / 6).keys()].map(i => cast(U, i)); expect(l.map(x => [x.s, U.abilities[x.ab]])).toEqual([...Array(5).fill([5, 'trapwire']), [0, 'dark-cover']]); expect(l[0].y).toBeGreaterThan(700); expect(l[5]).toMatchObject({ x: 500, y: 700, t: 2 }); });
});
