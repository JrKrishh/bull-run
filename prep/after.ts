// The files behind "After the plant": every plant, every start of a defuse, what the attackers threw then and where it came
// down, one file per map in local-data/after/; and the check of what the screen says, on matches later than the ones it was
// counted on. Needs prep/throws.ts and prep/flight.ts first. `node prep/after.ts`, ~1 min.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { bolts, field, fly, RADIUS, type Field, type Flights } from '../src/flight.ts';
import type { MapData } from '../src/data.ts';
import { FAR, onto, reaches, SAME, type After, type AfterCheck, type How, type Plant, type Thrown } from '../src/after.ts';
import type { Game } from './extract.ts';
import { shots, type Shot } from './flight.ts';
import { listGames } from './predict.ts';
import { deathTime, loadCallouts, nearest, posNear, rounds, sitesOf } from './round.ts';
import type { Throws } from './throws.ts';

/** What each agent can throw at a spike and how many of it, for the check on defuse starts. */
const HAS: Record<string, [string, number]> = { viper: ['snake-bite', 2], brimstone: ['incendiary', 1], sova: ['shock-bolt', 2], 'kay/o': ['frag-ment', 1], phoenix: ['hot-hands', 1], raze: ['paint-shells', 1], gekko: ['mosh-pit', 1], tejo: ['special-delivery', 1] };
const turned = (d: ArrayLike<number>, by: number): [number, number, number] => { const c = Math.cos(by), s = Math.sin(by); return [d[0] * c - d[1] * s, d[0] * s + d[1] * c, d[2]]; };

export function after(out: string) {
  const high = { n: 0, at: 0 }, FL = JSON.parse(readFileSync(path.join(out, 'flight.json'), 'utf8')) as Flights, all = new Map<string, Omit<After, 'check'>>(), F = new Map<string, Field>(), cut = new Map<string, number>(), callouts = loadCallouts(out);
  const on = (m: string) => { let f = F.get(m); if (!f) F.set(m, f = field((JSON.parse(readFileSync(path.join(out, 'maps', `${m}.json`), 'utf8')) as MapData).shape!)); return f; };
  const known = new Map<string, Shot[]>(); for (const s of shots()) { const k = `${s.map} ${s.ab}`, l = known.get(k); if (l) l.push(s); else known.set(k, [s]); }
  const games = listGames(out), late = games[Math.floor(games.length * 0.7)].startedAt, burn: Record<string, number[]> = {}, bins = new Map<string, [number, number, number, number]>(), tap: number[] = [], far = { n: 0, hit: 0, turned: 0 }; let starts = 0, drawn = 0; const quick = { n: 0, draws: 0 }, stay = { on: 0, hurt: 0, off: 0, offHurt: 0 }, state = new Map<string, [number, number]>(), worth: [string, number][] = [];
  for (const ref of games) {
    const g = ref.load() as Game, cs = callouts.get(g.map); if (!cs?.length || g.teams.length !== 2) continue; const T = JSON.parse(readFileSync(path.join(out, 'throws', `${g.seriesId}-${g.gameNumber}.json`), 'utf8')) as Throws, M = on(g.map);
    let A = all.get(g.map); if (!A) all.set(g.map, A = { teams: {}, games: [], plants: [], throws: [] });
    const order = g.teams.flatMap(t => g.players.flatMap((p, i) => (p.team === t.id ? [i] : []))), slot = new Map(order.map((s, i) => [s, i])); if (order.length !== 10) continue;
    for (const t of g.teams) A.teams[t.id] = t.name; A.games.push({ id: g.seriesId, n: g.gameNumber, date: g.startedAt, patch: g.patch, teams: [g.teams[0].id, g.teams[1].id], names: order.map(s => g.players[s].name), agents: order.map(s => g.players[s].agent) }); if (g.startedAt < late) cut.set(g.map, A.games.length);
    for (const { r, A: atk, D } of rounds(g)) {
      const Q = T.rounds[r.n]; if (!Q) continue;
      for (const c of r.casts) { if (!FL.specs[c.ab] || c.q !== 'ok') continue; if (c.ab === 'nanoswarm') { const l = Q.hurt.filter(h => h[1] === c.s && h[3] === c.ab && h[0] >= c.t); if (l.length > 1 && r.casts.filter(d => d.s === c.s && d.ab === c.ab).length === 1) (burn[c.ab] ??= []).push((l.at(-1)![0] - l[0][0]) / 1000); continue; } const l = Q.hurt.filter(h => h[1] === c.s && h[3] === c.ab && h[0] >= c.t && h[0] < c.t + 14000); if (l.length > 1 && !r.casts.some(d => d !== c && d.s === c.s && d.ab === c.ab && Math.abs(d.t - c.t) < 16000)) (burn[c.ab] ??= []).push((l.at(-1)![0] - c.t) / 1000 - fly(M, FL.specs[c.ab], [c.x, c.y, c.z], [c.dx, c.dy, c.dz]).t); }
      if (!r.plant) continue; const P = r.plant, id = A.plants.length, end = r.len, dist = (x: number, y: number) => Math.hypot(x - P.x, y - P.y);
      const begun = Q.taps.filter(t => t[2] === 'start' && t[0] >= P.t), taps: Plant['taps'] = begun.map(b => { const e = Q.taps.find(t => t[1] === b[1] && t[0] >= b[0] && (t[2] === 'stop' || t[2] === 'done')), done = Q.taps.some(t => t[1] === b[1] && t[2] === 'done' && t[0] === e?.[0]), half = Q.taps.some(t => t[1] === b[1] && t[2] === 'half' && t[0] > b[0] && t[0] <= (e?.[0] ?? end)); return [b[0] - P.t, (e?.[0] ?? end) - b[0], done ? 'done' : half ? 'half' : e ? 'stop' : 'cut']; });
      A.plants.push({ g: A.games.length - 1, n: r.n, atk: r.atk === g.teams[0].id ? 0 : 1, won: r.win === r.atk ? 1 : 0, s: slot.get(P.s) ?? -1, site: nearest(sitesOf(cs), P.x, P.y).sup, x: P.x, y: P.y, at: P.t, taps, end: r.defuse ? 'defused' : Q.taps.some(t => t[2] === 'boom') ? 'exploded' : 'killed', left: [atk.filter(s => deathTime(r, s) > P.t).length, D.filter(s => deathTime(r, s) > P.t).length],
        hold: [0, 1, 2, 3, 4].map(k => { const s = order[(r.atk === g.teams[0].id ? 0 : 5) + k], p = deathTime(r, s) > P.t + 8000 && end > P.t + 8000 ? posNear(r, s, P.t + 8000, 4000) : null; return p ? [Math.round(p[0]), Math.round(p[1])] : null; }) });
      const mine: Thrown[] = [];
      for (const c of r.casts) {
        if (!RADIUS[c.ab] || !atk.includes(c.s) || c.q !== 'ok' || c.t < P.t - (c.ab === 'nanoswarm' ? 15000 : 0) || deathTime(r, c.s) < P.t) continue; const from: [number, number, number] = [c.x, c.y, c.z], d: [number, number, number] = [c.dx, c.dy, c.dz], S = FL.specs[c.ab];
        const next = r.casts.find(e => e.s === c.s && e.ab === c.ab && e.t > c.t)?.t ?? Infinity, hurt = Q.hurt.filter(h => h[1] === c.s && h[3] === c.ab && h[0] >= c.t && h[0] < Math.min(next, c.t + (c.ab === 'nanoswarm' ? 1e6 : 15000)) && D.includes(h[2])), v = hurt[0];
        let to: [number, number] | null = null, how: How | null = null, air = 0;
        if (S) { const l = fly(M, S, from, d); air = l.t; if (!l.roof) { to = [l.x, l.y]; how = 'flight'; } if (v && (!to || Math.hypot(to[0] - v[7], to[1] - v[8]) / 100 > RADIUS[c.ab] + 2)) to = [v[7], v[8]]; if (v) how = 'seen'; }
        else if (FL.bolt) {
          const l = bolts(M, FL.bolt, from, d); if (v) { const [b] = l.map(q => ({ q, e: Math.hypot(q.x - v[7], q.y - v[8]) / 800 + Math.abs((v[0] - c.t) / 1000 - q.t - FL.bolt!.late) / 0.3 })).sort((a, b) => a.e - b.e); air = Math.max(0.1, (v[0] - c.t) / 1000 - FL.bolt.late); to = b.e < 1 ? [b.q.x, b.q.y] : [v[7], v[8]]; how = 'seen'; }
          else { const same = known.get(`${g.map} ${c.ab}`)?.find(s => Math.hypot(s.p[0] - c.x, s.p[1] - c.y) < 100 && s.d[0] * c.dx + s.d[1] * c.dy + s.d[2] * c.dz > 0.9994); if (same) { to = [same.x, same.y]; air = same.after - FL.bolt.late; how = 'twin'; } else { const [b] = l.filter(q => reaches(c.ab, dist(q.x, q.y))).sort((a, b) => dist(a.x, a.y) - dist(b.x, b.y)); if (b) { to = [b.x, b.y]; air = b.t; how = 'likely'; } } }
        }
        const tp = begun.filter(b => b[0] <= c.t).at(-1), D2 = dist(c.x, c.y), away = Math.abs(Math.atan2((P.x - c.x) * c.dy - (P.y - c.y) * c.dx, (P.x - c.x) * c.dx + (P.y - c.y) * c.dy)), up = D2 > 1500 && c.t >= P.t && c.dz > 0.342; if (up) { high.n++; if (away < 0.07) high.at++; }
        if (up && away < 0.07 && !v && !(to && reaches(c.ab, dist(...to)))) { if (!S && FL.bolt) air = bolts(M, FL.bolt, from, d).sort((a, b) => dist(a.x, a.y) - dist(b.x, b.y))[0].t; to = [P.x, P.y]; how = 'aimed'; }
        const spike = !!to && reaches(c.ab, dist(...to)); mine.push({ p: id, s: slot.get(c.s)!, ab: c.ab, t: c.t - P.t, from, d, air: +air.toFixed(2), to: to && [Math.round(to[0]), Math.round(to[1])], how, on: spike, tap: tp ? c.t - tp[0] : null, hurt: hurt.reduce((s, h) => s + h[4], 0), kills: r.kills.filter(k => k.k === c.s && k.w === c.ab && k.t >= c.t && k.t < Math.min(next, c.t + 15000)).length, went: v ? v[0] - P.t : null });
        if (S && dist(c.x, c.y) > 1500) { far.n++; const a = fly(M, S, from, d), b = fly(M, S, from, turned(d, 0.6)); if (reaches(c.ab, dist(a.x, a.y))) far.hit++; if (reaches(c.ab, dist(b.x, b.y))) far.turned++; }
        if (spike && tp && c.t - tp[0] < 6000 && c.ab !== 'nanoswarm') tap.push((c.t - tp[0]) / 1000 + air);
      }
      A.throws.push(...mine);
      const now = (t: number) => `${Math.floor((t - P.t) / 5000)} ${atk.filter(s => deathTime(r, s) > t).length} ${D.filter(s => deathTime(r, s) > t).length}`; for (let t = P.t; t < Math.min(end, P.t + 45000); t += 5000) { const k = now(t); let q = state.get(k); if (!q) state.set(k, q = [0, 0]); q[0]++; if (r.win === r.atk) q[1]++; }
      for (const m of mine) if (m.on && m.ab !== 'nanoswarm' && dist(m.from[0], m.from[1]) > FAR) { worth.push([now(m.t + P.t), r.win === r.atk ? 1 : 0]); const q = taps.filter(q => q[0] <= m.t).at(-1); if (q && m.t - q[0] < 5000) { const on = q[0] + q[1] >= m.t + m.air * 1000; if (on) { stay.on++; if (m.hurt) stay.hurt++; } else { stay.off++; if (m.hurt) stay.offHurt++; } } }
      // Does the start of a defuse draw it? Every half second a player alive still has one, with and without a start in the last three seconds, at the same time and with as many defenders left.
      const over = Math.min(end, P.t + 45000, Math.max(...D.map(s => deathTime(r, s)))); for (const s of atk) { const h = HAS[g.players[s].agent]; if (!h) continue; let left = h[1] - r.casts.filter(c => c.s === s && c.ab === h[0] && c.t < P.t).length; const own = mine.filter(m => m.s === slot.get(s) && m.ab === h[0]), stop = Math.min(over, deathTime(r, s)); if (left > 0) for (const b of begun) if (b[0] < stop && own.every(m => m.t > b[0] - P.t - 1)) { const held = taps[begun.indexOf(b)][1], hit = own.some(m => m.on && m.t + P.t < b[0] + 4000); starts++; if (hit) drawn++; if (held < 1500) { quick.n++; if (hit) quick.draws++; } }
        for (let t = P.t; t < stop && left > 0; t += 500) { const b = begun.filter(b => b[0] <= t).at(-1), k = b && t - b[0] < 3000 ? 2 : 0, key = `${h[0]} ${Math.floor((t - P.t) / 5000)} ${D.filter(d => deathTime(r, d) > t).length}`, now = own.filter(m => m.t + P.t >= t && m.t + P.t < t + 500); let q = bins.get(key); if (!q) bins.set(key, q = [0, 0, 0, 0]); if (now.some(m => m.on)) q[k]++; q[k + 1]++; left -= now.length; } }
    }
  }
  const part = (l: number[], p: number) => l.slice().sort((a, b) => a - b)[Math.floor(l.length * p)] ?? 0; let hits = 0, usual = 0; for (const [a0, b0, a1, b1] of bins.values()) if (b0 && b1) { hits += a1; usual += (b1 * a0) / b0; }
  const known2 = { n: 0, any: 0 }, own = { n: 0, own: 0, others: 0 }; let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const [map, A] of all) { const from = cut.get(map) ?? 0, l = A.throws.filter(t => t.on && t.ab !== 'nanoswarm' && Math.hypot(t.from[0] - A.plants[t.p].x, t.from[1] - A.plants[t.p].y) > FAR), name = (t: Thrown) => A.games[A.plants[t.p].g].names[t.s], close = (a: Thrown, b: Thrown) => Math.hypot(a.from[0] - b.from[0], a.from[1] - b.from[1]) <= SAME;
    for (const t of l) { const P = A.plants[t.p]; if (P.g < from) continue; const past = l.filter(e => e.ab === t.ab && A.plants[e.p].site === P.site && A.plants[e.p].g < P.g); known2.n++; if (past.some(e => close(e, t))) known2.any++; const me = past.filter(e => name(e) === name(t)), rest = past.filter(e => name(e) !== name(t)); if (!me.length || rest.length < me.length) continue; own.n++; if (me.some(e => close(e, t))) own.own++; let q = 0; for (let k = 0; k < 40; k++) { let any = false; for (let i = 0; i < me.length; i++) if (close(rest[Math.floor(rnd() * rest.length)], t)) any = true; if (any) q++; } own.others += q / 40; } }
  const check: AfterCheck = { onSpike: far, high, tap: { times: hits / usual, draws: drawn / starts, n: starts, quick: { n: quick.n, draws: quick.draws / Math.max(1, quick.n) } }, stay, worth: { n: worth.length, won: worth.reduce((s, w) => s + w[1], 0) / Math.max(1, worth.length), usual: worth.reduce((s, [k]) => { const q = state.get(k); return s + (q ? q[1] / q[0] : 0); }, 0) / Math.max(1, worth.length) }, land: { n: tap.length, early: part(tap, 0.1), middle: part(tap, 0.5), late: part(tap, 0.9) }, known: known2, own, burn: Object.fromEntries(Object.entries(burn).map(([k, l]) => [k, +part(l, 0.97).toFixed(1)])) };
  const by = new Map<string, number>(), mineOf: NonNullable<After['own']> = {}; for (const [map, A] of all) for (const t of A.throws) if (onto(A, t)) { const p = A.plants[t.p], g = A.games[p.g], k = JSON.stringify([g.teams[p.atk], g.names[t.s], t.ab, map]); by.set(k, (by.get(k) ?? 0) + 1); }
  for (const [k, n] of by) { const [team, name, ab, map] = JSON.parse(k) as string[]; (mineOf[team] ??= []).push([name, ab, map, n]); }
  const dir = path.join(out, 'after'); mkdirSync(dir, { recursive: true }); for (const [map, A] of all) writeFileSync(path.join(dir, `${map}.json`), JSON.stringify({ ...A, check, own: Object.fromEntries(Object.keys(A.teams).filter(id => mineOf[id]).map(id => [id, mineOf[id]])) })); return { all, check };
}

if (import.meta.main) { const t = Date.now(), { all, check } = after(path.resolve('local-data')); console.log(check); for (const [m, A] of all) { const on = A.throws.filter(q => q.on); console.log(m.padEnd(9), A.plants.length, 'plants,', A.throws.length, 'throws,', on.length, 'onto the spike', JSON.stringify(on.reduce((s: Record<string, number>, q) => ({ ...s, [q.how!]: (s[q.how!] ?? 0) + 1 }), {}))); } console.log(((Date.now() - t) / 1000).toFixed(0) + ' s'); }
