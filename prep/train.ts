// The training set for the model behind "Call the match": every moment of every round, after the plant too, in date order,
// described exactly as the app will describe it (src/net.ts), with what happened next. Writes local-data/train/.
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, writeFileSync, writeSync } from 'node:fs';
import path from 'node:path';
import { listGames } from './predict.ts';
import { loadCallouts, rounds, sitesOf } from './round.ts';
import { came, zoneOf } from '../src/ahead.ts';
import { zones, type Moments } from '../src/moments.ts';
import { AGENTS, describe, standing, EVENT, EVENTS, GLOBAL, GUNS, INPUT, PLAYER, type Place } from '../src/net.ts';

/** For each player: place, x, y ten seconds later and five seconds later (-1: not known). Then the site they hit, whether it happens within ten seconds (-1: over already), and whether the attackers win. */
export const LABEL = 10 * 6 + 3;
export function loadMomentFiles(out: string): Map<string, Moments> {
  const dir = path.join(out, 'moments');
  return new Map(readdirSync(dir).filter(f => f.endsWith('.json')).map(f => { const m = f.slice(0, -5); return [m, { ...JSON.parse(readFileSync(path.join(dir, f), 'utf8')), at: new Uint8Array(readFileSync(path.join(dir, `${m}.bin`))) } as Moments]; }));
}
/** The places of all maps in one list: map number and where its places start. */
export function placeOf(all: Map<string, Moments>, callouts: ReturnType<typeof loadCallouts>): Map<string, Place> {
  let base = 0; return new Map([...all.keys()].sort().map((m, i) => { const cs = callouts.get(m)!, M = all.get(m)!, p = { map: i, base, zone: zones(M, cs), min: M.min, sites: sitesOf(cs) }; base += cs.length; return [m, p]; }));
}

if (import.meta.main) {
  const out = path.resolve('local-data'), dir = path.join(out, 'train'), t0 = Date.now(), callouts = loadCallouts(out), all = loadMomentFiles(out), places = placeOf(all, callouts), games = listGames(out); mkdirSync(dir, { recursive: true });
  const F16 = (globalThis as any).Float16Array, fx = openSync(path.join(dir, 'x.bin'), 'w'), fy = openSync(path.join(dir, 'y.bin'), 'w'), index: number[] = [], one = new Float32Array(INPUT); let seed = 11, rows = 0; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  games.forEach((ref, gi) => {
    const g = ref.load(), M = all.get(g.map), m = places.get(g.map); if (!M || !m) return; const at = M.games.findIndex(q => q[0] === g.seriesId && q[1] === g.gameNumber); if (at < 0) return; const X: number[] = [], Y: number[] = [];
    for (const { r, A, D } of rounds(g)) {
      const R = M.rounds.find(q => q.g === at && q.n === r.n); if (!R) continue; const slots = [...A, ...D], b = standing(M, g as any, r as any, at, slots); let last = -1e9;
      const times = r.snaps.some(q => (q[0] as number) >= -2000 && (q[0] as number) <= 0) ? [0] : []; for (const q of r.snaps) { const t = q[0] as number; if (t <= 0 || t - last < 1500) continue; last = t; times.push(t + (rnd() < 0.5 ? 0 : rnd() * 2000)); }
      for (const t of times) {
        if (t >= r.len - 1000) break; describe(g as any, r as any, t, m, b, one); for (const v of one) X.push(v);
        for (const s of slots) for (const ahead of [10000, 5000]) { const c = came(M, r, s, t + ahead); if (c) Y.push(m.base + zoneOf(m.zone, c), c[0], c[1]); else Y.push(-1, 0, 0); }
        const over = (R.hit != null && R.hit * 1000 <= t) || (r.plant && r.plant.t <= t); Y.push(over || !R.site ? -1 : 'ABC'.indexOf(R.site), over ? -1 : R.hit != null && R.hit * 1000 - t <= 10000 ? 1 : 0, R.win); index.push(gi, at, r.n, Math.round(t), m.map); rows++;
      }
    }
    writeSync(fx, new Uint8Array(new F16(X).buffer)); writeSync(fy, new Uint8Array(new F16(Y).buffer)); if (gi % 200 === 0) console.log(gi, rows, ((Date.now() - t0) / 1000).toFixed(0) + ' s');
  });
  closeSync(fx); closeSync(fy); writeFileSync(path.join(dir, 'index.bin'), new Uint8Array(Int32Array.from(index).buffer));
  writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ rows, games: games.length, INPUT, PLAYER, EVENT, EVENTS, GLOBAL, LABEL, agents: AGENTS.length, guns: GUNS.length, maps: [...places].map(([name, p]) => { const cs = callouts.get(name)!; return { name, base: p.base, places: cs.map(c => [(c.x - p.min.x) / 100, (c.y - p.min.y) / 100]), sites: p.sites.map(s => 'ABC'.indexOf(s.sup)) }; }) }));
  console.log(`${rows} moments, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
