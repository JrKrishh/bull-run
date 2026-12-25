// Unit tests on invented data only (the GRID data is licensed and never part of the repo).
import { describe, expect, it } from 'vitest';
import { commitTime, econ, landing, posAt, CELL } from '../prep/round.ts';
import { playersAt } from '../src/replay.ts';
import { scoreClick } from '../src/habits.ts';
import { setFreezeEnd, type Round } from '../prep/extract.ts';
import type { Drill } from '../src/data.ts';

const snap = (t: number, xy: [number, number][]) => [t, ...xy.flat()];
const round = (over: Partial<Round> = {}): Round => ({
  n: 5, fe: 0, len: 90000, atk: 'A', win: 'A', winType: null, snaps: [], casts: [], kills: [], plant: null, defuse: null,
  load: [4000, 4000, 4000, 4000, 4000, 800, 800, 800, 800, 800], gun: [], hits: [], spike: [], ...over,
});

describe('economy', () => {
  it('pistol rounds are 1 and 13, otherwise by average loadout', () => {
    expect(econ(round({ n: 1 }), [0, 1, 2, 3, 4])).toBe('pistol');
    expect(econ(round({ n: 13 }), [0, 1, 2, 3, 4])).toBe('pistol');
    expect(econ(round(), [0, 1, 2, 3, 4])).toBe('full');
    expect(econ(round(), [5, 6, 7, 8, 9])).toBe('eco');
  });
});

describe('positions at a time', () => {
  const r = round({ snaps: [snap(0, [[0, 0]]), snap(5000, [[1000, 0]])] });
  it('nearest snapshot by default', () => expect(posAt(r, 0, 4000)).toEqual([1000, 0]));
  it('only the past when frozen', () => expect(posAt(r, 0, 4000, true)).toEqual([0, 0]));
});

describe('long buy phases', () => {
  it('moves everything noted before the barriers drop onto the real start of the round', () => {
    // Round starts at 100 s; the buy phase was guessed at 30 s but lasted 70.
    const r = round({ fe: 130000, snaps: [snap(-30000, [[0, 0]]), snap(35000, [[1, 1]])], casts: [{ t: 30000 } as any], kills: [], spike: [{ t: 10000, s: 0, on: true }] });
    setFreezeEnd(r, 170000);
    expect(r.fe).toBe(170000);
    expect(r.snaps.map(s => s[0])).toEqual([-70000, -5000]);
    expect(r.casts[0].t).toBe(-10000); expect(r.spike[0].t).toBe(-30000);
  });
});

describe('commit time', () => {
  const site = { x: 5000, y: 0 };
  it('is the first snapshot with three living attackers on the site', () => {
    const mid: [number, number][] = [[0, 0], [0, 0], [0, 0], [0, 0], [0, 0]];
    const two: [number, number][] = [[4800, 0], [4800, 0], [0, 0], [0, 0], [0, 0]];
    const three: [number, number][] = [[4800, 0], [4800, 0], [4600, 0], [0, 0], [0, 0]];
    const r = round({ snaps: [snap(4000, mid), snap(9000, two), snap(14000, three)] });
    expect(commitTime(r, [0, 1, 2, 3, 4], site)).toBe(14000);
  });
  it('ignores dead attackers', () => {
    const three: [number, number][] = [[4800, 0], [4800, 0], [4600, 0], [0, 0], [0, 0]];
    const r = round({ snaps: [snap(14000, three)], kills: [{ t: 10000, k: 7, v: 2, w: 'vandal', kx: 0, ky: 0, vx: 4600, vy: 0 }] });
    expect(commitTime(r, [0, 1, 2, 3, 4], site)).toBeNull();
  });
});

describe('utility landing estimate', () => {
  // A 20 m corridor along x, walkable from x = 0 to 2000 cm.
  const w = 2000 / CELL, h = 4;
  const R = { b: { min: { x: 0, y: 0 }, max: { x: 2000, y: h * CELL } }, w, h, c: new Uint32Array(w * h).fill(5) };
  const cast = (over = {}) => ({ x: 500, y: 100, dx: 1, dy: 0, dz: 0, ab: 'spycam', ...over });
  it('stops at the wall', () => { const [x] = landing(R, cast()); expect(x).toBeGreaterThan(1900); expect(x).toBeLessThanOrEqual(2000); });
  it('stops at its reach', () => expect(landing(R, cast({ ab: 'barrier-mesh' }))[0]).toBeLessThanOrEqual(900));
  it('aiming down meets the floor close by', () => expect(landing(R, cast({ dx: 0.6, dz: -0.8 }))[0]).toBeLessThan(700));
});

describe('replay', () => {
  const d = {
    players: [{ name: 'a', agent: 'jett', us: true }], kills: [],
    snaps: [snap(0, [[0, 0]]), snap(10000, [[1000, 0]])],
  } as unknown as Drill;
  it('holds through a long gap, then walks and arrives on time', () => {
    expect(playersAt(d, 5000)[0].x).toBe(0);
    expect(playersAt(d, 8000)[0].x).toBeCloseTo(500, -1);
    expect(playersAt(d, 10000)[0].x).toBe(1000);
  });
  it('drops a player at their death', () => {
    const dd = { ...d, kills: [{ t: 3000, k: 5, v: 0, w: 'vandal', kx: 0, ky: 0, vx: 50, vy: 0 }] } as unknown as Drill;
    expect(playersAt(dd, 4000)[0]).toMatchObject({ alive: false, x: 50 });
  });
});

describe('click scoring', () => {
  it('full marks close, nothing far, same callout counts', () => {
    expect(scoreClick(2, false)).toEqual({ pts: 100, correct: true });
    expect(scoreClick(30, false)).toEqual({ pts: 0, correct: false });
    expect(scoreClick(12, true).correct).toBe(true);
  });
});
