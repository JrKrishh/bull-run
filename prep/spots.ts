// A player's own place that stops coming: where they set up on defence, or throw the first smoke from. Counted on the
// rounds the timeout card ticks (both teams with a full buy): after how many misses running is it over for today? Chosen
// on the 40-70% stretch: the first run after which they were back clearly less than half the time. The last 30% checks
// it, set-ups and smokes apart. What a whole team does (way in, site by buy) came back as planned after any run: not here.
import type { ForecastFile, TodaySpot } from '../src/data.ts';
import { expect, roundEvents, SETTINGS, type Ev } from './forecast.ts';
import type { GameRef } from './predict.ts';
import { econ, rounds, sitesOf, type Callout } from './round.ts';

const KINDS = ['start', 'smokeAtk', 'smokeDef'], MIN = 8, SURE = 0.5, KEEP = 16;   // rounds and chance a place needs to be on the card; matches remembered
type Counts = Map<string, number>; type Player = { id: string; name: string; agent: string };
/** One chance to be there. miss: how often running they had not been; who: this habit in this match. */
export interface Chance { gi: number; smoke: boolean; plan: number; miss: number; v: number; who: string }

const avg = (l: Chance[], f: (o: Chance) => number) => l.reduce((s, o) => s + f(o), 0) / Math.max(1, l.length), r3 = (v: number) => +v.toFixed(3);
/** Under half the time by two errors. The error counts a habit in one match once, not every round of it. */
export function rare(l: Chance[]): boolean {
  if (l.length < 40) return false;
  const m = avg(l, o => o.v), by = new Map<string, number>(); for (const o of l) by.set(o.who, (by.get(o.who) ?? 0) + o.v - m);
  return m + 2 * Math.sqrt([...by.values()].reduce((s, v) => s + v * v, 0)) / l.length < 0.5;
}
export function over(all: Chance[], games: number): ForecastFile['today']['spots'] {
  const tune = all.filter(o => o.gi >= 0.4 * games && o.gi < 0.7 * games), after = [1, 2, 3, 4, 5].find(m => rare(tune.filter(o => o.miss === m))); if (!after) return null;
  const of = (smoke: boolean) => { const l = all.filter(o => o.gi >= 0.7 * games && o.miss >= after && o.smoke === smoke); return { plan: r3(avg(l, o => o.plan)), came: r3(avg(l, o => o.v)), rounds: l.length, holds: rare(l) }; };
  return { after, kinds: { start: of(false), smoke: of(true) } };
}

export function places(games: GameRef[], callouts: Map<string, Callout[]>) {
  type Past = { days: Counts[]; agent: string; kind: Ev['kind']; id: string; what: string };
  const teams = new Map<string, Map<string, Past>>(), league = new Map<string, Counts>(), said = new Map<string, TodaySpot[]>(), saw = new Map<string, Map<number, string[]>>(), all: Chance[] = [];
  const add = (c: Counts, o: string) => c.set(o, (c.get(o) ?? 0) + 1);
  /** Each player's surest place of each kind, with the agent they play. */
  const list = (team: string, map: string, who: Player[]): TodaySpot[] => [...(teams.get(`${team}|${map}`)?.values() ?? [])].flatMap(h => {
    const p = who.find(q => q.id === h.id && q.agent === h.agent), f = p ? expect(h.days, league.get(`${map}|${h.kind}|${h.what}`), SETTINGS[h.kind]) : null;
    return f && f.n >= MIN && f.p >= SURE ? [{ key: `${h.kind}:${p!.name}`, kind: h.kind as TodaySpot['kind'], who: p!.name, what: h.what, out: f.out, p: r3(f.p) }] : [];
  }).sort((a, b) => b.p - a.p).filter((s, i, a) => a.findIndex(q => q.key === s.key) === i);

  games.forEach((ref, gi) => {
    const g = ref.load(), cs = callouts.get(g.map); if (!cs?.length) return;
    const sites = sitesOf(cs), later: (() => void)[] = [], full = new Set([...rounds(g)].filter(({ r, A, D }) => econ(r, A) === 'full' && econ(r, D) === 'full').map(({ r }) => r.n));
    for (const t of g.teams) {
      const who = g.players.filter(p => p.team === t.id), by = new Map<string, Ev[]>(), spots = list(t.id, g.map, who), rs = new Map<number, string[]>(), at = `${ref.id}|${t.id}`;
      for (const e of g.rounds.flatMap(r => roundEvents(g, r, t.id, cs, sites))) if (KINDS.includes(e.kind)) { const k = `${e.kind}|${e.id}`; let l = by.get(k); if (!l) by.set(k, (l = [])); l.push(e); }
      for (const s of spots) {
        let miss = 0; const id = who.find(p => p.name === s.who)!.id;
        for (const e of (by.get(`${s.kind}|${id}|${s.what}`) ?? []).filter(e => full.has(e.n)).sort((a, b) => a.n - b.n)) {
          const v = e.out === s.out ? 1 : 0; all.push({ gi, smoke: s.kind !== 'start', plan: s.p, miss, v, who: `${at}|${s.key}` }); miss = v ? 0 : miss + 1;
          let l = rs.get(e.n); if (!l) rs.set(e.n, (l = [])); l.push(v ? s.key : `!${s.key}`);
        }
      }
      said.set(at, spots); saw.set(at, rs);
      later.push(() => {
        let T = teams.get(`${t.id}|${g.map}`); if (!T) teams.set(`${t.id}|${g.map}`, (T = new Map()));
        for (const [k, l] of by) {
          const [, id, what] = k.split('|'), agent = who.find(p => p.id === id)!.agent, day: Counts = new Map(), lk = `${g.map}|${l[0].kind}|${what}`; let h = T.get(k), c = league.get(lk);
          if (!h) T.set(k, (h = { days: [], agent, kind: l[0].kind, id, what })); if (!c) league.set(lk, (c = new Map()));
          for (const e of l) { add(day, e.out); add(c, e.out); } h.days.push(day); if (h.days.length > KEEP) h.days.shift();
        }
      });
    }
    for (const f of later) f();
  });
  return {
    file: over(all, games.length), all,
    /** For the next match of these players, and for each past match what was expected before it and, by round, what came (`key`: there, `!key`: elsewhere). */
    of: (team: string, map: string, roster: Player[], played: string[]) => ({ spots: list(team, map, roster), games: played.map(g => ({ spots: said.get(`${g}|${team}`) ?? [], saw: saw.get(`${g}|${team}`) ?? new Map<number, string[]>() })) }),
  };
}
