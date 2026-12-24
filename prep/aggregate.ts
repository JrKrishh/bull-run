// Build what the app reads, from the per-game files made by extract.ts:
//   local-data/maps/<map>.json          walkable raster drawn from where pros stood + callout names
//   local-data/decks/<team>__<map>.json drills (real rounds, trimmed) + habit counts for one team on one map
//   local-data/index.json               teams, maps, counts
// All of it is derived from licensed GRID data: never commit local-data/.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Game, Round } from './extract.ts';

export const CELL = 50; // cm per raster cell
const MAX_GAMES_PER_DECK = 16;
export const PLACEABLE = new Set(['trapwire', 'spycam', 'alarmbot', 'turret', 'trademark', 'sonic-sensor', 'shear', 'razorvine', 'barrier-mesh']);

export interface Callout { name: string; sup: string; x: number; y: number }

// Minimap orientation per map: u = y * xMul + xAdd, v = x * yMul + yAdd (u, v in 0..1, as players see the map).
export const transforms = new Map<string, { xMul: number; yMul: number; xAdd: number; yAdd: number }>();

export function loadCallouts(out: string): Map<string, Callout[]> {
  const f = path.join(out, 'ref', 'valorant-api-maps.json');
  const res = new Map<string, Callout[]>();
  if (!existsSync(f)) { console.warn('no callout table (local-data/ref/valorant-api-maps.json): sites will be unnamed'); return res; }
  for (const m of JSON.parse(readFileSync(f, 'utf8')).data) {
    if (!m.callouts?.length) continue;
    transforms.set(String(m.displayName).toLowerCase(), { xMul: m.xMultiplier, yMul: m.yMultiplier, xAdd: m.xScalarToAdd, yAdd: m.yScalarToAdd });
    res.set(String(m.displayName).toLowerCase(), m.callouts.map((c: any) => ({
      name: `${c.superRegionName} ${c.regionName}`.replace(/^Mid Mid/, 'Mid').trim(), sup: c.superRegionName, x: c.location.x, y: c.location.y,
    })));
  }
  return res;
}

export const nearest = (cs: Callout[], x: number, y: number) => {
  let best = cs[0], bd = Infinity;
  for (const c of cs) { const d = (c.x - x) ** 2 + (c.y - y) ** 2; if (d < bd) { bd = d; best = c; } }
  return best;
};
const sitesOf = (cs: Callout[]) => cs.filter(c => / Site$/.test(c.name));

export function econ(r: Round, slots: number[]): 'pistol' | 'eco' | 'force' | 'full' {
  if (r.n === 1 || r.n === 13) return 'pistol';
  const avg = slots.reduce((a, s) => a + (r.load[s] ?? 0), 0) / slots.length;
  return avg < 1000 ? 'eco' : avg < 3000 ? 'force' : 'full';
}

// Seconds of a snapshot list a player is seen at, with death times applied.
// before = only snapshots at or before t (what a viewer frozen at t has seen).
export function posAt(r: Round, s: number, t: number, before = false): [number, number] | null {
  let best: [number, number] | null = null, bt = Infinity;
  for (const sn of r.snaps) {
    const x = sn[1 + s * 2], y = sn[2 + s * 2];
    if (x == null || y == null) continue;
    if (before && (sn[0] as number) > t) continue;
    const d = Math.abs((sn[0] as number) - t);
    if (d < bt) { bt = d; best = [x, y]; }
  }
  return best;
}
const deathTime = (r: Round, s: number) => r.kills.find(k => k.v === s)?.t ?? Infinity;

// When are the attackers on the site they later planted? First snapshot with 3+ living attackers within 18 m of it.
export function commitTime(r: Round, atk: number[], site: { x: number; y: number }, radius = 1800): number | null {
  for (const sn of r.snaps) {
    const t = sn[0] as number;
    if (t < 3000) continue;
    let n = 0;
    for (const s of atk) {
      if (deathTime(r, s) <= t) continue;
      const x = sn[1 + s * 2], y = sn[2 + s * 2];
      if (x != null && y != null && Math.hypot(x - site.x, y - site.y) < radius) n++;
    }
    if (n >= 3) return t;
  }
  return null;
}

function trim(r: Round, from: number, to: number) {
  return {
    snaps: r.snaps.filter(s => (s[0] as number) >= from && (s[0] as number) <= to),
    casts: r.casts.filter(c => c.t >= from && c.t <= to && c.sl !== 'PASSIVE'),
    kills: r.kills.filter(k => k.t <= to),
  };
}

// Where placed utility ends up. GRID gives where the caster stood and aimed, not where it landed, so follow the
// aim: stop at the first wall (edge of where anyone has stood), where an aim pointing down meets the floor
// from eye height, or at the ability's reach, whichever is nearest.
const REACH: Record<string, number> = { trapwire: 1000, spycam: 1500, shear: 1000, 'barrier-mesh': 400, 'sonic-sensor': 1000, alarmbot: 800, turret: 800, trademark: 800, razorvine: 1500 };
type Raster = { b: any; w: number; h: number; c: Uint32Array };
export function landing(R: Raster | undefined, c: { x: number; y: number; dx: number; dy: number; dz: number; ab: string }): [number, number] {
  const hl = Math.hypot(c.dx, c.dy);
  if (!R || hl < 0.05) return [c.x, c.y];
  const ux = c.dx / hl, uy = c.dy / hl;
  let reach = REACH[c.ab] ?? 800;
  if (c.dz < -0.05) reach = Math.min(reach, (160 * hl) / -c.dz);
  const walk = (x: number, y: number) => {
    const i = Math.floor((x - R.b.min.x) / CELL), j = Math.floor((y - R.b.min.y) / CELL);
    return i >= 0 && j >= 0 && i < R.w && j < R.h && R.c[j * R.w + i] >= 2;
  };
  let d = 0;
  for (let step = 25; d + step <= reach; d += step) if (!walk(c.x + ux * (d + step), c.y + uy * (d + step))) break;
  return [Math.round(c.x + ux * d), Math.round(c.y + uy * d)];
}

export async function aggregate(out: string) {
  const t0 = Date.now();
  const gamesDir = path.join(out, 'games');
  const files = readdirSync(gamesDir).filter(f => f.endsWith('.json'));
  const callouts = loadCallouts(out);
  const rasters = new Map<string, { b: any; w: number; h: number; c: Uint32Array }>();
  const byTeamMap = new Map<string, { file: string; date: string }[]>();
  const teamNames = new Map<string, { name: string; date: string; events: Set<string> }>();

  // Pass 1: rasters and the list of games per team per map.
  for (const f of files) {
    let g: Game;
    try { g = JSON.parse(readFileSync(path.join(gamesDir, f), 'utf8')); } catch { console.warn(`skip unreadable ${f}`); continue; }
    if (!g.bounds?.min) continue;
    let R = rasters.get(g.map);
    if (!R) {
      const b = g.bounds, w = Math.ceil((b.max.x - b.min.x) / CELL), h = Math.ceil((b.max.y - b.min.y) / CELL);
      R = { b, w, h, c: new Uint32Array(w * h) }; rasters.set(g.map, R);
    }
    const add = (x: number | null, y: number | null) => {
      if (x == null || y == null || !R) return;
      const i = Math.floor((x - R.b.min.x) / CELL), j = Math.floor((y - R.b.min.y) / CELL);
      if (i >= 0 && j >= 0 && i < R.w && j < R.h) R.c[j * R.w + i]++;
    };
    for (const r of g.rounds) {
      for (const sn of r.snaps) for (let s = 0; s < 10; s++) add(sn[1 + s * 2], sn[2 + s * 2]);
      for (const c of r.casts) add(c.x, c.y);
      for (const k of r.kills) { add(k.kx, k.ky); add(k.vx, k.vy); }
    }
    for (const t of g.teams) {
      const k = `${t.id}__${g.map}`;
      if (!byTeamMap.has(k)) byTeamMap.set(k, []);
      byTeamMap.get(k)!.push({ file: f, date: g.startedAt });
      const tn = teamNames.get(t.id);
      if (!tn || g.startedAt > tn.date) teamNames.set(t.id, { name: t.name, date: g.startedAt, events: tn?.events ?? new Set() });
      teamNames.get(t.id)!.events.add(g.event);
    }
  }

  const mapsDir = path.join(out, 'maps'); mkdirSync(mapsDir, { recursive: true });
  for (const [map, R] of rasters) {
    // Walkable = seen at least twice; written as one byte per cell (0..255, log-scaled density).
    // Stray samples outside the playable area (spectator cams, out-of-bounds frames) form tiny islands: drop them.
    const keep = new Uint8Array(R.w * R.h), seen = new Uint8Array(R.w * R.h);
    for (let start = 0; start < R.c.length; start++) {
      if (seen[start] || R.c[start] < 2) continue;
      const comp: number[] = [start]; seen[start] = 1;
      for (let k = 0; k < comp.length; k++) {
        const i = comp[k] % R.w, j = Math.floor(comp[k] / R.w);
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ii = i + di, jj = j + dj, n = jj * R.w + ii;
          if (ii >= 0 && jj >= 0 && ii < R.w && jj < R.h && !seen[n] && R.c[n] >= 2) { seen[n] = 1; comp.push(n); }
        }
      }
      if (comp.length >= 60) for (const n of comp) keep[n] = 1;
    }
    let max = 1; for (let i = 0; i < R.c.length; i++) if (keep[i] && R.c[i] > max) max = R.c[i];
    const bytes = Buffer.alloc(R.w * R.h);
    for (let i = 0; i < R.c.length; i++) bytes[i] = !keep[i] ? 0 : Math.max(1, Math.round(255 * Math.log(1 + R.c[i]) / Math.log(1 + max)));
    writeFileSync(path.join(mapsDir, `${map}.json`), JSON.stringify({
      map, cell: CELL, bounds: R.b, w: R.w, h: R.h, density: bytes.toString('base64'), callouts: callouts.get(map) ?? [], view: transforms.get(map) ?? null,
    }));
  }

  // Pass 2: decks.
  const decksDir = path.join(out, 'decks'); mkdirSync(decksDir, { recursive: true });
  const index: any = { built: new Date().toISOString(), maps: [...rasters.keys()].sort(), teams: [] as any[] };
  const teamMaps = new Map<string, any>();
  const cache = new Map<string, Game>();
  const load = (f: string) => { let g = cache.get(f); if (!g) { g = JSON.parse(readFileSync(path.join(gamesDir, f), 'utf8')) as Game; cache.set(f, g); if (cache.size > 64) cache.delete(cache.keys().next().value!); } return g; };

  for (const [key, list] of byTeamMap) {
    const [teamId, map] = key.split('__');
    const cs = callouts.get(map) ?? [];
    const sites = sitesOf(cs);
    list.sort((a, b) => b.date.localeCompare(a.date));
    const use = list.slice(0, MAX_GAMES_PER_DECK);
    const deck: any = { team: { id: teamId, name: teamNames.get(teamId)?.name }, map, games: [], drills: [], rounds: { atk: 0, def: 0 } };
    for (const { file } of use) {
      const g = load(file);
      const gi = deck.games.length;
      const opp = g.teams.find(t => t.id !== teamId)!;
      deck.games.push({ seriesId: g.seriesId, gameNumber: g.gameNumber, date: g.startedAt, event: g.event, opp: opp.name, patch: g.patch });
      const mine = g.players.map((p, i) => (p.team === teamId ? i : -1)).filter(i => i >= 0);
      const theirs = g.players.map((p, i) => (p.team !== teamId ? i : -1)).filter(i => i >= 0);
      const players = g.players.map(p => ({ name: p.name, agent: p.agent, us: p.team === teamId }));
      for (const r of g.rounds) {
        const attacking = r.atk === teamId;
        attacking ? deck.rounds.atk++ : deck.rounds.def++;
        const base = { game: gi, n: r.n, side: attacking ? 'atk' : 'def', econ: econ(r, mine), oppEcon: econ(r, theirs), win: r.win === teamId, players };

        if (attacking && r.plant && sites.length) {
          const site = nearest(sites, r.plant.x, r.plant.y);
          // Pause about 12 s before the plant, and always before three of them reach the site;
          // never earlier than 0:05 into the round.
          const ct = commitTime(r, mine, site);
          let freeze = Math.min(r.plant.t - 12000, ct != null ? ct - 1000 : Infinity);
          freeze = Math.max(5000, Math.min(freeze, r.plant.t - 5000));
          if (freeze < r.plant.t) {
            // What a defender could have seen by the pause: where the attackers' utility went (positions stay hidden).
            // Direction only: 15 m along the aim from the caster, which sky smokes and recon both roughly follow.
            const regions = new Map<string, number>();
            let used = 0;
            for (const c of r.casts) {
              if (!mine.includes(c.s) || c.t < 0 || c.t > freeze || c.sl === 'PASSIVE') continue;
              const hl = Math.hypot(c.dx, c.dy) || 1;
              const sup = nearest(cs, c.x + (c.dx / hl) * 1500, c.y + (c.dy / hl) * 1500).sup;
              used++;
              if (sup !== 'Attacker Side') regions.set(sup, (regions.get(sup) ?? 0) + 1);
            }
            const top = [...regions].sort((a, b) => b[1] - a[1])[0];
            const look = !used ? 'no utility yet' : top && top[1] >= 2 && top[1] / used >= 0.6 ? `utility toward ${top[0]}` : 'utility split';
            deck.drills.push({ ...base, type: 'site', freeze, look, answer: { site: site.sup, t: r.plant.t, x: r.plant.x, y: r.plant.y, region: site.name }, ...trim(r, -30000, r.plant.t + 4000) });
          }
        }

        if (!attacking) {
          // Operator: the holder at freeze end (or picked up in the first 10 s).
          let holder = mine.find(s => r.gun[s] === 'operator');
          if (holder === undefined) holder = r.op.find(o => o.on && o.t < 10000 && mine.includes(o.s))?.s;
          if (holder !== undefined) {
            const duel = r.kills.find(k => (k.k === holder || k.v === holder) && k.t <= 45000);
            const held = duel ? null : posAt(r, holder, 20000);
            if (duel || held) {
              const how = duel ? (duel.k === holder ? 'kill' : 'death') : 'held', at = duel ? duel.t : 20000;
              const [ax, ay] = duel ? (duel.k === holder ? [duel.kx, duel.ky] : [duel.vx, duel.vy]) : held!;
              deck.drills.push({ ...base, type: 'op', freeze: 1500, holder, answer: { x: ax, y: ay, t: at, how, region: cs.length ? nearest(cs, ax, ay).name : '' }, ...trim(r, -30000, at + 3000) });
            }
          }
          // Placeable sentinel utility set before or just after the barriers drop.
          const seen = new Set<string>();
          for (const c of r.casts) {
            if (!mine.includes(c.s) || !PLACEABLE.has(c.ab) || c.t > 15000 || c.q === 'missing_both' || c.q === 'grid-only') continue;
            const k = `${c.s}:${c.ab}`; if (seen.has(k)) continue; seen.add(k);
            const [lx, ly] = landing(rasters.get(map), c);
            deck.drills.push({ ...base, type: 'trap', freeze: -28000, holder: c.s, ability: c.ab, answer: { x: Math.round(lx), y: Math.round(ly), t: c.t, region: cs.length ? nearest(cs, lx, ly).name : '' }, ...trim(r, -30000, Math.max(c.t + 3000, 6000)) });
          }
        }
      }
    }
    writeFileSync(path.join(decksDir, `${teamId}__${map}.json`), JSON.stringify(deck));
    const count = (t: string) => deck.drills.filter((d: any) => d.type === t).length;
    if (!teamMaps.has(teamId)) teamMaps.set(teamId, {});
    teamMaps.get(teamId)[map] = { games: list.length, used: use.length, site: count('site'), op: count('op'), trap: count('trap'), last: list[0].date };
  }

  for (const [id, maps] of teamMaps) {
    const t = teamNames.get(id)!;
    index.teams.push({ id, name: t.name, events: [...t.events].sort(), maps, games: Object.values(maps).reduce((a: number, m: any) => a + m.games, 0) });
  }
  index.teams.sort((a: any, b: any) => b.games - a.games);
  writeFileSync(path.join(out, 'index.json'), JSON.stringify(index));
  console.log(`aggregate: ${files.length} games, ${rasters.size} maps, ${index.teams.length} teams, ${byTeamMap.size} decks, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

if (import.meta.main) await aggregate(path.resolve('local-data'));
