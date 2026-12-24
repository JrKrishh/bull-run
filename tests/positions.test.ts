// Holds, crosshairs, peeks, smokes and entries: invented rounds only.
import { describe, expect, it } from 'vitest';
import type { Game, Round } from '../prep/extract.ts';
import { duels, firstSmoke, positions } from '../prep/positions.ts';
import type { GameRef } from '../prep/predict.ts';
import type { Callout } from '../prep/round.ts';
import type { Deck, SpotGroup } from '../src/data.ts';
import { best, forecastOf, personal, rowText, waysOf } from '../src/spots.ts';

const cs: Callout[] = [{ name: 'A Site', sup: 'A', x: 5000, y: 0 }, { name: 'A Main', sup: 'A', x: 3000, y: -2500 }, { name: 'B Site', sup: 'B', x: -5000, y: 0 }, { name: 'B Main', sup: 'B', x: -3000, y: -2500 }, { name: 'Attacker Side Spawn', sup: 'Attacker Side', x: 0, y: -6000 }];
const A = [0, 1, 2, 3, 4], D = [5, 6, 7, 8, 9];
/** Attackers walk from spawn to A Main; defender 5 holds A Site from the start, the others stay at B. */
const snaps = [[3000, 0], [9000, 0.5], [10000, 0.7], [11000, 0.85], [12000, 1], [20000, 1]].map(([t, f]) => [t, ...A.flatMap(() => [3000 * f, -6000 + 3500 * f]), 5000, 0, ...[6, 7, 8, 9].flatMap(() => [-5000, 0])]);
const cast = (o: object) => ({ t: 11500, s: 1, ab: 'curveball', sl: 'ABILITY', x: 3000, y: -2500, z: 0, dx: 0.62, dy: 0.78, dz: 0, q: 'ok', ...o });
const hit = (o: object = {}) => ({ t: 12000, a: 0, v: 5, w: 'vandal', p: 'BODY', d: 40, ax: 3000, ay: -2500, vx: 5000, vy: 0, ...o });
const round = (o: object = {}): Round => ({ n: 1, fe: 0, len: 90000, atk: 'T', win: 'T', winType: null, snaps, casts: [], kills: [{ t: 12400, k: 0, v: 5, w: 'vandal', kx: 3000, ky: -2500, vx: 5000, vy: 0 }], plant: null, defuse: null, load: Array(10).fill(4500), gun: Array(10).fill('vandal'), hits: [hit()], spike: [], ...o }) as unknown as Round;

describe('gun fights', () => {
  it('knows who walked into it, who stood, how far apart they were and who won', () => {
    const [d] = duels(round(), A, D, new Map()); expect(d.a.move).toBe('peek'); expect(d.b.move).toBe('hold'); expect(d.d).toBeCloseTo(32, 0); expect(d.won).toBe('a'); expect(d.first).toBe(true);
  });
  it('counts an ability only if it went toward the enemy, just before', () => {
    const used = (c: object) => duels(round({ casts: [cast(c)] }), A, D, new Map())[0].a.used;
    expect(used({})).toBe(true); expect(used({ dx: -1, dy: 0 })).toBe(false); expect(used({ t: 5000 })).toBe(false); expect(used({ sl: 'PASSIVE' })).toBe(false); expect(used({ s: 6 })).toBe(false);
  });
  it('remembers the spots of the half, and forgets them at the switch', () => {
    const f = new Map(); expect(duels(round(), A, D, f)[0].b.back).toBeNull(); expect(duels(round({ n: 2 }), A, D, f)[0].b.back).toBe(true); expect(duels(round({ n: 13 }), A, D, f)[0].b.back).toBeNull();
  });
  it('leaves out fights after the plant', () => expect(duels(round({ plant: { t: 11000, s: 0, x: 5000, y: 0 } }), A, D, new Map())).toEqual([]));
});

describe('where each player stands', () => {
  it('takes the first real smoke, not a star that was only placed', () => expect(firstSmoke(round({ casts: [cast({ s: 2, ab: 'nebula-dissipate', sl: 'PASSIVE', t: 1000 }), cast({ s: 2, ab: 'dark-cover', t: 4000 }), cast({ s: 2, ab: 'dark-cover', t: 9000 })] }), 2)!.t).toBe(4000));
  const game = (i: number): Game => ({ seriesId: `s${i}`, gameNumber: 1, map: 'm', startedAt: `2026-01-${String(i + 1).padStart(2, '0')}`, event: '', patch: '', bounds: null, teams: [{ id: 'T', name: 'T' }, { id: 'U', name: 'U' }], players: Array.from({ length: 10 }, (_, s) => ({ id: `p${s}`, name: `n${s}`, agent: 'omen', team: s < 5 ? 'T' : 'U' })), rounds: [1, 2, 3].map(n => round({ n, casts: [cast({ s: 5, ab: 'dark-cover', t: 4000, x: 5000, y: 0, dx: -0.62, dy: -0.78 })] })) }) as unknown as Game;
  const refs: GameRef[] = [0, 1, 2, 3].map(i => ({ startedAt: `${i}`, gameNumber: 1, load: () => game(i) })), P = positions(refs, new Map([['m', cs]])), at = new Map([[3, 0], [2, 1], [1, 2], [0, 3]]);
  const me = P.of('p5', 'n5', 'omen', 'U__m', at), of = (step: string): SpotGroup => me.def.find(g => g.step === step)!;
  it('finds the set-up, the crosshair and its reach, and the smoke', () => {
    expect(of('start').rows[0]).toMatchObject({ out: 'A Site', k: 12 }); expect(of('aim').rows[0]).toMatchObject({ out: 'A Site', to: 'A Main', k: 12, m: [32, 32, 32] });
    expect(of('smoke').rows[0]).toMatchObject({ out: 'A Site', t: 4 }); expect(of('smoke').rows[0].seen[0].slice(0, 2)).toEqual([0, 3]);   // newest match, latest round first
  });
  it('compares a set-up spot with the same agent: one of five Omens stands at A', () => expect(of('start').rows[0].usual).toBeCloseTo(0.2, 2));
  it('calls the other side of the same fight a peek', () => expect(P.of('p0', 'n0', 'omen', 'T__m', at).atk.find(g => g.step === 'peek')!.rows[0]).toMatchObject({ out: 'A Main', to: 'A Site' }));
  it('says nothing about a crosshair from a spot seen fewer than 40 times', () => expect(P.lines).toEqual({}));
  it('puts a spot into words, with a forecast only where the habit is their own', () => {
    expect(rowText('aim', of('aim').rows[0])).toBe('A Site → A Main, 32 m'); expect(best(me, 'def', 'start')!.r.out).toBe('A Site');
    const deck = { habits: [{ kind: 'start', who: 'n5', what: 'omen', out: 'A Site', p: 0.6 }] } as unknown as Deck;
    expect(forecastOf(deck, me, 'def', of('start'), of('start').rows[0])!.p).toBe(0.6); expect(forecastOf(deck, me, 'def', of('aim'), of('aim').rows[0])).toBeUndefined();
    expect(personal('def', 'smoke')).toBe(true); expect(personal('atk', 'peek')).toBe(false);
    expect(waysOf({ ways: [{ id: 'aloneDef', value: 0.7, usual: 0.6, rounds: 90, stands: 'high' }, { id: 'smokeAtk', value: 9, usual: 12, rounds: 90, stands: 'low' }] }, 'def')).toEqual([{ name: 'Fights with nobody within 12 m', own: '70%', usual: '60%', stands: 'high' }]);
  });
});
