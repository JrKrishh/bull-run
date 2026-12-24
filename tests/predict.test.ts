// Prediction, strategy and self-review tests, on invented rounds only.
import { describe, expect, it } from 'vitest';
import { Aim, Backoff, Choice, Duel, angDiff, chanceHigher, shrunk } from '../prep/model.ts';
import { heldGun, openers, run, type GameRef } from '../prep/predict.ts';
import { attackPlan } from '../prep/strategy.ts';
import { missChance, tendencies, type Read } from '../src/tendencies.ts';
import { buildSession } from '../src/srs.ts';
import type { Deck, DrillType } from '../src/data.ts';
import type { Game, Round } from '../prep/extract.ts';
import type { Callout } from '../prep/round.ts';

const cs: Callout[] = [
  { name: 'A Site', sup: 'A', x: 5000, y: 0 }, { name: 'A Main', sup: 'A', x: 3000, y: -2500 }, { name: 'Mid Top', sup: 'Mid', x: 0, y: 0 },
  { name: 'B Site', sup: 'B', x: -5000, y: 0 }, { name: 'B Main', sup: 'B', x: -3000, y: -2500 }, { name: 'Attacker Side Spawn', sup: 'Attacker Side', x: 0, y: -6000 }, { name: 'Defender Side Spawn', sup: 'Defender Side', x: 0, y: 5000 },
];
const sites = cs.filter(c => / Site$/.test(c.name));
type P = [number, number];
const D5: P[] = [[4800, 300], [5200, 0], [0, 500], [-5000, 200], [-4800, 0]];
const snap = (t: number, atk: P[]) => [t, ...atk.flat(), ...D5.flat()];
const all = (p: P): P[] => [p, p, p, p, p];
const spawn = all([0, -6000]);
const round = (over: Partial<Round> = {}): Round => ({
  n: 5, fe: 0, len: 95000, atk: 'T', win: 'T', winType: null, snaps: [], casts: [], kills: [], plant: null, defuse: null,
  load: Array(10).fill(4000), gun: Array(10).fill('vandal'), hits: [], spike: [], ...over,
});

describe('strategy labels', () => {
  const label = (over: Partial<Round>) => attackPlan(round(over), [0, 1, 2, 3, 4], cs, sites).plan;
  it('fast, normal and late by when three reach the site', () => {
    for (const [t, want] of [[20000, 'Fast hit'], [45000, 'Execute'], [75000, 'Late execute']] as const)
      expect(label({ snaps: [snap(4000, spawn), snap(t - 9000, all([3000, -2500])), snap(t, all([4800, 0]))] })).toBe(want);
  });
  it('showing three at the other site first is a fake or rotate', () =>
    expect(label({ snaps: [snap(4000, spawn), snap(20000, all([-3000, -2500])), snap(50000, all([4800, 0]))] })).toBe('Fake or rotate'));
  it('three near the other site only counts when their utility backs it up, and never in the first seconds', () => {
    const three: P[] = [[-3000, -2500], [-3000, -2500], [-3000, -2500], [3000, -2500], [3000, -2500]], hit = snap(50000, all([4800, 0]));
    const smoke = (t: number, dx: number) => ({ t, s: 0, ab: 'smoke', sl: 'GRENADE', x: dx * 1500, y: -3000, z: 0, dx, dy: 0, dz: 0, q: 'ok' });
    expect(label({ snaps: [snap(20000, three), hit], casts: [smoke(15000, 1), smoke(18000, 1), smoke(19000, -1)] })).toBe('Execute');
    expect(label({ snaps: [snap(20000, three), hit], casts: [smoke(15000, -1), smoke(18000, -1), smoke(19000, 1)] })).toBe('Fake or rotate');
    expect(label({ snaps: [snap(4000, all([-3000, -2500])), hit] })).toBe('Execute');
  });
  it('two approaches at once is a split', () =>
    expect(label({ snaps: [snap(4000, spawn), snap(35000, [[3000, -2500], [3000, -2500], [3000, -2500], [100, 0], [100, 0]]), snap(45000, all([4800, 0]))] })).toBe('Split'));
  it('no site reached', () => expect(label({ snaps: [snap(4000, spawn), snap(60000, all([0, 0]))] })).toBe('No site hit'));
});

describe('back-off counts', () => {
  it('leans on the league until the player has evidence of their own', () => {
    const b = new Backoff([1, 10]);
    for (let i = 0; i < 100; i++) b.learn(['league'], i % 10 ? 'stay' : 'go');
    expect(b.levels(['league', 'kim'])[1].get('go')).toBeCloseTo(0.1, 5);
    b.learn(['x', 'kim'], 'go');
    const few = b.levels(['league', 'kim'])[1].get('go')!;
    for (let i = 0; i < 60; i++) b.learn(['x', 'kim'], 'go');
    const many = b.levels(['league', 'kim'])[1].get('go')!;
    expect(few).toBeLessThan(0.25); expect(many).toBeGreaterThan(0.8);
  });
});

describe('choice model', () => {
  it('learns which feature matters and gives probabilities that add to one', () => {
    const c = new Choice(['signal', 'noise']);
    for (let i = 0; i < 3000; i++) { const pick = i % 2, x = [0, 1].map(o => [o === pick ? 1 : 0, ((i * 7 + o * 13) % 11) / 11]); c.learn(x, pick); }
    const p = c.probs([[1, 0.5], [0, 0.5]]);
    expect(p[0]).toBeGreaterThan(0.9); expect(p[0] + p[1]).toBeCloseTo(1, 9);
    expect(c.why([[1, 0.5], [0, 0.5]], 0)[0].name).toBe('signal');
  });
});

describe('aim', () => {
  it('finds the usual direction, also across the ±180° seam', () => {
    const a = new Aim([1]);
    for (let i = 0; i < 20; i++) a.learn(['k'], (i % 2 ? 1 : -1) * (Math.PI - 0.05));
    const p = a.levels(['k'])[0]!;
    expect(angDiff(p.angle, Math.PI)).toBeLessThan(0.2); expect(p.share).toBeGreaterThan(0.8);
  });
  it('knows nothing about a place nobody fought from', () => expect(new Aim([1]).levels(['x'])[0]).toBeNull());
});

describe('gun fights', () => {
  it('two hits in a row are one fight, a later one is another', () => {
    const hit = (t: number, a: number, v: number, w = 'vandal') => ({ t, a, v, w, p: 'body', d: 40, ax: 0, ay: 0, vx: 1000, vy: 0 });
    expect(openers(round({ hits: [hit(1000, 0, 5), hit(1200, 5, 0), hit(1500, 0, 5), hit(9000, 0, 5)] })).map(h => h.t)).toEqual([1000, 9000]);
    expect(heldGun(round({ hits: [hit(1000, 0, 5, 'operator')] }), 0, 500)).toBe('vandal');
    expect(heldGun(round({ hits: [hit(1000, 0, 5, 'operator')] }), 0, 2000)).toBe('operator');
  });
  it('a player who keeps winning is rated above one who keeps losing, and sides are symmetric', () => {
    const d = new Duel(); for (let i = 0; i < 200; i++) d.learn('kim', 'vandal', 'lee', 'vandal');
    expect(d.p('kim', 'vandal', 'lee', 'vandal')).toBeGreaterThan(0.8);
    expect(d.p('kim', 'vandal', 'lee', 'phantom') + d.p('lee', 'phantom', 'kim', 'vandal')).toBeCloseTo(1, 9);
  });
  it('few fights are not proof', () => {
    expect(chanceHigher(shrunk(6, 2, 0.5), { p: 0.5, se: 0.0001 })).toBeLessThan(0.9);
    expect(chanceHigher(shrunk(300, 200, 0.5), { p: 0.5, se: 0.0001 })).toBeGreaterThan(0.99);
  });
});

describe('no peeking', () => {
  // Every match: the attackers walk to A in odd matches and B in even ones, and plant there.
  const game = (i: number, flip = false): Game => {
    const A = (i % 2 === 1) !== flip, sx = A ? 1 : -1;
    const rounds = Array.from({ length: 12 }, (_, n) => round({ n: n + 1, snaps: [snap(1000, spawn), snap(5000, spawn), snap(10000, all([sx * 1500, -4000])), snap(15000, all([sx * 3000, -2500])), snap(20000, all([sx * 3000, -2500])), snap(25000, all([sx * 3000, -2500])), snap(30000, all([sx * 4900, 0])), snap(35000, all([sx * 4900, 0])), snap(45000, all([sx * 4900, 0]))], plant: { t: 40000, s: 0, x: sx * 5000, y: 0 },
      casts: [{ t: 12000, s: 0, ab: 'smoke', sl: 'GRENADE', x: sx * 1500, y: -4000, z: 0, dx: sx * 0.8, dy: 0.6, dz: 0, q: 'ok' }] }));
    return { seriesId: `s${i}`, gameId: `g${i}`, gameNumber: 1, map: 'test', patch: '', event: '', startedAt: `2025-01-${String(i + 1).padStart(2, '0')}`, bounds: null,
      teams: [{ id: 'T', name: 'T' }, { id: 'U', name: 'U' }], players: Array.from({ length: 10 }, (_, s) => ({ id: `p${s}`, name: `p${s}`, team: s < 5 ? 'T' : 'U', agent: 'jett' })), rounds };
  };
  const refs = (gs: Game[]): GameRef[] => gs.map(g => ({ startedAt: g.startedAt, gameNumber: 1, load: () => g }));
  const co = new Map([['test', cs]]);
  it('changing the last match never changes an earlier prediction, and its own first read ignores its result', () => {
    const base = Array.from({ length: 8 }, (_, i) => game(i)), a = run(refs(base), co).pred, b = run(refs([...base.slice(0, 7), game(7, true)]), co).pred;
    for (let i = 0; i < 7; i++) for (let n = 1; n <= 12; n++) expect(b.site.get(`s${i}-1:${n}`)).toEqual(a.site.get(`s${i}-1:${n}`));
    const m = (p: typeof a) => p.moments.get('T__test')!.filter(x => x.file !== 's7-1').map(x => [x.file, x.n, x.model]);
    expect(m(b)).toEqual(m(a));
  });
  it('a round is not learned from until its match is over', () => {
    const r = run(refs([game(0)]), co).pred;
    const reads = Array.from({ length: 12 }, (_, i) => r.site.get(`s0-1:${i + 1}`)!.p);
    for (const p of reads) expect(p).toEqual({ A: 0.5, B: 0.5 });   // nothing learned yet in the first match, so an even split throughout
  });
});

describe('what your own reads say', () => {
  const read = (o: Partial<Read>): Read => ({ at: 0, deck: 'd', type: 'site', key: 'k', correct: false, model: null, secs: 5, ...o });
  it('spots a site you call too often', () => {
    const rs = Array.from({ length: 12 }, (_, i) => read({ guess: 'A', truth: i < 4 ? 'A' : 'B', correct: i < 4 }));
    expect(tendencies(rs).map(t => t.text).join()).toMatch(/You call A too often: 100%.*33%/);
  });
  it('says nothing from a handful of reads', () => expect(tendencies([read({ guess: 'A', truth: 'B' })])).toEqual([]));
  it('expects more misses on the kind of round that keeps fooling you', () => {
    const rs = [...Array.from({ length: 8 }, () => read({ plan: 'Fake or rotate' })), ...Array.from({ length: 8 }, () => read({ plan: 'Execute', correct: true }))];
    expect(missChance(rs, { type: 'site', plan: 'Fake or rotate' })).toBeGreaterThan(missChance(rs, { type: 'site', plan: 'Execute' }) + 0.3);
  });
});

describe('a session', () => {
  it('has an even share of every chosen type and never the same round twice', () => {
    const types: DrillType[] = ['site', 'next', 'aim', 'op', 'trap'], players = Array.from({ length: 10 }, (_, i) => ({ name: `p${i}`, agent: 'jett', us: i < 5 }));
    const drills = types.flatMap((type, k) => Array.from({ length: k ? 40 : 6 }, (_, i) => ({ type, game: k, n: i + 1, side: 'atk', econ: 'full', players, holder: 1, look: 'utility split', ability: 'turret', answer: { site: 'A', t: 0, x: 0, y: 0, region: 'A Site', from: 'A Main', aim: 0 }, snaps: [], casts: [], kills: [] })));
    const s = buildSession({ team: { id: 't', name: 'T' }, map: 'm', rounds: { atk: 0, def: 0 }, games: [], drills, held: 0, habits: [] } as unknown as Deck, 'nobody', types);
    expect(s).toHaveLength(10); expect(new Set(s.map(d => `${d.game}:${d.n}`)).size).toBe(10);
    for (const t of types) expect(s.filter(d => d.type === t)).toHaveLength(2);
  });
  it('does not spend itself on one habit', () => {
    const players = [{ name: 'p', agent: 'jett', us: true }], looks = ['utility split', 'utility toward A', 'utility toward B', 'no utility yet'];
    const drills = Array.from({ length: 80 }, (_, i) => ({ type: 'site', game: 0, n: i, side: 'atk', econ: 'full', players, look: looks[i % 4], answer: { site: 'A', t: 0, x: 0, y: 0, region: 'A Site' }, snaps: [], casts: [], kills: [] }));
    const s = buildSession({ team: { id: 't', name: 'T' }, map: 'm', games: [], drills, held: 0, habits: [] } as unknown as Deck, 'nobody', ['site']);
    expect(s).toHaveLength(10); for (const l of looks) expect(s.filter(d => d.look === l).length).toBeLessThanOrEqual(3);
  });
});
