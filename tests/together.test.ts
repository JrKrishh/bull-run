// "All rounds": the counting behind it.
import { describe, expect, it } from 'vitest';
import { areas, buyOf, mostly, SPAN, spotAt, track, type Now } from '../src/together.ts';

const players = [{ name: 'a', agent: 'jett', us: true }, { name: 'b', agent: 'sova', us: true }, { name: 'x', agent: 'omen', us: false }];
const r = { len: 20000, snaps: [[0, 0, 0, 1000, 0, 9000, 9000], [4000, 800, 0, 1000, 0, 9000, 9000]], kills: [{ t: 10000, k: 2, v: 1, vx: 1000, vy: 0, kx: 9000, ky: 9000 }] } as never;

describe('all rounds at once', () => {
  it('keeps where the chosen players walked, until they die or the round is over', () => {
    const w = track(players, r, [0, 1]); expect(spotAt(w, 2, 0, 0)).toEqual([0, 0]); expect(spotAt(w, 2, 0, 2250)![0]).toBeCloseTo(450); expect(spotAt(w, 2, 0, 9000)).toEqual([800, 0]);
    expect(spotAt(w, 2, 1, 9600)).toEqual([1000, 0]); expect(spotAt(w, 2, 1, 10000)).toBeNull(); expect(spotAt(w, 2, 0, 20000)).toEqual([800, 0]); expect(spotAt(w, 2, 0, 20500)).toBeNull(); expect(spotAt(w, 2, 0, SPAN)).toBeNull();
  });
  it('counts a round once however many stand there, and only sites that were hit', () => {
    const now: Now[] = [{ at: [[1, 0], [1, 0], [2, 0], null, null], site: 'A' }, { at: [[1, 0], null, null, null, null], site: null }, { at: [[2, 0]], site: 'B' }], l = areas(now, x => x);
    expect(l[0]).toEqual({ z: 1, rounds: [0, 1], players: 3, sites: { A: 1 } }); expect(l[1]).toEqual({ z: 2, rounds: [0, 2], players: 2, sites: { A: 1, B: 1 } });
  });
  it('says nothing about a site from fewer than five rounds', () => { expect(mostly({ A: 4 })).toBeNull(); expect(mostly({ A: 2, B: 4 })).toEqual({ site: 'B', k: 4, n: 6 }); expect(mostly({})).toBeNull(); });
  it('tells buys apart as the prep does', async () => {
    const { econ } = await import('../prep/round.ts'); for (const [n, load] of [[1, 800], [13, 5000], [2, 400], [3, 2500], [4, 4100]] as const) { const q = { n, load: [load, load, load, load, load] }; expect(buyOf(q, [0, 1, 2, 3, 4])).toBe(econ(q as never, [0, 1, 2, 3, 4])); }
  });
});
