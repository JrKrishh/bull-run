// The files behind "Characters": what each team's five pick, how they use every ability in the opening, going into a site
// and after the plant, next to everybody else on the same character; and the check of it on later matches.
// `node prep/agents.ts`, ~1 min. Needs prep/flight.ts for where thrown things come down.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { again, ofKey, opener, ways, type AgentsCheck, type Character, type Phase, type Use, type Used, type UsedFile } from '../src/agents.ts';
import type { MapData } from '../src/data.ts';
import { field, fly, type Field, type Flights } from '../src/flight.ts';
import type { Side } from '../src/spots.ts';
import { ABILITIES } from '../src/utility.ts';
import { played } from './utility.ts';
import type { Game } from './extract.ts';
import { listGames } from './predict.ts';
import { deathTime, econ, loadCallouts, rounds, sitesOf } from './round.ts';
import { attackPlan } from './strategy.ts';

/** How many rounds of "like the others" a player's own share is mixed with: chosen on the matches between 40 and 70%. And how far from the others is worth saying. */
const LEAN = [20, 40, 80, 160, 320], GAP = 0.1, GAMES = 16;
type Tally = [k: number, n: number]; type Row = { i: number; id: string; name: string; team: string; map: string; agent: string; won: boolean; rounds: number; roundsWon: number; kills: number; deaths: number; of: Record<string, number>; use: Record<string, number>; at: Record<string, number[]>; buys: Record<string, number> };
const middle = (l: number[]) => (l.length ? l.slice().sort((a, b) => a - b)[l.length >> 1] : null);

export function agents(out: string) {
  const G = listGames(out), callouts = loadCallouts(out), FL = JSON.parse(readFileSync(path.join(out, 'flight.json'), 'utf8')) as Flights, F = new Map<string, Field>(), rows: Row[] = [], games: { i: number; id: string; n: number; date: string; map: string; teams: [string, string]; ids: string[] }[] = [], used: Map<number, [s: number, ...rest: any[]][]> = new Map(), alive = new Map<number, [s: number, side: Side, phase: Phase, site: string][]>(), names: Record<string, string> = {}, rowsOf = new Map<string, string>();
  const on = (m: string) => { let f = F.get(m); if (!f) F.set(m, f = field((JSON.parse(readFileSync(path.join(out, 'maps', `${m}.json`), 'utf8')) as MapData).shape!)); return f; };
  G.forEach((ref, i) => {
    const g = ref.load() as Game, cs = callouts.get(g.map) ?? [], sites = sitesOf(cs); if (g.teams.length !== 2) return; const M = on(g.map), score = g.teams.map(t => g.rounds.filter(r => r.win === t.id).length), mine: [s: number, ...rest: any[]][] = [], lived: [number, Side, Phase, string][] = [];
    // A few files name the wrong agent for a player: the abilities they used say who it was.
    const agent = g.players.map((_, s) => played(g, s));
    for (const t of g.teams) names[t.id] = t.name; const R: Row[] = g.players.map((p, s) => ({ i, id: p.id, name: p.name, team: p.team, map: g.map, agent: agent[s], won: score[g.teams.findIndex(t => t.id === p.team)] === Math.max(...score) && score[0] !== score[1], rounds: 0, roundsWon: 0, kills: 0, deaths: 0, of: {}, use: {}, at: {}, buys: {} }));
    for (const { r, A, D } of rounds(g)) {
      const hit = attackPlan(r, A, cs, sites), end = r.plant ? r.plant.t : hit.t != null ? hit.t + 15000 : 0, site = hit.site?.replace(/ Site$/, '') ?? '';
      const phase = (t: number): Phase | null => (r.plant && t >= r.plant.t ? 'after' : hit.t != null && t >= hit.t - 10000 && t < end ? 'in' : t < 20000 ? 'open' : null);
      for (const k of r.kills) { if (k.k !== k.v && R[k.k]) R[k.k].kills++; if (R[k.v]) R[k.v].deaths++; }
      for (const [l, side] of [[A, 'atk'], [D, 'def']] as const) { const full = econ(r, l) === 'full'; for (const s of l) {
        const q = R[s], dead = deathTime(r, s); q.rounds++; if (r.win === q.team) q.roundsWon++; if (full && r.gun[s]) q.buys[r.gun[s]] = (q.buys[r.gun[s]] ?? 0) + 1;
        const has: Phase[] = ['open', ...(hit.t != null && dead > hit.t - 10000 ? ['in' as const] : []), ...(r.plant && dead > r.plant.t ? ['after' as const] : [])]; for (const p of has) { q.of[`${side} ${p}`] = (q.of[`${side} ${p}`] ?? 0) + 1; lived.push([s, side, p, p === 'open' ? '' : site]); }
        const once = new Set<string>(); for (const c of r.casts) {
          if (c.s !== s || c.sl === 'PASSIVE' || ABILITIES[c.ab]?.agent !== agent[s] || c.q === 'missing_both' || c.q === 'grid-only') continue; const p = phase(c.t); if (!p || !has.includes(p)) continue; const key = `${c.ab} ${side} ${p}`, rel = (c.t - (p === 'open' ? 0 : p === 'in' ? hit.t! : r.plant!.t)) / 1000;
          if (!once.has(key)) { once.add(key); q.use[key] = (q.use[key] ?? 0) + 1; (q.at[key] ??= []).push(rel); }
          const S = FL.specs[c.ab], l = S && (c.dx || c.dy) ? fly(M, S, [c.x, c.y, c.z], [c.dx, c.dy, c.dz]) : null; mine.push([s, agent[s], c.ab, side, p, p === 'open' ? '' : site, 0, r.n, Math.round(c.t), +rel.toFixed(1), Math.round(c.x), Math.round(c.y), +c.dx.toFixed(2), +c.dy.toFixed(2), l && !l.roof ? Math.round(l.x) : null, l && !l.roof ? Math.round(l.y) : null]);
        }
      } }
    }
    rows.push(...R); R.forEach((q, s) => rowsOf.set(`${i} ${s}`, q.team)); games.push({ i, id: g.seriesId, n: g.gameNumber, date: g.startedAt, map: g.map, teams: [g.teams[0].id, g.teams[1].id], ids: g.players.map(p => p.id) }); used.set(games.length - 1, mine); alive.set(games.length - 1, lived);
  });

  /** What these players did in these matches. */
  const agentIn = new Map<string, string>(); for (const q of rows) agentIn.set(`${q.id} ${q.i}`, q.agent);
  const pack = (l: number[], ids: string[]): Pick<UsedFile, 'used' | 'of'> => { const F: Pick<UsedFile, 'used' | 'of'> = { used: [], of: {} }; l.forEach((i, k) => { const who = (s: number) => ids.indexOf(games[i].ids[s]); for (const [s, side, phase, site] of alive.get(i)!) { const w = who(s); if (w < 0) continue; const a = agentIn.get(`${ids[w]} ${games[i].i}`)!; for (const key of new Set([ofKey(w, a, side, phase, site), ofKey(w, a, side, phase, '')])) F.of[key] = (F.of[key] ?? 0) + 1; } for (const [s, ...u] of used.get(i)!) { const w = who(s); if (w >= 0) { const v = [w, ...u]; v[6] = k; F.used.push(v as unknown as Used); } } }); return F; };
  // ---------- Against everybody else on the same character ----------
  const tally = (l: Row[]) => { const m = new Map<string, Tally>(); for (const q of l) for (const [sp, n] of Object.entries(q.of)) for (const ab of kit.get(q.agent) ?? []) { const k = `${q.agent} ${ab} ${sp}`; let t = m.get(k); if (!t) m.set(k, t = [0, 0]); t[0] += q.use[`${ab} ${sp}`] ?? 0; t[1] += n; } return m; };
  const kit = new Map<string, Set<string>>(); for (const q of rows) for (const k of Object.keys(q.use)) { const s = kit.get(q.agent) ?? new Set(); s.add(k.split(' ')[0]); kit.set(q.agent, s); }
  const people = new Map<string, Row[]>(); for (const q of rows) { const l = people.get(q.id); if (l) l.push(q); else people.set(q.id, [q]); }
  /** Said on the matches before `from`, looked up on those until `to`. */
  const test = (lean: number, from: number, to: number) => { const all = tally(rows.filter(q => q.i < from)), after = tally(rows.filter(q => q.i >= from && q.i < to)); let e = 0, n = 0, claims = 0, said = 0, was = 0, same = 0; for (const l of people.values()) { const a = tally(l.filter(q => q.i < from)), b = tally(l.filter(q => q.i >= from && q.i < to)); for (const [k, [y, m]] of b) { const p = a.get(k), u = all.get(k), v = after.get(k)!; if (m < 15 || !p || !u || u[1] - p[1] < 100 || v[1] - m < 30) continue; const usual = (u[0] - p[0]) / (u[1] - p[1]), expect = (p[0] + lean * usual) / (p[1] + lean), now = (v[0] - y) / (v[1] - m); e += m * (y / m - now - (expect - usual)) ** 2; n += m; if (Math.abs(expect - usual) < GAP) continue; const s = Math.sign(expect - usual); claims++; said += s * (expect - usual); was += s * (y / m - now); if (s * (y / m - now) > 0) same++; } } return { e: e / n, claims, said: said / claims, was: was / claims, same: same / claims }; };
  const at = (p: number) => Math.floor(G.length * p), lean = LEAN.map(l => ({ l, e: test(l, at(0.4), at(0.7)).e })).sort((a, b) => a.e - b.e)[0].l, { e: _, ...use } = test(lean, at(0.7), G.length); void _;
  const alike = (f: (q: Row) => Tally, least: number) => { const P: [number, number][] = []; for (const l of people.values()) for (const a of new Set(l.map(q => q.agent))) { const v = [0, 1].map(e => [true, false].map(own => l.filter(q => (q.i >= at(0.7)) === !!e && (q.agent === a) === own).map(f).reduce<Tally>((s, x) => [s[0] + x[0], s[1] + x[1]], [0, 0]))); if (v.flat().some(x => x[1] < least)) continue; P.push(v.map(([x, y]) => x[0] / x[1] - y[0] / y[1]) as [number, number]); } const n = P.length, m = [0, 1].map(k => P.reduce((s, p) => s + p[k], 0) / n), c = (i: number, j: number) => P.reduce((s, p) => s + (p[i] - m[i]) * (p[j] - m[j]), 0); return { n, r: c(0, 1) / Math.sqrt(c(0, 0) * c(1, 1)) }; };
  const R1 = alike(q => [q.roundsWon, q.rounds], 60), R2 = alike(q => [q.kills, q.kills + q.deaths], 60), most = (l: Row[]) => { const b: Record<string, number> = {}; for (const q of l) for (const [g, n] of Object.entries(q.buys)) b[g] = (b[g] ?? 0) + n; return Object.entries(b).sort((x, y) => y[1] - x[1]); };
  const guns = { players: 0, same: 0 }; for (const l of people.values()) { const a = most(l.filter(q => q.i < at(0.7))), b = most(l.filter(q => q.i >= at(0.7))), n = (x: [string, number][]) => x.reduce((s, y) => s + y[1], 0); if (n(a) < 60 || n(b) < 40) continue; guns.players++; if (a[0][0] === b[0][0]) guns.same++; }
  const runs = new Map<string, Tally>(), byMap = new Map<string, Row[]>(); for (const q of rows) { const k = `${q.id} ${q.map}`, l = byMap.get(k); if (l) l.push(q); else byMap.set(k, [q]); } for (const l of byMap.values()) for (let k = 1, run = 1; k < l.length; k++) { const key = `${l[k].i < at(0.7) ? 'early' : 'late'} ${run >= 6 ? 6 : run >= 4 ? 4 : run}`, same = l[k].agent === l[k - 1].agent; let t = runs.get(key); if (!t) runs.set(key, t = [0, 0]); t[1]++; if (same) { t[0]++; run++; } else run = 1; }
  // Do they do it from there again? Said from up to 16 earlier matches on the map, looked up in the next one with the same character.
  const back: AgentsCheck['ways'] = { open: { claims: 0, rounds: 0, said: 0, was: 0 }, in: { claims: 0, rounds: 0, said: 0, was: 0 }, after: { claims: 0, rounds: 0, said: 0, was: 0 } }, early = [0, 0], first = { claims: 0, rounds: 0, said: 0, early: 0, late: 0 }, lists = new Map<string, number[]>(); games.forEach((g, i) => { for (const id of g.ids) { const k = `${id} ${g.map} ${agentIn.get(`${id} ${g.i}`)}`, l = lists.get(k); if (l) l.push(i); else lists.set(k, [i]); } });
  for (const [k, l] of lists) { const [id, , a] = [k.slice(0, k.indexOf(' ')), '', k.slice(k.lastIndexOf(' ') + 1)]; for (let j = 1; j < l.length; j++) { const old = games[l[j]].i < at(0.7); if (games[l[j]].i < at(0.4)) continue; const F = { games: [], ...pack(l.slice(Math.max(0, j - GAMES), j), [id]) }, N = pack([l[j]], [id]); for (const side of ['atk', 'def'] as const) for (const phase of ['open', 'in', 'after'] as const) for (const w of ways(F, { who: 0, agent: a, side, phase })) { if (w.k < 3 || w.k / w.of < 0.3) continue; const n = N.of[ofKey(0, a, side, phase, w.site)] ?? 0; if (!n) continue; const said = (n * w.k) / w.of, was = new Set(N.used.filter(u => u[3] === side && u[4] === phase && again(u, w)).map(u => u[7])).size, is = phase === 'open' && opener(w); if (old) { if (is) { early[0] += n; early[1] += was; } continue; } const B = back[phase]; B.claims++; B.rounds += n; B.said += said; B.was += was; if (is) { first.claims++; first.rounds += n; first.said += said; first.late += was; } } } }
  for (const B of Object.values(back)) { B.said /= B.rounds; B.was /= B.rounds; }
  first.early = early[1] / early[0]; first.said /= first.rounds; first.late /= first.rounds;
  const check: AgentsCheck = { ways: back, first, again: [1, 2, 3, 4, 6].map(run => { const a = runs.get(`early ${run}`)!, b = runs.get(`late ${run}`)!; return { run, early: a[0] / a[1], late: b[0] / b[1], n: b[1] }; }), use, results: { pairs: R1.n, rounds: R1.r, fights: R2.r }, guns };

  // ---------- One file per team, and one per team and map ----------
  const all = tally(rows), times = new Map<string, number[]>(); for (const q of rows) for (const [k, l] of Object.entries(q.at)) { const key = `${q.agent} ${k}`, v = times.get(key); if (v) v.push(...l); else times.set(key, l.slice()); } const usualAt = new Map([...times].map(([k, l]) => [k, middle(l)]));
  const dir = path.join(out, 'agents'); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }); writeFileSync(path.join(dir, 'check.json'), JSON.stringify(check));
  for (const team of Object.keys(names)) {
    const last = rows.filter(q => q.team === team).at(-1)!.i, five = rows.filter(q => q.i === last && q.team === team).map(q => { const l = people.get(q.id)!, own = tally(l); return { id: q.id, name: q.name, maps: l.length, picks: l.reduce<Record<string, string[]>>((s, x) => { (s[x.map] ??= []).push(x.agent); return s; }, {}), buys: most(l).slice(0, 5), characters: [...new Set(l.map(x => x.agent))].map((agent): Character => { const c = l.filter(x => x.agent === agent), sum = (f: (x: Row) => number) => c.reduce((s, x) => s + f(x), 0);
      const use: Use[] = [...own].flatMap(([k, [y, n]]) => { const [a, ab, side, phase] = k.split(' ') as [string, string, Side, Phase], u = all.get(k)!; if (a !== agent || !n || u[1] - n < 100) return []; const usual = (u[0] - y) / (u[1] - n), expect = (y + lean * usual) / (n + lean); return y || usual > 0.05 ? [{ ab, side, phase, k: y, n, usual: +usual.toFixed(3), expect: +expect.toFixed(3), stands: Math.abs(expect - usual) >= GAP, at: middle(c.flatMap(x => x.at[`${ab} ${side} ${phase}`] ?? [])), usualAt: usualAt.get(k) ?? null }] : []; });
      return { agent, maps: c.length, won: c.filter(x => x.won).length, rounds: sum(x => x.rounds), roundsWon: sum(x => x.roundsWon), kills: sum(x => x.kills), deaths: sum(x => x.deaths), last: G[c.at(-1)!.i].startedAt, use }; }).sort((a, b) => b.maps - a.maps) }; });
    writeFileSync(path.join(dir, `${team}.json`), JSON.stringify({ five }));
    for (const map of new Set(games.filter(g => g.teams.includes(team)).map(g => g.map))) {
      const l = games.flatMap((g, i) => (g.map === map && five.some(p => g.ids.includes(p.id)) ? [i] : [])).slice(-GAMES), sides = (i: number) => { const g = games[i], at = g.ids.map((id, s) => (five.some(p => p.id === id) ? rowsOf.get(`${g.i} ${s}`)! : '')), id = g.teams.find(t => at.filter(a => a === t).length >= at.filter(Boolean).length / 2)!; return { team: { id, name: names[id] }, opp: names[g.teams.find(t => t !== id)!] }; }, file: UsedFile = { games: l.map(i => ({ id: games[i].id, n: games[i].n, date: games[i].date, ...sides(i) })), ...pack(l, five.map(p => p.id)) };
      writeFileSync(path.join(dir, `${team}__${map}.json`), JSON.stringify(file));
    }
  }
  return { check, lean, teams: Object.keys(names).length };
}
if (import.meta.main) { const t = Date.now(); console.log(agents(path.resolve('local-data')), ((Date.now() - t) / 1000).toFixed(0) + ' s'); }
