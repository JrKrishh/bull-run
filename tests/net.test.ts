// The trained model behind "Call the match", on invented rounds: what it is told, which model may be asked, and the joining.
import { existsSync, readFileSync } from 'node:fs';
import { describe as group, expect, it } from 'vitest';
import { join, joinHit, MIX, type Hit, type Move, type Now } from '../src/ahead.ts';
import type { MomentRound, Moments } from '../src/moments.ts';
import { AGENTS, describe, EVENT, EVENTS, GLOBAL, GUNS, INPUT, PLAYER, placeIn, standing, think, unpack, unseen, type Block, type Net, type Place, type Thought } from '../src/net.ts';

const zone = new Uint8Array(256 * 256).map((_, i) => (i % 256 < 50 ? 0 : 1)), place: Place = { map: 0, base: 0, zone, min: { x: 0, y: 0 }, sites: [{ sup: 'A', x: 9000, y: 5000 }, { sup: 'B', x: 9000, y: 15000 }] };
const slots = Array.from({ length: 10 }, (_, i) => i), G = { players: slots.map(i => ({ name: `p${i}`, agent: i === 2 ? 'sova' : 'jett', team: i < 5 ? 't' : 'd' })) }, before = { slots, lead: 2, today: [1, 0, 0], past: [3, 3, 0] };
/** Attackers walk 2 m a second along x, defenders stand. */
const row = (t: number) => [t * 1000, ...slots.flatMap(i => (i < 5 ? [(20 + 2 * t) * 100, (50 + i) * 100] : [12000, (40 + i * 5) * 100]))];
const make = (): any => ({ n: 3, atk: 't', len: 60000, win: 't', load: slots.map(() => 3900), gun: slots.map(() => 'vandal'), defuse: null, plant: { t: 30000, s: 0, x: 9000, y: 5100 }, snaps: Array.from({ length: 60 }, (_, i) => row(i)),
  casts: [{ t: 5000, s: 2, ab: 'recon-bolt', sl: 'GRENADE', x: 3000, y: 5200, dx: 1, dy: 0 }, { t: 14000, s: 6, ab: 'x', sl: 'ABILITY_1', x: 12000, y: 7000, dx: 0, dy: 1 }], kills: [{ t: 16000, k: 5, v: 1, w: 'vandal', kx: 12000, ky: 6500, vx: 5200, vy: 5100 }], hits: [{ t: 15900, a: 5, v: 1, d: 160 }], spike: [{ t: 0, s: 3, on: true }, { t: 12000, s: 3, on: false }, { t: 13000, s: 4, on: true }] });
const at = (r: any, t: number) => { const x = new Float32Array(INPUT); describe(G, r, t, place, before, x); return x; }, g = 10 * PLAYER + EVENTS * EVENT;

group('what the model is told', () => {
  it('is where everybody stands, where they came from, and what they hold', () => {
    const x = at(make(), 10000), p = 2 * PLAYER; expect([x[p], x[p + 1], x[p + 2], x[p + 10], x[p + 11], x[p + 12], x[p + 14]]).toEqual([1, AGENTS.indexOf('sova') + 1, GUNS.indexOf('vandal') + 1, 1, 40, 52, 1]);
    expect(x[p + 16]).toBeCloseTo(2); expect(x[p + 17]).toBeCloseTo(0); expect(x[7 * PLAYER + 16]).toBeCloseTo(0);   // metres a second
    expect([x[3 * PLAYER + 4], x[4 * PLAYER + 4]]).toEqual([1, 0]); const y = at(make(), 13500); expect([y[3 * PLAYER + 4], y[4 * PLAYER + 4]]).toEqual([0, 1]);   // the spike changed hands
  });
  it('is nothing that comes later', () => {
    for (const t of [0, 4900, 10000, 13900, 15000, 29900]) {
      const calm = make(), bent = make(); bent.snaps = bent.snaps.map((q: number[]) => (q[0] > t ? q.map((v, i) => (i ? v + 3000 : v)) : q)); for (const l of ['casts', 'kills', 'hits', 'spike']) bent[l] = bent[l].filter((e: any) => e.t <= t); bent.plant = null; bent.win = 'd'; bent.len = 31000;
      expect(at(bent, t)).toEqual(at(calm, t));
    }
    expect(at(make(), 30000)).not.toEqual(at({ ...make(), plant: null }, 30000));
  });
  it('leaves out the dead and anybody not seen', () => {
    const r = make(); r.snaps = r.snaps.map((q: any[]) => q.map((v, i) => (i === 1 || i === 2 ? null : v))); const x = at(r, 17000);
    expect(x[PLAYER]).toBe(0); expect(x.slice(PLAYER, 2 * PLAYER).every(v => v === 0)).toBe(true); expect([x[0], x[10], x[11]]).toEqual([1, 0, 0]); expect(x[g + 20]).toBeCloseTo(0.8); expect(x[g + 21]).toBe(1);
  });
  it('counts only earlier rounds and matches', () => {
    const R = (m: number, n: number, site: string): MomentRound => ({ g: m, n, atk: 't', def: 'd', win: 1, site, hit: 30, from: 0, k: 15 }), M = { rounds: [R(0, 1, 'A'), R(0, 2, 'B'), R(1, 1, 'A'), R(1, 2, 'A'), R(1, 3, 'B'), R(2, 1, 'B')] } as unknown as Moments, r = make();
    expect(standing(M, { rounds: [{ ...r, n: 1, win: 'd' }, { ...r, n: 2, win: 't' }, { ...r, n: 3, win: 't' }, { ...r, n: 4, win: 't' }] }, r, 1, slots)).toEqual({ slots, lead: 0, today: [2, 0, 0], past: [1, 1, 0] });
  });
});

/** A small model with random weights: the shape prep/net.py saves. */
function toy(): Net {
  let s = 5; const rnd = (n: number) => Float32Array.from({ length: n }, () => (s = (s * 16807) % 2147483647) / 2147483647 - 0.5), d = 8, w: Net['w'] = {}, lin = (k: string, i: number, o: number) => { w[`${k}.weight`] = rnd(i * o); w[`${k}.bias`] = rnd(o); };
  for (const [k, n] of [['agent', 40], ['gun', 30], ['zone', 3], ['map', 1], ['slot', 5], ['at', 4], ['kind', 6], ['place', 2]] as const) w[`${k}.weight`] = rnd(n * d);
  lin('p', 21 + 28, d); lin('e', 4 + 28, d); lin('g', GLOBAL - 2 + 28, d); for (const k of ['blocks.0.n1', 'blocks.0.n2', 'norm']) { w[`${k}.weight`] = rnd(d); w[`${k}.bias`] = rnd(d); }
  lin('blocks.0.qkv', d, 3 * d); lin('blocks.0.out', d, d); lin('blocks.0.a', d, 2 * d); lin('blocks.0.b', 2 * d, d); lin('where', d, 2 * d); w.bias = rnd(4); lin('move', d, 8); lin('site', d, 3); lin('soon', d, 1);
  return { d, h: 2, layers: 1, mix: 2, w, maps: [{ name: 'here', base: 0, places: 2, sites: [0, 1] }] };
}
group('the model', () => {
  const N = toy();
  it('gives chances that add up, only for players it can see, only for sites there are', () => {
    const t = think(N, at(make(), 17000)); expect(t.place[1]).toBeNull(); expect(t.clouds[1]).toBeNull(); for (const i of [0, 2, 9]) { expect(t.place[i]!.reduce((a, b) => a + b)).toBeCloseTo(1); expect(t.clouds[i]!.reduce((a, c) => a + c.w, 0)).toBeCloseTo(1); }
    expect(t.site[2]).toBe(0); expect(t.site[0] + t.site[1]).toBeCloseTo(1); expect(t.soon).toBeGreaterThan(0); expect(t.soon).toBeLessThan(1);
  });
  it('does not care in which order players are listed', () => {
    const x = at(make(), 10000), y = x.slice(); y.set(x.slice(0, PLAYER), 3 * PLAYER); y.set(x.slice(3 * PLAYER, 4 * PLAYER), 0); const a = think(N, x), b = think(N, y); expect(b.place[3]![0]).toBeCloseTo(a.place[0]![0], 5); expect(b.place[0]![0]).toBeCloseTo(a.place[3]![0], 5); expect(b.soon).toBeCloseTo(a.soon, 5);
  });
  it('is only asked about matches after the ones it learned from', () => {
    const l: Block[] = [{ file: '0', from: { here: 30, there: 24, late: 0 } }, { file: '1', from: { here: 60, late: 12 } }]; expect(unseen(l, 'here', 29)).toBeNull(); expect(unseen(l, 'here', 30)?.file).toBe('0'); expect(unseen(l, 'here', 59)?.file).toBe('0'); expect(unseen(l, 'here', 65)?.file).toBe('1'); expect(unseen(l, 'there', 90)?.file).toBe('0'); expect(unseen(l, 'new', 90)).toBeNull();
    expect(unseen(l, 'late', 40)).toBeNull();   // a map that joined the pool later: hardly any of it was learned
    const p = { zone, min: place.min, sites: place.sites }; expect(placeIn(N, 'here', p, 2)).toMatchObject({ map: 0, base: 0 }); expect(placeIn(N, 'here', p, 3)).toBeNull(); expect(placeIn(N, 'there', p, 2)).toBeNull();
  });
  it('is read back from the saved half-precision numbers', () => {
    const v = [0, 1, -2, 0.5, 65504, 2 ** -24, -0.333251953125], b = new Uint16Array([0, 0x3c00, 0xc000, 0x3800, 0x7bff, 1, 0xb555]); expect([...unpack({ d: 1, h: 1, layers: 0, mix: 1, maps: [], shape: [['a', 3], ['b', 4]] } as any, b.buffer).w.b]).toEqual(v.slice(3)); expect([...unpack({ shape: [['a', 7]] } as any, b.buffer).w.a]).toEqual(v);
  });
  // Written by prep/net.py from a trained model; not in the repository.
  const file = 'local-data/net/check.json'; it.skipIf(!existsSync(file))('says the same here as where it was trained', () => {
    const c = JSON.parse(readFileSync(file, 'utf8')), b = readFileSync(`local-data/net/${c.file}.bin`), T = unpack(JSON.parse(readFileSync(`local-data/net/${c.file}.json`, 'utf8')), b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer);
    for (const q of c.rows) { const t = think(T, q.x), m = T.maps[q.x[g]]; t.place.forEach((p, i) => p?.forEach((v, z) => expect(Math.abs(v - q.place[i][m.base + z])).toBeLessThan(0.002))); t.site.forEach((v, i) => expect(Math.abs(v - q.site[i])).toBeLessThan(0.002)); expect(Math.abs(t.soon - q.soon)).toBeLessThan(0.002); }
  });
});

group('search and model together', () => {
  const now: Now = { t: 1, alive: slots.map(() => true), at: slots.map(i => (i === 1 ? null : [10, 10])), was: slots.map(() => null) }, cloud = [{ w: 0.9, x: 60, y: 10, s: 60 }, { w: 0.1, x: 10, y: 10, s: 60 }];
  const T: Thought = { place: slots.map(i => (i === 1 ? null : Float64Array.from([0.2, 0.8]))), clouds: slots.map(i => (i === 1 ? null : cloud)), site: [0.9, 0.1, 0], soon: 0.8 }, s: Move = { slot: 0, from: 0, to: [{ z: 0, p: 0.7, raw: 0.9 }, { z: 1, p: 0.1, raw: 0.1 }], x: 10, y: 10, n: 500 };
  it('leaves the search alone when there is no model', () => { expect(join([s], null, now, 'atk', zone)).toEqual([s]); const h = { sites: [], soon: 0.1 } as unknown as Hit; expect(joinHit(h, null)).toBe(h); expect(joinHit(null, T)).toBeNull(); });
  it('lets both count, and the model alone where the search has nothing', () => {
    const l = join([s], T, now, 'atk', zone); expect(l.map(m => m.slot)).toEqual([0, 2, 3, 4]); const by = (m: Move, z: number) => m.to.find(q => q.z === z)!.p; expect(by(l[0], 0)).toBeGreaterThan(by(l[1], 0)); for (const m of l) expect(m.to.reduce((a, q) => a + q.p, 0)).toBeCloseTo(1);
    expect(l[1]).toMatchObject({ from: 0, x: 60, y: 10 }); expect(l[1].to[0].z).toBe(1);
    const h = joinHit({ sites: [{ site: 'B', p: 0.6 }, { site: 'A', p: 0.4 }], soon: 0.2, found: null as any }, T)!; expect(h.sites[0].site).toBe('A'); expect(h.sites[0].p + h.sites[1].p).toBeCloseTo(1); expect(h.soon).toBeCloseTo(0.2 * MIX.soon + 0.8 * (1 - MIX.soon));
  });
});
