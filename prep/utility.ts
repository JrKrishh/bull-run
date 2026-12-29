// The files behind "Utility and Operator": every cast and every Operator round of every team, one small file per map; and
// the check of what is said from them: spots found in earlier matches against the team's next match on that map.
// `node prep/utility.ts` writes the files again from local-data/games in about a minute, without a full prep.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Game } from './extract.ts';
import type { GameRef } from './predict.ts';
import { deathTime, econ, landing, loadCallouts, nearest, posNear, rounds, sitesOf, type Callout, type Raster } from './round.ts';
import { clearCheck, landsOf, trapWork, type Lands, type WalkUp } from './clear.ts';
import { attackPlan } from './strategy.ts';
import { ABILITIES, cast, forGun, NEAR, operator, PLACED, roundsOf, SETTING, shortOf, spotsOf, TURN, unlike, WIDE, type Ask, type ClearCheck, type Side, type OperatorCheck, type UGun, type USent, type UStand, type Utility, type UtilityCheck } from '../src/utility.ts';

type Building = Omit<Utility, 'casts' | 'stands'> & { stands: UStand[]; odin: UGun; walks: [number, number, number][]; sent: USent[]; casts: number[] };
/** The agent whose abilities this player used: now and then the file has them down as somebody else. */
export function played(g: Game, s: number): string {
  const by = new Map<string, number>(); for (const r of g.rounds) for (const c of r.casts) if (c.s === s && ABILITIES[c.ab]) by.set(ABILITIES[c.ab].agent, (by.get(ABILITIES[c.ab].agent) ?? 0) + 1); const [top] = [...by].sort((a, b) => b[1] - a[1]), said = g.players[s].agent; return top && !by.has(said) && top[1] >= 5 ? top[0] : said;
}
export function utility(games: GameRef[], raster: (map: string) => Raster | undefined, callouts: Map<string, Callout[]> = new Map(), lands: Lands = () => [], met: (WalkUp & { map: string })[] = []): Map<string, Utility> {
  const all = new Map<string, Building>(), names = Object.keys(ABILITIES);
  for (const ref of games) {
    const g = ref.load(), R = raster(g.map), cs = callouts.get(g.map) ?? []; if (!R || g.teams.length !== 2) continue;
    let U = all.get(g.map); if (!U) { U = { teams: {}, abilities: names, games: [], rounds: [], fights: [], stands: [], odin: { has: [], fights: [], stands: [] }, walks: [], sent: [], casts: [] }; all.set(g.map, U); }
    const order = g.teams.flatMap(t => g.players.flatMap((p, i) => (p.team === t.id ? [i] : []))), slot = new Map(order.map((s, i) => [s, i])); if (order.length !== 10) continue;
    // A few files name the wrong agent for a player: the abilities they used say who it was.
    const agents = order.map(s => played(g, s));
    for (const t of g.teams) U.teams[t.id] = t.name; U.games.push({ id: g.seriesId, n: g.gameNumber, date: g.startedAt, patch: g.patch, teams: [g.teams[0].id, g.teams[1].id], names: order.map(s => g.players[s].name), agents });
    for (const { r, A, D } of rounds(g)) {
      const at = U.rounds.length, gun = (w: string) => [A, D].map(l => l.find(s => r.gun[s] === w) ?? -1), slots = (l: number[]) => l.map(s => slot.get(s) ?? -1) as [number, number], op = gun('operator'), odin = gun('odin'), to = (v: number) => Math.round(v);
      U.rounds.push({ g: U.games.length - 1, n: r.n, atk: r.atk === g.teams[0].id ? 0 : 1, buy: [econ(r, A), econ(r, D)], op: slots(op), site: attackPlan(r, A, cs, sitesOf(cs)).site ?? undefined, won: r.win === r.atk ? 1 : 0 }); U.odin.has.push(slots(odin));
      for (const [held, { fights, stands }] of [[op, U], [odin, U.odin]] as const) for (const s of held) {
        if (s < 0) continue; const k = r.kills.find(q => q.k === s || q.v === s), me = slot.get(s)!, stood = cs.length ? posNear(r, s, 3000, 3000) : null; if (stood) stands.push({ r: at, s: me, x: to(stood[0]), y: to(stood[1]), at: nearest(cs, stood[0], stood[1]).name });
        if (k) fights.push(k.k === s ? { r: at, s: me, t: +(k.t / 1000).toFixed(1), x: to(k.kx), y: to(k.ky), ex: to(k.vx), ey: to(k.vy), how: 'kill' } : { r: at, s: me, t: +(k.t / 1000).toFixed(1), x: to(k.vx), y: to(k.vy), ex: to(k.kx), ey: to(k.ky), how: 'death' });
        else { const p = deathTime(r, s) > 20000 ? posNear(r, s, 20000, 6000) : null; if (p) fights.push({ r: at, s: me, t: 20, x: to(p[0]), y: to(p[1]), ex: to(p[0]), ey: to(p[1]), how: 'h' }); }
      }
      const { walks, sent } = trapWork(r, A, D, g.map, R, lands); for (const w of walks) { met.push({ ...w, map: g.map }); U.walks.push([at, to(w.x), to(w.y)]); }
      for (const { c, x, y, lands: on, off } of sent) { const s = slot.get(c.s)!; if (agents[s] === ABILITIES[c.ab].agent) U.sent.push({ r: at, s, ab: c.ab, p: [to(c.x), to(c.y), to(c.z)], d: [c.dx, c.dy, c.dz], t: +(c.t / 1000).toFixed(1), x: to(x), y: to(y), lands: on, off: to(off) }); }
      for (const c of r.casts) {
        const ab = names.indexOf(c.ab), s = slot.get(c.s); if (ab < 0 || s === undefined || c.q === 'missing_both' || c.q === 'grid-only' || agents[s] !== ABILITIES[c.ab].agent || c.t > 160000 || (r.plant && c.t > r.plant.t)) continue;
        const [x, y] = PLACED.has(c.ab) ? landing(R, c) : [c.x, c.y]; U.casts.push(at, s | (ab << 4), Math.max(-600, Math.round(c.t / 100)), Math.round(x / 10), Math.round(y / 10), Math.round(1000 * Math.atan2(c.dy, c.dx)));
      }
    }
  }
  return new Map([...all].map(([map, U]) => [map, { ...U, casts: Int16Array.from(U.casts) }]));
}
export function writeUtility(out: string, all: Map<string, Utility>, check?: ClearCheck) {
  const dir = path.join(out, 'utility'), callouts = loadCallouts(out); mkdirSync(dir, { recursive: true });
  for (const [map, U] of all) { const { casts, ...rest } = U; writeFileSync(path.join(dir, `${map}.op.json`), JSON.stringify(Object.fromEntries(Object.keys(U.teams).map(t => [t, shortOf(U, t, (x, y) => nearest(callouts.get(map) ?? [], x, y)?.name ?? '', check)])))); writeFileSync(path.join(dir, `${map}.bin`), Buffer.from(casts.buffer, casts.byteOffset, casts.byteLength)); writeFileSync(path.join(dir, `${map}.json`), JSON.stringify(rest)); }
}

export function checkUtility(all: Map<string, Utility>, from: number, to: number, set = SETTING, every = 1): Omit<UtilityCheck, 'operator' | 'odin' | 'clear'> & { ll: number } {
  const bins = Array.from({ length: 10 }, () => ({ rounds: 0, said: 0, was: 0 })), raw = { rounds: 0, said: 0, was: 0 }, ours = { rounds: 0, said: 0, was: 0 }, more = { rounds: 0, said: 0, was: 0, usual: 0, beat: 0, spots: 0 }; let spots = 0, n = 0, ll = 0, nth = 0;
  for (const U of all.values()) for (let g = Math.floor(from * U.games.length); g < Math.floor(to * U.games.length); g++) for (const team of U.games[g].teams) for (const side of ['atk', 'def'] as const) {
    if (nth++ % every) continue; const q: Ask = { team, side, buy: 'all', who: null, from: -99, to: 999, last: 16, upto: g }, R = roundsOf(U, q); if (R.games.length < 3) continue;
    const next = { ...q, upto: g + 1, last: 1 }, N = roundsOf(U, next);
    for (const [ability, v] of Object.entries(ABILITIES)) for (const s of spotsOf(U, q, ability, R, set)) {
      const slots = side === 'atk' ? (r: number) => (U.rounds[r].atk === 0 ? 0 : 5) : (r: number) => (U.rounds[r].atk === 0 ? 5 : 0), can = N.mine.filter(i => U.games[g].agents.slice(slots(i), slots(i) + 5).includes(v.agent)); if (!can.length) continue;
      const hit = hits(U, new Set(can), ability, side, s), of = can.length, add = (b: { rounds: number; said: number; was: number }, p: number) => { b.rounds += of; b.said += p * of; b.was += hit; };
      spots++; n += of; const p = Math.min(0.985, Math.max(0.015, s.p)); ll -= hit * Math.log(p) + (of - hit) * Math.log(1 - p); add(bins[Math.min(9, Math.floor(s.p * 10))], s.p); if (s.k / s.n >= 0.6) add(raw, s.k / s.n); if (s.p >= 0.6) add(ours, s.p);
      if (unlike(s) === 'more') { add(more, s.p); more.usual += s.usual! * of; more.spots++; if (hit / of > s.usual!) more.beat++; }
    }
  }
  const out = (b: { rounds: number; said: number; was: number }) => ({ rounds: b.rounds, said: +(b.said / Math.max(1, b.rounds)).toFixed(3), was: +(b.was / Math.max(1, b.rounds)).toFixed(3) });
  return { ll: ll / n, spots, rounds: n, bins: bins.map((b, i) => ({ from: i / 10, ...out(b) })).filter(b => b.rounds >= 100), over: { from: 0.6, raw: out(raw), ours: out(ours) }, more: { ...out(more), usual: +(more.usual / Math.max(1, more.rounds)).toFixed(3), beat: +(more.beat / Math.max(1, more.spots)).toFixed(3), spots: more.spots } };
}
/** The Operator numbers against the next match: gaps to other teams of 10 points and more (said: how large, was: how much of it came back), and the player expected to have it. */
export function checkOperator(all: Map<string, Utility>, sites: Map<string, Callout[]>, from: number, to: number): OperatorCheck {
  const sum = () => ({ said: 0, was: 0, rounds: 0 }), stood = { atk: { ...sum(), usual: 0 }, def: { ...sum(), usual: 0 } }, S = { bought: sum(), time: sum(), forward: sum(), held: sum() }, gap = (b: { said: number; was: number; rounds: number }, p: number, usual: number, k: number, n: number) => { if (!n || Math.abs(p - usual) < 0.1) return; b.rounds += n; b.said += Math.abs(p - usual) * n; b.was += (k - usual * n) * Math.sign(p - usual); };
  for (const [map, U] of all) for (let g = Math.floor(from * U.games.length); g < Math.floor(to * U.games.length); g++) for (const team of U.games[g].teams) for (const side of ['atk', 'def'] as const) {
    const q: Ask = { team, side, buy: 'all', who: null, from: -99, to: 999, last: 16, upto: g }, at = sites.get(map) ?? [], R = roundsOf(U, q); if (R.games.length < 3) continue;
    const was = operator(U, q, at, R), now = operator(U, { ...q, upto: g + 1, last: 1 }, at), full = was.buys[3], next = now.buys[3]; if (full.p != null) gap(S.bought, full.p, full.usual!, next.k, next.n);
    if (was.fights.length >= 8) { was.times.forEach((w, i) => { if (w.usual != null) gap(S.time, w.k / w.n, w.usual, now.times[i].k, now.times[i].n); }); if (was.forward.usual != null) gap(S.forward, was.forward.k / was.forward.n, was.forward.usual, now.forward.k, now.forward.n); }
    const spot = was.setups[0], of = now.stands.length; if (spot && was.stands.length >= 5 && of) { const b = stood[side]; b.rounds += of; b.said += spot.p * of; b.usual += spot.usual! * of; b.was += now.stands.filter(s => s.at === spot.name).length; }
    const top = was.holders.filter(h => h.p != null).sort((a, b) => b.p! - a.p!)[0]; if (top && top.p! >= 0.5 && now.with && U.games[g].names.includes(top.name)) { S.held.rounds += now.with; S.held.said += top.p! * now.with; S.held.was += now.holders.find(h => h.name === top.name)?.k ?? 0; }
  }
  const out = (b: { said: number; was: number; rounds: number }) => ({ rounds: b.rounds, said: +(b.said / Math.max(1, b.rounds)).toFixed(3), was: +(b.was / Math.max(1, b.rounds)).toFixed(3) }); const place = (s: Side) => ({ ...out(stood[s]), usual: +(stood[s].usual / Math.max(1, stood[s].rounds)).toFixed(3) }); return { bought: out(S.bought), time: out(S.time), forward: out(S.forward), held: out(S.held), stood: { atk: place('atk'), def: place('def') } };
}
/** Both checks on the latest 30% of the matches; every fourth team and side is enough for the spots. */
export function writeUtilityCheck(out: string, all: Map<string, Utility>, callouts: Map<string, Callout[]>, met: Parameters<typeof clearCheck>[0]) {
  const { ll: _, ...spots } = checkUtility(all, 0.7, 1, SETTING, 4), sites = new Map([...callouts].map(([m, c]) => [m, sitesOf(c)])), check: UtilityCheck = { ...spots, clear: clearCheck(met), operator: checkOperator(all, sites, 0.7, 1), odin: checkOperator(new Map([...all].map(([m, U]) => [m, forGun(U, 'odin')])), sites, 0.7, 1) };
  writeFileSync(path.join(out, 'utility', 'check.json'), JSON.stringify(check)); return check;
}

/** Rounds in which this ability came to the same spot. */
function hits(U: Utility, rs: Set<number>, ability: string, side: 'atk' | 'def', s: { x: number; y: number; a: number; placed: boolean }): number {
  const ab = U.abilities.indexOf(ability), lo = Math.min(...rs), hi = Math.max(...rs), found = new Set<number>(); let a = 0, b = U.casts.length / WIDE; while (a < b) { const m = (a + b) >> 1; if (U.casts[m * WIDE] < lo) a = m + 1; else b = m; }
  for (let i = a; i < U.casts.length / WIDE && U.casts[i * WIDE] <= hi; i++) { const c = cast(U, i); if (c.ab !== ab || !rs.has(c.r) || (c.s < 5) !== ((side === 'atk') === (U.rounds[c.r].atk === 0)) || Math.hypot(c.x - s.x, c.y - s.y) > NEAR) continue; const d = Math.abs(c.a - s.a) % (2 * Math.PI); if (s.placed || Math.min(d, 2 * Math.PI - d) <= TURN) found.add(c.r); }
  return found.size;
}

/** The floor of a map as `landing` wants it, from the file the app reads. */
export function rasterOf(out: string, map: string): Raster | undefined {
  try { const m = JSON.parse(readFileSync(path.join(out, 'maps', `${map}.json`), 'utf8')), b = Buffer.from(m.density, 'base64'); return { b: m.bounds, w: m.w, h: m.h, c: Uint32Array.from(b, v => (v ? 2 : 0)) }; } catch { return undefined; }
}

if (import.meta.main) {
  const { listGames } = await import('./predict.ts'), out = path.resolve('local-data'), t0 = Date.now(), met: Parameters<typeof clearCheck>[0] = [], all = utility(listGames(out), m => rasterOf(out, m), loadCallouts(out), landsOf(out), met); writeUtility(out, all, clearCheck(met));
  for (const [map, U] of all) console.log(map, U.games.length, 'games', U.rounds.length, 'rounds', U.casts.length / WIDE, 'casts', U.fights.length, 'Operator rounds');
  console.log(JSON.stringify(writeUtilityCheck(out, all, loadCallouts(out), met), null, 1), ((Date.now() - t0) / 1000).toFixed(0), 's');
}
