// Will a habit still be there next match? Scouting tools print what a team did ("A in 9 of 11 rounds, 82%"). This
// turns that into what to expect next time, and checks both numbers against the matches that followed.
import type { Game, Round } from './extract.ts';
import type { GameRef } from './predict.ts';
import { deathTime, econ, landing, lookOf, nearest, opFight, posNear, sitePause, sitesOf, traps, utilityToward, type Callout, type Raster } from './round.ts';
import { firstSmoke } from './positions.ts';
import { attackPlan, entryOf } from './strategy.ts';

export type Kind = 'look' | 'buy' | 'route' | 'hold' | 'op' | 'start' | 'trap' | 'smokeAtk' | 'smokeDef' | 'stand';
export const KINDS: Kind[] = ['look', 'buy', 'route', 'hold', 'op', 'start', 'trap', 'smokeAtk', 'smokeDef', 'stand'];
/** One thing a team did in round `n`: `id` is the situation (whose, which look, which site), `league` the same situation for any team, `out` what they chose. */
export interface Ev { kind: Kind; n: number; id: string; league: string; out: string; x: number; y: number; t?: number }

export function roundEvents(g: Game, r: Round, team: string, cs: Callout[], sites: Callout[], raster?: Raster): Ev[] {
  const mine = g.players.map((p, i) => (p.team === team ? i : -1)).filter(i => i >= 0), out: Ev[] = [];
  const at = (x: number, y: number) => ({ n: r.n, out: nearest(cs, x, y).name, x, y });
  // Where each player throws the first smoke of the round from.
  for (const s of mine) { const c = firstSmoke(r, s); if (c) out.push({ kind: r.atk === team ? 'smokeAtk' : 'smokeDef', id: `${g.players[s].id}|${c.ab}`, league: c.ab, ...at(c.x, c.y), t: Math.round(c.t) }); }
  if (r.atk === team) {
    const hit = attackPlan(r, mine, cs, sites), to = sites.find(s => s.sup === hit.site), from = to && hit.t != null && hit.t >= 8000 ? entryOf(r, mine, cs, to, hit.t) : null;
    if (from) out.push({ kind: 'route', id: to!.sup, league: to!.sup, n: r.n, out: from.name, x: from.x, y: from.y });
    // Where each of them stands as the team reaches a site.
    if (to && hit.t != null && hit.t >= 8000) for (const s of mine) { const p = deathTime(r, s) > hit.t ? posNear(r, s, hit.t, 3000) : null; if (p) out.push({ kind: 'stand', id: `${g.players[s].id}|${to.sup}`, league: to.sup, ...at(p[0], p[1]), t: Math.round(hit.t) }); }
    if (!r.plant || sites.length < 2) return out;
    const site = nearest(sites, r.plant.x, r.plant.y), pause = sitePause(r, mine, site), did = { n: r.n, out: site.sup, x: r.plant.x, y: r.plant.y };
    for (const s of mine) { const p = deathTime(r, s) > r.plant.t + 6000 ? posNear(r, s, r.plant.t + 6000, 4000) : null; if (p) out.push({ kind: 'hold', id: site.sup, league: site.sup, ...at(p[0], p[1]) }); }
    if (pause >= r.plant.t) return out;
    const look = lookOf(utilityToward(r, mine, cs, pause)), buy = econ(r, mine);
    out.push({ kind: 'look', id: look, league: look, ...did }, { kind: 'buy', id: buy, league: buy, ...did });
    return out;
  }
  const holder = mine.find(s => r.gun[s] === 'operator'), f = holder === undefined ? null : opFight(r, holder);
  if (f) out.push({ kind: 'op', id: g.players[holder!].id, league: '', ...at(f.x, f.y) });
  for (const s of mine) {
    const p = posNear(r, s, 3000, 3000), pl = g.players[s];
    if (p) out.push({ kind: 'start', id: `${pl.id}|${pl.agent}`, league: pl.agent, ...at(p[0], p[1]) });
  }
  for (const c of traps(r, mine)) { const [x, y] = landing(raster, c); out.push({ kind: 'trap', id: `${g.players[c.s].id}|${c.ab}`, league: c.ab, ...at(x, y) }); }
  return out;
}

/** strength: how many rounds the league's habit weighs. fade: weight kept per match of age. same: how much rounds of one match repeat each other (0 not at all, 1 a whole match counts once). */
export interface Setting { strength: number; fade: number; same: number }
// Picked per kind on the 40-70% stretch of matches; the last 30% only checks them.
export const SETTINGS: Record<Kind, Setting> = {
  look: { strength: 16, fade: 0.75, same: 1 }, buy: { strength: 16, fade: 0.75, same: 1 }, op: { strength: 16, fade: 0.75, same: 1 },
  route: { strength: 40, fade: 0.75, same: 0.2 }, hold: { strength: 40, fade: 0.9, same: 1 },
  start: { strength: 2, fade: 0.75, same: 1 }, trap: { strength: 4, fade: 0.75, same: 0.2 },
  smokeAtk: { strength: 16, fade: 0.75, same: 0.2 }, smokeDef: { strength: 8, fade: 0.75, same: 0.2 }, stand: { strength: 16, fade: 0.75, same: 0.2 },
};

/** Habits of the whole team; the others belong to one player. */
export const TEAMWIDE = new Set<Kind>(['look', 'buy', 'route', 'hold']);
type Counts = Map<string, number>;
const total = (c: Counts) => { let n = 0; for (const v of c.values()) n += v; return n; };
const KEEP = 16, MIN = 5;   // matches remembered per team and map; rounds before anything is claimed

export interface Forecast { out: string; k: number; n: number; maps: number; p: number; usual: number }

/** What to expect next match: their record, newest matches counting most, pulled toward what everyone does. */
export function expect(past: Counts[], league: Counts | undefined, set: Setting): Forecast | null {
  const sum: Counts = new Map();
  for (const m of past) for (const [o, c] of m) sum.set(o, (sum.get(o) ?? 0) + c);
  const n = total(sum); if (n < MIN) return null;
  const [out, k] = [...sum].sort((a, b) => b[1] - a[1])[0];
  let kw = 0, nw = 0;
  past.forEach((m, i) => { const c = total(m), w = set.fade ** (past.length - 1 - i) / (1 + set.same * (c - 1)); kw += w * (m.get(out) ?? 0); nw += w * c; });
  const usual = league ? ((league.get(out) ?? 0) + 0.2) / (total(league) + 1) : 0.3;
  return { out, k, n, maps: past.length, p: (kw + set.strength * usual) / (nw + set.strength), usual };
}

class Bins {
  b = Array.from({ length: 10 }, () => ({ claims: 0, rounds: 0, said: 0, was: 0 })); ll = 0; n = 0;
  claim(p: number, hit: number, of: number) {
    const x = this.b[Math.min(9, Math.floor(p * 10))], q = Math.min(0.985, Math.max(0.015, p));
    x.claims++; x.rounds += of; x.said += p * of; x.was += hit; this.n += of; this.ll -= hit * Math.log(q) + (of - hit) * Math.log(1 - q);
  }
  over(from: number) {
    const s = this.b.slice(Math.round(from * 10)).reduce((a, x) => ({ claims: a.claims + x.claims, rounds: a.rounds + x.rounds, said: a.said + x.said, was: a.was + x.was }), { claims: 0, rounds: 0, said: 0, was: 0 });
    return { claims: s.claims, rounds: s.rounds, said: +(s.said / Math.max(1, s.rounds)).toFixed(3), was: +(s.was / Math.max(1, s.rounds)).toFixed(3) };
  }
  out() { return this.b.map((x, i) => ({ from: i / 10, claims: x.claims, rounds: x.rounds, said: +(x.said / Math.max(1, x.rounds)).toFixed(3), was: +(x.was / Math.max(1, x.rounds)).toFixed(3) })).filter(x => x.rounds >= 40); }
}

export interface Habit extends Forecast {
  kind: Kind; id: string; x: number; y: number;
  seen: [number, number, number, number, number?][];   // the rounds it happened in, newest first: [games ago, round, x, y, ms if it has a moment]
  before: Forecast | null;                       // what was expected before their latest `held` games
  then: { hit: number; of: number } | null;      // and what they did in them
}

/** How many of a team's latest games on a map are kept out of practice (for the match-day test and to check forecasts). */
export const heldGames = (games: number) => (games >= 6 ? 2 : games >= 3 ? 1 : 0);

export function forecast(games: GameRef[], callouts: Map<string, Callout[]>, rasters: Map<string, Raster>, set = SETTINGS, window: [number, number] = [0.7, 1]) {
  type Past = { by: Map<string, Counts[]>; spots: Map<string, { n: number; x: number; y: number }>; games: Ev[][]; before: Map<string, Forecast | null>[] };
  const teams = new Map<string, Past>(), league = new Map<string, Counts>();
  const raw = new Map<Kind | 'all', Bins>(), ours = new Map<Kind | 'all', Bins>();
  for (const k of [...KINDS, 'all'] as const) { raw.set(k, new Bins()); ours.set(k, new Bins()); }
  const lk = (map: string, e: { kind: Kind; league: string }) => `${map}|${e.kind}|${e.league}`;

  games.forEach((ref, gi) => {
    const g = ref.load(), cs = callouts.get(g.map); if (!cs?.length) return;
    const sites = sitesOf(cs), test = gi / games.length >= window[0] && gi / games.length < window[1], later: (() => void)[] = [];
    for (const t of g.teams) {
      const key = `${t.id}__${g.map}`; let P = teams.get(key); if (!P) teams.set(key, (P = { by: new Map(), spots: new Map(), games: [], before: [] }));
      const evs = g.rounds.flatMap(r => roundEvents(g, r, t.id, cs, sites, rasters.get(g.map)));
      const now = new Map<string, Ev[]>(); for (const e of evs) { const k = `${e.kind}|${e.id}`; let l = now.get(k); if (!l) now.set(k, (l = [])); l.push(e); }
      const said = new Map<string, Forecast | null>();
      for (const [k, l] of new Map([...[...P.by.keys()].map(k => [k, [] as Ev[]] as const), ...now])) {
        const kind = k.split('|')[0] as Kind, lgKey = l[0]?.league ?? (TEAMWIDE.has(kind) ? k.slice(kind.length + 1) : kind === 'op' ? '' : k.split('|')[2]);
        const f = expect(P.by.get(k) ?? [], league.get(lk(g.map, { kind, league: lgKey })), set[kind]);
        said.set(k, f);
        if (!f || !test || !l.length) continue;
        const hit = l.filter(e => e.out === f.out).length;
        for (const w of [kind, 'all'] as const) { raw.get(w)!.claim(f.k / f.n, hit, l.length); ours.get(w)!.claim(f.p, hit, l.length); }
      }
      later.push(() => {
        P.before.push(said); if (P.before.length > 2) P.before.shift();
        P.games.push(evs); if (P.games.length > KEEP) P.games.shift();
        for (const [k, l] of now) {
          const c: Counts = new Map(); for (const e of l) c.set(e.out, (c.get(e.out) ?? 0) + 1);
          let h = P.by.get(k); if (!h) P.by.set(k, (h = [])); h.push(c); if (h.length > KEEP) h.shift();
        }
        for (const e of evs) {
          const k = lk(g.map, e); let c = league.get(k); if (!c) league.set(k, (c = new Map())); c.set(e.out, (c.get(e.out) ?? 0) + 1);
          const sk = `${e.kind}|${e.id}|${e.out}`, s = P.spots.get(sk) ?? { n: 0, x: 0, y: 0 }; s.n++; s.x += (e.x - s.x) / s.n; s.y += (e.y - s.y) / s.n; P.spots.set(sk, s);
        }
      });
    }
    for (const f of later) f();
  });

  const habits = new Map<string, Habit[]>();
  for (const [key, P] of teams) {
    const map = key.split('__')[1], held = heldGames(P.games.length), last = held ? P.games.slice(-held).flat() : [], early = held ? P.before[P.before.length - held] : null, out: Habit[] = [];
    for (const [k, past] of P.by) {
      const kind = k.split('|')[0] as Kind, id = k.slice(kind.length + 1), lg = TEAMWIDE.has(kind) ? id : kind === 'op' ? '' : id.split('|')[1];
      const f = expect(past, league.get(lk(map, { kind, league: lg })), set[kind]); if (!f) continue;
      const before = early?.get(k) ?? null, seen = before ? last.filter(e => e.kind === kind && e.id === id) : [], s = P.spots.get(`${k}|${f.out}`)!;
      out.push({ kind, id, ...f, p: +f.p.toFixed(3), usual: +f.usual.toFixed(3), x: Math.round(s.x), y: Math.round(s.y), seen: P.games.flatMap((es, i) => es.filter(e => e.kind === kind && e.id === id && e.out === f.out).map(e => [P.games.length - 1 - i, e.n, Math.round(e.x), Math.round(e.y), ...(e.t == null ? [] : [e.t])] as Habit['seen'][number])).reverse().slice(0, 40),
        before: before ? { ...before, p: +before.p.toFixed(3), usual: +before.usual.toFixed(3) } : null, then: before && seen.length ? { hit: seen.filter(e => e.out === before.out).length, of: seen.length } : null });
    }
    habits.set(key, out);
  }
  // The usual ways into each site, any team: the first arrows of an attack.
  const routes: Record<string, Record<string, { out: string; p: number }[]>> = {};
  for (const [k, c] of league) { const [map, kind, site] = k.split('|'); if (kind === 'route') (routes[map] ??= {})[site] = [...c].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([o, n]) => ({ out: o, p: +(n / total(c)).toFixed(2) })); }
  const both = (k: Kind | 'all') => ({ raw: raw.get(k)!.out(), ours: ours.get(k)!.out(), rawOver70: raw.get(k)!.over(0.7), oursOver70: ours.get(k)!.over(0.7),
    logLoss: { raw: +(raw.get(k)!.ll / Math.max(1, raw.get(k)!.n)).toFixed(4), ours: +(ours.get(k)!.ll / Math.max(1, ours.get(k)!.n)).toFixed(4) } });
  return { habits, routes, metrics: { all: both('all'), ...Object.fromEntries(KINDS.map(k => [k, both(k)])) } as Record<Kind | 'all', ReturnType<typeof both>> };
}
