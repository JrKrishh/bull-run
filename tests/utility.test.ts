import { describe, expect, it } from 'vitest';
import type { Game, Round } from '../prep/extract.ts';
import { utility } from '../prep/utility.ts';
import { clearCheck, effect, trapWork } from '../prep/clear.ts';
import { abilitiesOf, ABILITIES, carriers, cast, clearing, expect as next, forGun, operator, PLACED, roundsOf, shortOf, spotsOf, stoodOf, unlike, type Ask, type USent, type Utility } from '../src/utility.ts';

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

describe('getting past a trap', () => {
  // A trapwire of D1 (slot 5) on the floor at 5000, 0. A0 walks along the line and passes it at 12.5 s; A1 stays 10 m behind, A2 to A4 far away.
  const five = [0, 1, 2, 3, 4], D = [5, 6, 7, 8, 9], c = (t: number, s: number, ab: string, x: number, dx = 1) => ({ t, s, ab, sl: 'ABILITY_1', x, y: 0, z: 0, dx, dy: 0, dz: 0, q: 'ok' });
  const round = (more: object = {}) => ({ n: 2, atk: 'A', win: 'A', len: 90000, load: Array(10).fill(4000), gun: [], hits: [], plant: null, kills: [], casts: [c(-5000, 5, 'trapwire', 5000, 0)], snaps: [0, 5000, 10000, 15000, 20000].map(t => [t, t / 2.5, 0, Math.max(0, t / 2.5 - 1000), 0, ...[2, 3, 4].flatMap(() => [-9000, 9000]), 6000, 0, ...[6, 7, 8, 9].flatMap(() => [9000, 9000])]), ...more }) as unknown as Round;
  const work = (r: Round, lands: [number, number][] = []) => trapWork(r, five, D, 'm', undefined, () => lands);
  it('knows who walks up to it first, who is near, and what became of them', () => {
    const { walks: [w], sent } = work(round({ kills: [{ t: 13500, k: 5, v: 0, w: 'vandal', kx: 6000, ky: 0, vx: 5400, vy: 0 }, { t: 15000, k: 1, v: 5, w: 'vandal', kx: 4500, ky: 0, vx: 6000, vy: 0 }] }));
    expect(w).toMatchObject({ s: 0, x: 5000, y: 0, ab: 'trapwire', owner: true, a: 5, d: 5, near: 2, guard: 1, full: true, hit: false, died: true, traded: true, won: true }); expect(w.t).toBeGreaterThan(10000); expect(w.t).toBeLessThan(13000); expect(sent).toEqual([]);
    expect(work(round({ kills: [{ t: 6000, k: 1, v: 5, w: 'vandal', kx: 0, ky: 0, vx: 6000, vy: 0 }] })).walks[0]).toMatchObject({ owner: false, d: 4 }); expect(work(round({ casts: [...round().casts, c(16000, 5, 'trapwire', 9000, 0)] })).walks).toHaveLength(1); expect(work(round({ plant: { t: 8000, s: 0, x: 0, y: 0 } })).walks).toEqual([]);
  });
  it('counts a throw only when it comes down on the trap, not because it was aimed at it', () => {
    const shot = round({ casts: [...round().casts, c(6000, 1, 'shock-bolt', 1000)] }); expect(work(shot, [[9000, 0]])).toMatchObject({ sent: [], walks: [{ hit: false }] });
    expect(work(shot, [[9000, 0], [5300, 0]])).toMatchObject({ sent: [{ x: 5000, y: 0, lands: true }], walks: [{ hit: true }] });
    expect(work(round({ casts: [...round().casts, c(9000, 1, 'haunt', 2600), c(9000, 2, 'haunt', 2600, -1), c(1000, 1, 'prowler', 2600), c(9000, 1, 'dark-cover', 2600)] })).sent.map(s => [s.c.ab, s.c.s, s.lands])).toEqual([['haunt', 1, false]]);   // the wrong way, too early, and a smoke are left out
  });
  it('compares like with like, and calls it proven only if both halves agree', () => {
    const rows = (n: number, yes: number, no: number, flip = false) => [0, 1].flatMap(half => ['x', 'y'].flatMap(g => [...Array(n).keys()].flatMap(i => [{ g, has: true, came: i / n < (flip && half ? no : yes) }, { g, has: false, came: i / n < (flip && half ? yes : no) }]))), of = (l: ReturnType<typeof rows>) => effect(l, r => r.has, r => r.came, r => r.g);
    expect(of(rows(100, 0.5, 0.2))).toMatchObject({ n: 400, yes: 0.5, no: 0.2, gap: 30, halves: [30, 30], held: true }); expect(of(rows(100, 0.5, 0.2, true)).held).toBe(false); expect(of(rows(10, 0.5, 0.4)).held).toBe(false);
    expect(effect([{ g: 'x', has: true, came: true }, { g: 'y', has: false, came: false }], r => r.has, r => r.came, r => r.g)).toMatchObject({ n: 0, held: false }); expect(clearCheck([]).walks).toBe(0);   // nothing alike to compare with
  });
  // Rounds 0-9: U attacks T, 10-59: U attacks V. A trap of the defenders at 0, 0 in all of them.
  const U = build([{ teams: ['T', 'U'], rounds: 10 }, { teams: ['V', 'U'], rounds: 50 }], [...Array(8).keys(), ...[...Array(40).keys()].map(r => r + 10)].map(r => [r, 0, 'trapwire', -5, 0, 0, 0])), sent = (r: number, ab: string, x: number, lands: boolean, at = 0): USent => ({ r, s: 6, ab, p: [x, 0, 0], d: [-1, 0, 0], t: 20 + r, x: at, y: 0, lands });
  U.walks = [...Array(60).keys()].map(r => [r, r < 50 ? 100 : 9000, 0]); U.sent = [...[1, 2, 3, 12].map(r => sent(r, 'shock-bolt', 2000, true)), ...[4, 5].map(r => sent(r, 'haunt', 1500, false)), ...[6, 7, 8].map(r => sent(r, 'shock-bolt', 2000, true, 9000))];
  it('lists what several teams throw at the traps of a spot, and who of a team would', () => {
    expect(clearing(U, 'T', { x: 0, y: 0 })).toEqual({ walks: 50, throws: [] });   // one team only: no common way
    U.rounds[12].atk = 0; const { throws } = clearing(U, 'T', { x: 0, y: 0 }); expect(throws).toHaveLength(1); expect(throws[0]).toMatchObject({ ab: 'shock-bolt', agent: 'sova', k: 4, teams: 2, x: 2000, lands: true, seen: [[12, 32], [3, 23], [2, 22], [1, 21]] }); expect(clearing(U, 'V', { x: 0, y: 0 }).walks).toBe(49);   // its own attack is left out
    const W = { ...U, sent: U.sent!.map(q => ({ ...q, off: q.r === 2 ? 40 : 300 })) }; expect(clearing(W, 'T', { x: 0, y: 0 }).throws[0].show).toEqual({ p: [2000, 0, 0], d: [-1, 0, 0] }); W.sent[1].d = [-1, 0, 0.5]; expect(clearing(W, 'T', { x: 0, y: 0 }).throws[0].show.d).toEqual([-1, 0, 0.5]);   // the one that came down closest is drawn
    expect(carriers(U, 'T').get('sova')).toBe('d'); expect(carriers(U, 'nobody').size).toBe(0);
    expect(shortOf(U, 'T', () => 'A Main', undefined).past).toMatchObject({ ab: 'trapwire', agent: 'cypher', name: 'A Main', throws: [{ ab: 'shock-bolt', at: 'A Main', k: 4 }], traded: null });
  });
  it('reads the same file for the Odin', () => {
    const G = build([{ teams: ['T', 'U'], rounds: 10, op: Array(10).fill(2) }, { teams: ['V', 'U'], rounds: 50 }], []); G.odin = { has: G.rounds.map((_, i) => (i < 4 ? [-1, 3] : [-1, -1])), fights: [{ r: 0, s: 3, t: 5, x: 0, y: 0, ex: 1, ey: 0, how: 'kill' }], stands: [] };
    expect(operator(G, ask, []).holders[0]).toMatchObject({ name: 'c', k: 10 }); expect(operator(forGun(G, 'odin'), ask, []).holders).toMatchObject([{ name: 'd', k: 4, n: 4 }]); expect(forGun(G, 'operator')).toBe(G); expect(shortOf(G, 'T', () => '').odin).toMatchObject({ usual: 0, who: 'd', seen: [['s0', 1, expect.any(Number)]] });
    expect(operator(forGun({ ...G, ready: { 'odin T def all 0': { with: 7 }, 'op T def all 0': { with: 1 } } }, 'odin'), ask, []).with).toBe(7);
  });
});
