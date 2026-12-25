import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { floors } from '../prep/heights.ts';
import type { MapData } from '../src/data.ts';
import { playersAt, pose, trails } from '../src/replay.ts';
import { whole } from '../src/stage.ts';
import { terrain, walker } from '../src/terrain.ts';

const b64 = (l: ArrayBufferView) => Buffer.from(l.buffer, l.byteOffset, l.byteLength).toString('base64');
/** A map drawn in letters: '#' wall, a digit is floor at that many metres. One letter is one square of 50 cm. */
function drawn(rows: string[]): MapData {
  const h = rows.length, w = rows[0].length, d = new Uint8Array(w * h), z = new Int16Array(w * h);
  rows.forEach((r, j) => [...r].forEach((c, i) => { if (c !== '#') { d[j * w + i] = 255; z[j * w + i] = Number(c) * 100; } }));
  return { map: 'test', cell: 50, bounds: { min: { x: 0, y: 0 }, max: { x: w * 50, y: h * 50 } }, w, h, density: b64(d), height: b64(z), callouts: [], view: null };
}
/** A wall in the middle, open at the bottom; the right half lies 2 m higher. */
const U = drawn(Array.from({ length: 24 }, (_, j) => Array.from({ length: 30 }, (_, i) => (j < 3 || j > 20 || i < 3 || i > 26 || (i > 11 && i < 17 && j < 15) ? '#' : i < 14 ? '1' : '3')).join('')));

describe('the map in 3D', () => {
  const t = terrain(U);
  it('has the heights it was given', () => { expect(t.height(400, 400)).toBeCloseTo(100, -1); expect(t.height(1100, 400)).toBeCloseTo(300, -1); expect([t.low, t.high]).toEqual([expect.closeTo(100, 0), expect.closeTo(300, 0)]); });
  it('knows floor from wall', () => { expect(t.on(400, 400)).toBe(true); expect(t.on(700, 400)).toBe(false); expect(t.on(-50, 400)).toBe(false); });
  it('stands walls well above the floor beside them', () => { for (let k = 0; k < t.top.at.length; k += 3) expect(t.top.at[k + 2]).toBeGreaterThan(t.low + 150); });
  it('is made of whole triangles with real numbers', () => { for (const m of [t.floor, t.walls, t.top]) { expect(m.at.length % 9).toBe(0); expect(m.at.length).toBe(m.tint.length * 3); expect(m.at.every(Number.isFinite)).toBe(true); } });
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

describe('floor heights from where players stood', () => {
  it('takes what most say and leaves out where there is no floor', () => {
    const at = Array.from({ length: 30 }, (_, k) => [k % 4, k === 7 ? 900 : 200 + (k % 3)]).flat(), h = floors(6, 1, n => n < 4, at);   // one of them was in the air
    for (const n of [0, 1, 2, 3]) expect(h[n]).toBeCloseTo(201, -1); expect([h[4], h[5]]).toEqual([0, 0]);
  });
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
    const m = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as MapData, t = terrain(m); expect(t.high).toBeGreaterThan(t.low); expect(t.high - t.low).toBeLessThan(2000); expect(t.floor.at.every(Number.isFinite)).toBe(true);
    expect(m.callouts.filter(c => / Site$/.test(c.name)).length).toBeGreaterThan(1);
  }, 60000);
});
