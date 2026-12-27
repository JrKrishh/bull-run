import { describe, expect, it } from 'vitest';
import { fewNooks } from '../prep/demo.ts';
import { atLeast, expected, firstSight, gatherSpots, smooth, stays, theirs, track, turned, typical, wayIn } from '../prep/nooks.ts';
import type { Nook, NookFile, Walk } from '../src/data.ts';
import { again, camps, HIDDEN, lateFloor, ranked, words } from '../src/nooks.ts';
import type { Sight } from '../src/sight.ts';
import { clearing, late, names, pose, side, when } from '../src/walk.ts';

type P = [number, number];
/** Sightings of the first player only: [ms, x, y]. */
const snaps = (l: [number, number, number][]) => l.map(s => [...s, ...Array(18).fill(null)]) as never;

describe('staying in one place', () => {
  const l = snaps([[0, 0, 0], [3000, 500, 0], [6000, 520, 10], [9500, 490, 0], [11000, 900, 0], [12000, 905, 0]]);
  it('is five seconds or more within a metre, seen at both ends', () => expect(stays({ snaps: l, kills: [] }, 0, 0, 1e6)).toEqual([{ at: [500, 0], from: 3000, to: 9500 }]));
  it('ends with the time asked for, and with their death', () => { expect(stays({ snaps: l, kills: [] }, 0, 0, 7000)).toEqual([]); expect(stays({ snaps: l, kills: [{ t: 7000, k: 5, v: 0 }] as never }, 0, 0, 1e6)).toEqual([]); });
});

describe('caught walking the other way', () => {
  const kill = (kx: number, ky: number) => ({ t: 5000, k: 5, v: 0, w: 'vandal', kx, ky, vx: 500, vy: 0 }) as never, walk = { snaps: snaps([[3000, 0, 0], [5000, 500, 0]]), hits: [] };
  it('is a kill from behind', () => expect(turned(walk, kill(-800, 0))).toBe(true));
  it('is not one from the front, nor from beside', () => { expect(turned(walk, kill(1500, 0))).toBe(false); expect(turned(walk, kill(500, 900))).toBe(false); });
  it('is not one if they had shot that player already, or stood still', () => { expect(turned({ ...walk, hits: [{ t: 4500, a: 0, v: 5 }] as never }, kill(-800, 0))).toBe(false); expect(turned({ snaps: snaps([[3000, 490, 0], [5000, 500, 0]]), hits: [] }, kill(-800, 0))).toBe(false); });
});

describe('places from many rounds', () => {
  const did = (x: number, y: number, n: number, to?: P) => ({ g: 0, n, t: 0, who: 'a', name: 'a', team: 't', at: [x, y] as P, to });
  it('come out busiest first, each once', () => { const q = gatherSpots([...Array.from({ length: 9 }, (_, n) => did(1000 + n * 4, 0, n)), ...Array.from({ length: 20 }, (_, n) => did(n * 3, 0, n)), did(5000, 5000, 1)], 110, 6, 10); expect(q.map(l => l.length)).toEqual([20, 9]); });
  it('are split by where they lead', () => { const q = gatherSpots([...Array.from({ length: 8 }, (_, n) => did(0, 0, n, [2000, n])), ...Array.from({ length: 7 }, (_, n) => did(0, 0, n, [0, 2000 + n]))], 200, 6, 10, 400); expect(q.map(l => l.length)).toEqual([8, 7]); expect(q[0].every(d => d.to![0] === 2000)).toBe(true); });
});

describe('when somebody comes into view', () => {
  const way: P[] = Array.from({ length: 30 }, (_, k) => [2000 - k * 60, 0]);
  it('is where they stay in view until the walker is close', () => expect(firstSight(way, [0, 0], p => p[0] <= 1000 || p[0] > 1700)).toEqual([980, 0]));
  it('is not known when they were in view from the start, or never', () => { expect(firstSight(way, [0, 0], () => true)).toBeNull(); expect(firstSight(way, [0, 0], () => false)).toBeNull(); expect(firstSight(way, [0, 5000], () => true)).toBeNull(); });
  it('follows real ways only: nothing is made up across a long gap', () => { const on = () => true; expect(track({ snaps: snaps([[0, 0, 0], [2000, 600, 0]]), kills: [] }, 0, 0, 1e6, on)).toHaveLength(11); expect(track({ snaps: snaps([[0, 0, 0], [9000, 600, 0]]), kills: [] }, 0, 0, 1e6, on)).toHaveLength(2); });
});

describe('the Spots screen', () => {
  const spot = (o: Partial<Nook>): Nook => ({ k: 'camp', v: 'def', x: 0, y: 0, out: 'A Site', n: 50, t: {}, ...o }), mine = (n: number) => ({ n, who: [['zed', n]] as [string, number][], seen: [] });
  const f: NookFile = { base: { def: 1000, atk: 1000, post: 500 }, teams: { T: { def: 100, atk: 90, post: 40 }, X: { def: 9, atk: 9, post: 9 } }, spots: [spot({ out: 'A', n: 80, see: 12, came: 40, t: { T: mine(3) } }), spot({ out: 'B', n: 20, see: 4, came: 40, fx: 1, fy: 1, t: { T: mine(9), X: mine(4) } }), spot({ out: 'C', n: 60, see: 3, came: 20, t: { T: mine(1) } }), spot({ k: 'peek', v: 'atk', out: 'D', to: 'E', tx: 1200, ty: 0, n: 30, bare: 20, won: [10, 28] })], late: { w: 2, h: 1, def: btoa(String.fromCharCode(20, 200)), post: btoa(String.fromCharCode(0, 0)) } };
  it('puts what a team does twice or more first, then what is common', () => { const r = ranked(f, 'camp', 'def', 'T'); expect(r.own.map(q => q.s.out)).toEqual(['B', 'A']); expect(r.others.map(q => [q.s.out, q.n])).toEqual([['C', 1]]); expect(r.own[1]).toMatchObject({ n: 3, of: 100, usual: 8 }); });
  it('calls only those hidden that are seen late', () => { expect(HIDDEN).toBeLessThan(12); expect(ranked(f, 'hide', 'def', 'T').own.map(q => q.s.out)).toEqual(['B']); expect(ranked(f, 'hide', 'def', null).own.map(q => q.s.out)).toEqual(['C', 'B']); });
  it('says counts, never a chance', () => {
    const [b] = ranked(f, 'camp', 'def', 'T').own, w = words('camp', b, 'T'); expect(w.often).toBe('9 of 100 rounds · a usual team 2'); expect(w.more).toContain('you see it from 4 m'); expect(words('camp', ranked(f, 'camp', 'def', 'T').others[0], 'T').often).toBe('Once by them lately · 60 rounds, all teams');
    const p = words('peek', ranked(f, 'peek', 'atk', null).own[0], null); expect(p.title).toBe('D → E, 12 m'); expect(p.more).toContain('lost 18 of 28 fights'); expect(p.more).toContain('20 of 30'); for (const x of [w, p]) expect(Object.values(x).join(' ')).not.toMatch(/%|best|weak/);
  });
  it('colours the floor that is seen late', () => { const l = lateFloor(f, 'def', 6, 3); expect(l[0]).toBe(255); expect(l[5]).toBe(0); expect(lateFloor(f, 'post', 6, 3).every(v => v === 0)).toBe(true); });
  it('takes only the packed teams into the demo', () => { const d = fewNooks(f, ['T']); expect(Object.keys(d.teams)).toEqual(['T']); expect(d.spots.flatMap(s => Object.keys(s.t))).toEqual(['T', 'T', 'T']); expect(d.spots.map(s => s.n)).toEqual(f.spots.map(s => s.n)); });
});

describe('a camp spot that comes back', () => {
  const day = (k: number, n = 12) => ({ n, k });
  it('is pulled toward the usual team, and new matches count more', () => { const p = expected([day(3), day(3), day(3)], 0.02); expect(p).toBeGreaterThan(0.05); expect(p).toBeLessThan(0.1); expect(expected([day(0), day(0), day(6)], 0.02)).toBeGreaterThan(expected([day(6), day(0), day(0)], 0.02)); expect(expected([], 0.02)).toBeCloseTo(0.02); });
  it('is theirs only at twice the usual, and not when it is rare for everybody', () => { expect(theirs(0.05, 0.02)).toBe(true); expect(theirs(0.05, 0.03)).toBe(false); expect(theirs(0.02, 0.005)).toBe(false); });
  it('is said for a match, not for a round', () => { expect(atLeast(0.05, 12)).toBeCloseTo(0.46, 2); expect(atLeast(0, 12)).toBe(0); });
  const spot = (out: string, t: Nook['t']): Nook => ({ k: 'camp', v: 'def', x: 0, y: 0, out, n: 50, t }), f = { base: { def: 1000, atk: 0, post: 0 }, teams: { T: { def: 100, atk: 0, post: 0 } }, spots: [spot('A', { T: { n: 9, who: [], seen: [], again: [0.42, 0.18] } }), spot('B', { T: { n: 12, who: [], seen: [] } }), spot('C', { T: { n: 7, who: [], seen: [], again: [0.61, 0.2] } }), spot('C', { T: { n: 3, who: [], seen: [], again: [0.3, 0.1] } })] } as unknown as NookFile;
  it('is listed surest first, each place once, and only where it held up', () => { const l = camps(f, 'T'); expect(l.map(r => r.s.out)).toEqual(['C', 'A']); expect(again(l[1])).toBe('Theirs: expect it in 4 of 10 matches, 2 of 10 for a usual team'); expect(again(ranked(f, 'camp', 'def', 'T').own.find(r => r.s.out === 'B')!)).toBe(''); expect(camps(f, 'X')).toEqual([]); });
});

describe('real ways into a site', () => {
  const sites = [{ name: 'A', ring: [[0, -300], [600, -300], [600, 300], [0, 300]] as P[] }], from = (y: number, n = 60): P[] => Array.from({ length: n }, (_, k) => [-n * 60 + 60 + k * 60, y] as P).concat([[60, y], [120, y], [180, y]]);
  it('end a few steps into the plant zone, and have to come from far enough away', () => { const q = wayIn(from(0), sites)!; expect(q.site).toBe('A'); expect(q.way.whole).toBe(true); expect(q.way.a[q.way.k][0]).toBeGreaterThanOrEqual(0); expect(wayIn(from(0, 20), sites)).toBeNull(); expect(wayIn(from(2000), sites)).toBeNull(); });
  it('are shown by a walk with no holes, the one most like its group', () => {
    const w = [...[-200, -20, 0, 30, 220].map(y => wayIn(from(y), sites)!.way), ...[0, 1].map(k => ({ ...wayIn(from(k), sites)!.way, whole: false })), wayIn(from(300).map(p => [p[1], p[0] - 300] as P), sites)!.way];
    const [a, b] = typical(w); expect([a.n, a.of, a.way.whole]).toEqual([7, 8, true]); expect(Math.abs(a.way.a[0][1])).toBeLessThanOrEqual(30); expect(b.n).toBe(1);
  });
  it('get a point every half metre and never leave the floor for a smoother corner', () => { const l = smooth([[0, 0], [600, 0], [600, 600]], () => true), d = l.slice(1).map((p, i) => Math.hypot(p[0] - l[i][0], p[1] - l[i][1])); expect(Math.max(...d)).toBeLessThanOrEqual(50.01); expect(smooth([[0, 0], [600, 0], [600, 600]], () => false)).toContainEqual([600, 0]); });
});

describe('walking in', () => {
  // Along x from 0 to 20 m. World x is up on the map and y is to the right, so plus y is on the right hand.
  const w: Walk = { v: 'def', site: 'A', name: 'A Main', n: 1, of: 2, in: 30, p: Array.from({ length: 41 }, (_, k) => [k * 50, 0]).flat() }, spot = (out: string, x: number, y: number, n: number, mine = 0): Nook => ({ k: 'camp', v: 'def', x, y, out, n, t: mine ? { T: { n: mine, who: [], seen: [] } } : {} });
  const f = { base: { def: 1000, atk: 0, post: 0 }, teams: { T: { def: 100, atk: 0, post: 0 } }, spots: [spot('far', 1900, 0, 90), spot('corner', 1000, 400, 20, 5), spot('same', 1050, 420, 80), spot('back', 400, -300, 30), spot('dark', 2100, 900, 10), spot('gone', 2100, 9000, 99)] } as unknown as NookFile;
  const sees = (ax: number, _ay: number, bx: number, by: number) => (by === 0 ? true : by > 800 ? false : by > 0 ? ax >= 900 : ax >= 1000), S = { sees } as unknown as Sight, { seen, hidden } = clearing(S, f, w, 'T');
  it('lists what comes into view in that order, and what stays dark near the end', () => { expect(seen.map(c => c.row.s.out)).toEqual(['far', 'corner', 'back']); expect(hidden.map(r => r.s.out)).toEqual(['dark']); });
  it('says when, on which side and how far', () => { expect(when(seen[0])).toBe('From the start: straight ahead, 19 m away'); expect(when(seen[1])).toBe('After 9 m: on your right, 4 m away'); expect(side(seen[2].turn)).toBe('behind you, left'); });
  it('marks those seen late: close by, or behind you, but never what was in view all along', () => expect(seen.map(late)).toEqual([false, true, true]));
  it('numbers a second way by the same place', () => expect(names([w, { ...w, name: 'A Link' }, w])).toEqual(['A Main', 'A Link', 'A Main (2)']));
  it('walks at the points of the real way, also between two of them', () => { expect(pose(w, 2.5)).toEqual({ x: 125, y: 0, aim: 0 }); expect(pose(w, 99).x).toBe(2000); });
});
