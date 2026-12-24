// Next-match forecasts, counters and the match-day test, on invented data only.
import { describe, expect, it } from 'vitest';
import { counters, logistic, type Hit } from '../prep/counter.ts';
import { expect as forecastOf, forecast, heldGames, SETTINGS } from '../prep/forecast.ts';
import type { Game, Round } from '../prep/extract.ts';
import type { Deck, Drill, Habit } from '../src/data.ts';
import { habitText, practiceDeck, sortHabits } from '../src/habits.ts';
import { formFor, forms, gain } from '../src/matchday.ts';

const counts = (o: Record<string, number>) => new Map(Object.entries(o));

describe('what to expect next match', () => {
  const league = counts({ A: 50, B: 50 });
  it('says nothing on fewer than five rounds', () => expect(forecastOf([counts({ A: 4 })], league, SETTINGS.look)).toBeNull());
  it('pulls a perfect record toward what every team does', () => {
    const f = forecastOf([counts({ A: 3 }), counts({ A: 3 })], league, SETTINGS.look)!;
    expect(f.k / f.n).toBe(1); expect(f.p).toBeGreaterThan(0.5); expect(f.p).toBeLessThan(0.65);
  });
  it('trusts the newest matches most', () => {
    const old = [counts({ A: 6 }), counts({ B: 5 })], fresh = [counts({ B: 5 }), counts({ A: 6 })], set = SETTINGS.start;
    expect(forecastOf(fresh, league, set)!.p).toBeGreaterThan(forecastOf(old, league, set)!.p);
  });
  it('never uses a match to forecast itself', () => {
    // One defender stands at A in five matches, then at B: the forecast before the sixth must still say A.
    const cs = [{ name: 'A Site', sup: 'A', x: 0, y: 0 }, { name: 'B Site', sup: 'B', x: 9000, y: 0 }];
    const game = (i: number, x: number): Game => ({
      seriesId: `${i}`, gameNumber: 1, map: 'm', startedAt: `2026-01-0${i}`, event: '', patch: '', bounds: null as any,
      teams: [{ id: 'T', name: 'T' }, { id: 'U', name: 'U' }], players: [{ id: 'p', name: 'p', agent: 'sage', team: 'T' }],
      rounds: [2, 3].map(n => ({ n, fe: 0, len: 9e4, atk: 'U', win: 'T', winType: null, snaps: [[3000, x, 0]], casts: [], kills: [], plant: null, defuse: null, load: [4000], gun: ['vandal'], hits: [], spike: [] }) as unknown as Round),
    }) as unknown as Game;
    const games = [0, 0, 0, 0, 0, 9000].map((x, i) => ({ startedAt: `${i}`, gameNumber: 1, load: () => game(i + 1, x) }));
    const h = forecast(games, new Map([['m', cs]]), new Map()).habits.get('T__m')!.find(q => q.kind === 'start')!;
    expect(heldGames(6)).toBe(2);
    expect(h.before!.out).toBe('A Site'); expect(h.before!.n).toBe(8);     // four matches, not six
    expect(h.then).toEqual({ hit: 2, of: 4 });
    expect(h.p).toBeLessThan(h.before!.p);
  });
});

describe('what went with stopping hits', () => {
  // Deterministic noise: an effect of +1 on factor 0, none anywhere else.
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const made: Hit[] = Array.from({ length: 6000 }, (_, i) => { const x = [...Array.from({ length: 6 }, () => Math.round(rnd() * 2) - 1), 1, rnd(), rnd()]; return { early: i < 4000, win: rnd() < 1 / (1 + Math.exp(0.3 - x[0])) ? 1 : 0, x, firstKill: null }; });
  it('recovers a known effect', () => { const { w } = logistic(made.map(h => h.x), made.map(h => h.win)); expect(w[0]).toBeGreaterThan(0.85); expect(w[0]).toBeLessThan(1.15); expect(Math.abs(w[1])).toBeLessThan(0.12); });
  it('calls it "holds" only when both periods show it', () => { const c = counters(made)!; expect(c.factors[0].verdict).toBe('holds'); expect(c.factors.slice(1).every(f => f.verdict !== 'holds')).toBe(true); });
  it('stays silent on too few hits', () => expect(counters(made.slice(0, 200))).toBeNull());
});

const habit = (o: Partial<Habit>): Habit => ({ kind: 'start', who: 'Ana', what: 'sage', out: 'A Site', k: 8, n: 10, maps: 4, p: 0.5, usual: 0.45, x: 0, y: 0, before: null, then: null, ...o });
describe('the match card', () => {
  it('splits habits into steady, their own, and only strong on paper', () => {
    const steady = habit({ p: 0.8 }), own = habit({ p: 0.5, usual: 0.2 }), fades = habit({ p: 0.5 }), dull = habit({ k: 4, p: 0.4 });
    expect(sortHabits([dull, fades, own, steady])).toEqual({ bank: [steady], own: [own], fades: [fades] });
  });
  it('reads as a sentence', () => expect(habitText(habit({ kind: 'look', what: 'utility toward B', who: undefined, out: 'B' }))).toBe('With most early utility going toward B, they go B'));
});

const drill = (game: number, n: number, type: Drill['type'], right: boolean) => ({ game, n, type, right }) as unknown as Drill;
const types: Drill['type'][] = ['site', 'aim', 'next'];
const deck = { held: 2, habits: [], drills: [0, 1, 2, 3].flatMap(g => Array.from({ length: 24 }, (_, i) => drill(g, i, types[i % 3], i % 2 === 0))) } as unknown as Deck;
describe('the match-day test', () => {
  const [a, b] = forms(deck, types, d => (d as any).right);
  it('makes two sets from the latest games only, with no round in both', () => {
    expect(a.length).toBe(10); expect(b.length).toBe(10);
    expect([...a, ...b].every(d => d.game < 2)).toBe(true);
    expect(new Set([...a, ...b].map(d => `${d.game}:${d.n}`)).size).toBe(20);
  });
  it('gives both sets the same kinds of drills, as hard for the model', () => {
    const make = (s: Drill[]) => s.map(d => `${d.type}${(d as any).right}`).sort();
    expect(make(a)).toEqual(make(b));
  });
  it('keeps those games out of practice', () => expect(practiceDeck(deck).drills.every(d => d.game >= 2)).toBe(true));
  it('gives each player the other set the second time', () => { for (const p of ['x', 'y', 'zed']) expect(formFor(p, 0)).not.toBe(formFor(p, 1)); });
  it('does not call a small change real', () => {
    const t = (right: number) => ({ at: 0, right, of: 10, model: 0, modelOf: 0 });
    expect(gain([[t(4), t(6)]])!.real).toBe(false);
    expect(gain(Array.from({ length: 5 }, () => [t(4), t(7)] as any))!.real).toBe(true);
  });
});
