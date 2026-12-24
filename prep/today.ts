// In a timeout, what should change? Everything a coach can count from the box is walked round by round: the plan from
// earlier matches first, then today's rounds. The rule (how many rounds the plan counts for, and whether all of today or
// only the last round counts) is chosen on the 40-70% stretch; null when today never improved on the plan. The last 30%
// of matches check it.
import type { GameRef } from './predict.ts';
import { deathTime, econ, nearest, posNear, rounds, sitesOf, traps, type Callout } from './round.ts';
import { attackPlan } from './strategy.ts';
import { within, type Row } from './plays.ts';
import { lean, type Seen } from './style.ts';
import { now, type Rule } from '../src/today.ts';

/** pull: rounds the usual of the map weighs; fade: weight kept per match of age (both from the 40-70% stretch; the Operator's are those of style.ts). */
const SET = { trap: [10, 0.85], op: [30, 0.97], opAtk: [10, 0.9], site: [60, 0.97], fake: [120, 1], split: [120, 0.85], lurk: [60, 0.97], first: [120, 0.97], opSpot: [60, 0.97] } as const;
export type Kind = keyof typeof SET;
export const KINDS = Object.keys(SET) as Kind[];
/** What the card may be used for: these are ticked, the others are only reported. */
const CARD: Kind[] = ['trap', 'op', 'opAtk', 'site'];
const KS = [0.5, 0.75, 1, 1.5, 2, 3, 4, 6], RULES: NonNullable<Rule>[] = [...[...KS, 8, 12, 16, 24, 40].map(k => ({ last: false, k: [k, k] as [number, number] })), ...KS.flatMap(a => KS.map(b => ({ last: true, k: [a, b] as [number, number] })))];

export interface Again { came: number; plan: number; rounds: number }
export interface Turn { plan: number; card: number; came: number; rounds: number; holds: boolean }
/** again: seen twice running today, does it come a third time? earlier and later matches. up, down: rounds where the card overruled the plan. */
export interface Trust { rule: Rule; gain: number; again: { early: Again; late: Again }; up: Turn; down: Turn }
interface Obs { gi: number; plan: number; yes: number; n: number; last: boolean; run: boolean; v: number }

const avg = (l: Obs[], f: (o: Obs) => number) => l.reduce((s, o) => s + f(o), 0) / Math.max(1, l.length), r3 = (v: number) => +v.toFixed(3);
export function trust(obs: Obs[], games: number): Trust {
  const cut = (a: number, b: number) => obs.filter(o => o.gi >= a * games && o.gi < b * games), tune = cut(0.4, 0.7), late = cut(0.7, 1);
  const card = (o: Obs, q: Rule) => now(o.plan, q, o.yes, o.n, o.last), miss = (l: Obs[], q: Rule) => avg(l, o => (o.v - card(o, q)) ** 2), best = RULES.map(q => ({ q, e: miss(tune, q) })).reduce((a, b) => (b.e < a.e ? b : a)).q;
  // Worth using only if it takes at least 2% of the miss away in both stretches.
  const win = (l: Obs[]) => 1 - miss(l, best) / Math.max(1e-9, miss(l, null)), rule = win(tune) >= 0.02 && win(late) >= 0.02 ? best : null;
  const again = (l: Obs[]): Again => { const q = l.filter(o => o.run); return { came: r3(avg(q, o => o.v)), plan: r3(avg(q, o => o.plan)), rounds: q.length }; };
  const turn = (up: boolean): Turn => {
    const q = late.filter(o => { const c = card(o, rule); return up ? o.plan < 0.5 && c >= 0.5 : o.plan >= 0.5 && c < 0.5; }), came = avg(q, o => o.v);
    return { plan: r3(avg(q, o => o.plan)), card: r3(avg(q, o => card(o, rule))), came: r3(came), rounds: q.length, holds: q.length >= 100 && (up ? came >= 0.5 : came < 0.5) };
  };
  return { rule, gain: r3(rule ? win(late) : 0), again: { early: again(cut(0, 0.7)), late: again(late) }, up: turn(true), down: turn(false) };
}

/** One full-buy round for the replay: [round, what they did, keys seen]. */
export type Tape = [number, 'atk' | 'def', string[]][];
export function today(games: GameRef[], callouts: Map<string, Callout[]>) {
  const seen = Object.fromEntries(KINDS.map(k => [k, [] as Seen[]])) as Record<Kind, Seen[]>, tape = new Map<string, Tape>(), letters = new Map<string, string[]>(), breaks: Row[] = [];
  games.forEach((ref, gi) => {
    const g = ref.load(), cs = callouts.get(g.map); if (!cs?.length) return; const sites = sitesOf(cs), sups = sites.map(s => s.sup).sort(); letters.set(g.map, sups);
    let before: { n: number; end: number; lost: string } | null = null, run = 0;
    for (const { r, A, D, def } of rounds(g)) {
      const lost = r.win === r.atk ? def : r.atk;
      // The pause between rounds is 30 s; with a timeout it is a minute longer.
      if (before?.n === r.n - 1 && r.n !== 13 && r.n <= 24) {
        const gap = (r.fe - before.end) / 1000, on = r.atk === before.lost, money = (A.reduce((s, i) => s + r.load[i], 0) - D.reduce((s, i) => s + r.load[i], 0)) / 5000 * (on ? 1 : -1);
        if ((gap >= 25 && gap <= 48) || (gap >= 85 && gap <= 112)) breaks.push({ g: `${gi}${before.lost}${r.atk}`, gi, n: r.n, map: g.map, atk: r.atk, def, early: gi / games.length < 0.7, win: r.win === before.lost ? 1 : 0, c: [money, money ** 3 / 10, ...[2, 3, 4, 5].map(k => (run >= k ? 1 : 0))], x: { pause: gap > 60 ? 1 : 0 } });
      }
      run = before?.n === r.n - 1 && r.n !== 13 && before.lost === lost ? run + 1 : 1; before = { n: r.n, end: r.fe + r.len, lost };
      if (econ(r, A) !== 'full' || econ(r, D) !== 'full') continue;
      const saw = { atk: [] as string[], def: [] as string[] }, put = (k: Kind, who: string, base: string, v: boolean) => seen[k].push({ gi, who, base, v: v ? 1 : 0 });
      const holder = D.find(s => r.gun[s] === 'operator'), opAtk = A.some(s => r.gun[s] === 'operator'), T = traps(r, D).map(c => nearest(cs, c.x, c.y).sup), hit = attackPlan(r, A, cs, sites);
      put('op', def, g.map, holder != null); if (holder != null) saw.def.push('op');
      put('opAtk', r.atk, g.map, opAtk); if (opAtk) saw.atk.push('opAtk');
      for (const s of sups) { put('trap', `${def}|${g.map}|${s}`, g.map + s, T.includes(s)); if (T.includes(s)) saw.def.push(`trap:${s}`); }
      if (hit.site) {
        for (const s of sups) put('site', `${r.atk}|${g.map}|${s}`, g.map + s, hit.site === s); saw.atk.push(`site:${hit.site}`);
        put('fake', r.atk, g.map, hit.plan === 'Fake or rotate'); put('split', r.atk, g.map, hit.plan === 'Split');
        const st = sites.find(s => s.sup === hit.site)!, p = hit.t! >= 8000 ? A.filter(s => deathTime(r, s) > hit.t!).map(s => posNear(r, s, hit.t!, 3500)).filter(q => q != null) : [];
        if (p.length >= 4) put('lurk', r.atk, g.map, p.some(q => Math.hypot(q[0] - st.x, q[1] - st.y) > 4500));
      }
      const k1 = r.kills.find(q => q.k >= 0 && q.v >= 0 && D.includes(q.k) !== D.includes(q.v)); if (k1) for (const s of A) put('first', g.players[s].id, g.players[s].agent, s === k1.k || s === k1.v);
      const at = holder != null ? posNear(r, holder, 8000, 3000) : null; if (at) { const here = nearest(cs, at[0], at[1]).sup; for (const s of sups) put('opSpot', `${def}|${g.map}|${s}`, g.map + s, here === s); }
      for (const side of ['atk', 'def'] as const) { const k = `${g.seriesId}-${g.gameNumber}|${side === 'atk' ? r.atk : def}`, l = tape.get(k) ?? []; l.push([r.n, side, saw[side]]); tape.set(k, l); }
    }
  });
  const said = new Map<string, number>(), id = (gi: number) => games[gi].id, L = {} as Record<Kind, ReturnType<typeof lean>>, kinds = {} as Record<Kind, Trust>;
  for (const k of KINDS) {
    const obs: Obs[] = [];
    L[k] = lean(seen[k], games.length, SET[k][0], SET[k][1], 0.7, 1, (gi, who, plan, vs) => {
      if (CARD.includes(k)) said.set(`${id(gi)}|${k}|${who}`, plan);
      let yes = 0; vs.forEach((v, n) => { if (n) obs.push({ gi, plan, yes, n, last: vs[n - 1] === 1, run: n >= 2 && vs[n - 1] === 1 && vs[n - 2] === 1, v }); yes += v; });
    });
    kinds[k] = trust(obs, games.length);
  }
  const each = (team: string, map: string, f: (k: Kind, who: string, base: string) => number | null): Record<string, number> => Object.fromEntries([
    ...(letters.get(map) ?? []).map(s => [`site:${s}`, f('site', `${team}|${map}|${s}`, map + s)]), ['opAtk', f('opAtk', team, map)], ['op', f('op', team, map)],
    ...(letters.get(map) ?? []).map(s => [`trap:${s}`, f('trap', `${team}|${map}|${s}`, map + s)])].filter((q): q is [string, number] => q[1] != null).map(([k, v]) => [k, +Math.min(1, Math.max(0, v)).toFixed(2)]));
  const pause = [true, false].map(early => { const { w, se } = within(breaks.filter(b => b.early === early), [b => b.x.pause!, ...(breaks[0]?.c ?? []).map((_, i) => (b: Row) => b.c[i])], b => b.win); return { points: +(w[0] ?? 0).toFixed(1), se: +(se[0] || 0).toFixed(1) }; });
  return {
    /** What the plan says for the next match, and each past match with what the plan said before it. */
    of: (team: string, map: string, played: string[]) => ({
      plan: each(team, map, (k, who, base) => { const u = L[k].usual(base); return u == null ? null : u + (L[k].of(who)?.off ?? 0); }),
      games: played.map(g => ({ before: each(team, map, (k, who) => said.get(`${g}|${k}|${who}`) ?? null), tape: tape.get(`${g}|${team}`) ?? [] })),
    }),
    file: { kinds, pause: { early: pause[0], late: pause[1], n: breaks.filter(b => b.x.pause).length } },
  };
}
