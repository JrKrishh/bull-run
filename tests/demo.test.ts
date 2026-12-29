// The judges' demo may carry only its own matches: what leaves the full data, on invented rounds.
import { describe, expect, it } from 'vitest';
import { fewAfter, fewMoments, fewUsed, fewUtility } from '../prep/demo.ts';
import { often, type After } from '../src/after.ts';
import { ofKey, ways, type Used, type UsedFile } from '../src/agents.ts';
import { ROW, type MomentRound, type Moments } from '../src/moments.ts';
import { playbook } from '../src/playbook.ts';
import { abilitiesOf, ABILITIES, operator, type Utility } from '../src/utility.ts';

const cs = [{ name: 'A Site', sup: 'A', x: 0, y: 0 }, { name: 'B Site', sup: 'B', x: 5000, y: 0 }];

describe('positions in the demo', () => {
  const at: number[] = [], rounds: MomentRound[] = [];
  for (let g = 0; g < 4; g++) for (let n = 1; n <= 2; n++) { const from = at.length / ROW; for (let s = 0; s < 3; s++) at.push(s, ...Array(ROW - 1).fill(10 * g + n)); rounds.push({ g, n, atk: `t${g}`, def: 'd', win: 1, site: 'A', hit: 30, from, k: 3 }); }
  const M: Moments = { min: { x: 0, y: 0 }, games: [0, 1, 2, 3].map(g => [`s${g}`, 1, `2026-01-0${g + 1}`]), teams: { t0: 'T0', t1: 'T1', t2: 'T2', t3: 'T3', d: 'D' }, rounds, at: Uint8Array.from(at) }, few = fewMoments(M, new Set(['s1-1', 's3-1']));
  it('keeps the packed matches whole and in their place', () => {
    expect(few.games.map(g => g[0])).toEqual(['', 's1', '', 's3']); expect(few.rounds.map(r => [r.g, r.n])).toEqual([[1, 1], [1, 2], [3, 1], [3, 2]]);
    for (const r of few.rounds) { const o = M.rounds.find(q => q.g === r.g && q.n === r.n)!; expect([...few.at.subarray(r.from * ROW, (r.from + r.k) * ROW)]).toEqual([...M.at.subarray(o.from * ROW, (o.from + o.k) * ROW)]); }
  });
  it('carries nothing of the others', () => { expect(few.at).toHaveLength(4 * 3 * ROW); expect(Object.keys(few.teams).sort()).toEqual(['d', 't1', 't3']); expect(JSON.stringify(few.games)).not.toMatch(/s0|s2|01-01|01-03/); });
});

describe('the playbook in the demo', () => {
  const names = Object.keys(ABILITIES), five = ['sova', 'omen', 'breach', 'viper', 'jett'], rows: number[][] = [];
  const full: Utility = { teams: { T: 'T', U: 'U', V: 'V', W: 'W' }, abilities: names, games: [], rounds: [], fights: [], casts: new Int16Array(0) };
  ([['T', 'U'], ['V', 'W'], ['T', 'U'], ['V', 'W']] as [string, string][]).forEach((teams, g) => {
    full.games.push({ id: `s${g}`, n: 1, date: `2026-01-1${g}`, patch: g > 1 ? '12.1' : '12.0', teams, names: teams.flatMap(t => [1, 2, 3, 4, 5].map(i => `${t}${i}`)), agents: [...five, ...five] });
    for (let n = 1; n <= (teams[0] === 'T' ? 8 : 30); n++) { const r = full.rounds.length; full.rounds.push({ g, n, atk: 0, buy: [n === 1 ? 'pistol' : 'full', 'full'], op: [n % 2 || teams[0] === 'V' ? 4 : -1, -1], site: 'A', won: 1 }); if (teams[0] === 'T' ? n % 2 : n < 3) [['recon-bolt', 0, 1], ['dark-cover', 1, 3], ['fault-line', 2, 5]].forEach(([ab, s, t]) => rows.push([r, (s as number) | (names.indexOf(ab as string) << 4), (t as number) * 10, 10, 10, 0])); }
  });
  full.fights.push({ r: 0, s: 4, t: 12, x: 0, y: 0, ex: 900, ey: 0, how: 'kill' }); full.stands = full.rounds.flatMap((q, r) => (q.op[0] < 0 ? [] : [{ r, s: 4, x: r, y: 0, at: r % 3 ? 'Mid' : 'A Main' }])); full.casts = Int16Array.from(rows.flat());
  const few = JSON.parse(JSON.stringify({ ...fewUtility(full, new Set(['s0-1', 's2-1']), ['T', 'U'], cs), casts: [] })) as Utility, ask = { side: 'atk' as const, who: null, from: -99, to: 999 };
  it('shows what the full version counts from every match', () => {
    for (const team of ['T', 'U']) for (const pick of [{ last: 16 }, { last: 5 }, {}, { patch: '12.0' }]) for (const buy of ['all', 'full', 'pistol'] as const) {
      const q = { ...ask, team, buy, ...pick }, same = (a: unknown, b: unknown) => expect(a).toEqual(JSON.parse(JSON.stringify(b)));
      same(playbook(few, q), playbook(full, q)); same(operator(few, q, cs), operator(full, q, cs)); same(abilitiesOf(few, q, 'recon'), abilitiesOf(full, q, 'recon')); same(abilitiesOf(few, q, 'smoke'), abilitiesOf(full, q, 'smoke'));
    }
    expect(operator(few, { ...ask, team: 'T', buy: 'all' }, cs).setups.map(s => s.name).sort()).toEqual(['A Main', 'Mid']);
    expect(playbook(few, { ...ask, team: 'T' }).plays[0].usual).toBeGreaterThan(0); expect(abilitiesOf(few, { ...ask, team: 'T', buy: 'all' }, 'recon')[0].spots[0].usual).toBeGreaterThan(0);
  });
  it('carries nothing of the others', () => {
    const { ready, ...rest } = few, text = JSON.stringify(rest); expect(few.casts).toHaveLength(0); expect(few.fights).toEqual([]); expect(ready).toBeTruthy(); expect(text).not.toMatch(/"[VW]\d?"/); expect(text).not.toMatch(/"s[13]"/); expect(few.rounds).toHaveLength(full.rounds.length);
    expect(few.rounds.filter(r => few.games[r.g].id)).toEqual(full.rounds.filter(r => full.games[r.g].teams[0] === 'T'));
  });
});

describe('characters and throws in the demo', () => {
  const used = [1, 2, 3].flatMap(n => [0, 1].map(g => [0, 'sova', 'recon-bolt', 'def', 'in', n === 3 ? 'B' : 'A', g, n, 1000, 1, 0, 0, 1, 0, null, null])) as unknown as Used[], games = [0, 1].map(g => ({ id: `s${g}`, n: 1, date: 'd', team: { id: 'T', name: 'T' }, opp: 'x' }));
  const F: UsedFile = { games, used, of: Object.fromEntries(['A', 'B', ''].map(s => [ofKey(0, 'sova', 'def', 'in', s), 9])) }, few = JSON.parse(JSON.stringify(fewUsed(F, new Set(['s1-1']), ['A', 'B']))) as UsedFile;
  it('answers every question as the full file does, with only the packed rounds to watch', () => {
    for (const site of [undefined, 'A', 'B']) { const q = { who: 0, agent: 'sova', side: 'def' as const, phase: 'in' as const, site }, a = ways(F, q), b = ways(few, q); expect(a.length).toBeGreaterThan(0); expect(b.map(w => ({ ...w, seen: [] }))).toEqual(a.map(w => ({ ...w, seen: [] }))); expect(b.flatMap(w => w.seen).every(s => s[0] === 1)).toBe(true); }
    expect(few.used).toEqual([]); expect(few.games[0].id).toBe(''); expect(ways(few, { who: 0, agent: 'jett', side: 'def', phase: 'in' })).toEqual([]);
  });
  it('takes only the packed plants, and what was thrown at them', () => {
    const plant = (g: number) => ({ g, n: 1, atk: 0, site: 'A', x: 0, y: 0 }), A = { teams: { T: 'T', U: 'U', V: 'V' }, games: [{ id: 's0', n: 1, teams: ['T', 'U'] }, { id: 's1', n: 1, teams: ['T', 'V'] }], plants: [plant(0), plant(1), plant(1)], throws: [{ p: 0, ab: 'a' }, { p: 2, ab: 'b' }], check: { burn: {} } } as unknown as After, q = fewAfter(A, new Set(['s1-1']), []);
    expect(q.games.map(g => g.id)).toEqual(['s1']); expect(q.plants.map(p => p.g)).toEqual([0, 0]); expect(q.throws).toEqual([{ p: 1, ab: 'b' }]); expect(Object.keys(q.teams)).toEqual(['T', 'V']); expect(q.check).toBe(A.check);
  });
  it('keeps how rare throws are here, and what its own players do on other maps', () => {
    const A = { teams: { T: 'T', V: 'V' }, games: [0, 1].map(g => ({ id: `s${g}`, n: 1, teams: ['T', 'V'], names: [...'abcdefghij'], agents: [] })), plants: [0, 1].map(g => ({ g, n: 1, atk: 0, site: 'A', x: 3000, y: 0, at: 0 })), throws: [{ p: 0, s: 0, ab: 'snake-bite', t: 5000, from: [0, 0, 0], on: true }], check: { burn: {} }, own: { T: [['a', 'snake-bite', 'pearl', 4], ['old', 'snake-bite', 'pearl', 2]], V: [['f', 'snake-bite', 'haven', 1]] } } as unknown as After, q = fewAfter(A, new Set(['s1-1']), ['T']);
    expect(often(A, null)).toEqual([1, 2]); expect(often(q, null)).toEqual([1, 2]); expect(often(q, 'T')).toEqual([0, 1]); expect(q.own).toEqual({ T: [['a', 'snake-bite', 'pearl', 4]] });
  });
  it('brings the places things are thrown from, counted from every match, but no names and rounds of others', () => {
    const plant = (g: number) => ({ g, n: 1, atk: 0, site: 'A', x: 3000, y: 0, at: 40000 }), hit = (p: number, s: number, x: number) => ({ p, s, ab: 'snake-bite', t: 5000, from: [x, 0, 0], air: 1, how: 'flight', on: true, tap: null, hurt: 0 }), game = (id: string, a: string, names: string) => ({ id, n: 1, teams: [a, 'V'], names: [...names], agents: [] });
    const A = { teams: {}, games: [game('s0', 'U', 'pqrstfghij'), game('s1', 'T', 'abcdefghij')], plants: [plant(0), plant(1)], throws: [hit(0, 0, 0), hit(1, 0, 100), hit(1, 1, 1500), hit(0, 2, 9000)], check: { burn: {} } } as unknown as After, q = fewAfter(A, new Set(['s1-1']), ['T']);
    expect(q.ready!.plants).toEqual({ A: 2 }); expect(q.ready!.places.map(p => [p.n, p.who, p.seen, p.show.p])).toEqual([[2, [['', 1], ['a', 1]], [[0, 1, 45000]], 0], [1, [['b', 1]], [[0, 1, 45000]], 0]]);
    expect(JSON.stringify(q)).not.toMatch(/"[pqrst]"[,\]]/);
  });
});
