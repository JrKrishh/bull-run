// Who does what: which player takes the first fight, goes into the site first, stays far from it, or holds the Operator.
// Each player is compared with others on the same agent, learned match by match, and checked on the later ones.
import type { GameRef } from './predict.ts';
import { deathTime, econ, posNear, rounds, sitesOf, type Callout } from './round.ts';
import { attackPlan } from './strategy.ts';
import { lean, type Said, type Seen } from './style.ts';

// pull and fade chosen on the 40-70% stretch of matches; far: more than 45 m from the site as the team hits it.
const SET = { duelAtk: [60, 0.94], duelDef: [150, 0.98], entry: [150, 0.98], far: [60, 0.94], op: [60, 0.94] } as const;
export type Job = keyof typeof SET;
export const JOBS = Object.keys(SET) as Job[];
/** A player who does a job more than others. p: how often to expect it next match; any: how often any player does it; seen: where it happened, newest first. */
export interface Role { job: Job; who: string; agent: string; p: number; any: number; n: number; seen: [number, number, number, number][] }
/** Far enough above an even share to say so. */
const STEP = 0.06;

export function roles(games: GameRef[], callouts: Map<string, Callout[]>) {
  const seen = Object.fromEntries(JOBS.map(j => [j, [] as Seen[]])) as Record<Job, Seen[]>, spots = new Map<string, [number, number, number, number][]>();
  games.forEach((ref, gi) => {
    const g = ref.load(), cs = callouts.get(g.map); if (!cs?.length) return; const sites = sitesOf(cs);
    for (const { r, A, D } of rounds(g)) {
      if (econ(r, A) === 'pistol') continue;
      const put = (j: Job, s: number, yes: boolean, at: [number, number] | null) => { const p = g.players[s]; seen[j].push({ gi, who: p.id, base: p.agent, v: yes ? 1 : 0 }); if (yes && at) { const k = `${j}|${p.id}|${g.map}`, l = spots.get(k); if (l) l.push([gi, r.n, at[0], at[1]]); else spots.set(k, [[gi, r.n, at[0], at[1]]]); } };
      const k = r.kills.find(q => q.k >= 0 && q.v >= 0 && D.includes(q.k) !== D.includes(q.v));
      if (k) for (const [job, ss] of [['duelAtk', A], ['duelDef', D]] as const) for (const s of ss) put(job, s, s === k.k || s === k.v, s === k.v ? [k.vx, k.vy] : s === k.k ? posNear(r, s, k.t, 4000) : null);
      const hit = attackPlan(r, A, cs, sites), st = sites.find(s => s.sup === hit.site), t = hit.t;
      if (st && t != null && t >= 8000) {
        const l = A.filter(s => deathTime(r, s) > t).map(s => ({ s, at: posNear(r, s, t, 3500) })).filter((q): q is { s: number; at: [number, number] } => q.at != null).map(q => ({ ...q, d: Math.hypot(q.at[0] - st.x, q.at[1] - st.y) })).sort((a, b) => a.d - b.d);
        if (l.length >= 4) for (const q of l) { put('entry', q.s, q === l[0], q.at); put('far', q.s, q.d > 4500, q.at); }
      }
      for (const s of D) put('op', s, r.gun[s] === 'operator', posNear(r, s, 8000, 4000));
    }
  });
  const L = Object.fromEntries(JOBS.map(j => [j, lean(seen[j], games.length, SET[j][0], SET[j][1], 0.7, 40)])) as Record<Job, ReturnType<typeof lean>>;
  const any = Object.fromEntries(JOBS.map(j => [j, seen[j].reduce((s, o) => s + o.v, 0) / Math.max(1, seen[j].length)])) as Record<Job, number>;
  /** The claims the app prints ("more than an even share"): what was said, and what came. */
  const held = Object.fromEntries(JOBS.map(j => { const l = L[j].test.filter(q => q.said - any[j] >= STEP), w = l.reduce((s, q) => s + q.w, 0), avg = (f: (q: Said) => number) => +(l.reduce((s, q) => s + q.w * f(q), 0) / Math.max(1, w)).toFixed(3); return [j, { said: avg(q => q.said), was: avg(q => q.was), any: +any[j].toFixed(3), rounds: w }]; })) as Record<Job, { said: number; was: number; any: number; rounds: number }>;
  /** What stands out about a player on the agent they last played here. `games`: match in date order -> its place in the deck. */
  const of = (id: string, who: string, agent: string, map: string, games: Map<number, number>): Role[] => JOBS.flatMap(j => {
    const u = L[j].usual(agent), q = L[j].of(id); if (u == null || !q || u + q.off - any[j] < STEP || held[j].was - any[j] < STEP / 2) return [];
    const at = (spots.get(`${j}|${id}|${map}`) ?? []).filter(s => games.has(s[0])).map(s => [games.get(s[0])!, s[1], Math.round(s[2]), Math.round(s[3])] as [number, number, number, number]).sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    return [{ job: j, who, agent, p: +Math.min(1, u + q.off).toFixed(2), any: +any[j].toFixed(2), n: q.rounds, seen: at.slice(0, 40) }];
  });
  return { of, held };
}
