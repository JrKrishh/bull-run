import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { area, shape } from '../prep/shape.ts';
import type { MapData } from '../src/data.ts';
import { FLOOR, relief, ROOF, SITE, WALL } from '../src/relief.ts';
import { playersAt, pose, trails } from '../src/replay.ts';
import { sight } from '../src/sight.ts';
import { whole } from '../src/stage.ts';
import { terrain, walker } from '../src/terrain.ts';

const b64 = (l: ArrayBufferView) => Buffer.from(l.buffer, l.byteOffset, l.byteLength).toString('base64');
/** A map drawn in letters: '#' wall, a digit is floor at that many metres. One letter is one square of 50 cm. Its shape is measured the way the real ones are: from places a body of 84 cm fits. */
function drawn(rows: string[], hits: number[] = []): MapData {
  const h = rows.length, w = rows[0].length, d = new Uint8Array(w * h), at = (x: number, y: number) => rows[Math.floor(y / 50)]?.[Math.floor(x / 50)] ?? '#', flat: number[] = [], z: number[] = [], bounds = { min: { x: 0, y: 0 }, max: { x: w * 50, y: h * 50 } };
  rows.forEach((r, j) => [...r].forEach((c, i) => { d[j * w + i] = c === '#' ? 0 : 255; }));
  for (let y = 5; y < h * 50; y += 10) for (let x = 5; x < w * 50; x += 10) { let fits = true; for (let a = 0; a < 16; a++) if (at(x + 42 * Math.cos((a * Math.PI) / 8), y + 42 * Math.sin((a * Math.PI) / 8)) === '#') fits = false; if (fits && at(x, y) !== '#') { flat.push(x, y); for (let k = 0; k < 3; k++) z.push(x, y, Number(at(x, y)) * 100); } }
  return { map: 'test', cell: 50, bounds, w, h, density: b64(d), callouts: [], view: null, shape: shape(bounds, { flat: Float32Array.from(flat), z: Float32Array.from(z), hits: Float32Array.from(hits) }) };
}
/** A wall in the middle, open at the bottom; the right half lies 2 m higher. */
const U = drawn(Array.from({ length: 24 }, (_, j) => Array.from({ length: 30 }, (_, i) => (j < 3 || j > 20 || i < 3 || i > 26 || (i > 11 && i < 17 && j < 15) ? '#' : i < 14 ? '1' : '3')).join('')));

describe('the map in 3D', () => {
  const t = terrain(U);
  it('has the heights it was given', () => { expect(t.height(400, 400)).toBeCloseTo(100, -1); expect(t.height(1100, 400)).toBeCloseTo(300, -1); expect([t.low, t.high]).toEqual([expect.closeTo(100, 0), expect.closeTo(300, 0)]); });
  it('knows floor from wall', () => { expect(t.on(400, 400)).toBe(true); expect(t.on(700, 400)).toBe(false); expect(t.on(-50, 400)).toBe(false); });
  const r = relief(U.shape!, t.height, t.roof), of = (k: number) => r.kind.flatMap((v, n) => (v === k ? [[r.at[n * 3], r.at[n * 3 + 1], r.at[n * 3 + 2]]] : []));
  it('cuts the walls off well above the floor beside them', () => { const l = of(ROOF).filter(p => p[2] > t.low); expect(l.length).toBeGreaterThan(0); for (const [x, y, z] of l) expect(z).toBeGreaterThan(t.height(x, y) + 150); });   // the rest is the outside of the model, down to its foot
  it('starts the walls at the floor', () => { const l = of(WALL); expect(l.length).toBeGreaterThan(0); expect(Math.min(...l.map(p => p[2]))).toBeLessThanOrEqual(100); });
  it('puts each floor at its own height', () => { for (const [x, , z] of of(FLOOR)) if (x < 540 || x > 860) expect(z).toBeCloseTo(x < 700 ? 100 : 300, -1); });
  it('is made of whole triangles with real numbers', () => { expect(r.at.length % 9).toBe(0); expect(r.at.length).toBe(r.kind.length * 3); expect(r.side.length).toBe(r.at.length); expect(r.at.every(Number.isFinite)).toBe(true); });
  it('fits any map into any screen', () => {
    for (const [x, z] of [[40, 40], [70, 45], [45, 75], [90, 60]]) for (const aspect of [0.5, 1, 1.8, 3]) {
      const c = new PerspectiveCamera(32, aspect, 1, 1400); const all = [-x, x].flatMap(a => [-z, z].flatMap(b => [0, 13].map(y => new Vector3(a, y, b)))); whole(c, all); const p = all.map(v => v.project(c));
      expect(Math.max(...p.map(v => Math.max(Math.abs(v.x), Math.abs(v.y))))).toBeLessThan(1); expect(Math.max(...p.map(v => Math.abs(v.x)), ...p.map(v => Math.abs(v.y)))).toBeGreaterThan(0.8);
    }
  });
  it('fits a far corner of the map as well, for the flight to a call', () => {
    const c = new PerspectiveCamera(32, 1.8, 1, 1400), all = [40, 60].flatMap(x => [-50, -30].flatMap(z => [0, 2].map(y => new Vector3(x, y, z)))), at = whole(c, all); expect(at.x).toBeCloseTo(50, 1);
    for (const v of all.map(q => q.clone().project(c))) { expect(Math.abs(v.x)).toBeLessThan(1); expect(Math.abs(v.y)).toBeLessThan(1); }
  });
});

describe('a map measured from where players stood', () => {
  const s = U.shape!, size = (rows: string[]) => rows.join('').replace(/#/g, '').length * 0.25;
  it('has walls where the walls are', () => { const all = s.outline.reduce((a, l) => a + area(l), 0) / 1e4, real = size(Array.from({ length: 24 }, (_, j) => Array.from({ length: 30 }, (_, i) => (j < 3 || j > 20 || i < 3 || i > 26 || (i > 11 && i < 17 && j < 15) ? '#' : '1')).join(''))); expect(Math.abs(Math.abs(all) - real)).toBeLessThan(real * 0.03); for (const [x, y] of s.outline.flat()) { expect(x).toBeGreaterThanOrEqual(145); expect(x).toBeLessThanOrEqual(1355); expect(y).toBeGreaterThanOrEqual(145); expect(y).toBeLessThanOrEqual(1055); } });
  it('knows two level floors', () => expect(s.regions.filter(q => q.k === 'floor' && q.z != null).map(q => Math.round(q.z! / 100)).sort()).toEqual([1, 3]));
  const box = Array.from({ length: 24 }, (_, j) => Array.from({ length: 30 }, (_, i) => (j < 3 || j > 20 || i < 3 || i > 26 || (i > 13 && i < 17 && j > 9 && j < 13) ? '#' : '1')).join(''));
  const shots = (all: boolean) => Array.from({ length: 200 }, (_, k) => 380 + k * 2).filter(y => all || y < 490 || y > 660).flatMap(y => [0, 6, 13].flatMap(d => [300 + d, y, 1200 + d, y]));
  it('calls an island low when shots that hit went over it, tall when they only went past', () => { const low = drawn(box, shots(true)).shape!.solids, tall = drawn(box, shots(false)).shape!.solids; expect(low).toHaveLength(1); expect(tall).toHaveLength(1); expect(low[0].top).not.toBeNull(); expect(low[0].top!).toBeGreaterThan(100); expect(low[0].top!).toBeLessThan(260); expect(tall[0].top).toBeNull(); });
});

describe('who can see whom', () => {
  const S = sight(U.shape!), V = S.sweep(400, 400), seen = (x: number, y: number) => !!V[S.square(x, y)];
  it('sees across open floor, not through a wall', () => { expect(S.sees(400, 300, 400, 900)).toBe(true); expect(S.sees(400, 400, 1100, 400)).toBe(false); expect(S.sees(400, 400, 700, 400)).toBe(false); });
  it('sees up a two metre step from below, and back, only where the edge is not in the way', () => { expect(S.sees(1200, 900, 1000, 500)).toBe(true); expect(S.sees(1300, 950, 660, 950)).toBe(S.sees(660, 950, 1300, 950)); });
  it('lights the same places all around as it sees one by one', () => { let same = 0, all = 0; for (let y = 200; y < 1050; y += 50) for (let x = 200; x < 1350; x += 50) if (S.floor(S.square(x, y)) != null) { all++; same += +(seen(x, y) === S.sees(400, 400, x, y)); } expect(same / all).toBeGreaterThan(0.95); expect(seen(400, 900)).toBe(true); expect(seen(1100, 400)).toBe(false); });
  it('sees nothing from inside a wall', () => expect(S.sweep(700, 400).some(v => v)).toBe(false));
});

describe('walking', () => {
  const go = walker(U), long = (w: [number, number][]) => w.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - w[i][0], p[1] - w[i][1]), 0);
  it('goes straight when nothing is in between', () => expect(go(200, 200, 200, 900)).toEqual([[200, 200], [200, 900]]));
  it('goes around a wall, never through it', () => {
    const way = go(400, 300, 1100, 300), t = terrain(U); expect(long(way)).toBeGreaterThan(1100); expect(long(way)).toBeLessThan(1800); expect(way[0]).toEqual([400, 300]); expect(way.at(-1)).toEqual([1100, 300]);
    for (let k = 1; k < way.length; k++) for (let s = 0; s <= 1; s += 0.05) expect(t.on(way[k - 1][0] + (way[k][0] - way[k - 1][0]) * s, way[k - 1][1] + (way[k][1] - way[k - 1][1]) * s)).toBe(true);
  });
  const d = { players: [{ name: 'a', agent: 'jett', us: true }], kills: [], snaps: [[0, 400, 300], [12000, 1100, 300]].map(s => [...s, ...Array(18).fill(null)]) } as never;
  it('is where the data says at both sightings, and on the way in between', () => {
    const at = (t: number) => playersAt(d, t, go)[0]; expect(at(0)).toMatchObject({ x: 400, y: 300 }); expect(at(12000)).toMatchObject({ x: 1100, y: 300 }); expect(at(3000)).toMatchObject({ x: 400, y: 300 });
    let was = at(0); const t = terrain(U); for (let k = 0; k <= 12000; k += 100) { const p = at(k); expect(t.on(p.x!, p.y!)).toBe(true); expect(Math.hypot(p.x! - was.x!, p.y! - was.y!)).toBeLessThan(80); was = p; }
  });
  it('leaves a trail that ends where they stand', () => { const [x] = trails(d, 10000, go), at = playersAt(d, 10000, go)[0]; expect(x.way.at(-1)).toEqual([at.x, at.y]); expect(x.way[0]).toEqual([400, 300]); expect(long(x.way)).toBeGreaterThan(500); });
  it('looks where they aimed, only around the moment they did', () => {
    const r = { casts: [], kills: [{ t: 5000, k: 0, v: 5, w: 'vandal', kx: 0, ky: 0, vx: 0, vy: 100 }] } as never;
    expect(pose(r, 0, 5100)).toMatchObject({ id: 'p0', aim: Math.PI / 2, shot: 100 }); expect(pose(r, 0, 9000).aim).toBeNull(); expect(pose(r, 1, 5100).aim).toBeNull();
  });
});

const dir = 'local-data/maps';
describe.runIf(existsSync(dir))('the real maps', () => {
  for (const f of existsSync(dir) ? readdirSync(dir) : []) it(f, () => {
    const m = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as MapData, t = terrain(m), r = relief(m.shape!, t.height, t.roof); expect(t.high).toBeGreaterThan(t.low); expect(t.high - t.low).toBeLessThan(2000); expect(r.at.length).toBeGreaterThan(9000); expect(r.at.every(Number.isFinite)).toBe(true);
    const over = r.kind.flatMap((k, n) => (k === SITE ? [r.at[n * 3 + 2] - t.height(r.at[n * 3], r.at[n * 3 + 1])] : [])); expect(over.filter(d => d > 70).length).toBeLessThanOrEqual(over.length * 0.03);   // the border of a site lies on the floor, nobody walks into it
    expect(m.callouts.filter(c => / Site$/.test(c.name)).length).toBeGreaterThan(1);
  }, 60000);
});
