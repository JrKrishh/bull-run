import { describe, expect, test } from 'vitest';
import type { Shape } from '../src/data.ts';
import { five, habits, often, onto, places, plantsOf, spots, wayOf, type After, type Plant, type Thrown } from '../src/after.ts';
import { bolts, field, fly, type Flights, type Spec } from '../src/flight.ts';

/** 40 by 10 m of level floor with 2 m of nothing around it; a wall across the middle from x = 20 to 21 m if asked for. */
function hall(wall = false): Shape {
  const cell = 20, w = 220, h = 70, H = new Int16Array(w * h), box = (x0: number, x1: number): [number, number][] => [[x0, 0], [x1, 0], [x1, 1000], [x0, 1000]];
  for (let j = 10; j < 60; j++) for (let i = 10; i < 210; i++) { const x = (i - 10) * cell; if (!wall || x < 2000 || x >= 2100) H[j * w + i] = 10000; }
  return { x: -200, y: -200, cell, w, h, height: Buffer.from(H.buffer).toString('base64'), regions: [], solids: wall ? [{ top: null, foot: 0, ring: box(2000, 2100) }] : [], outline: [box(0, 4000)], hull: [box(0, 4000)] };
}
const S: Spec = { v: 19, g: 8.3, up: 3, h: 150, back: 0.45, slide: 0 }, up = (deg: number): [number, number, number] => [Math.cos((deg * Math.PI) / 180), 0, Math.sin((deg * Math.PI) / 180)];

describe('how a throw flies', () => {
  test('over open floor it lands where the numbers say', () => {
    const l = fly(field(hall()), S, [200, 500, 0], up(0)), t = (3 + Math.sqrt(9 + 2 * 8.3 * 1.5)) / 8.3;   // 3 m/s up from 1.5 m
    expect(l.t).toBeCloseTo(t, 1); expect((l.x - 200) / 100).toBeCloseTo(19 * t, 0); expect(l.y).toBe(500); expect(l.walls).toBe(0);
  });
  test('a wall sends it back, and it never leaves the map', () => {
    const F = field(hall(true)), l = fly(F, S, [1500, 500, 0], up(0)); expect(l.walls).toBeGreaterThan(0); expect(l.x).toBeLessThan(2000);
    for (const deg of [-20, 0, 20, 45, 70, 85]) for (const turn of [0, 1, 2, 3, 4, 5]) { const [a, , z] = up(deg), q = fly(field(hall()), { ...S, slide: 0.3 }, [600, 500, 0], [a * Math.cos(turn), a * Math.sin(turn), z]); expect(q.x).toBeGreaterThanOrEqual(-21); expect(q.x).toBeLessThanOrEqual(4021); expect(q.y).toBeGreaterThanOrEqual(-21); expect(q.y).toBeLessThanOrEqual(1021); }
  });
  test('high over the wall it gets to the other side', () => { const l = fly(field(hall(true)), S, [900, 500, 0], up(55)); expect(l.x).toBeGreaterThan(2100); expect(l.roof).toBe(false); });
  test('a bolt has twelve ways to go off, and more bounces never take less time', () => {
    const l = bolts(field(hall(true)), { ...S, v: 14.5, more: 5, late: 0.19 }, [500, 500, 0], up(5)); expect(l).toHaveLength(12); for (let k = 0; k < 4; k++) { const q = l.filter(b => b.drawn === k); expect(q[1].t).toBeGreaterThanOrEqual(q[0].t); expect(q[2].t).toBeGreaterThanOrEqual(q[1].t); }
  });
});

const plant = (o: Partial<Plant>): Plant => ({ g: 0, n: 1, atk: 0, won: 0, s: 0, site: 'A', x: 3000, y: 500, at: 40000, taps: [], end: 'exploded', left: [5, 5], hold: [[2900, 500], null, null, null, null], ...o });
const thrown = (o: Partial<Thrown>): Thrown => ({ p: 0, s: 0, ab: 'snake-bite', t: 20000, from: [600, 500, 0], d: up(0), air: 1.2, to: [3000, 500], how: 'flight', on: true, tap: null, hurt: 0, kills: 0, went: null, ...o });
const game = (id: string, names: string[], teams: [string, string] = ['1', '2']) => ({ id, n: 1, date: `2026-01-0${id}`, patch: '1', teams, names, agents: names.map(() => 'viper') });
const T: Pick<After, 'games' | 'plants' | 'throws'> = {
  games: [game('1', [...'abcdefghij']), game('2', [...'abcdxfghij'])],
  plants: [plant({}), plant({ n: 2, x: 3050 }), plant({ g: 1, site: 'B', x: 900 }), plant({ g: 1, n: 2, atk: 1, s: 5 })],
  throws: [thrown({}), thrown({ p: 1, s: 1, from: [700, 560, 0], hurt: 50, tap: 1500 }), thrown({ p: 1, from: [1500, 500, 0] }), thrown({ p: 1, from: [2800, 500, 0] }), thrown({ p: 1, on: false }), thrown({ p: 3, s: 5, from: [650, 500, 0], ab: 'incendiary' })],
};
describe('what is thrown at the spike', () => {
  test('throws from the same few metres are one place; close and stray ones do not count', () => {
    const l = places(T, [0, 1]); expect(l.map(p => p.n)).toEqual([2, 1]); expect(l[0]).toMatchObject({ ab: 'snake-bite', site: 'A', hurt: 1, tapped: 1, who: [['a', 1], ['b', 1]], teams: ['1'] }); expect(l[0].seen).toHaveLength(2); expect(l[0].show.spike).toEqual([3050, 500]);
  });
  test('plants by team, site and latest matches', () => { expect(plantsOf(T, { team: null, site: 'A' })).toEqual([0, 1, 3]); expect(plantsOf(T, { team: '1', site: null })).toEqual([0, 1, 2]); expect(plantsOf(T, { team: '1', site: null, last: 1 })).toEqual([2]); expect(plantsOf(T, { team: '2', site: null })).toEqual([3]); });
  test('how often a team does it at all: plants with a throw from afar, nanoswarms aside', () => { expect(T.throws.map(t => onto(T, t))).toEqual([true, true, true, false, false, true]); expect(often(T, null)).toEqual([3, 4]); expect(often(T, '1')).toEqual([2, 3]); expect(often(T, '2')).toEqual([1, 1]); expect(onto(T, thrown({ ab: 'nanoswarm' }))).toBe(false); });
  test('the five are those of the latest match', () => expect(five(T, '1').names).toEqual([...'abcdx']));
  test('spots and who plants there', () => { const l = spots(T, [0, 1, 3]); expect(l).toHaveLength(1); expect(l[0]).toMatchObject({ n: 3, who: [['a', 2], ['f', 1]] }); });
  test('where each one waits, and who throws', () => { const h = habits(T, [0, 1], [{ name: 'A Site', sup: 'A', x: 2900, y: 500 }]); expect(h.find(q => q.name === 'a')).toMatchObject({ plants: 2, planted: 2, onto: 2, hold: [['A Site', 2]], near: 1.5 }); expect(h.find(q => q.name === 'b')).toMatchObject({ plants: 0, onto: 1 }); });
  test('the way of a throw ends where and when it came down', () => {
    const FL: Flights = { specs: { 'snake-bite': S }, bolt: { ...S, v: 14.5, more: 5, late: 0.2 }, check: {} }, F = field(hall()); for (const ab of ['snake-bite', 'shock-bolt']) { const w = wayOf(F, FL, thrown({ ab, to: [2700, 620], air: 1.4 }))!; expect(w[0].slice(0, 2)).toEqual([600, 500]); const e = w.at(-1)!; expect(e[0]).toBeCloseTo(2700, 0); expect(e[1]).toBeCloseTo(620, 0); expect(e[3]).toBeCloseTo(1.4, 5); }
    expect(wayOf(F, FL, thrown({ to: null }))).toBeNull();
  });
});
