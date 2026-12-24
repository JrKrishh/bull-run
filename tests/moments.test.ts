// "Where are they?", on invented rounds only.
import { describe, expect, it } from 'vitest';
import type { Callout } from '../src/data.ts';
import { cell, CLOSE, DEAD, find, front, next, others, toCell, toWorld, zones, type Ask, type MomentRound, type Moments } from '../src/moments.ts';

const spot = (name: string, x: number, y: number): Callout => ({ name, sup: name[0], x: x * 100, y: y * 100 });
const cs = [spot('A Main', 20, 20), spot('A Lobby', 30, 20), spot('B Main', 20, 120), spot('B Lobby', 30, 120), spot('Mid', 60, 70)];
// Two kinds of attack: three at A with two in A Lobby, or one at A alone while four go to B.
const packA = [[20, 20], [21, 22], [19, 21], [30, 20], [31, 21]], lone = [[20, 20], [20, 120], [21, 121], [30, 120], [31, 119]], DEF = [[100, 20], [100, 40], [100, 70], [100, 100], [100, 120]];
function make(kinds: ('pack' | 'lone')[], team = (i: number) => (i % 2 ? 't1' : 't2')): Moments {
  const at: number[] = [], rounds: MomentRound[] = [];
  kinds.forEach((kind, i) => { const from = at.length / 21; for (let s = 0; s < 12; s++) at.push(s, ...(kind === 'pack' ? packA : lone).flat(), ...DEF.flat()); rounds.push({ g: Math.floor(i / 4), n: (i % 4) + 1, atk: team(i), def: 'd', win: 1, site: kind === 'pack' ? 'A' : 'B', hit: 30, from, k: 12 }); });
  return { min: { x: 0, y: 0 }, games: [...new Set(rounds.map(r => r.g))].map(g => [`s${g}`, 1, '2026-01-01']), teams: {}, rounds, at: Uint8Array.from(at) };
}
const M = make(Array.from({ length: 40 }, (_, i) => (i % 4 === 3 ? 'lone' : 'pack'))), zone = zones(M, cs), ask = (q: Partial<Ask> = {}): Ask => ({ side: 'atk', step: 5, spots: [[20, 20]], them: 5, us: 5, ...q }), name = (z: number) => cs[z].name;

describe('where are they', () => {
  it('turns places into cells and back', () => { const w = toWorld(M, [20, 30]); expect(toCell(M, w.x, w.y)).toEqual([20, 30]); expect(name(zone[20 * 256 + 20])).toBe('A Main'); });
  it('finds rounds with somebody in every place, each spot its own player', () => {
    const two = find(M, ask({ spots: [[20, 20], [20, 120]] }), zone), close = two.like.filter(l => l.v <= CLOSE);
    expect(close.length).toBe(10); expect(close.every(l => M.rounds[l.r].site === 'B')).toBe(true); expect(close[0].rest).toHaveLength(3);
    expect(find(M, ask({ spots: [[20, 20], [20, 20]] }), zone).like[0].v).toBeGreaterThan(0);   // one player cannot be both
  });
  it('says where the others were and where they went', () => {
    const f = find(M, ask({ spots: [[20, 20], [20, 120]] }), zone); expect(['B Main', 'B Lobby']).toContain(name(others(f, zone)[0].z));
    const go = next(M, f, 5); expect(go[0]).toMatchObject({ site: 'B', secs: 20 }); expect(go.reduce((a, q) => a + q.p, 0)).toBeCloseTo(1); expect(others(f, zone).reduce((a, q) => a + q.p, 0)).toBeCloseTo(1);
  });
  it('gives the usual when nobody has been put down', () => { const f = find(M, ask({ spots: [] }), zone); expect(f.like).toEqual([]); expect(next(M, f, 5)[0].site).toBe('A'); expect(next(M, f, 5)[0].p).toBeCloseTo(0.75); });
  it('never looks at the match itself or at later ones', () => {
    expect(find(M, ask({ upto: 3 }), zone).like.every(l => M.rounds[l.r].g < 3)).toBe(true); expect(find(M, ask({ skip: 3 }), zone).like.some(l => M.rounds[l.r].g === 3)).toBe(false);
  });
  it('compares only moments with as many of them alive', () => {
    const q = make(['pack', 'pack', 'lone', 'lone']); for (let s = 0; s < 12; s++) { const o = (q.rounds[1].from + s) * 21 + 9; q.at[o] = DEAD; q.at[o + 1] = DEAD; }
    expect(find(q, ask({ them: 4 }), zone).like.map(l => l.r)).toEqual([1]); expect(find(q, ask(), zone).like.map(l => l.r).sort()).toEqual([0, 2, 3]);
    expect(find(q, ask({ them: 4 }), zone).like[0].rest).toHaveLength(3);
  });
  it('counts their own rounds for more', () => { const f = find(M, ask({ team: 't1' }), zone); expect(f.like.filter(l => l.own).length).toBe(20); });
  it('puts the players nearest to the fight first', () => { const r = M.rounds[3], l = front(M, r, 5, 'atk'); expect(l).toHaveLength(5); expect(l[0]).toEqual([31, 119]); expect(cell(M, r, 5, 0)).toEqual([20, 20]); });
});
