import { describe, expect, it } from 'vitest';
import type { After } from '../src/after.ts';
import { again, next, ofKey, opener, ways, type AgentsCheck, type Person, type Used, type UsedFile } from '../src/agents.ts';
import type { Deck, ForecastFile } from '../src/data.ts';
import { buildPack, plainPlan, problems } from '../src/gameplan.ts';

const check = { again: [{ run: 1, early: 0.75, late: 0.68, n: 90 }, { run: 4, early: 0.83, late: 0.81, n: 50 }], first: { claims: 9, rounds: 90, said: 0.6, early: 0.42, late: 0.39 } } as unknown as AgentsCheck;
const person = (o: Partial<Person> = {}): Person => ({ id: '1', name: 'Zed', maps: 9, characters: [], picks: { m: ['jett', 'sova', 'sova', 'sova', 'sova'] }, buys: [], ...o });
/** One recon bolt a round from (x, 0), aimed along x. */
const bolt = (n: number, x = 0, o: Partial<Record<number, unknown>> = {}): Used => Object.assign([0, 'sova', 'recon-bolt', 'def', 'open', '', 0, n, 1500, 1.5, x, 0, 1, 0, null, null], o) as Used;
const file = (used: Used[], of = 10): UsedFile => ({ games: [{ id: 's1', n: 1, date: 'd', team: { id: 'Foes', name: 'Foes' }, opp: 'x' }], used, of: { [ofKey(0, 'sova', 'def', 'open', '')]: of } });

describe('who they pick and what they do with it', () => {
  it('counts how often the same pick came running, and says what that was worth later', () => {
    expect(next(person(), 'm', check)).toEqual({ agent: 'sova', run: 4, maps: 5, p: 0.81 });
    expect(next(person({ picks: { m: ['sova', 'jett'] } }), 'm', check)).toMatchObject({ agent: 'jett', run: 1, p: 0.68 }); expect(next(person(), 'other', check)).toBeNull();
  });
  it('puts uses from one place and one direction together, a round once', () => {
    const l = ways(file([bolt(1), bolt(1, 50), bolt(2, 100), bolt(3, 5000), bolt(4, 0, { 12: -1 })]), { who: 0, agent: 'sova', side: 'def', phase: 'open' });
    expect(l.map(w => w.k)).toEqual([2, 1, 1]); expect(l[0].of).toBe(10); expect(l[0].seen.map(s => s[1])).toEqual([2, 1]);
    expect(again(bolt(9, 80), l[0])).toBe(true); expect(again(bolt(9, 80, { 12: -1 }), l[0])).toBe(false); expect(again(bolt(9, 80, { 2: 'shock-bolt' }), l[0])).toBe(false);
  });
  it('calls it an opener only when it was in half of the rounds, and never a smoke or a trap', () => {
    const w = ways(file([1, 2, 3, 4, 5].map(n => bolt(n))), { who: 0, agent: 'sova', side: 'def', phase: 'open' })[0];
    expect(opener(w)).toBe(true); expect(opener({ ...w, of: 11 })).toBe(false); expect(opener({ ...w, k: 4, of: 4 })).toBe(false); expect(opener({ ...w, ab: 'dark-cover' })).toBe(false); expect(opener({ ...w, ab: 'trapwire' })).toBe(false);
  });
});

describe('what the plan takes from it', () => {
  const cs = [{ name: 'A Main', sup: 'A', x: 0, y: 0 }, { name: 'B Main', sup: 'B', x: 9000, y: 0 }, { name: 'B Site', sup: 'B', x: 9000, y: 3000 }];
  const them = { team: { id: 'Foes', name: 'Foes' }, map: 'm', games: [{ seriesId: 's1', gameNumber: 1 }], hits: [], style: {}, roster: [{ name: 'Zed', agent: 'sova' }], habits: [], roles: [], review: [], ways: [] } as unknown as Deck;
  const F = { routes: { m: {} }, advice: { follow: [], plays: [] } } as unknown as ForecastFile, use = (o: object) => ({ ab: 'shock-bolt', side: 'def', phase: 'open', k: 20, n: 40, usual: 0.2, expect: 0.4, stands: true, at: 2, usualAt: 2, ...o });
  const people = { five: [person({ characters: [{ agent: 'sova', use: [use({}), use({ ab: 'owl-drone', stands: false })] }, { agent: 'jett', use: [use({ ab: 'updraft', expect: 0.9 })] }] as unknown as Person['characters'] }), person({ id: '2', name: 'Gone' })] }, used = file([1, 2, 3, 4, 5, 6].map(n => bolt(n)));
  const lob = (p: number) => ({ p, s: 0, ab: 'shock-bolt', t: 30000, from: [9000, 0, 0], d: [0, 1, 1], air: 2, to: [9000, 3000], how: 'seen', on: true, tap: 500, hurt: 10, kills: 0, went: null }), plant = (n: number) => ({ g: 0, n, atk: 0, won: 1, s: 0, site: 'B', x: 9000, y: 3000, at: 60000, taps: [], end: 'exploded', left: [2, 2], hold: [] });
  const after = { teams: {}, games: [{ id: 's1', n: 1, date: 'd', patch: '', teams: ['Foes', 'Us'], names: ['Zed', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'], agents: [] }], plants: [plant(1), plant(2), plant(3), plant(4)], throws: [lob(0), lob(1), lob(2)], check: { land: { n: 9, early: 1.6, middle: 3.4, late: 6.2 }, stay: { on: 10, hurt: 8, off: 10, offHurt: 4 }, worth: { n: 9, won: 0.7, usual: 0.68 } } } as unknown as After;
  const K0 = buildPack(them, null, 'Us', { callouts: cs } as any, F), K = buildPack(them, null, 'Us', { callouts: cs } as any, F, null, { people, used, check, after }), ev = (k: string) => K.evidence.find(e => e.key === k);
  it('says who will most likely be picked, the opener, and what they use more, only for players still there', () => {
    expect(ev('picks')!.text).toMatch(/Zed Sova \(4 times in a row\)\. .*81% of the time in later matches/); expect(K.evidence.some(e => e.text.includes('Gone'))).toBe(false);
    expect(ev('open:Zed:recon-bolt')).toMatchObject({ phase: 'attack', p: 0.39, spot: { name: 'A Main' } }); expect(ev('open:Zed:recon-bolt')!.seen).toHaveLength(6); expect(ev('open:Zed:recon-bolt')!.text).toMatch(/6 of 10 rounds so far.*39%/);
    expect(ev('use:Zed:shock-bolt')).toMatchObject({ phase: 'attack', vs: '40%, others 20%' }); expect(K.evidence.some(e => /owl-drone|updraft/.test(e.key))).toBe(false);
  });
  it('says where throws at the spike came from, as a count, and when one comes down', () => {
    expect(ev('throw:B')!.text).toBe('After planting B, they threw Shock Bolt at the spike from B Main in 3 of 4 rounds (Zed 3 times).'); expect(ev('throw:B')!.odd).toBeUndefined(); expect(ev('land')!.text).toMatch(/3\.4 seconds later.*80%.*40%/);
    expect(buildPack(them, null, 'Us', { callouts: cs } as any, F, null, { after: { ...after, throws: after.throws.slice(0, 2) } }).evidence.some(e => /^(?:throw|land)/.test(e.key))).toBe(false);
  });
  it('says a nanoswarm lay there, not that it was thrown at a defuse', () => {
    const l = buildPack(them, null, 'Us', { callouts: cs } as any, F, null, { after: { ...after, throws: after.throws.map(t => ({ ...t, ab: 'nanoswarm' })) } }).evidence; expect(l.map(e => e.key)).toContain('swarm:B'); expect(l.find(e => e.key === 'swarm:B')!.text).toBe('After planting B, they had a Nanoswarm at the spike in 3 of 4 rounds (Zed in 3).'); expect(l.some(e => /^(?:throw|land)/.test(e.key))).toBe(false);
  });
  it('turns them into calls that pass the checker, gives the AI no numbers, and moves no older line', () => {
    const calls = plainPlan(K).calls, titles = calls.map(c => c.title); expect(titles).toContain('Know what opens the round'); expect(titles).toContain('Before you defuse, think of the throw'); for (const c of calls) expect(problems(K, c)).toEqual([]);
    expect(K.evidence.every(e => e.group !== 'them' || !/\d/.test(e.brief))).toBe(true); for (const e of K0.evidence) expect(ev(e.key)!.id).toBe(e.id);
  });
});
