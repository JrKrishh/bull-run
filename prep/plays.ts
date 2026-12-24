// What works? Everything the strategist may tell a team to do is a "play" measured here first, on every round in the
// data. Each play is compared inside the same match and side, with players alive, money and time held equal, once on the
// early matches and once on the later ones. It "holds" only when both agree. Advice that fails is kept, and shown as thrown out.
import type { GameRef } from './predict.ts';
import { duels, type Side } from './positions.ts';
import { deathTime, econ, lookOf, nearest, posNear, sitesOf, traps, utilityToward, type Callout } from './round.ts';
import { attackPlan } from './strategy.ts';

type P = [number, number];
const m = (p: P, q: P) => Math.hypot(p[0] - q[0], p[1] - q[1]) / 100;
const share = (l: P[], f: (p: P) => boolean) => (l.length ? l.filter(f).length / l.length : 0);
/** One moment of one round: `g` match and side (the comparison group), `win` for the attack, `c` what is held equal, `x` the plays. */
export interface Row { g: string; gi: number; n: number; p?: P; map: string; atk: string; def: string; early: boolean; win: number; c: number[]; x: Record<string, number | null>; y?: number }
export type Moment = 'hit' | 'plant' | 'early' | 'first' | 'duel';
export interface PlayDef { id: string; side: 'atk' | 'def'; at: Moment; name: string; step: string; outcome?: 'traded' | 'fight' }

export const PLAYS: PlayDef[] = [
  { id: 'angles', side: 'atk', at: 'hit', name: 'Come at the site from more than one side', step: 'each 90° between your first and last angle' },
  { id: 'gap', side: 'atk', at: 'hit', name: 'Keep space between teammates on the site', step: 'each 5 m more' },
  { id: 'empty', side: 'atk', at: 'hit', name: 'Hit when fewer defenders are close', step: 'each defender fewer within 35 m' },
  { id: 'weak', side: 'atk', at: 'hit', name: 'Hit the site they lost most often before', step: 'each 10 points their past record looks worse there' },
  { id: 'fake', side: 'atk', at: 'hit', name: 'Show another site first', step: 'compared with going straight there' },
  { id: 'split', side: 'atk', at: 'hit', name: 'Split into two groups eight seconds before', step: 'compared with one entry' },
  { id: 'fast', side: 'atk', at: 'hit', name: 'Hit before 0:30', step: 'compared with later' },
  { id: 'offOp', side: 'atk', at: 'hit', name: 'Hit away from their Operator', step: 'compared with hitting where it stands' },
  { id: 'offTrap', side: 'atk', at: 'hit', name: 'Avoid the site with their traps', step: 'compared with the trapped site' },
  { id: 'opUtil', side: 'atk', at: 'early', name: 'Use utility on their Operator in the first 12 s', step: 'compared with not' },
  { id: 'tradeAtk', side: 'atk', at: 'first', name: 'Keep a teammate within 10 m of whoever goes in first', step: 'a first death traded within 5 s, compared with nobody that close', outcome: 'traded' },
  { id: 'usedAtk', side: 'atk', at: 'duel', name: 'Attacking, use an ability on them just before the first fight', step: 'one toward the enemy in the 3.5 s before, compared with none: chance to win the fight', outcome: 'fight' },
  { id: 'stillAtk', side: 'atk', at: 'duel', name: 'Attacking, stand still for the first fight', step: 'compared with walking into it' },
  { id: 'out', side: 'atk', at: 'plant', name: 'Play the planted spike from 15 m or more', step: 'everybody, compared with nobody' },
  { id: 'near', side: 'def', at: 'hit', name: 'Have one more defender close when they arrive', step: 'each defender more within 25 m of the site' },
  { id: 'arrive', side: 'def', at: 'hit', name: 'Save utility for the moment they arrive', step: 'each ability used toward the site as they arrive' },
  { id: 'soon', side: 'def', at: 'hit', name: 'Use utility toward the site early', step: 'each ability used there more than 6 s before' },
  { id: 'apart', side: 'def', at: 'hit', name: 'Hold from different spots', step: 'everybody 15 m or more apart, compared with nobody' },
  { id: 'rotate', side: 'def', at: 'early', name: 'Move people early to the site you expect', step: 'each defender more there ten seconds after the read' },
  { id: 'push', side: 'def', at: 'early', name: 'Push up on them early', step: 'each defender within 25 m of them at 0:12' },
  { id: 'tradeDef', side: 'def', at: 'first', name: 'Keep a teammate within 10 m of whoever fights first', step: 'a first death traded within 5 s, compared with nobody that close', outcome: 'traded' },
  { id: 'usedDef', side: 'def', at: 'duel', name: 'Defending, use an ability on them just before the first fight', step: 'one toward the enemy in the 3.5 s before, compared with none' },
  { id: 'stillDef', side: 'def', at: 'duel', name: 'Defending, stand still and let them walk into the first fight', step: 'compared with walking into it' },
  { id: 'backDef', side: 'def', at: 'duel', name: 'Fight from a new spot after you showed one', step: '8 m or more from every earlier fight of the half, compared with the same spot' },
  { id: 'retake', side: 'def', at: 'plant', name: 'Start the retake inside 20 s', step: 'compared with a later first fight' },
  { id: 'closer', side: 'def', at: 'plant', name: 'Have one more defender close at the plant', step: 'each defender within 30 m of the spike' },
];

export function measure(games: GameRef[], callouts: Map<string, Callout[]>, split = 0.7): Record<Moment, Row[]> {
  const rows: Record<Moment, Row[]> = { hit: [], plant: [], early: [], first: [], duel: [] };
  // Records kept from earlier matches only: where teams go after a look, and how sites were attacked.
  const go = new Map<string, Record<string, number>>(), rec = new Map<string, [number, number]>();
  const rate = (k: string) => rec.get(k) ?? [0, 0];
  games.forEach((ref, gi) => {
    const g = ref.load(), cs = callouts.get(g.map); if (!cs?.length) return;
    const sites = sitesOf(cs), early = gi / games.length < split, later: (() => void)[] = [], fought = new Map<number, [number, number, number][]>();
    for (const r of g.rounds) {
      const A = g.players.flatMap((p, i) => (p.team === r.atk ? [i] : [])), D = g.players.flatMap((p, i) => (p.team !== r.atk ? [i] : []));
      if (!r.win || A.length !== 5 || D.length !== 5) continue;
      const def = g.players[D[0]].team, win = r.win === r.atk ? 1 : 0, ap = attackPlan(r, A, cs, sites), full = econ(r, A) === 'full' && econ(r, D) === 'full';
      const money = (A.reduce((q, s) => q + r.load[s], 0) - D.reduce((q, s) => q + r.load[s], 0)) / 5000, row = { g: `${gi}${r.atk}`, gi, n: r.n, map: g.map, atk: r.atk, def, early, win };
      const alive = (ss: number[], t: number) => ss.filter(s => deathTime(r, s) > t), pos = (ss: number[], t: number, tol = 2500) => ss.map(s => posNear(r, s, t, tol)).filter(p => p != null);
      const used = (ss: number[], to: string, a: number, b: number) => r.casts.filter(c => { if (!ss.includes(c.s) || c.sl === 'PASSIVE' || c.t < a || c.t >= b) return false; const h = Math.hypot(c.dx, c.dy) || 1; return nearest(cs, c.x + (c.dx / h) * 1500, c.y + (c.dy / h) * 1500).sup === to; }).length;
      const op = D.find(s => r.gun[s] === 'operator'), site = sites.find(s => s.sup === ap.site), k1 = r.kills.find(k => k.k >= 0 && k.v >= 0 && D.includes(k.k) !== D.includes(k.v));

      // Fights while everybody is still alive: who stood, who walked, and whose ability came first.
      for (const d of duels(r, A, D, fought)) if (d.first && d.won) {
        const still = (q: Side) => (q.move ? (q.move === 'hold' ? 1 : 0) : null), gun = (f: (q: Side) => boolean) => (f(d.a) ? 1 : 0) - (f(d.b) ? 1 : 0);
        rows.duel.push({ ...row, c: [money, d.t / 30000, d.d / 10, gun(q => q.rifle), gun(q => q.sniper), Math.min(20, d.a.mate ?? 20) / 10, Math.min(20, d.b.mate ?? 20) / 10], y: d.won === 'a' ? 1 : 0,
          x: { usedAtk: d.a.used ? 1 : 0, stillAtk: still(d.a), usedDef: d.b.used ? 1 : 0, stillDef: still(d.b), backDef: d.b.back == null ? null : d.b.back ? 0 : 1 } });
      }
      if (full && site && ap.t != null && ap.t >= 8000) {
        const t = ap.t, st: P = [site.x, site.y], a = alive(A, t), d = alive(D, t), pa = pos(a, t), pd = pos(d, t);
        if (pa.length === a.length && pd.length === d.length && a.length >= 3 && d.length) {
          const on = pa.filter(p => m(p, st) < 25), ang = pa.filter(p => m(p, st) < 30).map(p => Math.atan2(p[1] - st[1], p[0] - st[0]));
          const opAt = op != null && deathTime(r, op) > t ? posNear(r, op, t, 2500) : null, tr = traps(r, D), L = rate(g.map + site.sup), T = rate(def + g.map + site.sup), lg = L[1] ? L[0] / L[1] : 0.5;
          rows.hit.push({ ...row, p: st, c: [a.length - d.length, money, t / 60000], x: {
            angles: ang.length > 1 ? Math.max(...ang.flatMap(p => ang.map(q => { const v = Math.abs(p - q); return v > Math.PI ? 2 * Math.PI - v : v; }))) / (Math.PI / 2) : null,
            gap: on.length > 1 ? Math.min(20, on.reduce((s, p) => s + Math.min(...on.filter(q => q !== p).map(q => m(p, q))), 0) / on.length) / 5 : null,
            empty: -pd.filter(p => m(p, st) < 35).length, weak: L[1] >= 30 ? 10 * ((T[0] + 20 * lg) / (T[1] + 20) - lg) : null,
            fake: ap.plan === 'Fake or rotate' ? 1 : 0, split: ap.plan === 'Fake or rotate' ? null : ap.plan === 'Split' ? 1 : 0, fast: t < 30000 ? 1 : 0,
            offOp: opAt ? (m(opAt, st) >= 30 ? 1 : 0) : null, offTrap: tr.length ? (tr.some(c => nearest(cs, c.x, c.y).sup === site.sup) ? 0 : 1) : null,
            near: pd.filter(p => m(p, st) < 25).length, arrive: used(D, site.sup, t - 6000, t + 4000), soon: used(D, site.sup, 0, t - 6000), apart: share(pd, p => pd.every(q => q === p || m(p, q) > 15)),
          } });
        }
        later.push(() => { for (const k of [g.map + site.sup, def + g.map + site.sup]) { const v = rate(k); rec.set(k, [v[0] + win, v[1] + 1]); } });
      }
      if (full) {
        const x: Row['x'] = {}, at12 = pos(alive(A, 12000), 12000, 3500);
        x.push = pos(alive(D, 12000), 12000, 3500).filter(p => at12.some(q => m(p, q) < 25)).length;
        const spot = op != null ? posNear(r, op, 8000, 3000) : null;
        x.opUtil = !spot ? null : r.casts.some(c => { if (!A.includes(c.s) || c.sl === 'PASSIVE' || c.t < 0 || c.t >= 12000) return false; const v = [spot[0] - c.x, spot[1] - c.y], l = Math.hypot(v[0], v[1]) || 1, h = Math.hypot(c.dx, c.dy) || 1; return l < 5000 && (v[0] * c.dx + v[1] * c.dy) / (l * h) > 0.94; }) ? 1 : 0;
        // The read a defence could make at 0:20 from where the utility went, and whether people had moved there ten seconds later.
        const look = lookOf(utilityToward(r, A, cs, 20000)), n = (k: string, s: string) => go.get(k)?.[s] ?? 0, tot = (k: string) => Object.values(go.get(k) ?? {}).reduce((q, v) => q + v, 0), lk = g.map + look, tk = r.atk + lk;
        const best = tot(lk) < 20 ? null : sites.map(s => ({ s, p: (n(tk, s.sup) + (16 * n(lk, s.sup)) / tot(lk)) / (tot(tk) + 16) })).sort((p, q) => q.p - p.p)[0];
        x.rotate = best && best.p >= 0.6 && (ap.t == null || ap.t > 25000) ? pos(alive(D, 30000), 30000, 4000).filter(p => m(p, [best.s.x, best.s.y]) < 30).length : null;
        rows.early.push({ ...row, c: [alive(A, 30000).length - alive(D, 30000).length, money], x });
        if (site) later.push(() => { for (const k of [lk, tk]) { const v = go.get(k) ?? {}; v[site.sup] = (v[site.sup] ?? 0) + 1; go.set(k, v); } });
        if (k1) {
          const dead = D.includes(k1.v) ? D : A, near = pos(alive(dead, k1.t).filter(s => s !== k1.v), k1.t), by = near.length ? Math.min(...near.map(p => m(p, [k1.vx, k1.vy]))) : null;
          if (by != null) rows.first.push({ ...row, p: [k1.vx, k1.vy], c: [money], x: { [dead === D ? 'tradeDef' : 'tradeAtk']: by < 10 ? 1 : 0 }, y: r.kills.some(k => k.v === k1.k && k.t > k1.t && k.t <= k1.t + 5000) ? 1 : 0 });
        }
      }
      if (r.plant) {
        const t = r.plant.t, sp: P = [r.plant.x, r.plant.y], a = alive(A, t), d = alive(D, t), pa = pos(a, t + 6000, 4000), fight = r.kills.find(k => k.t > t);
        if (a.length && d.length >= 2 && pa.length) rows.plant.push({ ...row, p: sp, c: [a.length - d.length, money, a.length], x: {
          out: share(pa, p => m(p, sp) > 15), retake: fight ? (fight.t - t < 20000 ? 1 : 0) : null, closer: pos(d, t, 3000).filter(p => m(p, sp) < 30).length } });
      }
    }
    for (const f of later) f();
  });
  return rows;
}

/** Least squares inside each match and side (every column has its group's average removed): weights and standard errors, in points. */
export function within(rows: Row[], xs: ((r: Row) => number)[], y: (r: Row) => number): { w: number[]; se: number[]; n: number } {
  const by = new Map<string, Row[]>(); for (const r of rows) { const l = by.get(r.g); if (l) l.push(r); else by.set(r.g, [r]); }
  const k = xs.length, M = Array.from({ length: k }, (_, i) => Array.from({ length: 2 * k }, (_, j) => (j === k + i ? 1 : j === i ? 1e-9 : 0) as number)), b = Array(k).fill(0) as number[], pts: { x: number[]; y: number }[] = []; let groups = 0;
  for (const l of by.values()) {
    if (l.length < 2) continue; groups++;
    const X = l.map(r => xs.map(f => f(r))), Y = l.map(y), mx = xs.map((_, j) => X.reduce((s, v) => s + v[j], 0) / l.length), my = Y.reduce((s, v) => s + v, 0) / l.length;
    X.forEach((v, i) => pts.push({ x: v.map((q, j) => q - mx[j]), y: Y[i] - my }));
  }
  for (const p of pts) for (let i = 0; i < k; i++) { b[i] += p.x[i] * p.y; for (let j = 0; j < k; j++) M[i][j] += p.x[i] * p.x[j]; }
  for (let i = 0; i < k; i++) { const v = M[i][i]; for (let j = 0; j < 2 * k; j++) M[i][j] /= v; for (let r = 0; r < k; r++) if (r !== i) { const f = M[r][i]; for (let j = 0; j < 2 * k; j++) M[r][j] -= f * M[i][j]; } }
  const w = M.map(r => r.slice(k).reduce((s, v, j) => s + v * b[j], 0)), rss = pts.reduce((s, p) => s + (p.y - p.x.reduce((q, v, j) => q + v * w[j], 0)) ** 2, 0), s2 = rss / Math.max(1, pts.length - groups - k);
  return { w: w.map(v => 100 * v), se: M.map((r, i) => 100 * Math.sqrt(s2 * r[k + i])), n: pts.length };
}

export interface Play extends PlayDef { early: number; late: number; seEarly: number; seLate: number; n: number; verdict: Verdict; won?: { early: number; late: number } }
export type Verdict = 'holds' | 'unproven' | 'nothing';
const r1 = (v: number) => +v.toFixed(1), verdict = (za: number, zb: number): Verdict => (za * zb > 0 && Math.min(Math.abs(za), Math.abs(zb)) >= 2 ? 'holds' : Math.max(Math.abs(za), Math.abs(zb)) >= 2 ? 'unproven' : 'nothing');
export function judge(rows: Record<Moment, Row[]>): { plays: Play[]; follow: Follow[] } | null {
  if (rows.hit.filter(r => r.early).length < 300 || rows.hit.filter(r => !r.early).length < 300) return null;   // a quick build of a few teams is too little to say anything
  const plays = PLAYS.map(p => {
    const l = rows[p.at].filter(r => r.x[p.id] != null), y = (r: Row) => (p.outcome ? r.y! : p.side === 'atk' ? r.win : 1 - r.win), ctl = (l[0]?.c ?? []).slice(0, p.id === 'fast' ? 2 : undefined).map((_, i) => (r: Row) => r.c[i]);   // timing cannot be held equal for a play that is about timing
    const [a, b] = [true, false].map(e => within(l.filter(r => r.early === e), [r => r.x[p.id]!, ...ctl], y)), za = a.w[0] / a.se[0], zb = b.w[0] / b.se[0];
    // A play that is about trading still has to win rounds: the verdict is about winning, for every play.
    const W = p.outcome ? [true, false].map(e => within(l.filter(r => r.early === e), [r => r.x[p.id]!, ...ctl], r => (p.side === 'atk' ? r.win : 1 - r.win))) : null, [wa, wb] = W ? W.map(q => q.w[0] / q.se[0]) : [za, zb];
    return { ...p, early: r1(a.w[0]), late: r1(b.w[0]), seEarly: r1(a.se[0]), seLate: r1(b.se[0]), n: a.n + b.n, verdict: verdict(wa, wb), ...(W ? { won: { early: r1(W[0].w[0]), late: r1(W[1].w[0]) } } : {}) } as Play;
  });
  return { plays, follow: [follow(rows.hit, plays, 'atk', 'hit'), follow(rows.hit, plays, 'def', 'hit'), follow(rows.plant, plays, 'def', 'plant')].filter(f => f != null) };
}

/** Do rounds that follow the plan go better? Plays and their weights come from the early matches alone; the later matches only check them. */
export interface Follow { side: 'atk' | 'def'; at: Moment; plays: string[]; rounds: number; most: number; least: number; points: number; se: number }
function follow(all: Row[], plays: Play[], side: 'atk' | 'def', at: Moment): Follow | null {
  const use = plays.filter(p => p.side === side && p.at === at && !p.outcome && p.early / p.seEarly >= 2).map(p => p.id); if (!use.length) return null;
  const l = all.filter(r => use.every(k => r.x[k] != null)), y = (r: Row) => (side === 'atk' ? r.win : 1 - r.win), ctl = l[0].c.map((_, i) => (r: Row) => r.c[i]);
  const { w } = within(l.filter(r => r.early), [...use.map(k => (r: Row) => r.x[k]!), ...ctl], y), score = (r: Row) => use.reduce((s, k, i) => s + w[i] * r.x[k]!, 0);
  // Within each later match: the third of rounds that followed the plan most against the third that did least.
  const late = l.filter(r => !r.early), order = [...late].sort((a, b) => score(a) - score(b)), low = score(order[Math.floor(order.length / 3)]), high = score(order[Math.floor((2 * order.length) / 3)]);
  const ends = late.filter(r => score(r) >= high || score(r) <= low), avg = (q: Row[]) => q.reduce((s, r) => s + y(r), 0) / Math.max(1, q.length), f = within(ends, [r => (score(r) >= high ? 1 : 0), ...ctl], y);
  return { side, at, plays: use, rounds: ends.length, most: +avg(ends.filter(r => score(r) >= high)).toFixed(3), least: +avg(ends.filter(r => score(r) <= low)).toFixed(3), points: r1(f.w[0]), se: r1(f.se[0]) };
}

/** The plays again as rules that a round kept or broke, for looking back at a team's own rounds. */
const RULES: { id: string; side: 'atk' | 'def'; at: Moment; kept: (v: number) => boolean; name: string; broke: string }[] = [
  { id: 'empty', side: 'atk', at: 'hit', kept: v => v >= -2, name: 'Hit a site with two defenders or fewer close', broke: 'three or more defenders were within 35 m of the site' },
  { id: 'angles', side: 'atk', at: 'hit', kept: v => v >= 0.67, name: 'Come at the site from more than one side', broke: 'everybody came from about the same side' },
  { id: 'gap', side: 'atk', at: 'hit', kept: v => v >= 1, name: 'Keep 5 m between teammates on the site', broke: 'teammates on the site stood closer than 5 m' },
  { id: 'near', side: 'def', at: 'hit', kept: v => v >= 2, name: 'Have two defenders close when they arrive', broke: 'fewer than two defenders were within 25 m of the site' },
  { id: 'arrive', side: 'def', at: 'hit', kept: v => v >= 1, name: 'Use utility as they arrive', broke: 'no utility went toward the site as they arrived' },
  { id: 'retake', side: 'def', at: 'plant', kept: v => v === 1, name: 'Start the retake inside 20 s', broke: 'the first fight came later than 20 s after the plant' },
  { id: 'closer', side: 'def', at: 'plant', kept: v => v >= 1, name: 'Have somebody close at the plant', broke: 'nobody was within 30 m of the spike' },
];
export interface Rule { id: string; side: 'atk' | 'def'; name: string; broke: string; early: number; late: number; kept: number; verdict: Verdict }
/** What keeping each rule was worth in earlier and in later matches, in points of win chance. */
export const rules = (rows: Record<Moment, Row[]>): Rule[] => RULES.map(({ kept, at, ...q }) => {
  const l = rows[at].filter(r => r.x[q.id] != null), ctl = (l[0]?.c ?? []).map((_, i) => (r: Row) => r.c[i]);
  const [a, b] = [true, false].map(e => within(l.filter(r => r.early === e), [r => (kept(r.x[q.id]!) ? 1 : 0), ...ctl], r => (q.side === 'atk' ? r.win : 1 - r.win)));
  return { ...q, early: r1(a.w[0]), late: r1(b.w[0]), kept: +(l.filter(r => kept(r.x[q.id]!)).length / Math.max(1, l.length)).toFixed(2), verdict: verdict(a.w[0] / a.se[0], b.w[0] / b.se[0]) };
});

/** A team's own record on each rule in the given matches. lost: the rounds that broke it and were lost, newest first [index into games, round, x, y, when they hit in ms; 0: at the plant]. */
export interface Review { id: string; kept: number; n: number; usual: number; lost: [number, number, number, number, number][] }
export function review(rows: Record<Moment, Row[]>): (team: string, map: string, games: Map<number, number>) => Review[] {
  const by = new Map<string, Row[]>(), all = new Map<string, [number, number]>();
  for (const q of RULES) for (const r of rows[q.at]) { const v = r.x[q.id]; if (v == null) continue; const k = `${q.id}|${q.side === 'atk' ? r.atk : r.def}|${r.map}`, l = by.get(k); if (l) l.push(r); else by.set(k, [r]); const u = all.get(q.id + r.map) ?? [0, 0]; all.set(q.id + r.map, [u[0] + (q.kept(v) ? 1 : 0), u[1] + 1]); }
  return (team, map, games) => RULES.flatMap(q => {
    const l = (by.get(`${q.id}|${team}|${map}`) ?? []).filter(r => games.has(r.gi)), u = all.get(q.id + map); if (l.length < 8 || !u) return [];
    const lost = l.filter(r => !q.kept(r.x[q.id]!) && (q.side === 'atk') !== (r.win === 1)).map(r => [games.get(r.gi)!, r.n, Math.round(r.p![0]), Math.round(r.p![1]), q.at === 'hit' ? Math.round(r.c[2] * 60000) : 0] as [number, number, number, number, number]).sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    return [{ id: q.id, kept: l.filter(r => q.kept(r.x[q.id]!)).length, n: l.length, usual: +(u[0] / u[1]).toFixed(2), lost: lost.slice(0, 24) }];
  });
}
