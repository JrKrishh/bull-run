// Walk every match in date order: predict each round from earlier matches only, score it, then learn from it.
// The last 30% of matches are the test: nothing was tuned on them (settings were picked on the 40-70% stretch).
// Writes local-data/model.json (accuracy against simple baselines) and local-data/profiles/<team>__<map>.json.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Game, Round } from './extract.ts';
import { Aim, Backoff, Choice, Duel, angDiff, chanceHigher, shrunk, top, type Dist } from './model.ts';
import { deathTime, econ, loadCallouts, nearest, posNear, sitePause, sitesOf, trim, utilityToward, type Callout } from './round.ts';
import { ATTACKS, ATTACK_MEANING, attackPlan, setup } from './strategy.ts';

const AHEAD = 10000;                    // "where are they in 10 seconds"
const KEEP_GAMES = 16;                  // matches kept per team and map in a profile
export const SITE_FEATURES = ['league habit here', 'team habit here', 'share of utility sent there', 'amount of utility sent there',
  'latest utility went there', 'players seen there', 'fights there', 'planted there last attack', 'utility there late in the round'];

export const MOVE_FEATURES = ['league habit from here', 'this agent’s habit', 'team’s habit', 'player’s own habit', 'already heading there', 'how far away it is',
  'teammates there', 'team utility just went there', 'staying put', 'was standing still'];

export interface SiteRead { p: Record<string, number>; why: { name: string; v: number }[]; rounds: number }
export interface Moment { [k: string]: any } // a ready-made "where next" or "which way do they shoot" drill
/** Said before a round: a defender (slot), the three likeliest places with their chance in percent, and where they stood. Places are numbers in the callout table. */
export type SetupCall = [slot: number, top: number[], was: number];
export interface Predictions { site: Map<string, SiteRead>; moments: Map<string, Moment[]>; plan: Map<string, string>; setups: Map<string, { learned: number; rounds: Record<number, SetupCall[]> }> }

const bucket = (t: number) => (t < 15000 ? 0 : t < 35000 ? 1 : 2);
const sideOf = (r: Round, team: string) => (r.atk === team ? 'atk' : 'def');
/** First hit of each gun fight: the same pair with no hit between them for three seconds. */
export function openers(r: Round) {
  const last = new Map<string, number>(), out: Round['hits'] = [];
  for (const h of r.hits) {
    const k = h.a < h.v ? `${h.a}-${h.v}` : `${h.v}-${h.a}`;
    if (h.t - (last.get(k) ?? -1e9) > 3000) out.push(h);
    last.set(k, h.t);
  }
  return out;
}
/** A shooting spot, from rough to exact: callout, 6 m square, then the player in that callout. */
const aimKeys = (map: string, side: string, pid: string, cs: Callout[], x: number, y: number) => {
  const k = `${map}|${side}|${nearest(cs, x, y).name}`;
  return [k, `${map}|${side}|${Math.floor(x / 600)},${Math.floor(y / 600)}`, `${pid}|${k}`];
};
/** Gun a player had at time t: the last one they hit someone with this round, else what they bought. */
export function heldGun(r: Round, s: number, t: number) {
  let w = r.gun[s] ?? '';
  for (const h of r.hits) { if (h.t > t) break; if (h.a === s) w = h.w; }
  return w;
}

function siteFeatures(r: Round, atk: number[], cs: Callout[], sups: string[], t: number, prior: Dist[], again: string) {
  const util = utilityToward(r, atk, cs, t), tot = util.length, late = util.filter(u => u.t > t - 8000), seen = new Map<number, string>();
  for (const c of r.casts) if (atk.includes(c.s) && c.t >= 0 && c.t <= t && c.sl !== 'PASSIVE') seen.set(c.s, nearest(cs, c.x, c.y).sup);
  const fights = r.hits.filter(h => h.t <= t && atk.includes(h.a)).map(h => { const s = nearest(cs, h.ax, h.ay).sup; seen.set(h.a, s); return s; });
  const lg = (d: Dist | undefined, s: string) => Math.log(((d?.get(s) ?? 0) + 0.02) / 1.06);
  const x = sups.map(s => {
    const u = util.filter(q => q.sup === s).length, share = tot ? u / tot : 1 / sups.length, sure = Math.min(1, tot / 4);
    return [lg(prior[1], s), lg(prior[3], s) - lg(prior[1], s), share * sure, u / 5, late.length ? late.filter(q => q.sup === s).length / late.length : 0,
      [...seen.values()].filter(v => v === s).length / 5, fights.length ? fights.filter(v => v === s).length / fights.length : 0,
      again === s ? 1 : 0, share * sure * Math.min(1.5, t / 60000)];
  });
  return { x, util };
}

class Score {
  n = 0; hit = 0; hit3 = 0; loss = 0;
  add(d: Dist, truth: string) { this.n++; const t = top(d, 3); if (t[0]?.[0] === truth) this.hit++; if (t.some(x => x[0] === truth)) this.hit3++; this.loss -= Math.log(Math.max(1e-4, d.get(truth) ?? 0)); }
  out() { return { n: this.n, top1: +(this.hit / this.n).toFixed(4), top3: +(this.hit3 / this.n).toFixed(4), logLoss: +(this.loss / this.n).toFixed(4) }; }
}
class Board {
  s = new Map<string, Score>();
  add(name: string, d: Dist, truth: string) { let x = this.s.get(name); if (!x) this.s.set(name, (x = new Score())); x.add(d, truth); }
  out() { return Object.fromEntries([...this.s].map(([k, v]) => [k, v.out()])); }
}

export interface Settings { move: number[]; aim: number[]; plan: number[]; site: number[]; siteRate: number; duel: [number, number, number]; start: number[] }
// Picked on the 40-70% stretch of matches (four settings compared, 24 Dec); the last 30% was not looked at.
export const SETTINGS: Settings = { move: [1, 80, 60], aim: [1, 3, 250], plan: [1, 150, 200, 200], site: [1, 15, 10, 10], siteRate: 0.16, duel: [0.01, 0.02, 0.01], start: [1, 20, 20, 10] };

/** Matches in date order, read from disk one at a time (all of them together do not fit comfortably in memory). */
export interface GameRef { id?: string; startedAt: string; gameNumber: number; load: () => Game }
export function listGames(out: string): GameRef[] {
  const dir = path.join(out, 'games');
  return readdirSync(dir).filter(f => f.endsWith('.json')).map(f => {
    const file = path.join(dir, f), text = () => readFileSync(file, 'utf8');
    return { id: f.slice(0, -5), startedAt: /"startedAt":"([^"]*)"/.exec(text().slice(0, 2000))?.[1] ?? '', gameNumber: Number(/-(\d+)\.json$/.exec(f)?.[1] ?? 0), load: () => JSON.parse(text()) as Game };
  }).sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.gameNumber - b.gameNumber);
}

export function run(games: GameRef[], callouts: Map<string, Callout[]>, set: Settings = SETTINGS, window: [number, number] = [0.7, 1], drills = true) {
  const move = new Backoff(set.move), habit = { agent: new Backoff([1]), team: new Backoff([1]), player: new Backoff([1]) };
  const place = new Choice(MOVE_FEATURES), placeNoOwn = new Choice(MOVE_FEATURES.map(n => n));
  const live = new Choice(SITE_FEATURES), LIVE = [10000, 20000, 30000, 40000, 50000], liveBoard = LIVE.map(() => new Board());
  const sitePrior = new Backoff(set.site), plan = new Backoff(set.plan);
  const aim = new Aim(set.aim), choice = new Choice(SITE_FEATURES), duel = new Duel(set.duel);
  const start = new Backoff(set.start);
  const M = { start: new Board(), move: new Board(), moved: new Board(), site: new Board(), plan: new Board() };
  const aimErr: number[][] = [[], [], []];
  const duelLoss = [0, 0, 0, 0], duelHit = [0, 0, 0, 0]; let duelN = 0;
  const calib = Array.from({ length: 5 }, () => ({ n: 0, p: 0, hit: 0 }));
  const centre = new Map<string, { n: number; x: number; y: number }>();           // where people stand in each callout
  const been = new Map<string, { x: number; y: number }[]>();                      // player's earlier "10 s later" spots
  const pred: Predictions = { site: new Map(), moments: new Map(), plan: new Map(), setups: new Map() };
  const shots = new Map<string, number[][]>();                                     // a player's earlier fights from each callout: [x, y, target x, target y]
  const gunStat = new Map<string, Map<string, { w: number; l: number; rounds: number; kills: number; hits: number; head: number; dmg: number }>>();
  const gunLeague = new Map<string, { w: number; l: number; rounds: number; kills: number; hits: number; head: number }>();
  const profile = new Map<string, any[]>();

  /** Candidate places for ten seconds from now, with features; learned weights decide how much each kind of habit counts. */
  const placeCandidates = (g: Game, r: Round, cs: Callout[], team: { id: string; s: number[] }, side: string, s: number, t: number, at: [number, number]) => {
    const pl = g.players[s], ra = nearest(cs, at[0], at[1]).name, was = posNear(r, s, t - 4000), base = `${g.map}|${side}|${ra}`, k1 = `${base}|${bucket(t)}`;
    const keys = [base, k1, `${k1}|${was ? nearest(cs, was[0], was[1]).name : ''}`], own = { agent: `${pl.agent}|${base}`, team: `${team.id}|${base}`, player: `${pl.id}|${base}` };
    const lv = move.levels(keys), L = lv[2];
    const A = habit.agent.levels([own.agent])[0], M2 = habit.team.levels([own.team])[0], P = habit.player.levels([own.player])[0];
    const nA = habit.agent.seen(0, own.agent), nT = habit.team.seen(0, own.team), nP = habit.player.seen(0, own.player);
    const names = [...new Set([ra, ...top(L, 9).map(x => x[0]), ...top(P, 3).map(x => x[0])])];
    const vx = was ? at[0] - was[0] : 0, vy = was ? at[1] - was[1] : 0, moved = Math.hypot(vx, vy), still = moved < 250 ? 1 : 0;
    const mates = team.s.filter(m => m !== s && deathTime(r, m) > t).map(m => posNear(r, m, t, 2500)).filter(Boolean).map(p => nearest(cs, p![0], p![1]).name);
    const util = utilityToward(r, team.s, cs, t).filter(u => u.t > t - 6000).map(u => u.sup);
    const lr = (d: Dist, n: number, q: string) => Math.log((n * (d.get(q) ?? 0) + 8 * ((L.get(q) ?? 0) + 0.005)) / (n + 8) / ((L.get(q) ?? 0) + 0.005)); // own habit against the league's, muted when rarely seen
    const x = names.map(q => {
      const c = centre.get(`${g.map}|${q}`) ?? cs.find(z => z.name === q)!, dx = c.x - at[0], dy = c.y - at[1], far = Math.hypot(dx, dy), stay = q === ra ? 1 : 0;
      return [Math.log((L.get(q) ?? 0) + 0.005), lr(A, nA, q), lr(M2, nT, q), lr(P, nP, q),
        stay || moved < 150 ? 0 : ((dx * vx + dy * vy) / (far * moved + 1)) * Math.min(1, moved / 1500), far / 3000,
        mates.filter(m => m === q).length / 4, util.length ? util.filter(u => u === cs.find(z => z.name === q)!.sup).length / util.length : 0, stay, stay * still];
    });
    return { names, x, L, ra, keys, own, nP };
  };
  /** Candidate probabilities with a little room for places the model did not consider. */
  const spread = (c: ReturnType<typeof placeCandidates>, p: number[]): Dist => {
    const d: Dist = new Map([...c.L].map(([k, v]) => [k, 0.07 * v]));
    c.names.forEach((n, i) => d.set(n, (d.get(n) ?? 0) + 0.93 * p[i]));
    return d;
  };
  const learnPlace = (c: ReturnType<typeof placeCandidates>, rb: string) => {
    const o = c.names.indexOf(rb);
    if (o >= 0) { place.learn(c.x, o, 0.05); placeNoOwn.learn(c.x.map(mute), o, 0.05); }
    move.learn(c.keys, rb); habit.agent.learn([c.own.agent], rb); habit.team.learn([c.own.team], rb); habit.player.learn([c.own.player], rb);
  };
  const mute = (f: number[]) => f.map((v, i) => (i === 2 || i === 3 ? 0 : v));      // the same model without team or player history

  games.forEach((ref, gi) => {
    const g = ref.load(), cs = callouts.get(g.map); if (!cs?.length) return;
    const sites = sitesOf(cs), f = gi / games.length, test = f >= window[0] && f < window[1];
    const slots = (team: string) => g.players.map((p, i) => (p.team === team ? i : -1)).filter(i => i >= 0);
    const teams = g.teams.map(t => ({ id: t.id, s: slots(t.id) }));
    const lastPlant = new Map<string, { site: string; half: number }>(), lastPlan = new Map<string, string>();
    const later: (() => void)[] = [];   // learn only after the whole match, so nothing leaks between its rounds
    const prof = new Map<string, any>(teams.map(t => [t.id, { atk: [], def: [], plans: [], setups: [] }]));

    for (const r of g.rounds) {
      const T = teams.find(t => t.id === r.atk)!, D = teams.find(t => t.id !== r.atk)!;
      if (!T || !D) continue;
      const ec = econ(r, T.s), file = `${g.seriesId}-${g.gameNumber}`, half = r.n <= 12 ? 1 : r.n <= 24 ? 2 : 3;

      // ---- Strategy: what will this attack be? Known beforehand: map, buy, what they did last attack.
      const ap = attackPlan(r, T.s, cs, sites);
      pred.plan.set(`${file}:${r.n}`, ap.plan);
      const pk = [`${ec}`, `${g.map}|${ec}`, `${T.id}|${ec}`, `${T.id}|${g.map}|${ec}`];
      const pl = plan.levels(pk);
      if (test) { M.plan.add('league habit', pl[1], ap.plan); M.plan.add('with the team’s own habits', pl[3], ap.plan); }
      later.push(() => plan.learn(pk, ap.plan));
      lastPlan.set(T.id, ap.plan);
      prof.get(T.id)!.plans.push({ n: r.n, econ: ec, plan: ap.plan, site: ap.site, win: r.win === T.id });
      const su = setup(r, D.s, cs);
      if (su) prof.get(D.id)!.setups.push({ n: r.n, econ: econ(r, D.s), setup: su, win: r.win === D.id });

      // ---- Which site, from only what a defender could have seen by the pause.
      if (r.plant && sites.length > 1) {
        const site = nearest(sites, r.plant.x, r.plant.y), pause = sitePause(r, T.s, site), sups = [...new Set(sites.map(s => s.sup))].sort();
        if (pause < r.plant.t) {
          const keys = [g.map, `${g.map}|${ec}`, `${T.id}|${g.map}`, `${T.id}|${g.map}|${ec}`], lv = sitePrior.levels(keys);
          const lp = lastPlant.get(T.id), again = lp && lp.half === half ? lp.site : '';
          const { x, util } = siteFeatures(r, T.s, cs, sups, pause, lv, again);
          LIVE.forEach((at, i) => {                      // the same read at fixed times: how early can it be known?
            if (r.plant!.t < at + 5000) return;
            const y = siteFeatures(r, T.s, cs, sups, at, lv, again).x, q = live.probs(y), o = sups.indexOf(site.sup);
            if (o < 0) return;
            if (test) { liveBoard[i].add('full model', new Map(sups.map((s, j) => [s, q[j]])), site.sup); liveBoard[i].add('team’s usual site', lv[3] ?? new Map(), site.sup); }
            later.push(() => live.learn(y, o, set.siteRate));
          });
          const p = choice.probs(x), di = sups.indexOf(site.sup), dist: Dist = new Map(sups.map((s, i) => [s, p[i]]));
          if (di >= 0) {
            const lead = top(new Map(sups.map(s => [s, util.filter(u => u.sup === s).length + 0.001 * (lv[3]?.get(s) ?? 0)])))[0][0];
            if (test) {
              M.site.add('league’s usual site', lv[1] ?? new Map(), site.sup);
              M.site.add('team’s usual site', lv[3] ?? new Map(), site.sup);
              M.site.add('follow the utility', new Map([[lead, 1]]), site.sup);
              M.site.add('full model', dist, site.sup);
              const best = top(dist)[0], b = calib[Math.min(4, Math.floor((best[1] - 0.3) / 0.14))] ?? calib[0];
              b.n++; b.p += best[1]; b.hit += best[0] === site.sup ? 1 : 0;
            }
            const o = sups.indexOf(top(dist)[0][0]);
            pred.site.set(`${file}:${r.n}`, { p: Object.fromEntries(sups.map((s, i) => [s, +p[i].toFixed(3)])), why: choice.why(x, o).slice(0, 3).map(w => ({ name: w.name, v: +w.v.toFixed(2) })), rounds: sitePrior.seen(2, `${T.id}|${g.map}`) });
            later.push(() => { choice.learn(x, di, set.siteRate); sitePrior.learn(keys, site.sup); });
          }
          lastPlant.set(T.id, { site: site.sup, half });
        }
      }

      // ---- Setup: where does each defender stand when the barriers drop?
      for (const s of D.s) {
        const a = posNear(r, s, 3000, 3000), pl = g.players[s]; if (!a) continue;
        const at = nearest(cs, a[0], a[1]).name, keys = [g.map, `${g.map}|${pl.agent}`, `${D.id}|${g.map}|${pl.agent}`, `${g.gameId}|${pl.id}`], lv = start.levels(keys);
        if (test) { M.start.add('what defenders usually do', lv[0], at); M.start.add('plus the agent', lv[1], at); M.start.add('plus this team’s past', lv[2], at); M.start.add('plus earlier rounds this match', lv[3], at); }
        const place = (n: string) => cs.findIndex(c => c.name === n), best = top(lv[3], 3);
        if (best.length) { let o = pred.setups.get(file); if (!o) pred.setups.set(file, (o = { learned: gi, rounds: {} })); (o.rounds[r.n] ??= []).push([s, best.flatMap(([n, p]) => [place(n), Math.round(100 * p)]), place(at)]); }
        later.push(() => start.learn(keys.slice(0, 3), at));
        start.learnAt(3, keys[3], at);   // earlier rounds of this same match are fair to use live, and help the most
        prof.get(D.id)!.def.push({ s, start: at });
      }

      // ---- Movement: given where a player is now, where are they ten seconds later?
      for (const team of teams) {
        const side = sideOf(r, team.id);
        for (const s of team.s) {
          const dead = deathTime(r, s), store = prof.get(team.id)![side];
          for (let t = 5000; t <= 65000 && t + AHEAD < Math.min(dead, r.len); t += 10000) {
            const a = posNear(r, s, t), b = posNear(r, s, t + AHEAD); if (!a || !b) continue;
            const rb = nearest(cs, b[0], b[1]).name, c = placeCandidates(g, r, cs, team, side, s, t, a), ra = c.ra;
            if (test) {
              const p = place.probs(c.x), q = placeNoOwn.probs(c.x.map(mute));
              for (const B of ra === rb ? [M.move] : [M.move, M.moved]) {
                B.add('stays put', new Map([[ra, 1]]), rb); B.add('what pros usually do from here', c.L, rb);
                B.add('plus heading, agent and teammates', spread(c, q), rb); B.add('plus this team’s and player’s own past', spread(c, p), rb);
              }
            }
            later.push(() => {
              learnPlace(c, rb);
              const m = centre.get(`${g.map}|${rb}`) ?? { n: 0, x: 0, y: 0 }; m.n++; m.x += (b[0] - m.x) / m.n; m.y += (b[1] - m.y) / m.n; centre.set(`${g.map}|${rb}`, m);
              const bk = c.own.player; let l = been.get(bk); if (!l) been.set(bk, (l = [])); l.push({ x: b[0], y: b[1] }); if (l.length > 60) l.shift();
            });
            store.push({ s, t, a, b, ra, rb });
          }
        }
      }

      // ---- Aim: from this spot, which way do they end up shooting?
      const ops = openers(r);
      for (const h of ops) {
        const p = g.players[h.a], side = sideOf(r, p.team), ang = Math.atan2(h.vy - h.ay, h.vx - h.ax);
        if (Math.hypot(h.vx - h.ax, h.vy - h.ay) < 200) continue;   // point blank: direction means nothing
        const keys = aimKeys(g.map, side, p.id, cs, h.ax, h.ay);
        if (test) { const l = aim.levels(keys); if (l[0]) l.forEach((v, i) => aimErr[i].push(angDiff(v!.angle, ang))); }
        later.push(() => { aim.learn(keys, ang); let l = shots.get(keys[2]); if (!l) shots.set(keys[2], (l = [])); l.push([h.ax, h.ay, h.vx, h.vy]); if (l.length > 30) l.shift(); });
      }

      // ---- Guns: who wins the fight?
      const gs = (pid: string, w: string) => { let m = gunStat.get(pid); if (!m) gunStat.set(pid, (m = new Map())); let x = m.get(w); if (!x) m.set(w, (x = { w: 0, l: 0, rounds: 0, kills: 0, hits: 0, head: 0, dmg: 0 })); return x; };
      const gl = (w: string) => { let x = gunLeague.get(w); if (!x) gunLeague.set(w, (x = { w: 0, l: 0, rounds: 0, kills: 0, hits: 0, head: 0 })); return x; };
      for (const k of r.kills) {
        if (k.k < 0 || k.v < 0 || !r.gun.includes(k.w) && !r.hits.some(h => h.w === k.w)) continue;
        const a = g.players[k.k], b = g.players[k.v], ga = k.w, gb = heldGun(r, k.v, k.t);
        if (a.team === b.team || !ga || !gb) continue;
        if (test) { duelN++; for (const lv of [1, 2, 3] as const) { const p = duel.p(a.id, ga, b.id, gb, lv); duelLoss[lv] -= Math.log(p); if (p > 0.5) duelHit[lv]++; else if (p === 0.5) duelHit[lv] += 0.5; } }
        later.push(() => duel.learn(a.id, ga, b.id, gb));
        gs(a.id, ga).w++; gs(b.id, gb).l++; gl(ga).w++; gl(gb).l++; gs(a.id, ga).kills++; gl(ga).kills++;
      }
      g.players.forEach((p, s) => { if (r.gun[s]) { gs(p.id, r.gun[s]).rounds++; gl(r.gun[s]).rounds++; } });
      for (const h of r.hits) { const x = gs(g.players[h.a].id, h.w), y = gl(h.w); x.hits++; y.hits++; x.dmg += h.d; if (h.p === 'head') { x.head++; y.head++; } }

      // ---- "Where next?" drills: a player just gave their spot away (utility or a shot). Where are they in ten seconds?
      if (drills) for (const team of teams) {
        const side = sideOf(r, team.id), dk = `${team.id}__${g.map}`; let list = pred.moments.get(dk); if (!list) pred.moments.set(dk, (list = []));
        // "Which way do they shoot?": one of this round's fights that was not point blank.
        const fs = ops.filter(h => team.s.includes(h.a) && h.t >= 4000 && Math.hypot(h.vx - h.ax, h.vy - h.ay) >= 500);
        if (fs.length) {
          const h = fs[(r.n * 5 + gi) % fs.length], keys = aimKeys(g.map, side, g.players[h.a].id, cs, h.ax, h.ay), lv = aim.levels(keys)[2];
          list.push({ type: 'aim', file, n: r.n, side, freeze: h.t - 600, holder: h.a,
            answer: { t: h.t, x: h.ax, y: h.ay, region: nearest(cs, h.ax, h.ay).name, aim: +Math.atan2(h.vy - h.ay, h.vx - h.ax).toFixed(3), vx: h.vx, vy: h.vy, gun: h.w, at: nearest(cs, h.vx, h.vy).name },
            model: lv ? { aim: { angle: +lv.angle.toFixed(2), share: +lv.share.toFixed(2), n: aim.seen(keys[2]) } } : null, past: (shots.get(keys[2]) ?? []).slice(-30), ...trim(r, h.t - 12000, h.t + 2500) });
        }
        const cand: { s: number; t: number; x: number; y: number }[] = [];
        for (const c of r.casts) if (team.s.includes(c.s) && c.sl !== 'PASSIVE' && c.t >= 5000 && c.t <= 70000) cand.push({ s: c.s, t: c.t, x: c.x, y: c.y });
        for (const h of ops) if (team.s.includes(h.a) && h.t >= 5000 && h.t <= 70000) cand.push({ s: h.a, t: h.t, x: h.ax, y: h.ay });
        const ok = cand.filter(c => c.t + AHEAD < Math.min(deathTime(r, c.s), r.len) && posNear(r, c.s, c.t + AHEAD));
        if (!ok.length) continue;
        const c = ok[(r.n * 7 + gi) % ok.length], pid = g.players[c.s].id, b = posNear(r, c.s, c.t + AHEAD)!;   // no peeking at whether they move
        const C = placeCandidates(g, r, cs, team, side, c.s, c.t, [c.x, c.y]), p = place.probs(C.x), ra = C.ra;
        const best = top(spread(C, p), 4).map(([name, v]) => { const m = centre.get(`${g.map}|${name}`) ?? cs.find(z => z.name === name)!; return { name, p: +v.toFixed(3), x: Math.round(m.x), y: Math.round(m.y) }; });
        if (!C.L.size) continue;
        const ak = aimKeys(g.map, side, pid, cs, best[0].x, best[0].y), A = aim.levels(ak)[2];
        const nextFight = ops.find(h => h.a === c.s && h.t > c.t + 1000 && h.t < c.t + AHEAD + 8000);
        list.push({ type: 'next', file, n: r.n, side, freeze: c.t, holder: c.s,
          answer: { t: c.t + AHEAD, x: b[0], y: b[1], region: nearest(cs, b[0], b[1]).name, from: ra, fx: c.x, fy: c.y, aim: nextFight ? +Math.atan2(nextFight.vy - nextFight.ay, nextFight.vx - nextFight.ax).toFixed(2) : null },
          model: { top: best, n: C.nP, why: place.why(C.x, C.names.indexOf(best[0].name)).slice(0, 3).map(w => ({ name: w.name, v: +w.v.toFixed(2) })), aim: A ? { angle: +A.angle.toFixed(2), share: +A.share.toFixed(2), n: aim.seen(ak[2]) } : null },
          pastTo: habit.player.counts(0, C.own.player), points: (been.get(C.own.player) ?? []).slice(-40).map(p => ({ x: p.x, y: p.y })), ...trim(r, c.t - 12000, c.t + AHEAD + 2500) });
      }

      // ---- Raw material for player files.
      for (const h of ops) {
        const p = g.players[h.a], ang = Math.atan2(h.vy - h.ay, h.vx - h.ax);
        prof.get(p.team)![sideOf(r, p.team)].push({ s: h.a, aim: ang, x: h.ax, y: h.ay, region: nearest(cs, h.ax, h.ay).name, t: h.t, vx: h.vx, vy: h.vy });
      }
      for (const k of r.kills) if (k.v >= 0 && k.k >= 0 && g.players[k.v].team !== g.players[k.k].team)
        prof.get(g.players[k.v].team)![sideOf(r, g.players[k.v].team)].push({ s: k.v, died: 1, x: k.vx, y: k.vy, region: nearest(cs, k.vx, k.vy).name, fx: k.kx, fy: k.ky, t: k.t });
    }
    for (const fn of later) fn();
    for (const [id, p] of prof) {
      const k = `${id}__${g.map}`; let l = profile.get(k); if (!l) profile.set(k, (l = []));
      l.push({ date: g.startedAt, file: `${g.seriesId}-${g.gameNumber}`, players: g.players, ...p }); if (l.length > KEEP_GAMES) l.shift();
      const nx = pred.moments.get(k); if (nx) { const keep = new Set(l.map(x => x.file)); pred.moments.set(k, nx.filter(d => keep.has(d.file))); }
    }
  });

  const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] ?? 0; };
  const deg = (a: number[]) => ({ n: a.length, medianErrorDeg: +((med(a) * 180) / Math.PI).toFixed(1), within30: +(a.filter(v => v <= Math.PI / 6).length / Math.max(1, a.length)).toFixed(4) });
  const metrics = {
    testFrom: games[Math.min(games.length - 1, Math.floor(window[0] * games.length))].startedAt.slice(0, 10), testGames: games.filter((_, i) => i / games.length >= window[0] && i / games.length < window[1]).length, games: games.length,
    move: M.move.out(), start: M.start.out(), movedOnly: M.moved.out(), site: M.site.out(), plan: M.plan.out(),
    siteCalibration: calib.filter(b => b.n).map(b => ({ n: b.n, said: +(b.p / b.n).toFixed(3), was: +(b.hit / b.n).toFixed(3) })),
    aim: { 'from that callout': deg(aimErr[0]), 'from that exact spot': deg(aimErr[1]), 'plus the player’s own past': deg(aimErr[2]) },
    siteByTime: LIVE.map((t, i) => ({ t: t / 1000, ...liveBoard[i].out() })),
    moveWeights: Object.fromEntries(place.names.map((n, i) => [n, +place.w[i].toFixed(2)])),
    duel: Object.fromEntries((['guns only', 'plus the player', 'plus the player with that gun'] as const).map((n, i) => [n, { n: duelN, logLoss: +(duelLoss[i + 1] / duelN).toFixed(4), right: +(duelHit[i + 1] / duelN).toFixed(4) }])),
    siteWeights: Object.fromEntries(choice.names.map((n, i) => [n, +choice.w[i].toFixed(2)])),
  };
  return { pred, metrics, profile, gunStat, gunLeague };
}

/** Player files: where they play, move, aim and die on this map, and how they do with each gun (all maps). */
function writeProfiles(out: string, R: ReturnType<typeof run>) {
  const dir = path.join(out, 'profiles'); mkdirSync(dir, { recursive: true });
  const RIFLE = new Set(['vandal', 'phantom', 'operator', 'outlaw', 'marshal', 'guardian', 'bulldog', 'odin', 'spectre', 'stinger', 'sheriff', 'ghost', 'classic', 'frenzy', 'judge', 'bucky', 'shorty', 'ares']);
  const guns = (pid: string) => {
    const rows = [...(R.gunStat.get(pid) ?? new Map())].filter(([w, x]) => RIFLE.has(w) && x.w + x.l >= 12).map(([w, x]) => {
      const L = R.gunLeague.get(w)!, usual = L.w / (L.w + L.l), s = shrunk(x.w, x.l, usual);
      return { gun: w, w: x.w, l: x.l, rounds: x.rounds, rate: +(x.w / (x.w + x.l)).toFixed(3), usual: +usual.toFixed(3), est: +s.p.toFixed(3), se: +s.se.toFixed(3), edge: +(s.p - usual).toFixed(3), sure: +chanceHigher(s, { p: usual, se: 0.0001 }).toFixed(3), head: x.hits ? +(x.head / x.hits).toFixed(3) : 0, usualHead: +(L.head / Math.max(1, L.hits)).toFixed(3), hits: x.hits };
    }).sort((a, b) => b.w + b.l - a.w - a.l);
    const v = rows.find(r => r.gun === 'vandal'), p = rows.find(r => r.gun === 'phantom');
    return { rows, rifle: v && p ? { better: v.edge >= p.edge ? 'vandal' : 'phantom', sure: +Math.max(chanceHigher({ p: v.edge, se: v.se }, { p: p.edge, se: p.se }), chanceHigher({ p: p.edge, se: p.se }, { p: v.edge, se: v.se })).toFixed(3) } : null };
  };
  const cache = new Map<string, any>();
  for (const [key, gs] of R.profile) {
    const [team] = key.split('__'), latest = gs[gs.length - 1], names = new Map<string, any>();
    for (const g of gs) g.players.forEach((p: any, s: number) => { if (p.team !== team) return; const x = names.get(p.id) ?? { id: p.id, name: p.name, agents: {}, games: 0, slots: [] }; x.name = p.name; x.agents[p.agent] = (x.agents[p.agent] ?? 0) + 1; x.games++; x.slots.push([g, s]); names.set(p.id, x); });
    const now = new Set(latest.players.filter((p: any) => p.team === team).map((p: any) => p.id));
    const players = [...names.values()].map(x => {
      const sides: any = {};
      for (const side of ['atk', 'def'] as const) {
        const ev = x.slots.flatMap(([g, s]: any) => g[side].filter((e: any) => e.s === s));
        const mv = ev.filter((e: any) => e.ra), fights = ev.filter((e: any) => e.aim !== undefined), deaths = ev.filter((e: any) => e.died);
        const flow = new Map<string, any>();
        for (const m of mv) if (m.ra !== m.rb) { const k = `${m.ra}>${m.rb}`, f = flow.get(k) ?? { from: m.ra, to: m.rb, n: 0, ax: 0, ay: 0, bx: 0, by: 0 }; f.n++; f.ax += m.a[0]; f.ay += m.a[1]; f.bx += m.b[0]; f.by += m.b[1]; flow.set(k, f); }
        const byRegion = new Map<string, any[]>(); for (const f of fights) byRegion.set(f.region, [...(byRegion.get(f.region) ?? []), f]);
        const step = Math.max(1, Math.ceil(mv.length / 400));
        sides[side] = {
          starts: Object.entries(ev.filter((e: any) => e.start).reduce((a: any, e: any) => (a[e.start] = (a[e.start] ?? 0) + 1, a), {})).sort((a: any, b: any) => b[1] - a[1]).slice(0, 4), startsN: ev.filter((e: any) => e.start).length,
          moments: mv.length, stays: mv.length ? +(mv.filter((m: any) => m.ra === m.rb).length / mv.length).toFixed(3) : 0,
          moves: mv.filter((_: any, i: number) => i % step === 0).map((m: any) => [m.t, m.a[0], m.a[1], m.b[0], m.b[1]]),
          flow: [...flow.values()].sort((a, b) => b.n - a.n).slice(0, 10).map(f => ({ from: f.from, to: f.to, n: f.n, ax: Math.round(f.ax / f.n), ay: Math.round(f.ay / f.n), bx: Math.round(f.bx / f.n), by: Math.round(f.by / f.n) })),
          aims: [...byRegion].filter(([, l]) => l.length >= 3).map(([region, l]) => { const sx = l.reduce((a, f) => a + Math.cos(f.aim), 0), sy = l.reduce((a, f) => a + Math.sin(f.aim), 0), ang = Math.atan2(sy, sx); return { region, n: l.length, x: Math.round(l.reduce((a, f) => a + f.x, 0) / l.length), y: Math.round(l.reduce((a, f) => a + f.y, 0) / l.length), angle: +ang.toFixed(2), focus: +(Math.hypot(sx, sy) / l.length).toFixed(2) }; }).sort((a, b) => b.n - a.n).slice(0, 8),
          fights: fights.slice(-60).map((f: any) => [f.x, f.y, f.vx, f.vy]), early: fights.filter((f: any) => f.t <= 20000).length, fightsN: fights.length,
          deaths: deaths.slice(-60).map((d: any) => [d.x, d.y, d.fx, d.fy]), deathsN: deaths.length,
          deathAt: Object.entries(deaths.reduce((a: any, d: any) => (a[d.region] = (a[d.region] ?? 0) + 1, a), {})).sort((a: any, b: any) => b[1] - a[1]).slice(0, 3),
        };
      }
      if (!cache.has(x.id)) cache.set(x.id, guns(x.id));
      return { id: x.id, name: x.name, now: now.has(x.id), games: x.games, agents: Object.entries(x.agents).sort((a: any, b: any) => b[1] - a[1]).map(([a]) => a), sides, guns: cache.get(x.id) };
    }).sort((a, b) => Number(b.now) - Number(a.now) || b.games - a.games);
    const plans = gs.flatMap(g => g.plans), setups = gs.flatMap(g => g.setups);
    writeFileSync(path.join(dir, `${key}.json`), JSON.stringify({ games: gs.length, players, meaning: ATTACK_MEANING, order: ATTACKS, plans, setups }));
  }
}

export async function predict(out: string) {
  const t0 = Date.now(), games = listGames(out), R = run(games, loadCallouts(out));
  writeProfiles(out, R);
  writeFileSync(path.join(out, 'model.json'), JSON.stringify(R.metrics));
  const dir = path.join(out, 'setups'); mkdirSync(dir, { recursive: true });
  for (const [id, o] of R.pred.setups) writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(o));
  console.log(`predict: ${games.length} games, ${R.pred.site.size} site reads, ${[...R.pred.moments.values()].reduce((a, l) => a + l.length, 0)} movement and aim moments, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  return R.pred;
}

if (import.meta.main) { await predict(path.resolve('local-data')); console.log(readFileSync('local-data/model.json', 'utf8')); }
