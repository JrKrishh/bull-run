// How often is "Call the match" right? The latest 30% of the matches, each called from the matches before it and from
// what had been seen by that moment, next to the guesses anybody could make. Writes local-data/ahead.json.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { listGames, type GameRef } from './predict.ts';
import { loadCallouts, rounds, sitesOf, type Callout } from './round.ts';
import { loadMomentFiles } from './train.ts';
import { AHEAD, callTimes, came, ENOUGH, hit, join, joinHit, known, MIX, moves, SURE, zoneOf, type Hit, type Move, type Now } from '../src/ahead.ts';
import { STEP, zones, type Moments } from '../src/moments.ts';
import { ask, placeIn, standing, unpack, unseen, type Block, type Net, type Thought } from '../src/net.ts';
import type { AheadCheck } from '../src/data.ts';

/** The trained models (prep/net.py) in `dir`, by match: the one that has not seen it, or null. */
export function netsIn(dir: string): (map: string, match: number) => Net | null {
  const list = path.join(dir, 'blocks.json'), blocks: Block[] = existsSync(list) ? JSON.parse(readFileSync(list, 'utf8')) : [], open = new Map<string, Net>();
  return (map, match) => { const f = unseen(blocks, map, match)?.file; if (f == null) return null; if (!open.has(f)) { const b = readFileSync(path.join(dir, `${f}.bin`)); open.set(f, unpack(JSON.parse(readFileSync(path.join(dir, `${f}.json`), 'utf8')), b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer)); } return open.get(f)!; };
}
/** want: moments up to the plant to look at, spread over all the later matches. */
export function checkAhead(games: GameRef[], callouts: Map<string, Callout[]>, all: Map<string, Moments>, netOf: ReturnType<typeof netsIn>, want = 3000, [from, to] = [0.7, 1]): AheadCheck | null {
  const dice = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647, rnd = dice(7), rnd2 = dice(9), Z = new Map([...all].filter(([m]) => callouts.get(m)?.length).map(([m, M]) => [m, zones(M, callouts.get(m)!)]));
  const tally = () => ({ n: 0, first: 0, three: 0, near: 0, stay: 0, close: 0, stayClose: 0, said: 0, sure: { n: 0, said: 0, came: 0 } }), move = tally(), after = tally(), bands = [[0, 10], [10, 30], [30, 50], [50, 100]].map(([from, to]) => ({ from, to, n: 0, right: 0, usual: 0, near: 0, said: 0 })), soon = [[0, 0.1], [0.1, 0.5], [0.5, 1.01]].map(([from, to]) => ({ from, to, n: 0, said: 0, came: 0 }));
  const later = games.slice(Math.floor(from * games.length), Math.floor(to * games.length)), rate = want / (later.length * 21 * 5); let looked = 0;
  for (const ref of later) {
    const g = ref.load(), M = all.get(g.map), zone = Z.get(g.map), cs = callouts.get(g.map); if (!M || !zone || !cs) continue; const at = M.games.findIndex(q => q[0] === g.seriesId && q[1] === g.gameNumber), sites = sitesOf(cs); if (at < ENOUGH) continue;
    const net = netOf(g.map, at), place = net && placeIn(net, g.map, { zone, min: M.min, sites }, cs.length);
    for (const { r, A, D } of rounds(g)) {
      const R = M.rounds.find(q => q.g === at && q.n === r.n), slots = [...A, ...D], end = R ? Math.min(R.k * STEP, 95) : 0, b4 = R && standing(M, g as any, r as any, at, slots);
      /** Every player's next ten seconds, held against where they were. */
      const hold = (l: Move[], now: ReturnType<typeof known>, t: number, move: ReturnType<typeof tally>) => {
        for (const m of l) {
          const c = came(M, r, slots[m.slot], (t + AHEAD) * 1000); if (!c) continue;
          const p = now.at[m.slot]!, z = zoneOf(zone, c), by = cs.map((q, i) => ({ i, d: Math.hypot((q.x - M.min.x) / 100 - p[0], (q.y - M.min.y) / 100 - p[1]) })).sort((a, b) => a.d - b.d).slice(0, 3).map(q => q.i), ok = m.to[0].z === z;
          move.n++; move.first += +ok; move.said += m.to[0].p; move.three += +m.to.slice(0, 3).some(q => q.z === z); move.near += +by.includes(z); move.stay += +(m.from === z); move.close += +(Math.hypot(m.x - c[0], m.y - c[1]) <= 10); move.stayClose += +(Math.hypot(p[0] - c[0], p[1] - c[1]) <= 10);
          if (m.to[0].p >= SURE) { move.sure.n++; move.sure.said += m.to[0].p; move.sure.came += +ok; }
        }
      };
      if (net && place && b4 && r.plant) for (const ms of callTimes(r, r.len - 1000)) if (ms >= r.plant.t && rnd2() <= rate) { const now = known(M, r, slots, ms), T = ask(net, place, g as any, r as any, ms, b4); for (const side of ['atk', 'def'] as const) hold(join([], T, now, side, zone), now, ms / 1000, after); }
      for (const ms of callTimes(r, end * 1000)) {
        if (rnd() > rate) continue; const t = ms / 1000, now = known(M, r, slots, ms), T = net && place && b4 ? ask(net, place, g as any, r as any, ms, b4) : null; looked++;
        for (const side of ['atk', 'def'] as const) hold(join(moves(M, now, side, at, zone), T, now, side, zone), now, t, move);
        if (!R || (R.hit != null && R.hit <= t)) continue; const h = joinHit(hit(M, now, sites, r.atk, at, zone), T); if (!h) continue;
        const k = soon.find(q => h.soon >= q.from && h.soon < q.to)!; k.n++; k.said += h.soon; k.came += +(R.hit != null && R.hit - t <= AHEAD);
        if (!R.site) continue; const b = bands.find(q => t >= q.from && t < q.to)!, usual = Object.entries(h.found.sites).filter(q => q[0] !== '-').sort((a, q) => q[1] - a[1])[0]?.[0], votes = now.at.slice(0, 5).flatMap(c => (c ? [sites.map(s => ({ s: s.sup, d: Math.hypot((s.x - M.min.x) / 100 - c[0], (s.y - M.min.y) / 100 - c[1]) })).sort((x, y) => x.d - y.d)[0].s] : [])), most = [...new Set(votes)].sort((x, y) => votes.filter(v => v === y).length - votes.filter(v => v === x).length)[0];
        b.n++; b.right += +(h.sites[0].site === R.site); b.said += h.sites[0].p; b.usual += +(usual === R.site); b.near += +(most === R.site);
      }
    }
  }
  if (move.n < 1000) return null;
  const r3 = (v: number, n: number) => +(v / Math.max(1, n)).toFixed(4), shares = ({ n, sure, ...m }: typeof move) => ({ n, ...(Object.fromEntries(Object.entries(m).map(([k, v]) => [k, r3(v as number, n)])) as Omit<AheadCheck['move'], 'n' | 'sure'>), sure: { n: sure.n, said: r3(sure.said, sure.n), came: r3(sure.came, sure.n) } });
  return {
    moments: looked, move: shares(move), after: after.n < 1000 ? null : shares(after),
    site: bands.map(b => ({ from: b.from, to: b.to, n: b.n, right: r3(b.right, b.n), said: r3(b.said, b.n), usual: r3(b.usual, b.n), near: r3(b.near, b.n) })), soon: soon.map(b => ({ from: b.from, to: Math.min(1, b.to), n: b.n, said: r3(b.said, b.n), came: r3(b.came, b.n) })),
  };
}
export function writeAhead(out: string, games: GameRef[], callouts: Map<string, Callout[]>, all: Map<string, Moments>) { writeFileSync(path.join(out, 'ahead.json'), JSON.stringify(checkAhead(games, callouts, all, netsIn(path.join(out, 'net'))))); }

/** How much of each: looks at the 40-70% stretch with every value of MIX and prints the best, one by one. Copy them into src/ahead.ts. */
function mix(games: GameRef[], callouts: Map<string, Callout[]>, all: Map<string, Moments>, netOf: ReturnType<typeof netsIn>, want = 3000) {
  let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, part = games.slice(Math.floor(0.4 * games.length), Math.floor(0.7 * games.length)), rate = want / (part.length * 21 * 5);
  type One = { now: Now; T: Thought; zone: Uint8Array; l: Record<'atk' | 'def', Move[]>; was: ([number, number] | null)[]; h: Hit | null; site: string | null; soon: number }; const L: One[] = [];
  for (const ref of part) {
    const g = ref.load(), M = all.get(g.map), cs = callouts.get(g.map); if (!M || !cs) continue; const zone = zones(M, cs), sites = sitesOf(cs), at = M.games.findIndex(q => q[0] === g.seriesId && q[1] === g.gameNumber), net = netOf(g.map, at), place = net && placeIn(net, g.map, { zone, min: M.min, sites }, cs.length); if (at < ENOUGH || !net || !place) continue;
    for (const { r, A, D } of rounds(g)) {
      const R = M.rounds.find(q => q.g === at && q.n === r.n), slots = [...A, ...D]; if (!R) continue; const b4 = standing(M, g as any, r as any, at, slots);
      for (const t of callTimes(r, Math.min(R.k * STEP, 95) * 1000)) {
        if (rnd() > rate) continue; const now = known(M, r, slots, t), open = R.hit == null || R.hit * 1000 > t;
        L.push({ now, zone, T: ask(net, place, g as any, r as any, t, b4), l: { atk: moves(M, now, 'atk', at, zone), def: moves(M, now, 'def', at, zone) }, was: slots.map(s => came(M, r, s, t + AHEAD * 1000)), h: open ? hit(M, now, sites, r.atk, at, zone) : null, site: R.site, soon: +(R.hit != null && R.hit * 1000 - t <= AHEAD * 1000) });
      }
    }
  }
  const calls = () => { let n = 0, first = 0, three = 0, said = 0, loss = 0, close = 0; for (const q of L) for (const side of ['atk', 'def'] as const) for (const m of join(q.l[side], q.T, q.now, side, q.zone)) { const c = q.was[m.slot]; if (!c) continue; const z = zoneOf(q.zone, c); n++; first += +(m.to[0].z === z); three += +m.to.slice(0, 3).some(x => x.z === z); said += m.to[0].p; loss -= Math.log(Math.max(0.005, m.to.find(x => x.z === z)?.p ?? 0)); close += +(Math.hypot(m.x - c[0], m.y - c[1]) <= 10); } return { n, first: first / n, three: three / n, said: said / n, off: Math.abs(said - first) / n, loss: loss / n, close: close / n }; };
  const site = () => { let n = 0, right = 0, said = 0, loss = 0, k = 0, brier = 0; for (const q of L) { const h = joinHit(q.h, q.T); if (!h) continue; k++; brier += (h.soon - q.soon) ** 2; if (!q.site) continue; n++; right += +(h.sites[0].site === q.site); said += h.sites[0].p; loss -= Math.log(Math.max(0.005, h.sites.find(s => s.site === q.site)?.p ?? 0)); } return { n, right: right / n, said: said / n, loss: loss / n, brier: brier / k }; };
  const show = (o: object) => Object.entries(o).map(([k, v]) => `${k} ${(v as number).toFixed(k === 'n' ? 0 : 4)}`).join('  ');
  const tryAll = (key: keyof typeof MIX, l: number[], run: () => Record<string, number>, by: string, up = false) => { const got = l.map(v => { MIX[key] = v; const r = run(); console.log(`${key} ${v}:  ${show(r)}`); return { v, s: up ? -r[by] : r[by] }; }); MIX[key] = got.reduce((a, b) => (b.s < a.s ? b : a)).v; };
  console.log(L.length, 'moments'); for (let k = 0; k < 2; k++) { tryAll('place', [0, 0.2, 0.3, 0.4, 0.5, 0.6, 1], calls, 'loss'); tryAll('sharp', [0.9, 1, 1.1, 1.2], calls, 'off'); }   // the chance shown has to be the chance it comes true
  tryAll('reach', [4, 6, 8, 10, 13], calls, 'close', true); tryAll('site', [0, 0.25, 0.4, 0.5, 0.6, 0.75, 1], site, 'loss'); tryAll('soon', [0, 0.1, 0.2, 0.3, 0.5, 1], site, 'brier'); console.log(MIX);
}

/** On its own, from the position files already built: node prep/ahead.ts. --search: the search without the model, only printed; --mix: fit MIX; net=<folder>: other models than the app's, only printed. */
if (import.meta.main) {
  const out = path.resolve('local-data'), t0 = Date.now(), all = loadMomentFiles(out), games = listGames(out), callouts = loadCallouts(out), other = process.argv.find(a => a.startsWith('net='))?.slice(4), nets = netsIn(other ?? path.join(out, 'net'));
  if (process.argv.includes('--mix')) mix(games, callouts, all, nets);
  else if (process.argv.includes('--search')) console.log(JSON.stringify(checkAhead(games, callouts, all, () => null), null, 1));
  else if (other) console.log(JSON.stringify(checkAhead(games, callouts, all, nets), null, 1));
  else { writeAhead(out, games, callouts, all); console.log(readFileSync(path.join(out, 'ahead.json'), 'utf8')); } console.log(((Date.now() - t0) / 1000).toFixed(0) + ' s');
}
