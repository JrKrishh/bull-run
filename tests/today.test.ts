// The timeout card, on invented data only.
import { describe, expect, it, vi } from 'vitest';
import { trust } from '../prep/today.ts';
import type { Deck, ForecastFile, TodaySpot } from '../src/data.ts';
import { keysOf, lines, now, read, stopped, turns, twice, type Rule } from '../src/today.ts';

const yes = { plan: 0, card: 0, came: 0, rounds: 500, holds: true }, no = { ...yes, holds: false }, again = { early: { came: 0.45, plan: 0.48, rounds: 900 }, late: { came: 0.45, plan: 0.46, rounds: 900 } };
const F = { today: { kinds: { trap: { rule: { last: false, k: [2, 2] }, up: yes, down: yes, again }, op: { rule: { last: true, k: [3, 1] }, up: yes, down: yes, again }, opAtk: { rule: { last: true, k: [2, 1] }, up: yes, down: no, again }, site: { rule: null, up: no, down: no, again } } } } as unknown as ForecastFile;
const deck = { today: { plan: { 'site:A': 0.6, 'site:B': 0.4, opAtk: 0.6, op: 0.1, 'trap:A': 0.2, 'trap:B': 0.7 }, games: [] } } as unknown as Deck;
const spots: TodaySpot[] = [
  { key: 'start:one', kind: 'start', who: 'One', what: 'agent', out: 'A', p: 0.72 },
  { key: 'smoke:two', kind: 'smokeAtk', who: 'Two', what: 'smoke', out: 'B', p: 0.64 },
  { key: 'smoke:three', kind: 'smokeDef', who: 'Three', what: 'smoke', out: 'C', p: 0.51 },
];
const withSpots = { ...F, today: { ...F.today, spots: { after: 3, kinds: { start: { plan: 0.65, came: 0.49, rounds: 100, holds: false }, smoke: { plan: 0.7, came: 0.27, rounds: 100, holds: true } } } } };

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
  it('counts chances and trailing misses without counting unseen rounds', () => {
    const seen = [['start:one', 'smoke:three'], ['!start:one', '!smoke:three'], [], ['!start:one'], ['!start:one', '!smoke:three'], []];
    expect(stopped(spots, withSpots, 'def', seen)).toEqual([
      { spot: spots[0], yes: 1, n: 4, misses: 3, stopped: true },
      { spot: spots[2], yes: 1, n: 3, misses: 2, stopped: false },
    ]);
    expect(stopped(spots, withSpots, 'atk', seen)).toEqual([{ spot: spots[1], yes: 0, n: 0, misses: 0, stopped: false }]);
    expect(stopped(spots, withSpots, 'def', [...seen, ['start:one'], [], ['!start:one']])[0]).toMatchObject({ yes: 2, n: 6, misses: 1, stopped: false });
    expect(stopped(spots, { ...withSpots, today: { ...withSpots.today, spots: { ...withSpots.today.spots, after: 2 } } }, 'def', seen)[1].stopped).toBe(true);
    expect(stopped([], withSpots, 'def', seen)).toEqual([]);
  });
  it('never declares a spot stopped without measured rules', () => {
    const seen = [['!start:one'], ['!start:one'], ['!start:one']];
    expect(stopped(spots, F, 'def', seen)[0]).toMatchObject({ misses: 3, stopped: false });
    expect(stopped(spots, { ...withSpots, today: { ...withSpots.today, spots: null } }, 'def', seen)[0]).toMatchObject({ misses: 3, stopped: false });
    expect(lines(deck, F, 'def', seen, deck.today.plan, spots)).toEqual(lines(deck, F, 'def', seen));
  });
  it('uses the measured wording for each kind and orders changes before leave', () => {
    const seen = [['site:B', '!smoke:two'], ['!smoke:two'], ['site:B', 'opAtk', '!smoke:two']];
    const L = lines(deck, withSpots, 'atk', seen, { ...deck.today.plan, opAtk: 0.1 }, spots);
    expect(L.map(l => l.kind)).toEqual(['change', 'change', 'leave']);
    expect(L[0].text).toContain('Operator');
    expect(L[1]).toEqual({ kind: 'change', text: 'Stop expecting the first smoke of Two from B.', why: 'Not there the last 3 times. After that they were back 27% of the time; the plan said 64%.' });
    const defSeen = Array.from({ length: 3 }, () => ['!start:one', '!smoke:three']);
    const def = lines(deck, withSpots, 'def', defSeen, deck.today.plan, spots);
    expect(def.find(l => l.text.includes('One'))).toEqual({ kind: 'change', text: 'Do not count on One at A any more.', why: 'Not there the last 3 times. After that they were back 49% of the time; the plan said 72%.' });
    expect(def.find(l => l.text.includes('Three'))?.text).toBe('Stop expecting the first smoke of Three from C.');
    const other = { ...withSpots, today: { ...withSpots.today, spots: { ...withSpots.today.spots, kinds: { start: { ...withSpots.today.spots.kinds.start, holds: true }, smoke: { ...withSpots.today.spots.kinds.smoke, holds: false } } } } };
    expect(lines(deck, other, 'def', defSeen, deck.today.plan, spots).find(l => l.text.includes('One'))?.text).toBe('Stop expecting One to set up at A.');
    expect(lines(deck, other, 'atk', seen, deck.today.plan, spots).find(l => l.text.includes('Two'))?.text).toBe('Do not count on Two at B any more.');
  });
  it('ticks each place through three states and replays only the past match places', async () => {
    vi.stubGlobal('document', { getElementById: () => null }); vi.stubGlobal('localStorage', { getItem: () => null });
    try {
      const { timeoutTab, bindTimeout } = await import('../src/timeout.ts');
      const current = { ...spots[1], key: 'smoke:two|ability' }, past = { ...spots[1], key: 'smoke:past|ability', who: 'Past', p: 0.31 };
      const d = { ...deck, team: { id: 'test' }, map: 'test', games: [{ opp: 'Other', date: '2026-01-01' }], today: { ...deck.today, spots: [current], games: [{ before: {}, spots: [past], tape: [[1, 'atk', ['!smoke:past|ability']], [2, 'atk', ['!smoke:past|ability']], [3, 'atk', ['!smoke:past|ability']]] }] } } as unknown as Deck;
      const f = { ...withSpots, today: { ...withSpots.today, kinds: { ...withSpots.today.kinds, fake: F.today.kinds.site, split: F.today.kinds.site, lurk: F.today.kinds.site, first: F.today.kinds.site, opSpot: F.today.kinds.site }, pause: { early: { points: 0, se: 0 }, late: { points: 0, se: 0 }, n: 1 } } };
      const plan = { calls: [] } as unknown as import('../src/gameplan.ts').Plan;
      const add = { dataset: {}, onclick: () => {} }, tick = { dataset: { tick: '0|smoke:two|ability', spot: '' }, onclick: () => {} }, siteA = { dataset: { tick: '0|site:A' }, onclick: () => {} }, siteB = { dataset: { tick: '0|site:B' }, onclick: () => {} }, select = { value: '-1', onchange: () => {} };
      const box = { querySelectorAll: (q: string) => q === '[data-add]' ? [add] : q === '[data-tick]' ? [tick, siteA, siteB] : [], querySelector: () => select } as unknown as HTMLElement;
      const render = () => timeoutTab(d, f, plan); bindTimeout(box, d, () => {}, () => {}, () => {});
      expect(render()).toContain('First smoke of Two from B'); expect(render()).toContain('second click');
      add.onclick(); expect(render()).toContain('data-tick="0|smoke:two|ability" data-spot'); expect(render()).toContain('round 1, unseen');
      tick.onclick(); expect(render()).toContain('round 1, there'); expect(render()).toContain('1 of 1');
      tick.onclick(); expect(render()).toContain('class="tick no"'); expect(render()).toContain('round 1, not there'); expect(render()).toContain('0 of 1');
      tick.onclick(); expect(render()).toContain('round 1, unseen');
      siteA.onclick(); siteB.onclick(); expect(render()).toContain('data-tick="0|site:A"  aria-label="Hit A, round 1" aria-pressed="false"'); expect(render()).toContain('data-tick="0|site:B"  aria-label="Hit B, round 1" aria-pressed="true"');
      select.value = '0'; select.onchange(); expect(render()).toContain('First smoke of Past from B'); expect(render()).not.toContain('First smoke of Two from B');
      add.onclick(); add.onclick(); add.onclick(); const replay = render();
      expect(replay).toContain('stopped'); expect(replay).toContain('31%'); expect(replay).toContain('Stop expecting the first smoke of Past from B.'); expect(replay).toContain('data-tick="0|smoke:past|ability" data-spot disabled aria-label="First smoke of Past from B, round 1, not there"'); expect(replay).toContain('The plan column is what the app expected before this match');
      delete (d.today.games[0] as Partial<typeof d.today.games[0]>).spots; expect(render()).not.toContain('First smoke of Two from B'); expect(render()).not.toContain('First smoke of Past from B');
      select.value = '-1'; select.onchange(); delete (d.today as Partial<typeof d.today>).spots; expect(render()).not.toContain('First smoke of Two from B'); expect(render()).not.toContain('second click');
    } finally { vi.unstubAllGlobals(); }
  });
});

describe('how far today may be trusted', () => {
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // Each match has its own mood (it does it nearly always or nearly never), or none at all.
  const obs = (mood: boolean) => Array.from({ length: 1000 }, (_, gi) => { const p = mood ? (rnd() < 0.4 ? 0.9 : 0.1) : 0.42, out = []; let y = 0, was = false; for (let n = 0; n < 8; n++) { const v = rnd() < p ? 1 : 0; if (n) out.push({ gi, plan: 0.42, yes: y, n, last: was, run: false, v }); y += v; was = v === 1; } return out; }).flat();
  it('trusts today when matches differ', () => { const t = trust(obs(true), 1000); expect(t.rule).toMatchObject({ last: false }); expect(t.up.holds).toBe(true); expect(t.up.came).toBeGreaterThan(0.6); });
  it('ignores today when they do not', () => { const t = trust(obs(false), 1000); expect(t.rule).toBeNull(); expect(t.gain).toBe(0); });
});
