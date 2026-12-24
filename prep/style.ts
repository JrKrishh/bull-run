// A team's pace and spending: how soon they hit, how much utility goes out early, how often they field an Operator.
// These carry over from match to match (checked below); win rates per site do not. Counted against the usual for each
// map, so a slow map does not make a team look slow.
import type { GameRef } from './predict.ts';
import { econ, sitesOf, type Callout } from './round.ts';
import { attackPlan } from './strategy.ts';

export const TRAITS = ['hitTime', 'atkUtil', 'defUtil', 'operator'] as const;
export type Trait = (typeof TRAITS)[number];
export interface Style { value: number; usual: number; rounds: number }      // expected next match, usual on this map, rounds behind it
const PULL = 30, FADE = 0.97;                                                // chosen on the 40-70% stretch of matches

/** One value per trait for a full-buy round (null when the round says nothing about it). */
function read(g: ReturnType<GameRef['load']>, r: (typeof g)['rounds'][number], cs: Callout[]): { atk: string; def: string; v: Record<Trait, number | null> } | null {
  const A = g.players.flatMap((p, i) => (p.team === r.atk ? [i] : [])), D = g.players.flatMap((p, i) => (p.team !== r.atk ? [i] : []));
  if (A.length !== 5 || D.length !== 5 || econ(r, A) !== 'full' || econ(r, D) !== 'full') return null;
  const early = (ss: number[]) => r.casts.filter(c => ss.includes(c.s) && c.sl !== 'PASSIVE' && c.t >= 0 && c.t < 15000).length, t = attackPlan(r, A, cs, sitesOf(cs)).t;
  return { atk: r.atk, def: g.players[D[0]].team, v: { hitTime: t != null && t >= 8000 ? t / 1000 : null, atkUtil: early(A), defUtil: early(D), operator: D.some(s => r.gun[s] === 'operator') ? 1 : 0 } };
}

export function styles(games: GameRef[], callouts: Map<string, Callout[]>, split = 0.7) {
  const usual = new Map<string, { s: number; n: number }>(), team = new Map<string, { s: number; n: number; all: number }>();
  const err = Object.fromEntries(TRAITS.map(t => [t, { plain: 0, ours: 0 }])) as Record<Trait, { plain: number; ours: number }>;
  const side = (t: Trait) => (t === 'hitTime' || t === 'atkUtil' ? 'atk' : 'def') as 'atk' | 'def';
  games.forEach((ref, gi) => {
    const g = ref.load(), cs = callouts.get(g.map); if (!cs?.length) return;
    const rs = g.rounds.map(r => read(g, r, cs)).filter(r => r != null);
    for (const t of TRAITS) {
      const mk = `${t}|${g.map}`, M = usual.get(mk) ?? { s: 0, n: 0 }, avg = M.n ? M.s / M.n : null, by = new Map<string, number[]>();
      for (const r of rs) if (r.v[t] != null) by.set(r[side(t)], [...(by.get(r[side(t)]) ?? []), r.v[t]!]);
      for (const [id, vs] of by) {
        const k = `${t}|${id}`, T = team.get(k) ?? { s: 0, n: 0, all: 0 }, now = vs.reduce((a, b) => a + b, 0) / vs.length;
        if (avg != null && M.n >= 50) {
          if (gi / games.length >= split && vs.length >= 3) { err[t].plain += vs.length * (now - avg) ** 2; err[t].ours += vs.length * (now - avg - T.s / (T.n + PULL)) ** 2; }
          T.s = (T.s + vs.reduce((q, v) => q + v - avg, 0)) * FADE; T.n = (T.n + vs.length) * FADE; T.all += vs.length; team.set(k, T);
        }
      }
      for (const vs of by.values()) for (const v of vs) { M.s += v; M.n++; }
      usual.set(mk, M);
    }
  });
  /** What to expect of a team on a map next match; null where the data is too thin. */
  const of = (id: string, map: string) => Object.fromEntries(TRAITS.map(t => { const M = usual.get(`${t}|${map}`), T = team.get(`${t}|${id}`); return [t, M && M.n >= 50 && T && T.all >= 15 ? { value: +(M.s / M.n + T.s / (T.n + PULL)).toFixed(2), usual: +(M.s / M.n).toFixed(2), rounds: T.all } : null]; })) as Record<Trait, Style | null>;
  return { of, better: Object.fromEntries(TRAITS.map(t => [t, +(100 * (1 - err[t].ours / Math.max(1e-9, err[t].plain))).toFixed(1)])) as Record<Trait, number> };
}
