// Next-match forecasts, measured advice, the game plan with its checker, and the match-day test, on invented data only.
import { describe, expect, it } from 'vitest';
import { expect as forecastOf, forecast, heldGames, SETTINGS } from '../prep/forecast.ts';
import type { Game, Round } from '../prep/extract.ts';
import { judge, review, rules, within, type Row } from '../prep/plays.ts';
import { held, lean, type Seen } from '../prep/style.ts';
import type { Deck, Drill, ForecastFile, NookFile, Habit } from '../src/data.ts';
import { buildPack, complete, different, goodIdea, ideaFor, plainPlan, problems, search, vague } from '../src/gameplan.ts';
import { answer, ASKED, type Writer } from '../src/coach.ts';
import { practiceDeck } from '../src/habits.ts';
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

describe('measuring advice', () => {
  // Deterministic noise. Play "gap" is worth +20 points, "fake" nothing; some matches are simply easier to win.
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const rows: Row[] = Array.from({ length: 9000 }, (_, i) => { const m = Math.floor(i / 10), easy = (m % 5) / 10, gap = rnd() < 0.3 + easy ? 1 : 0, fake = rnd() < 0.5 ? 1 : 0; return { g: `${m}`, gi: m, n: i % 10, map: 'm', atk: 'T', def: 'U', early: m < 600, win: rnd() < 0.2 + easy + 0.2 * gap ? 1 : 0, c: [0, rnd(), rnd()], x: { gap, fake } }; });
  it('finds what a play is worth inside a match, not across easy and hard ones', () => { const { w } = within(rows, [r => r.x.gap!], r => r.win); expect(w[0]).toBeGreaterThan(17); expect(w[0]).toBeLessThan(23); });
  it('calls it "holds" only when both periods show it, and checks the plan on the later one', () => {
    const J = judge({ hit: rows, plant: [], early: [], first: [], duel: [] })!, of = (id: string) => J.plays.find(p => p.id === id)!;
    expect(of('gap').verdict).toBe('holds'); expect(of('fake').verdict).not.toBe('holds');
    expect(J.follow[0].plays).toContain('gap'); expect(J.follow[0].points).toBeGreaterThan(12);
  });
  it('looks back at a team: how often it kept a rule, and the rounds it lost without it, newest first', () => {
    const all = { hit: rows, plant: [], early: [], first: [], duel: [] }, gap = rules(all).find(r => r.id === 'gap')!;
    expect(gap.verdict).toBe('holds'); expect(gap.early).toBeGreaterThan(16);
    const last = new Map([[899, 0], [898, 1]]), mine = rows.filter(r => r.gi >= 898), R = review(all.hit.every(r => r.p) ? all : { ...all, hit: rows.map(r => ({ ...r, p: [1, 2] as [number, number] })) })('T', 'm', last).find(r => r.id === 'gap')!;
    expect(R.n).toBe(20); expect(R.kept).toBe(mine.filter(r => r.x.gap === 1).length);
    expect(R.lost.length).toBe(mine.filter(r => r.x.gap === 0 && !r.win).length); expect(R.lost.map(l => l[0])).toEqual(R.lost.map(l => l[0]).sort());
  });
  it('stays silent on too few hits', () => expect(judge({ hit: rows.slice(0, 200), plant: [], early: [], first: [], duel: [] })).toBeNull());
});

describe('what sets a team apart', () => {
  // Team "loud" does it 80% of the time, four others 50%.
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const seen: Seen[] = Array.from({ length: 200 }, (_, gi) => ['loud', 'a', 'b', 'c', 'd'].flatMap(who => Array.from({ length: 6 }, () => ({ gi, who, base: 'm', v: rnd() < (who === 'loud' ? 0.8 : 0.5) ? 1 : 0 })))).flat();
  const L = lean(seen, 200, 30, 0.97);
  it('finds the team that differs, pulled toward the usual', () => { const o = L.of('loud')!.off; expect(o).toBeGreaterThan(0.1); expect(o).toBeLessThan(0.24); expect(Math.abs(L.of('a')!.off)).toBeLessThan(0.15); });
  it('says it only if it came true later', () => {
    expect(held(L.test, 0.1, true).holds).toBe(true);
    expect(held(L.test.map(q => ({ ...q, was: q.usual })), 0.1, true).holds).toBe(false);
    expect(held(L.test.slice(0, 5), 0.1, true).holds).toBe(false);   // too few rounds
  });
});

const habit = (o: Partial<Habit>): Habit => ({ kind: 'start', who: 'Ana', what: 'sage', out: 'A Site', k: 8, n: 10, maps: 4, p: 0.5, usual: 0.45, x: 0, y: 0, seen: [], before: null, then: null, ...o });
describe('the game plan', () => {
  const cs = ['A Site', 'A Main', 'B Site', 'B Main', 'Mid Link'].map((name, i) => ({ name, sup: name[0], x: i * 1000, y: 0 }));
  const seen: Habit['seen'] = [[0, 3, 1, 1]], style = { hitTime: null, atkUtil: null, defUtil: null, operator: { value: 0.4, usual: 0.2, rounds: 40, stands: 'high' }, lurk: { value: 0.4, usual: 0.3, rounds: 60, stands: 'high' }, push: { value: 1.4, usual: 1.1, rounds: 60, stands: null } };
  const team = (name: string, who: string, habits: Habit[]) => ({ team: { id: name, name }, map: 'm', games: [{}], hits: [], style, roster: [{ name: who, agent: 'cypher' }], habits, roles: [{ job: 'duelAtk', who, agent: 'cypher', p: 0.38, any: 0.2, n: 90, seen }], review: [] }) as unknown as Deck;
  const them = team('Foes', 'Zed', [habit({ kind: 'look', who: undefined, what: 'utility toward B', out: 'B', seen }), habit({ kind: 'route', who: undefined, what: 'B', out: 'B Main', seen }), habit({ who: 'Zed', what: 'cypher', out: 'Mid Link', seen }), habit({ who: 'Gone', what: 'cypher', out: 'A Main', seen })]);
  const play = (id: string, side: 'atk' | 'def', early: number, late: number, verdict: string) => ({ id, side, at: 'hit', name: id, step: 'each', early, late, seEarly: 1, seLate: 1, n: 9, verdict });
  const F = { routes: { m: {} }, advice: { follow: [], plays: [play('arrive', 'def', 2.4, 1.5, 'holds'), play('near', 'def', 3.6, 2.9, 'holds'), play('empty', 'atk', 3.9, 3.2, 'holds'), play('fake', 'atk', 0.2, -0.1, 'nothing')] } } as unknown as ForecastFile;
  const K = buildPack(them, team('Us', 'Ana', []), 'Us', { callouts: cs } as any, F), id = (key: string) => K.evidence.find(e => e.key === key)!.id;
  const call = (o: object) => ({ title: 'Hold B', do: 'Save utility for B Main.', why: 'They come that way.', cites: [id('route:B'), id('play:arrive')], ...o });
  it('leaves out players who are gone', () => expect(K.evidence.some(e => e.text.includes('Gone'))).toBe(false));
  it('writes a plan without AI that passes its own checker', () => { const P = plainPlan(K); expect(P.calls.length).toBeGreaterThan(3); for (const c of P.calls) expect(problems(K, c)).toEqual([]); });
  it('names what sets them apart, strongest first, and nothing that could not be confirmed', () => {
    const l = different(K); expect(l.map(e => e.key)).toEqual(['opRate', 'job:duelAtk:Zed', 'trait:lurk']); expect(l.every(e => e.so)).toBe(true);
    expect(K.evidence.some(e => e.key === 'trait:push')).toBe(false);
    expect(plainPlan(K).calls.some(c => c.title === 'Expect Zed first')).toBe(true);
  });
  it('turns holds, crosshairs, smokes and places in a hit into calls that pass the checker', () => {
    const own = [habit({ who: 'Zed', what: 'cypher', out: 'Mid Link', seen }), habit({ kind: 'smokeDef', who: 'Zed', what: 'dark-cover', out: 'B Site', p: 0.6, usual: 0.4, seen: [[0, 3, 1, 1, 7000]] }), habit({ kind: 'stand', who: 'Zed', what: 'A', out: 'A Main', p: 0.55, usual: 0.35, seen }), habit({ kind: 'stand', who: 'Zed', what: 'B', out: 'B Main', p: 0.5, usual: 0.49, seen })];
    const G = { ...F, lines: { m: { atk: {}, def: { 'Mid Link': { to: 'A Main', p: 0.4, n: 90, m: [12, 18, 25], x: 0, y: 0, tx: 1, ty: 1 } } } }, advice: { follow: [], plays: [play('stillDef', 'def', 1.7, 2.9, 'holds'), play('usedDef', 'def', 1.7, 2.4, 'holds'), play('backDef', 'def', 0.9, -2.3, 'nothing')] } } as unknown as ForecastFile;
    const N = buildPack({ ...team('Foes', 'Zed', own), ways: [{ who: 'Zed', id: 'aloneDef', value: 0.75, usual: 0.6, rounds: 90, stands: 'high' }] } as Deck, null, 'Us', { callouts: cs } as any, G), P = plainPlan(N), has = (t: string) => P.calls.find(c => c.title === t);
    expect(N.evidence.find(e => e.key === 'aim:Zed')!.text).toMatch(/A Main, mostly from 12 to 25 m/); expect(N.evidence.find(e => e.key.startsWith('smokeDef:Zed'))!.text).toMatch(/around 7 s/);
    expect(N.evidence.some(e => e.key === 'stand:Zed:B')).toBe(false);   // what everybody does there is nobody's habit
    expect(N.evidence.find(e => e.key === 'way:Zed:aloneDef')!.text).toMatch(/75%.*60%/);
    expect(has('Stay out of their crosshairs')!.do).toMatch(/Zed at Mid Link: the crosshair is most likely toward A Main/); expect(has('Find Zed by the first smoke')).toBeTruthy(); expect(has('Know where they stand in a hit')).toBeTruthy(); expect(has('Make them walk into you')).toBeTruthy();
    for (const c of P.calls) expect(problems(N, c)).toEqual([]);
    const at = (act: string) => problems(N, { title: 'Break their crosshair', do: act, why: 'It is a sensible default.', cites: [N.evidence.find(e => e.key === 'aim:Zed')!.id] });
    expect(at('Send an ability toward A Main before you show.')[0]).toMatch(/they stand at Mid Link/); expect(at('Send an ability at Mid Link before you show in A Main.')).toEqual([]);
    expect(at('On defence, keep an ability for A Main until they arrive.').filter(b => /they stand at/.test(b))).toEqual([]);   // there it is their way in, not their crosshair
    expect(at('Send an ability at A Main before they show.').filter(b => /they stand at/.test(b))).toHaveLength(1);
  });
  it('sends you to the corners they keep going back to, and says nothing about the others', () => {
    const spot = (out: string, o: object, t: object) => ({ k: 'camp', v: 'def', x: 5, y: 5, out, n: 50, t: { Foes: { n: 9, who: [['Zed', 7]], seen: [[0, 3, 5, 5, 9000]], ...t } }, ...o }), nooks = { base: { def: 1000, atk: 0, post: 0 }, teams: { Foes: { def: 100, atk: 0, post: 0 } }, spots: [spot('A Main', { to: 'Mid Link', tx: 9, ty: 9, see: 4 }, { again: [0.42, 0.18] }), spot('B Main', {}, {})] } as unknown as NookFile;
    const N = buildPack(them, team('Us', 'Ana', []), 'Us', { callouts: cs } as any, F, nooks), l = N.evidence.filter(e => e.key.startsWith('camp:')), c = plainPlan(N).calls.find(c => c.title === 'Clear where they camp')!;
    expect(l.map(e => e.key)).toEqual(['camp:A Main, toward Mid Link']); expect(l[0].text).toMatch(/9 of 100 rounds, mostly Zed: expect it in 4 of 10 matches \(any team: 2 of 10\)\. Walking up, you see it from 4 m/); expect(l[0].brief).not.toMatch(/\d/); expect(l[0].odd).toBeCloseTo(1.6);
    expect(c.do).toMatch(/A Main, toward Mid Link\. You only see A Main from close by/); expect(problems(N, c)).toEqual([]); expect(K.evidence.some(e => e.key.startsWith('camp:'))).toBe(false); expect(N.evidence.filter(e => !l.includes(e)).map(e => [e.id, e.key])).toEqual(K.evidence.map(e => [e.id, e.key]));   // older plans keep pointing at the same lines
  });
  it('does not take a player called rushia for advice to rush', () => expect(problems({ ...K, names: [...K.names, 'rushia'], evidence: K.evidence.map(e => ({ ...e, text: `${e.text} rushia` })) }, call({ do: 'Save utility for rushia.' }))).toEqual([]));
  it('gives the AI no numbers for habits', () => expect(K.evidence.filter(e => e.group === 'them').every(e => !/\d/.test(e.brief))).toBe(true));
  it('passes a call its evidence backs up', () => expect(problems(K, call({}))).toEqual([]));
  it('knows a team name with a number in it is not a claim', () => expect(problems({ ...K, them: 'G2 Esports' }, call({ why: 'G2 come that way.' }))).toEqual([]));
  it('does not take "the" for the name of a team called "the luizas"', () => expect(problems({ ...K, them: 'the luizas' }, call({ title: 'Hold', why: 'It lands on the hit.', do: 'Save utility.', cites: [id('play:arrive')] }))).toEqual([]));
  it('lets a call say that thrown-out advice is not worth it', () => { const c = { do: 'Faking first made no reliable difference.', why: 'It was tested.', cites: [id('play:fake')], title: 'Go straight' }; expect(problems(K, c)).toEqual([]); expect(problems(K, { ...c, do: 'Try faking first.' })[0]).toMatch(/faking/); });
  it('finds the evidence a question is about', () => { expect(search(K, 'Where does Zed set up?')[0].key).toMatch(/Zed/); expect(search(K, 'who lurks?')[0].key).toBe('trait:lurk'); expect(search(K, 'What music do they like?')).toEqual([]); });
  it('hands out abilities only to those who carry them', () => {
    const N = buildPack({ ...them, habits: [...them.habits, habit({ kind: 'smokeDef', who: 'Zed', what: 'dark-cover', out: 'B Site', p: 0.6, usual: 0.4, seen: [[0, 3, 1, 1, 7000]] })] } as Deck, { ...team('Us', 'Ana', []), roster: [{ name: 'Ana', agent: 'breach' }, { name: 'Bo', agent: 'fade' }] } as Deck, 'Us', { callouts: cs } as any, F), of = (key: string) => N.evidence.find(e => e.key.startsWith(key))!.id;
    const say = (act: string, ...more: string[]) => problems(N, { title: 'Hold B', do: act, why: 'They come that way.', cites: [of('route:B'), of('play:arrive'), N.evidence.find(e => e.group === 'you' && e.key === 'roster')!.id, ...more] });
    expect(say("Hold Ana's Fault Line back for B Main.")).toEqual([]); expect(say('Bo sends a Prowler into B Main.')).toEqual([]); expect(say("Ana's Fault Line follows Bo's Haunt.")).toEqual([]);
    expect(say('Ana throws Haunt at B Main.').join()).toMatch(/gives Haunt to Ana, who plays Breach and has Flashpoint.*belongs to Bo/);
    expect(say('Use Recon Bolt at B Main.').join()).toMatch(/uses Recon Bolt, which none of your players has/);
    expect(say('Wait for their Dark Cover at B Site.', of('smokeDef')).join()).toBe(''); expect(say('Put Dark Cover on B Site.').join()).toMatch(/none of your players/);
    expect(say('Seize B Main together.')).toEqual([]);   // the word, not the ability
    expect(vague(N, { title: 'Hold B', do: 'Ana uses utility at B Main.' })[0]).toMatch(/Ana plays Breach/); expect(vague(N, { title: 'Hold B', do: "Use Ana's Aftershock at B Main." })).toEqual([]); expect(vague(N, { title: 'Hold B', do: 'Ana holds B Main.' })).toEqual([]);
    expect(plainPlan(N).calls.find(c => c.title.startsWith('Break the hit'))!.do).toMatch(/^Hold Ana's Fault Line and Bo's Seize back/); for (const c of plainPlan(N).calls) expect(problems(N, c)).toEqual([]);
  });
  it('refuses what the cited evidence does not say', () => {
    expect(problems(K, call({ cites: [] }))[0]).toMatch(/no evidence/);
    expect(problems(K, call({ cites: ['T99'] }))[0]).toMatch(/does not exist/);
    expect(problems(K, call({ why: 'They do it 93% of the time.' }))[0]).toMatch(/93/);
    expect(problems(K, call({ do: 'Zed will be there.' }))[0]).toMatch(/Zed/);
    expect(problems(K, call({ do: 'Watch Mid Link.' }))[0]).toMatch(/Mid Link/);
    expect(problems(K, call({ do: 'Watch B Heaven.' }))[0]).toMatch(/B Heaven/);
    expect(problems(K, call({ do: 'Leave A open.', why: 'It is quiet.' }))[0]).toMatch(/A/);
    expect(problems(K, call({ why: 'You will win this.' }))[0]).toMatch(/promises/);
    expect(problems(K, call({ title: 'Hold', do: 'Save utility.', why: 'Foes are spread thin.', cites: [id('play:arrive')] }))[0]).toMatch(/no habit of theirs/);
  });
  it('hears who a question is about', () => {
    const line = (id: string, group: 'them' | 'you' | 'works' | 'leans', key: string, brief: string, phase: 'defend' | 'attack' | 'mirror' | null = 'attack') => ({ id, group, key, brief, text: brief, chip: '', phase });
    const N = { ...K, names: ['Ana', 'Bo', 'Zed'], five: [{ name: 'Ana', agent: 'Neon' }, { name: 'Bo', agent: 'Omen' }], evidence: [
      line('T1', 'them', 'job:entry:Zed', 'Zed is the first one on the site more often than an even share.', 'defend'), line('T2', 'them', 'way:Zed', 'Attacking, Zed throws the first smoke later than other players.', 'defend'), line('T3', 'them', 'trap:Zed:shear', 'Zed puts the Shear at B Main: often.'), line('T4', 'them', 'hold:A', 'After planting A, their most used spot is A Site.', 'defend'),
      line('T5', 'them', 'buy:pistol', 'On pistol rounds, they plant B: often.', 'defend'), line('L1', 'leans', 'play:tradeAtk', 'Keep a teammate close to whoever goes in first.'), line('Y1', 'you', 'roster', 'Your players: Ana (Neon, entry), Bo (Omen, smokes).', null), line('Y2', 'you', 'smokeDef:Bo', 'Bo throws the first smoke from B Site on defence.', 'mirror')] }, ids = (q: string) => search(N, q, 6).map(e => e.id);
    expect(ids('Who should go in first?').slice(0, 2).sort()).toEqual(['L1', 'Y1']); expect(ids('Who is their entry?')[0]).toBe('T1'); expect(ids('What does bo do when they attack?')).toEqual(['Y2', 'Y1']); expect(ids('How do we stop Zed?').every(i => /^T[123]$/.test(i))).toBe(true);
    expect(ids('Where are their traps?')).toEqual(['T3']); expect(ids('How do we attack B?')[0]).toBe('T3'); expect(ids('How do we retake A?')[0]).toBe('T4');
  });
  it('says where their Operator will be, last in the list so that nothing else moves', () => {
    const more = { stood: { places: [{ name: 'A Site', x: 1, y: 2, p: 0.4, usual: 0.36 }, { name: 'B Site', x: 3, y: 4, p: 0.1, usual: 0.12 }], n: 13, seen: [['nowhere', 1, 3]] as [string, number, number][] } }, N = buildPack(them, team('Us', 'Ana', []), 'Us', { callouts: cs } as any, F, null, more), e = N.evidence.find(q => q.key === 'opAt')!;
    expect(e.brief).toBe('When they have the Operator on defence, expect it at A Site as the round starts: often. Check B Site too.'); expect(e.text).toContain('A Site (40%), B Site (10%)'); expect(e.seen).toEqual([]); expect(e.side).toBe('def'); expect(N.evidence.filter(q => q !== e)).toEqual(K.evidence); expect(search(N, 'Where will their Operator be?').map(q => q.key)).toContain('opAt'); expect(plainPlan(N)).toEqual(plainPlan(K));
  });
  it('says how to get past their trap with your own five, and when the Odin stands out', () => {
    const past = { ab: 'razorvine', agent: 'vyse', name: 'C Main', x: 1, y: 2, p: 0.6, throws: [{ ab: 'haunt', agent: 'fade', k: 75, teams: 44, lands: false, at: 'C Lobby' }, { ab: 'paint-shells', agent: 'raze', k: 18, teams: 15, lands: true, at: 'C Mound' }, { ab: 'snake-bite', agent: 'viper', k: 3, teams: 3, lands: true, at: 'C Door' }], traded: [0.312, 0.192] as [number, number], seen: [] }, odin = { p: 0.3, usual: 0.09, who: 'Zed', sure: true, at: ['A Main', 'C Main'], seen: [] };
    const fade = team('Us', 'Ana', []); fade.roster[0].agent = 'fade'; const N = buildPack(them, fade, 'Us', { callouts: cs } as any, F, null, { past, odin }), e = N.evidence.find(q => q.key === 'past:razorvine')!, text = (o: object) => buildPack(them, fade, 'Us', { callouts: cs } as any, F, null, o).evidence.find(q => q.key.startsWith('past'))?.brief;
    expect(e.brief).toBe("To get past their Razorvine at C Main: send Ana's Haunt from C Lobby in first. Go in with three or more close, so that a death is traded."); expect(e.text).toContain('(44 teams did); with Raze, throw Paint Shells from C Mound onto it (15 teams did)'); const told = (o: string) => problems(N, call({ phase: 'attack', title: 'Answer', do: o, why: '', cites: [e.id, N.evidence.find(q => q.key === 'roster')!.id] })).join(); expect(told("Send Ana's Haunt in first to clear Razorvine.")).toBe(''); expect(told("Use Ana's Paint Shells onto it.")).toMatch(/gives Paint Shells to Ana, who plays Fade/); expect(told('Ana can throw Paint Shells onto it.')).toMatch(/gives Paint Shells/); expect(told('Throw Paint Shells onto it.')).toMatch(/none of your players has/); expect(e.text).toContain('31% of the time, against 19%'); expect(e.side).toBe('def');
    expect(text({ past: { ...past, traded: null } })).not.toContain('three'); expect(text({ past: { ...past, throws: past.throws.slice(2) } })).toBeUndefined(); expect(N.evidence.find(q => q.key === 'odin')!.text).toBe('On full buys, expect an Odin in 30% of their defence rounds (other teams 9%). Zed most likely has it. Look for it at A Main and C Main as the round starts.'); expect(buildPack(them, fade, 'Us', { callouts: cs } as any, F, null, { odin: { ...odin, p: 0.15 } }).evidence.find(q => q.key === 'odin')!.brief).toContain('no more likely');
    for (const q of ['How do we get past their Razorvine?', 'How do we clear C Main?']) expect(search(N, q)[0].key).toBe('past:razorvine'); expect(search(N, 'Do they buy the Odin?')[0].key).toBe('odin'); expect(plainPlan(N)).toEqual(plainPlan(buildPack(them, fade, 'Us', { callouts: cs } as any, F, null)));
  });
  it('does not answer a question about their defence with advice for ours', async () => {
    const N = buildPack(them, team('Us', 'Ana', []), 'Us', { callouts: cs } as any, F, null, { odin: { p: 0.3, usual: 0.09, who: null, sure: false, at: ['A Main'], seen: [] } }), id = (k: string) => N.evidence.find(e => e.key === k)!.id, sent: string[] = [], good = 'When we attack, expect an Odin at A Main as the round starts. Hit when fewer defenders are close.';
    const told = async (text: string, cites: string[], q = 'Do they buy the Odin?') => { sent.length = 0; const r = await answer({ id: 'x', name: 'x', free: true, ask: async (_, user) => (sent.push(user), { answer: sent.length > 1 ? good : text, cites: sent.length > 1 ? [id('odin'), id('play:empty')] : cites }) }, N, q, []); return [sent.length, r.answer] as const; };
    expect(await told(good, [id('odin'), id('play:empty')])).toEqual([1, good]); expect(sent[0]).toContain('This is about when we attack and they defend');
    expect((await told('They often buy an Odin. When they defend, have one more defender close when they arrive.', [id('odin'), id('play:arrive')]))[0]).toBe(2); expect(sent[1]).toContain('gives advice for our defence');
    expect((await told('They often buy an Odin on defence. Have a teammate close and save utility for later.', [id('odin'), id('play:arrive')]))[0]).toBe(2);
    await told(good, [id('odin')], 'What do we do when they attack?'); expect(sent[0]).toContain('This is about when they attack and we defend');
  });
  it('finds our own habits when a question is about us', () => { const N = { ...K, evidence: [...K.evidence, { id: 'Y98', key: 'start:Ana:sage', group: 'you' as const, text: 'Ana sets up at A Site.', brief: 'Ana sets up at A Site.', chip: '', phase: 'mirror' as const }] }; expect(search(N, 'Which of our habits can they read?').map(e => e.id)).toEqual(['Y98']); });
  it('answers a question from the plan, and asks once more when the checker refuses', async () => {
    const sent: string[] = [], says = (...l: object[]): Writer => ({ id: 'x', name: 'x', free: true, ask: async (_, user) => { sent.push(user); return l[Math.min(sent.length, l.length) - 1]; } });
    const at = id('play:arrive'), good = { answer: 'Save utility for the moment they arrive.', cites: [at] }, mine = { phase: 'plant' as const, title: 'Play it from far', do: 'Stay back.', why: 'It works.', cites: [K.evidence.find(e => e.key.startsWith('play:') && e.side === 'atk')!.id] }, back = { ...mine, title: 'Retake together', cites: [at] };
    expect((await answer(says({ answer: 'Save 73 abilities for the moment they arrive.', cites: [at] }, good), K, 'How do we hold a site?')).answer).toBe(good.answer); expect(sent).toHaveLength(2); expect(sent[1]).toContain('was refused by the fact checker');
    const tail = async (q: string) => { sent.length = 0; await answer(says(good), K, q, [mine, back]); return sent[0].slice(sent[0].indexOf(ASKED)); };
    expect(await tail('What do we do after we plant?')).toContain('speak of it: "Play it from far".'); expect(await tail('How do we retake?')).toContain('speak of it: "Retake together".'); expect(await tail('What do they buy?')).not.toContain('speak of it');
  });
  it('sends an answer back that swaps the sides', async () => {
    const first = { id: 'T98', key: 'job:entry:Zed', group: 'them' as const, text: 'Zed is the first one on the site.', brief: 'Zed is the first one on the site.', chip: '', phase: 'defend' as const, side: 'atk' as const }, N = { ...K, evidence: [...K.evidence, first] };
    const say = async (text: string) => { let n = 0; await answer({ id: 'x', name: 'x', free: true, ask: async () => { n++; return { answer: text, cites: ['T98'] }; } }, N, 'Who goes in first?'); return n; };
    expect(await say('When we attack, Zed is the first one on the site, so follow them in.')).toBe(2); expect(await say('When they attack, Zed is the first one on the site, so be ready for them.')).toBe(1);
  });
  it('fills in a forgotten citation, but never one that puts a player somewhere else', () => {
    const c = { phase: 'attack' as const, title: 'Watch the link', do: 'Zed waits at Mid Link.', why: 'Expect that.', cites: [id('play:empty')] };
    const full = { ...c, cites: complete(K, c, 'attack') }; expect(full.cites).toContain(id('start:Zed:cypher')); expect(problems(K, full)).toEqual([]);
    expect(problems(K, call({ do: 'Zed waits at B Main.', cites: [id('start:Zed:cypher'), id('route:B')] })).join()).toMatch(/puts Zed and B Main together/);
    const N = { ...K, names: [...K.names, 'Kim'], evidence: [...K.evidence, { ...K.evidence.find(e => e.key === 'start:Zed:cypher')!, id: 'T98', key: 'start:Kim:sage', text: 'Kim sets up at B Main.', brief: 'Kim sets up at B Main.' }] }, both = (act: string) => problems(N, call({ title: 'Look first', do: act, cites: [id('start:Zed:cypher'), 'T98'] })).filter(b => /together/.test(b));
    expect(both('Look for Zed at Mid Link or Kim at B Main.')).toEqual([]); expect(both('Look for Zed at B Main or Kim at Mid Link.')).toHaveLength(2);
  });
  it('refuses the mistakes a small model made on the first real plan', () => {
    const near = { ...K, evidence: [...K.evidence, { id: 'W98', key: 'play:tradeDef', group: 'works' as const, text: 'Keep a teammate within 10 m.', brief: 'Keep a teammate within 10 m.', chip: '', phase: 'defend' as const, side: 'def' as const }] };
    expect(problems(near, call({ do: 'Stay within 10 m at B Main.', cites: ['W98', id('route:B')] }))).toEqual([]);
    expect(problems(near, call({ do: 'Stay 10m apart at B Main.', cites: ['W98', id('route:B')] })).join()).toMatch(/apart where the evidence says within 10 m/);
    expect(problems(K, call({ cites: [id('route:B'), id('play:arrive'), id('play:empty')] })).join()).toMatch(/mixes advice/);
    expect(problems(K, call({ why: 'That makes B weak.' })).join()).toMatch(/calls something weak/);
    expect(problems(K, call({ do: 'Zed holds the angle, so watch him.', cites: [id('start:Zed:cypher'), id('route:B')] })).join()).toMatch(/he or she/);
    expect(problems(K, { ...call({}), phase: 'mirror' }).join()).toMatch(/your own habits but cites none/);
  });
  it('refuses the mistakes a large model kept making', () => {
    const lean = { ...K, evidence: [...K.evidence, { id: 'L98', key: 'play:out', group: 'leans' as const, text: 'Play the spike from 15 m or more.', brief: 'Play the spike from 15 m or more: looks useful, not proven.', chip: '', phase: 'plant' as const, side: 'atk' as const }] }, c = { title: 'Your plant', why: 'It is a default.', cites: ['L98'] };
    expect(problems(lean, { ...c, do: 'Play the spike from fifteen meters or more. It is not proven.' })).toEqual([]);
    expect(problems(lean, { ...c, do: 'Do not play the spike from fifteen meters.' }).join()).toMatch(/not to do something that leaned useful/);
    expect(problems(lean, { ...c, do: 'It is not proven, but play the spike from fifteen meters or more.' })).toEqual([]);
    expect(problems(lean, { ...c, do: 'Play the spike for twelve seconds.' }).join()).toMatch(/uses 12/);
    expect(problems({ ...K, evidence: [...K.evidence, { id: 'Y98', key: 'look:x', group: 'you' as const, text: 'You go B.', brief: 'You go B.', chip: '', phase: 'mirror' as const }] }, { ...call({ title: 'Mix it up', do: 'Change it.', why: 'Foes read your habit.', cites: ['Y98'] }), phase: 'mirror' }).join()).toMatch(/say what they could do/);
    expect(problems(K, call({ title: 'Shift the B Site Setup' }))).toEqual([]);
  });
  it('takes a summary only if it is one, else keeps the built-in one', () => {
    const good = 'Defend by saving utility until they arrive. Attack from two sides with a teammate close. Retake early and together.', { idea, calls } = plainPlan(K);
    expect(goodIdea(good)).toBe(true); expect(goodIdea(idea)).toBe(true);
    for (const bad of ['Foes Strategy Summary vs Us', 'Sum the plan up for the team in three short sentences: how you defend, how you attack, what matters most. Say what to do. No numbers.', Array(12).fill('Trade the first death with a teammate close by.').join(' ')]) {
      expect(goodIdea(bad)).toBe(false); expect(ideaFor(K, bad, calls)).toBe(idea);
    }
  });
  it('refuses your own setup told as theirs', () => {
    const mine = { ...K, evidence: [...K.evidence, { id: 'Y97', key: 'start:Ana', group: 'you' as const, text: 'Ana sets up at A Main.', brief: 'Ana sets up at A Main.', chip: '', phase: 'mirror' as const }] }, c = { title: 'Answer', why: '', cites: ['Y97', id('route:B')] };
    expect(problems(mine, { ...c, do: 'They will likely set up at A Main.' }).join()).toMatch(/says of them what the evidence says of you \(A Main\)/);
    expect(problems(mine, { ...c, do: 'They can expect you at A Main.' })).toEqual([]);
    expect(problems(mine, { ...c, do: 'They come through B Main.' })).toEqual([]);
  });
  it('refuses a claim about their pace that the evidence contradicts', () => {
    const late = { ...K, evidence: [...K.evidence, { id: 'T98', key: 'pace', group: 'them' as const, text: 'They reach a site later than most teams.', brief: 'They reach a site later than most teams.', chip: '', phase: 'defend' as const }] };
    expect(problems(late, call({ why: 'Foes hit B Main early and push fast.' })).join()).toMatch(/they hit early, but the evidence says/);
    expect(problems(late, call({ why: 'They hit B Main late.' }))).toEqual([]);
  });
  it('refuses thrown-out advice unless it says no to it', () => {
    expect(problems(K, call({ do: 'Fake first, then go B Main.' }))[0]).toMatch(/faking/);
    expect(problems(K, call({ do: 'Do not bother to fake. Go B Main.' }))).toEqual([]);
  });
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
