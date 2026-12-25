// How often is "Call the match" right? The latest 30% of the matches, each called from the matches before it and from
// what had been seen by that moment, next to the guesses anybody could make. Writes local-data/ahead.json.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { listGames, type GameRef } from './predict.ts';
import { loadCallouts, rounds, sitesOf, type Callout } from './round.ts';
import { AHEAD, callTimes, came, ENOUGH, hit, known, moves, SURE, zoneOf } from '../src/ahead.ts';
import { STEP, zones, type Moments } from '../src/moments.ts';
import type { AheadCheck } from '../src/data.ts';

/** want: moments to look at, spread over all the later matches. */
export function checkAhead(games: GameRef[], callouts: Map<string, Callout[]>, all: Map<string, Moments>, want = 3000): AheadCheck | null {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, Z = new Map([...all].filter(([m]) => callouts.get(m)?.length).map(([m, M]) => [m, zones(M, callouts.get(m)!)]));
  const move = { n: 0, first: 0, three: 0, near: 0, stay: 0, close: 0, stayClose: 0, said: 0, sure: { n: 0, said: 0, came: 0 } }, bands = [[0, 10], [10, 30], [30, 50], [50, 100]].map(([from, to]) => ({ from, to, n: 0, right: 0, usual: 0, near: 0, said: 0 })), soon = [[0, 0.1], [0.1, 0.5], [0.5, 1.01]].map(([from, to]) => ({ from, to, n: 0, said: 0, came: 0 }));
  const later = games.slice(Math.floor(0.7 * games.length)), rate = want / (later.length * 21 * 5); let looked = 0;
  for (const ref of later) {
    const g = ref.load(), M = all.get(g.map), zone = Z.get(g.map), cs = callouts.get(g.map); if (!M || !zone || !cs) continue; const at = M.games.findIndex(q => q[0] === g.seriesId && q[1] === g.gameNumber), sites = sitesOf(cs); if (at < ENOUGH) continue;
    for (const { r, A, D } of rounds(g)) {
      const R = M.rounds.find(q => q.g === at && q.n === r.n), slots = [...A, ...D], end = R ? Math.min(R.k * STEP, 95) : 0;
      for (const ms of callTimes(r, end * 1000)) {
        if (rnd() > rate) continue; const t = ms / 1000, now = known(M, r, slots, ms); looked++;
        for (const side of ['atk', 'def'] as const) for (const m of moves(M, now, side, at, zone)) {
          const c = came(M, r, slots[m.slot], (t + AHEAD) * 1000); if (!c) continue;
          const p = now.at[m.slot]!, z = zoneOf(zone, c), by = cs.map((q, i) => ({ i, d: Math.hypot((q.x - M.min.x) / 100 - p[0], (q.y - M.min.y) / 100 - p[1]) })).sort((a, b) => a.d - b.d).slice(0, 3).map(q => q.i), ok = m.to[0].z === z;
          move.n++; move.first += +ok; move.said += m.to[0].p; move.three += +m.to.slice(0, 3).some(q => q.z === z); move.near += +by.includes(z); move.stay += +(m.from === z); move.close += +(Math.hypot(m.x - c[0], m.y - c[1]) <= 10); move.stayClose += +(Math.hypot(p[0] - c[0], p[1] - c[1]) <= 10);
          if (m.to[0].p >= SURE) { move.sure.n++; move.sure.said += m.to[0].p; move.sure.came += +ok; }
        }
        if (!R || (R.hit != null && R.hit <= t)) continue; const h = hit(M, now, sites, r.atk, at, zone); if (!h) continue;
        const k = soon.find(q => h.soon >= q.from && h.soon < q.to)!; k.n++; k.said += h.soon; k.came += +(R.hit != null && R.hit - t <= AHEAD);
        if (!R.site) continue; const b = bands.find(q => t >= q.from && t < q.to)!, usual = Object.entries(h.found.sites).filter(q => q[0] !== '-').sort((a, q) => q[1] - a[1])[0]?.[0], votes = now.at.slice(0, 5).flatMap(c => (c ? [sites.map(s => ({ s: s.sup, d: Math.hypot((s.x - M.min.x) / 100 - c[0], (s.y - M.min.y) / 100 - c[1]) })).sort((x, y) => x.d - y.d)[0].s] : [])), most = [...new Set(votes)].sort((x, y) => votes.filter(v => v === y).length - votes.filter(v => v === x).length)[0];
        b.n++; b.right += +(h.sites[0].site === R.site); b.said += h.sites[0].p; b.usual += +(usual === R.site); b.near += +(most === R.site);
      }
    }
  }
  if (move.n < 1000) return null;
  const r3 = (v: number, n: number) => +(v / Math.max(1, n)).toFixed(3), { n, sure, ...m } = move;
  return {
    moments: looked, move: { n, ...(Object.fromEntries(Object.entries(m).map(([k, v]) => [k, r3(v as number, n)])) as Omit<AheadCheck['move'], 'n' | 'sure'>), sure: { n: sure.n, said: r3(sure.said, sure.n), came: r3(sure.came, sure.n) } },
    site: bands.map(b => ({ from: b.from, to: b.to, n: b.n, right: r3(b.right, b.n), said: r3(b.said, b.n), usual: r3(b.usual, b.n), near: r3(b.near, b.n) })), soon: soon.map(b => ({ from: b.from, to: Math.min(1, b.to), n: b.n, said: r3(b.said, b.n), came: r3(b.came, b.n) })),
  };
}
export function writeAhead(out: string, games: GameRef[], callouts: Map<string, Callout[]>, all: Map<string, Moments>) { writeFileSync(path.join(out, 'ahead.json'), JSON.stringify(checkAhead(games, callouts, all))); }

/** On its own, from the position files already built: node prep/ahead.ts */
if (import.meta.main) {
  const out = path.resolve('local-data'), dir = path.join(out, 'moments'), t0 = Date.now(), all = new Map(readdirSync(dir).filter(f => f.endsWith('.json')).map(f => { const m = f.slice(0, -5); return [m, { ...JSON.parse(readFileSync(path.join(dir, f), 'utf8')), at: new Uint8Array(readFileSync(path.join(dir, `${m}.bin`))) } as Moments] as const; }));
  writeAhead(out, listGames(out), loadCallouts(out), all); console.log(JSON.stringify(JSON.parse(readFileSync(path.join(out, 'ahead.json'), 'utf8')), null, 1), ((Date.now() - t0) / 1000).toFixed(0) + ' s');
}
