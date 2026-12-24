// What went with stopping a hit? Counter advice is usually a rule of thumb ("stack the site"). This measures it:
// every full-buy hit in the data, what the defence had in place, and whether they won, with numbers, money and
// timing held equal. An effect only counts as "holds" when it shows up in the early matches and again in the later ones.
import type { GameRef } from './predict.ts';
import { deathTime, econ, nearest, posNear, sitesOf, type Callout } from './round.ts';
import { attackPlan } from './strategy.ts';

export interface Hit { early: boolean; win: number; x: number[]; firstKill: 'def' | 'atk' | null }
/** What the defence can change, each as "one step more"; three more (a constant, money, time) keep the comparison fair. */
export const FACTORS = ['One more player alive than them', 'One more defender on the site when they arrive', 'Nobody over 45 m away, compared with everybody',
  'Each ability used toward the site as they arrive', 'Everybody 15 m or more apart, compared with nobody', 'Each ability used toward it earlier in the round'];

export function hits(games: GameRef[], callouts: Map<string, Callout[]>, split = 0.7): Hit[] {
  const out: Hit[] = [];
  games.forEach((ref, gi) => {
    const g = ref.load(), cs = callouts.get(g.map); if (!cs?.length) return;
    const sites = sitesOf(cs), dist = (p: number[], q: number[]) => Math.hypot(p[0] - q[0], p[1] - q[1]) / 100;
    for (const r of g.rounds) {
      const A = g.players.flatMap((p, i) => (p.team === r.atk ? [i] : [])), D = g.players.flatMap((p, i) => (p.team !== r.atk ? [i] : []));
      if (!r.win || econ(r, A) !== 'full' || econ(r, D) !== 'full') continue;
      const { site: name, t } = attackPlan(r, A, cs, sites); if (t == null || t < 8000) continue;
      const site = sites.find(s => s.sup === name)!, a = A.filter(s => deathTime(r, s) > t), d = D.filter(s => deathTime(r, s) > t);
      const pos = d.map(s => posNear(r, s, t, 2500)).filter(p => p != null);
      if (a.length < 3 || d.length < 2 || pos.length < d.length) continue;
      const thrown = (from: number, to: number) => r.casts.filter(c => {
        if (!D.includes(c.s) || c.sl === 'PASSIVE' || c.t < from || c.t >= to) return false;
        const h = Math.hypot(c.dx, c.dy) || 1; return nearest(cs, c.x + (c.dx / h) * 1500, c.y + (c.dy / h) * 1500).sup === name;
      }).length;
      const share = (f: (p: [number, number]) => boolean) => pos.filter(f).length / pos.length, first = r.kills.find(k => k.k >= 0 && D.includes(k.k) !== D.includes(k.v));
      out.push({
        early: gi / games.length < split, win: r.win === r.atk ? 0 : 1, firstKill: first ? (D.includes(first.k) ? 'def' : 'atk') : null,
        x: [d.length - a.length, pos.filter(p => nearest(cs, p[0], p[1]).sup === name).length, 1 - share(p => dist(p, [site.x, site.y]) > 45),
          thrown(t - 6000, t + 4000), share(p => pos.every(q => q === p || dist(p, q) > 15)), thrown(0, t - 6000),
          1, (D.reduce((q, s) => q + r.load[s], 0) - A.reduce((q, s) => q + r.load[s], 0)) / 5000, t / 60000],
      });
    }
  });
  return out;
}

/** Plain logistic regression by Newton's method: weights and their standard errors. */
export function logistic(X: number[][], y: number[]): { w: number[]; se: number[] } {
  const k = X[0].length; let w = Array(k).fill(0) as number[], inv: number[][] = [];
  for (let it = 0; it < 12; it++) {
    const M = Array.from({ length: k }, (_, i) => Array.from({ length: 2 * k }, (_, j) => (j === i ? 1e-6 : j === k + i ? 1 : 0))), g = Array(k).fill(0);
    X.forEach((x, i) => { const p = 1 / (1 + Math.exp(-x.reduce((s, v, j) => s + v * w[j], 0))); for (let a = 0; a < k; a++) { g[a] += (y[i] - p) * x[a]; for (let b = 0; b < k; b++) M[a][b] += p * (1 - p) * x[a] * x[b]; } });
    for (let i = 0; i < k; i++) { const p = M[i][i]; for (let j = 0; j < 2 * k; j++) M[i][j] /= p; for (let r = 0; r < k; r++) if (r !== i) { const f = M[r][i]; for (let j = 0; j < 2 * k; j++) M[r][j] -= f * M[i][j]; } }
    inv = M.map(r => r.slice(k)); w = w.map((v, a) => v + inv[a].reduce((s, h, b) => s + h * g[b], 0));
  }
  return { w, se: inv.map((r, i) => Math.sqrt(r[i])) };
}

export interface Factor { name: string; early: number; late: number; verdict: 'holds' | 'unproven' | 'nothing' }
export function counters(hs: Hit[]) {
  const E = hs.filter(h => h.early), L = hs.filter(h => !h.early), rate = (l: Hit[]) => (l.length ? +(l.reduce((s, h) => s + h.win, 0) / l.length).toFixed(3) : 0);
  if (E.length < 300 || L.length < 300) return null;       // too little to say anything (a quick build of a few teams)
  const base = rate(hs), a = logistic(E.map(h => h.x), E.map(h => h.win)), b = logistic(L.map(h => h.x), L.map(h => h.win));
  const factors: Factor[] = FACTORS.map((name, i) => {
    const za = a.w[i] / a.se[i], zb = b.w[i] / b.se[i], pts = (w: number) => +(100 * w * base * (1 - base)).toFixed(1);
    return { name, early: pts(a.w[i]), late: pts(b.w[i]), verdict: za * zb > 0 && Math.min(Math.abs(za), Math.abs(zb)) >= 2 ? 'holds' : Math.max(Math.abs(za), Math.abs(zb)) >= 2 ? 'unproven' : 'nothing' };
  });
  return { hits: hs.length, base, factors, firstKill: { def: rate(hs.filter(h => h.firstKill === 'def')), atk: rate(hs.filter(h => h.firstKill === 'atk')) } };
}
