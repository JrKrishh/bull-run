// The timeout card, on invented data only.
import { describe, expect, it } from 'vitest';
import { trust } from '../prep/today.ts';
import type { Deck, ForecastFile } from '../src/data.ts';
import { keysOf, lines, now, read, turns, twice, type Rule } from '../src/today.ts';

const yes = { plan: 0, card: 0, came: 0, rounds: 500, holds: true }, no = { ...yes, holds: false }, again = { early: { came: 0.45, plan: 0.48, rounds: 900 }, late: { came: 0.45, plan: 0.46, rounds: 900 } };
const F = { today: { kinds: { trap: { rule: { last: false, k: [2, 2] }, up: yes, down: yes, again }, op: { rule: { last: true, k: [3, 1] }, up: yes, down: yes, again }, opAtk: { rule: { last: true, k: [2, 1] }, up: yes, down: no, again }, site: { rule: null, up: no, down: no, again } } } } as unknown as ForecastFile;
const deck = { today: { plan: { 'site:A': 0.6, 'site:B': 0.4, opAtk: 0.6, op: 0.1, 'trap:A': 0.2, 'trap:B': 0.7 }, games: [] } } as unknown as Deck;

describe('the timeout card', () => {
  const all = (k: number): Rule => ({ last: false, k: [k, k] }), last: Rule = { last: true, k: [3, 1] };
  it('counts all of today, only the last round, or nothing', () => {
    expect(now(0.4, all(2), 2, 2, true)).toBeCloseTo(0.7); expect(now(0.4, null, 9, 9, true)).toBe(0.4); expect(now(0.4, all(2), 0, 0, false)).toBe(0.4);
    expect(now(0.1, last, 1, 5, true)).toBeCloseTo(0.55); expect(now(0.6, last, 4, 5, false)).toBeCloseTo(0.45);
  });
  it('puts the same rule in words for paper', () => {
    expect(turns(0.1, all(3))).toBe('Expect it at 3 of 3 or 4 of 5'); expect(turns(0.7, all(2))).toBe('Drop it at 0 of 1 or 1 of 3'); expect(turns(0.4, null)).toBe('');
    expect(turns(0.1, last)).toBe('Seen last round: expect it'); expect(turns(0.6, last)).toBe('Not seen last round: drop it'); expect(turns(0.9, last)).toBe('');
    for (const plan of [0.05, 0.3, 0.49, 0.5, 0.65, 0.95]) for (const k of [1.5, 2, 3]) for (const [, y, n] of turns(plan, all(k)).matchAll(/(\d) of (\d)/g)) expect(now(plan, all(k), +y, +n, true) >= 0.5).toBe(plan < 0.5);
  });
  it('knows which side each thing belongs to', () => { expect(keysOf(deck, 'atk')).toEqual(['site:A', 'site:B', 'opAtk']); expect(keysOf(deck, 'def')).toEqual(['op', 'trap:A', 'trap:B']); });
  it('changes its mind on traps and the Operator, only in a direction that held', () => {
    const L = read(deck, F, 'def', [['op'], ['op'], ['op', 'trap:A']]), of = (k: string) => L.find(l => l.key === k)!;
    expect(of('op').turn).toBe('up'); expect(of('trap:B').turn).toBe('down'); expect(of('trap:A').turn).toBeNull();
    expect(read(deck, F, 'atk', [[], [], []]).find(l => l.key === 'opAtk')).toMatchObject({ turn: null });   // dropping it was wrong too often
  });
  it('never moves a site, and says so after two hits running', () => {
    const seen = [['site:B'], [], ['site:B']]; expect(twice(seen)).toBe('B'); expect(twice([['site:B'], ['site:A']])).toBeNull();
    expect(read(deck, F, 'atk', seen).find(l => l.key === 'site:B')).toMatchObject({ now: 0.4, turn: null });
    expect(lines(deck, F, 'atk', seen).map(l => l.kind)).toEqual(['leave']);
  });
});

describe('how far today may be trusted', () => {
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // Each match has its own mood (it does it nearly always or nearly never), or none at all.
  const obs = (mood: boolean) => Array.from({ length: 1000 }, (_, gi) => { const p = mood ? (rnd() < 0.4 ? 0.9 : 0.1) : 0.42, out = []; let y = 0, was = false; for (let n = 0; n < 8; n++) { const v = rnd() < p ? 1 : 0; if (n) out.push({ gi, plan: 0.42, yes: y, n, last: was, run: false, v }); y += v; was = v === 1; } return out; }).flat();
  it('trusts today when matches differ', () => { const t = trust(obs(true), 1000); expect(t.rule).toMatchObject({ last: false }); expect(t.up.holds).toBe(true); expect(t.up.came).toBeGreaterThan(0.6); });
  it('ignores today when they do not', () => { const t = trust(obs(false), 1000); expect(t.rule).toBeNull(); expect(t.gain).toBe(0); });
});
