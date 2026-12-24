// How a team plays, compared with every other team on the same map: how soon they hit, how much utility goes out early,
// whether somebody always stays behind. Teams differ less than people think, so a trait may only be mentioned if being
// that far from the usual came true again in later matches, in that direction. Win rates per site never did.
import type { GameRef } from './predict.ts';
import type { Moment, Row } from './plays.ts';
import { deathTime, econ, posNear, rounds, sitesOf, type Callout } from './round.ts';
import { attackPlan } from './strategy.ts';

/** Whose trait it is; pull: rounds the usual weighs; fade: weight kept per match of age (both chosen on the 40-70% stretch of matches); step: how far from the usual before it is worth a word. */
const SET = {
  hitTime: ['atk', 30, 0.97, 2], atkUtil: ['atk', 30, 0.97, 0.4], defUtil: ['def', 30, 0.97, 0.4], operator: ['def', 30, 0.97, 0.05],
  lurk: ['atk', 120, 0.99, 0.04], earlyAtk: ['atk', 60, 0.97, 0.04], earlyDef: ['def', 30, 0.94, 0.04], force: ['any', 15, 0.94, 0.05], save: ['def', 60, 0.94, 0.04],
  tradeAtk: ['atk', 60, 0.94, 0.04], arrive: ['def', 120, 0.99, 0.1], push: ['def', 120, 0.99, 0.08],
} as const satisfies Record<string, readonly ['atk' | 'def' | 'any', number, number, number]>;
export type Trait = keyof typeof SET;
export const TRAITS = Object.keys(SET) as Trait[];
/** Expected next match, the usual on this map, rounds behind it, and whether it may be said that they are above or below the usual. */
export interface Style { value: number; usual: number; rounds: number; stands: 'high' | 'low' | null }

export interface Seen { gi: number; who: string; base: string; v: number }
export interface Said { said: number; was: number; usual: number; w: number }
/** Goes through the matches in order: says how far `who` will be from the usual of its `base`, then looks, then learns. `each` gets what was said and what came, match by match. */
export function lean(seen: Seen[], games: number, pull: number, fade: number, split = 0.7, min = 15, each?: (gi: number, who: string, said: number, vs: number[]) => void) {
  const usual = new Map<string, { s: number; n: number }>(), who = new Map<string, { s: number; n: number; all: number }>(), test: Said[] = [], off = (t: { s: number; n: number }) => t.s / (t.n + pull);
  for (let i = 0; i < seen.length; ) {
    const now = new Map<string, Seen[]>(); let j = i; for (; j < seen.length && seen[j].gi === seen[i].gi; j++) { const k = `${seen[j].who}|${seen[j].base}`, l = now.get(k); if (l) l.push(seen[j]); else now.set(k, [seen[j]]); }
    for (const l of now.values()) {
      const U = usual.get(l[0].base); if (!U || U.n < 50) continue;
      const avg = U.s / U.n, T = who.get(l[0].who) ?? { s: 0, n: 0, all: 0 };
      each?.(seen[i].gi, l[0].who, avg + off(T), l.map(o => o.v));
      if (seen[i].gi / games >= split && T.all >= min) test.push({ said: avg + off(T), was: l.reduce((q, o) => q + o.v, 0) / l.length, usual: avg, w: l.length });
      T.s = (T.s + l.reduce((q, o) => q + o.v - avg, 0)) * fade; T.n = (T.n + l.length) * fade; T.all += l.length; who.set(l[0].who, T);
    }
    for (const l of now.values()) for (const o of l) { const U = usual.get(o.base) ?? { s: 0, n: 0 }; U.s += o.v; U.n++; usual.set(o.base, U); }
    i = j;
  }
  return { test, usual: (base: string) => { const U = usual.get(base); return U && U.n >= 50 ? U.s / U.n : null; },
    of: (id: string) => { const T = who.get(id); return T && T.all >= min ? { off: off(T), rounds: T.all } : null; } };
}

/** Every time a team was said to be at least `step` above (or below) the usual: how far off they were said to be, and were. It holds if at least half of it came. */
export interface Held { said: number; was: number; rounds: number; holds: boolean }
export function held(test: Said[], step: number, up: boolean): Held {
  const l = test.filter(q => (up ? q.said - q.usual : q.usual - q.said) >= step), w = l.reduce((s, q) => s + q.w, 0), avg = (f: (q: Said) => number) => +(l.reduce((s, q) => s + q.w * f(q), 0) / Math.max(1, w)).toFixed(3), said = avg(q => q.said - q.usual), was = avg(q => q.was - q.usual);
  return { said, was, rounds: w, holds: w >= 200 && was / said >= 0.5 };
}

export function styles(games: GameRef[], callouts: Map<string, Callout[]>, rows: Record<Moment, Row[]>) {
  const seen = Object.fromEntries(TRAITS.map(t => [t, [] as Seen[]])) as Record<Trait, Seen[]>;
  games.forEach((ref, gi) => {
    const g = ref.load(), cs = callouts.get(g.map); if (!cs?.length) return; const sites = sitesOf(cs);
    for (const { r, A, D, def } of rounds(g)) {
      const put = (t: Trait, who: string, v: number | null) => { if (v != null) seen[t].push({ gi, who, base: g.map, v }); }, ea = econ(r, A), ed = econ(r, D);
      if (r.n === 2 || r.n === 14) { const before = g.rounds.find(q => q.n === r.n - 1)?.win; if (before) put('force', before === r.atk ? def : r.atk, (before === r.atk ? ed : ea) === 'eco' ? 0 : 1); }
      if (r.plant) { const left = (ss: number[]) => ss.filter(s => deathTime(r, s) > r.plant!.t).length; if (left(D) && left(D) < left(A)) put('save', def, r.defuse || r.kills.some(k => k.t > r.plant!.t) ? 0 : 1); }
      if (ea !== 'full' || ed !== 'full') continue;
      const early = (ss: number[]) => r.casts.filter(c => ss.includes(c.s) && c.sl !== 'PASSIVE' && c.t >= 0 && c.t < 15000).length, hit = attackPlan(r, A, cs, sites), t = hit.t != null && hit.t >= 8000 ? hit.t : null, st = sites.find(s => s.sup === hit.site);
      put('hitTime', r.atk, t == null ? null : t / 1000); put('atkUtil', r.atk, early(A)); put('defUtil', def, early(D)); put('operator', def, D.some(s => r.gun[s] === 'operator') ? 1 : 0);
      const k = r.kills.find(q => q.k >= 0 && q.v >= 0 && D.includes(q.k) !== D.includes(q.v)); if (k) { put('earlyAtk', r.atk, k.t < 20000 ? 1 : 0); put('earlyDef', def, k.t < 20000 ? 1 : 0); }
      if (t != null && st) { const p = A.filter(s => deathTime(r, s) > t).map(s => posNear(r, s, t, 3500)).filter(q => q != null); if (p.length >= 4) put('lurk', r.atk, p.some(q => Math.hypot(q[0] - st.x, q[1] - st.y) > 4500) ? 1 : 0); }
    }
  });
  const from = (l: Row[], id: 'arrive' | 'push' | 'tradeAtk') => { for (const r of l) if (r.x[id] != null) seen[id].push({ gi: r.gi, who: SET[id][0] === 'atk' ? r.atk : r.def, base: r.map, v: r.x[id]! }); };
  from(rows.hit, 'arrive'); from(rows.early, 'push'); from(rows.first, 'tradeAtk');
  const L = Object.fromEntries(TRAITS.map(t => [t, lean(seen[t], games.length, SET[t][1], SET[t][2])])) as Record<Trait, ReturnType<typeof lean>>;
  const came = Object.fromEntries(TRAITS.map(t => [t, { high: held(L[t].test, SET[t][3], true), low: held(L[t].test, SET[t][3], false) }])) as Record<Trait, Record<'high' | 'low', Held>>;
  /** What to expect of a team on a map next match; null where the data is too thin. */
  const of = (id: string, map: string) => Object.fromEntries(TRAITS.map(t => {
    const u = L[t].usual(map), q = L[t].of(id); if (u == null || !q) return [t, null];
    const way = q.off >= SET[t][3] ? 'high' : q.off <= -SET[t][3] ? 'low' : null;
    return [t, { value: +(u + q.off).toFixed(2), usual: +u.toFixed(2), rounds: q.rounds, stands: way && came[t][way].holds ? way : null }];
  })) as Record<Trait, Style | null>;
  return { of, held: came };
}
