// The rounds behind "Where are they?": everybody's position each 2 s up to the plant, one small file per map, and a check
// of the search on matches it had not seen: hide the players furthest from the fight, look for rounds like it, compare.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GameRef } from './predict.ts';
import { deathTime, nearest, rounds, sitesOf, type Callout } from './round.ts';
import { attackPlan } from './strategy.ts';
import { alive, DEAD, find, front, next, others, STEP, toWorld, UNSEEN, zones, type Moments } from '../src/moments.ts';

export function moments(games: GameRef[], callouts: Map<string, Callout[]>, bounds: (map: string) => { min: { x: number; y: number } } | undefined): Map<string, Moments> {
  const all = new Map<string, { M: Moments; at: number[] }>();
  for (const ref of games) {
    const g = ref.load(), cs = callouts.get(g.map), b = bounds(g.map); if (!cs?.length || !b) continue;
    let q = all.get(g.map); if (!q) { q = { M: { min: { x: b.min.x, y: b.min.y }, games: [], teams: {}, rounds: [], at: new Uint8Array() }, at: [] }; all.set(g.map, q); }
    const { M, at } = q, sites = sitesOf(cs); M.games.push([g.seriesId, g.gameNumber, g.startedAt]); for (const t of g.teams) M.teams[t.id] = t.name;
    const near = (v: number, m: number) => Math.max(0, Math.min(UNSEEN - 1, Math.floor((v - m) / 100)));
    for (const { r, A, D, def } of rounds(g)) {
      const slots = [...A, ...D], dead = slots.map(s => deathTime(r, s)), end = Math.min(r.plant?.t ?? Infinity, r.kills.at(-1)?.t ?? r.len, r.len, 100000), hit = attackPlan(r, A, cs, sites), from = at.length / 21;
      const track = slots.map(s => r.snaps.flatMap(q => (q[1 + s * 2] == null ? [] : [[q[0], q[1 + s * 2], q[2 + s * 2]] as number[]]))), i = slots.map(() => 0);
      for (let t = 0; t < end; t += STEP * 1000) {
        at.push(t / 1000 / STEP);
        slots.forEach((_, s) => {
          if (dead[s] <= t) { at.push(DEAD, DEAD); return; }
          const T = track[s]; while (T[i[s] + 1]?.[0] <= t) i[s]++; const p = T[i[s]], n = T[i[s] + 1];   // the last time they were seen, and the next
          if (!p || (Math.abs(t - p[0]) > 4000 && !(n && n[0] - t <= 4000))) { at.push(UNSEEN, UNSEEN); return; }
          const k = p[0] > t || !n ? 0 : (t - p[0]) / (n[0] - p[0]); at.push(near(p[1] + (n ? (n[1] - p[1]) * k : 0), b.min.x), near(p[2] + (n ? (n[2] - p[2]) * k : 0), b.min.y));
        });
      }
      M.rounds.push({ g: M.games.length - 1, n: r.n, atk: r.atk, def, win: r.win === r.atk ? 1 : 0, site: hit.site, hit: hit.t == null ? null : Math.round(hit.t / 1000), from, k: at.length / 21 - from });
    }
  }
  return new Map([...all].map(([map, q]) => [map, { ...q.M, at: Uint8Array.from(q.at) }]));
}
export function writeMoments(out: string, all: Map<string, Moments>) {
  const dir = path.join(out, 'moments'); mkdirSync(dir, { recursive: true });
  for (const [map, { at, ...rest }] of all) { writeFileSync(path.join(dir, `${map}.bin`), at); writeFileSync(path.join(dir, `${map}.json`), JSON.stringify(rest)); }
}

/** Shares of hidden players inside three callouts, and of rounds with the site right: guessing the usual, guessing what is nearest to those you see, and the search. said: what the search promised. */
export interface Check { usual: number; near: number; search: number; said: number; n: number }
export type FinderCheck = Record<'atk' | 'def', { others: Check; site: Check }> | null;
export function checkFinder(all: Map<string, Moments>, callouts: Map<string, Callout[]>, want = 6000): FinderCheck {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, sum = () => ({ usual: 0, near: 0, search: 0, said: 0, n: 0 }), S = { atk: { others: sum(), site: sum() }, def: { others: sum(), site: sum() } };
  // The latest 30% of the matches on each map; each is searched with the matches before it.
  const late = [...all].flatMap(([map, M]) => M.rounds.filter(r => r.g >= 0.7 * M.games.length && r.g >= 20).map(r => ({ map, M, r }))), Z = new Map([...all].map(([map, M]) => [map, zones(M, callouts.get(map)!)]));
  if (late.length < 1000) return null;
  for (const { map, M, r } of late) {
    if (rnd() > want / late.length) continue; const step = Math.floor((5 + rnd() * 25)), side = rnd() < 0.5 ? 'atk' : 'def', cs = callouts.get(map)!, zone = Z.get(map)!, sites = sitesOf(cs); if (step >= r.k) continue;
    const line = front(M, r, step, side), them = alive(M, r, step, side), us = alive(M, r, step, side === 'atk' ? 'def' : 'atk'); if (line.length !== them || them < 3 || !us) continue;
    const k = 1 + Math.floor(rnd() * Math.min(3, them - 1)), spots = line.slice(0, k), f = find(M, { side, step, spots, them, us, team: side === 'atk' ? r.atk : r.def, upto: r.g }, zone); if (f.seen < 100) continue;
    const at = (c: [number, number]) => zone[c[1] * 256 + c[0]], p = others(f, zone).slice(0, 3), usual = [...f.usual].map((v, z) => ({ z, v })).sort((a, b) => b.v - a.v).slice(0, 3).map(q => q.z);
    const ways = spots.map(s => { const w = toWorld(M, s); return cs.map((c, z) => ({ z, d: Math.hypot(c.x - w.x, c.y - w.y) })).sort((a, b) => a.d - b.d).map(q => q.z); }), near = [...new Set([0, 1, 2].flatMap(i => ways.map(w => w[i])))].slice(0, 3);
    const O = S[side].others; for (const c of line.slice(k)) { const z = at(c); O.n++; O.said += p.reduce((a, q) => a + q.p, 0); O.search += +p.some(q => q.z === z); O.usual += +usual.includes(z); O.near += +near.includes(z); }
    if (!r.site) continue;
    const T = S[side].site, go = next(M, f, step).filter(q => q.site !== '-'), votes = spots.map(s => { const w = toWorld(M, s); return nearest(sites, w.x, w.y).sup; }), most = [...new Set(votes)].sort((a, b) => votes.filter(v => v === b).length - votes.filter(v => v === a).length)[0], top = Object.entries(f.sites).filter(q => q[0] !== '-').sort((a, b) => b[1] - a[1])[0];
    if (!go.length || !top) continue; T.n++; T.said += go[0].p / go.reduce((a, q) => a + q.p, 0); T.search += +(go[0].site === r.site); T.near += +(most === r.site); T.usual += +(top[0] === r.site);
  }
  const share = (c: Check): Check => ({ usual: +(c.usual / c.n).toFixed(3), near: +(c.near / c.n).toFixed(3), search: +(c.search / c.n).toFixed(3), said: +(c.said / c.n).toFixed(3), n: c.n });
  return { atk: { others: share(S.atk.others), site: share(S.atk.site) }, def: { others: share(S.def.others), site: share(S.def.site) } };
}
