// "They leave B thin": is that theirs, and does it hold in the next match? Run alone: node prep/thin.ts (5 s). Answer: no,
// what every team does on the map says as much. So the app never names a weak site or time of an opponent.
import { readdirSync, readFileSync } from 'node:fs';
import { DEAD, ROW, STEP, UNSEEN, type Moments } from '../src/moments.ts';

const NEAR = 35, SPAN = 10, OWN = 40;   // metres around a site; seconds in a window; how many rounds the usual counts for (chosen on the 40-70% stretch)
type Mean = [sum: number, n: number]; const add = (m: Map<string, Mean>, k: string, v: number) => { const a = m.get(k) ?? [0, 0]; a[0] += v; a[1]++; m.set(k, a); }, mean = (a: Mean) => a[0] / a[1];
const S = { own: 0, usual: 0, any: 0, n: 0, ownRight: 0, usualRight: 0, pairs: 0 };
for (const f of readdirSync('local-data/moments').filter(f => f.endsWith('.json'))) {
  const map = f.slice(0, -5), M = { ...JSON.parse(readFileSync(`local-data/moments/${f}`, 'utf8')), at: readFileSync(`local-data/moments/${map}.bin`) } as Moments, cs = JSON.parse(readFileSync(`local-data/maps/${map}.json`, 'utf8')).callouts as { name: string; sup: string; x: number; y: number }[];
  const sites = cs.filter(c => / Site$/.test(c.name)).map(c => ({ s: c.sup, x: (c.x - M.min.x) / 100 - 0.5, y: (c.y - M.min.y) / 100 - 0.5 })), usual = new Map<string, Mean>(), own = new Map<string, Mean>(), had = new Map<string, number>();
  for (let g = 0, i = 0; g < M.games.length; g++) {
    // Defenders near each site per ten seconds, only while all ten live and nobody has reached a site: later they are where the fight is.
    const now = new Map<string, Map<string, Mean>>(); for (; i < M.rounds.length && M.rounds[i].g === g; i++) {
      const r = M.rounds[i], q = new Map<string, Mean>(); if (r.n === 1 || r.n === 13) continue;
      for (let s = 5; s < r.k && s * STEP < 80 && (r.hit == null || s * STEP < r.hit); s++) {
        const at = Array.from({ length: 10 }, (_, p) => [M.at[(r.from + s) * ROW + 1 + p * 2], M.at[(r.from + s) * ROW + 2 + p * 2]]); if (at.some(p => p[0] === DEAD)) break; const D = at.slice(5); if (D.some(p => p[0] >= UNSEEN)) continue;
        for (const x of sites) add(q, `${x.s}:${Math.floor((s * STEP) / SPAN)}`, D.filter(p => Math.hypot(p[0] - x.x, p[1] - x.y) < NEAR).length);
      }
      const team = now.get(r.def) ?? new Map<string, Mean>(); now.set(r.def, team); for (const [k, v] of q) add(team, k, mean(v));
    }
    if (g >= 0.7 * M.games.length && g >= 15) for (const [team, cells] of now) {
      if ((had.get(team) ?? 0) < 10) continue; const l = [...cells].flatMap(([k, v]) => { const u = usual.get(k), o = own.get(`${team}|${k}`) ?? [0, 0]; return v[1] >= 4 && u ? [{ k, was: mean(v), usual: mean(u), own: (o[0] + OWN * mean(u)) / (o[1] + OWN) }] : []; }), low = (by: 'usual' | 'own', q = l) => q.reduce((a, b) => (b[by] < a[by] ? b : a)).was;
      if (l.length < 4) continue; S.n++; S.own += low('own'); S.usual += low('usual'); S.any += l.reduce((a, x) => a + x.was, 0) / l.length;
      for (const w of new Set(l.map(x => x.k.split(':')[1]))) { const q = l.filter(x => x.k.endsWith(`:${w}`)), best = Math.min(...q.map(x => x.was)); if (q.length < 2) continue; S.pairs++; S.ownRight += +(low('own', q) === best); S.usualRight += +(low('usual', q) === best); }
    }
    for (const [team, cells] of now) { had.set(team, (had.get(team) ?? 0) + Math.max(0, ...[...cells.values()].map(v => v[1]))); for (const [k, [sum, n]] of cells) for (const [m, key] of [[usual, k], [own, `${team}|${k}`]] as const) { const a = m.get(key) ?? [0, 0]; m.set(key, [a[0] + sum, a[1] + n]); } }
  }
}
console.log(`Newest 30% of matches, ${S.n} times a team defended a map. Defenders within ${NEAR} m at the thinnest site and time, picked from\n  this team's own rounds: ${(S.own / S.n).toFixed(2)}   what every team does here: ${(S.usual / S.n).toFixed(2)}   any site and time: ${(S.any / S.n).toFixed(2)}\nThe thinner site at a given time: own rounds right ${((100 * S.ownRight) / S.pairs).toFixed(1)}%, the usual right ${((100 * S.usualRight) / S.pairs).toFixed(1)}% (${S.pairs} times).`);
