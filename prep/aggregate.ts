// Build what the app reads, from the per-game files made by extract.ts:
//   local-data/maps/<map>.json          walkable raster drawn from where pros stood + callout names
//   local-data/decks/<team>__<map>.json drills (real rounds, trimmed) + habit counts for one team on one map
//   local-data/moments/<map>.json, .bin where everybody stood each 2 s of every round, for "Where are they?"
//   local-data/spots/<team>__<map>.json where each player holds, aims, peeks, smokes, enters and stands after a plant
//   local-data/utility/<map>.json, .bin every ability and every Operator round of every team, for "Playbook"
//   local-data/index.json               teams, maps, counts
// All of it is derived from licensed GRID data: never commit local-data/.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Game } from './extract.ts';
import { writeAhead } from './ahead.ts';
import { forecast, heldGames, TEAMWIDE, type Habit } from './forecast.ts';
import { checkFinder, moments, writeMoments } from './moments.ts';
import { floors, hasHeight, pack } from './heights.ts';
import { judge, measure, review, rules } from './plays.ts';
import { positions, writeSpots, type PlayerSpots } from './positions.ts';
import { listGames, predict } from './predict.ts';
import { CELL, econ, landing, loadCallouts, lookOf, nearest, opFight, sitePause, sitesOf, transforms, traps, trim, utilityToward } from './round.ts';
import { attackPlan } from './strategy.ts';
import { roles } from './roles.ts';
import { styles } from './style.ts';
import { today } from './today.ts';
import { places } from './spots.ts';
import { writePlaybookCheck } from './playbook.ts';
import { utility, writeUtility, writeUtilityCheck } from './utility.ts';

const MAX_GAMES_PER_DECK = 16, MAX_MOMENTS = 60; // per deck, for each of the movement and aim drills

export async function aggregate(out: string) {
  const t0 = Date.now();
  const gamesDir = path.join(out, 'games');
  const files = readdirSync(gamesDir).filter(f => f.endsWith('.json'));
  const callouts = loadCallouts(out);
  const rasters = new Map<string, { b: any; w: number; h: number; c: Uint32Array; z: number[] }>();
  const byTeamMap = new Map<string, { file: string; date: string }[]>();
  const teamNames = new Map<string, { name: string; date: string; events: Set<string>; players: Map<string, string> }>();

  // Pass 1: rasters and the list of games per team per map.
  for (const f of files) {
    let g: Game;
    try { g = JSON.parse(readFileSync(path.join(gamesDir, f), 'utf8')); } catch { console.warn(`skip unreadable ${f}`); continue; }
    if (!g.bounds?.min) continue;
    let R = rasters.get(g.map);
    if (!R) {
      const b = g.bounds, w = Math.ceil((b.max.x - b.min.x) / CELL), h = Math.ceil((b.max.y - b.min.y) / CELL);
      R = { b, w, h, c: new Uint32Array(w * h), z: [] }; rasters.set(g.map, R);
    }
    const add = (x: number | null, y: number | null) => {
      if (x == null || y == null || !R) return;
      const i = Math.floor((x - R.b.min.x) / CELL), j = Math.floor((y - R.b.min.y) / CELL);
      if (i >= 0 && j >= 0 && i < R.w && j < R.h) R.c[j * R.w + i]++;
    };
    for (const r of g.rounds) {
      for (const sn of r.snaps) for (let s = 0; s < 10; s++) add(sn[1 + s * 2], sn[2 + s * 2]);
      for (const c of r.casts) { add(c.x, c.y); const i = Math.floor((c.x - R.b.min.x) / CELL), j = Math.floor((c.y - R.b.min.y) / CELL); if (hasHeight(c) && i >= 0 && j >= 0 && i < R.w && j < R.h) R.z.push(j * R.w + i, c.z); }
      for (const k of r.kills) { add(k.kx, k.ky); add(k.vx, k.vy); }
    }
    for (const t of g.teams) {
      const k = `${t.id}__${g.map}`;
      if (!byTeamMap.has(k)) byTeamMap.set(k, []);
      byTeamMap.get(k)!.push({ file: f, date: g.startedAt });
      const tn = teamNames.get(t.id);
      if (!tn || g.startedAt > tn.date) teamNames.set(t.id, { name: t.name, date: g.startedAt, events: tn?.events ?? new Set(), players: new Map(g.players.filter(p => p.team === t.id).map(p => [p.id, p.name])) });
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
      map, cell: CELL, bounds: R.b, w: R.w, h: R.h, density: bytes.toString('base64'), height: pack(floors(R.w, R.h, i => bytes[i] > 0, R.z)), callouts: callouts.get(map) ?? [], view: transforms.get(map) ?? null,
    }));
  }

  // Predictions made from earlier matches only (also writes profiles/ and model.json).
  const pred = await predict(out);
  // What each habit is worth next match, how each team plays, and which advice works. All checked on later matches.
  const games = listGames(out), spots = moments(games, callouts, m => rasters.get(m)?.b); writeMoments(out, spots); writeAhead(out, games, callouts, spots);
  const casts = utility(games, m => rasters.get(m), callouts); writeUtility(out, casts); writeUtilityCheck(out, casts, callouts); writePlaybookCheck(out, casts);
  const next = forecast(games, callouts, rasters), rows = measure(games, callouts), style = styles(games, callouts, rows), who = roles(games, callouts), record = review(rows), advice = judge(rows), live = today(games, callouts), own = places(games, callouts), stand = positions(games, callouts), at = new Map(games.map((g, i) => [g.id!, i]));
  writeFileSync(path.join(out, 'forecast.json'), JSON.stringify({ habits: next.metrics, style: style.held, roles: who.held, routes: next.routes, advice, rules: advice ? rules(rows) : [], today: { ...live.file, spots: own.file }, finder: checkFinder(spots, callouts), ways: stand.held, lines: stand.lines, linesCheck: stand.check }));
  /** Only today's roster: a habit of a player who left says nothing about the next match. */
  const named = (teamId: string, h: Habit) => {
    const { id, ...rest } = h; if (TEAMWIDE.has(h.kind)) return [{ ...rest, what: id }];
    const [pid, what] = id.split('|'), who = teamNames.get(teamId)?.players.get(pid); return who ? [{ ...rest, who, what }] : [];
  };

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
    const deck: any = { team: { id: teamId, name: teamNames.get(teamId)?.name }, map, games: [], drills: [], rounds: { atk: 0, def: 0 },
      style: style.of(teamId, map), hits: [], roster: [], held: heldGames(use.length), habits: (next.habits.get(key) ?? []).flatMap(h => named(teamId, h)) };
    const back = new Map<number, number>(), ids = new Map<string, string>();   // match in date order -> place in this deck; player name -> id
    const moments = pred.moments.get(key) ?? [], pick = new Set<object>();
    for (const type of ['next', 'aim']) moments.filter(m => m.type === type && m.model).reverse().filter((_, i, a) => i % Math.max(1, Math.floor(a.length / MAX_MOMENTS)) === 0).slice(0, MAX_MOMENTS).forEach(m => pick.add(m));
    for (const { file } of use) {
      const g = load(file);
      const gi = deck.games.length;
      const opp = g.teams.find(t => t.id !== teamId)!; back.set(at.get(`${g.seriesId}-${g.gameNumber}`)!, gi);
      deck.games.push({ seriesId: g.seriesId, gameNumber: g.gameNumber, date: g.startedAt, event: g.event, opp: opp.name, patch: g.patch });
      const mine = g.players.map((p, i) => (p.team === teamId ? i : -1)).filter(i => i >= 0);
      const theirs = g.players.map((p, i) => (p.team !== teamId ? i : -1)).filter(i => i >= 0);
      const players = g.players.map(p => ({ name: p.name, agent: p.agent, us: p.team === teamId }));
      // Today's roster with the agent each last played here.
      for (const p of g.players) if (p.team === teamId && teamNames.get(teamId)?.players.has(p.id) && !deck.roster.some((q: any) => q.name === p.name)) { deck.roster.push({ name: p.name, agent: p.agent }); ids.set(p.name, p.id); }
      for (const r of g.rounds) {
        const attacking = r.atk === teamId;
        attacking ? deck.rounds.atk++ : deck.rounds.def++;
        const base: any = { game: gi, n: r.n, side: attacking ? 'atk' : 'def', econ: econ(r, mine), oppEcon: econ(r, theirs), win: r.win === teamId, players };
        for (const m of moments) if (m.n === r.n && m.file === `${g.seriesId}-${g.gameNumber}` && pick.has(m)) { const { file: _f, ...d } = m; deck.drills.push({ ...base, ...d }); }

        if (attacking && sites.length) { const hit = attackPlan(r, mine, cs, sites); if (hit.t != null && hit.t >= 8000) deck.hits.push([gi, r.n, Math.round(hit.t / 100) / 10, hit.site, base.econ]); }
        if (attacking && r.plant && sites.length) {
          const site = nearest(sites, r.plant.x, r.plant.y);
          const freeze = sitePause(r, mine, site);
          if (freeze < r.plant.t) {
            // What a defender could have seen by the pause: where the attackers' utility went (positions stay hidden).
            const look = lookOf(utilityToward(r, mine, cs, freeze));
            const id = `${g.seriesId}-${g.gameNumber}:${r.n}`;
            deck.drills.push({ ...base, type: 'site', freeze, look, model: pred.site.get(id) ?? null, plan: pred.plan.get(id), answer: { site: site.sup, t: r.plant.t, x: r.plant.x, y: r.plant.y, region: site.name }, ...trim(r, -30000, r.plant.t + 4000) });
          }
        }

        if (!attacking) {
          // Operator: whoever bought it (GRID logs no gun pickups; about 7% of Operator kills come from picked-up ones).
          const holder = mine.find(s => r.gun[s] === 'operator');
          if (holder !== undefined) {
            const f = opFight(r, holder);
            if (f) deck.drills.push({ ...base, type: 'op', freeze: 1500, holder, answer: { x: f.x, y: f.y, t: f.t, how: f.how, region: cs.length ? nearest(cs, f.x, f.y).name : '' }, ...trim(r, -30000, f.t + 3000) });
          }
          // Placeable sentinel utility set before or just after the barriers drop.
          for (const c of traps(r, mine)) {
            const [lx, ly] = landing(rasters.get(map), c);
            deck.drills.push({ ...base, type: 'trap', freeze: Math.min(-28000, c.t - 3000), holder: c.s, ability: c.ab, answer: { x: Math.round(lx), y: Math.round(ly), t: c.t, region: cs.length ? nearest(cs, lx, ly).name : '' }, ...trim(r, Math.min(-30000, c.t - 5000), Math.max(c.t + 3000, 6000)) });
          }
        }
      }
    }
    deck.roles = deck.roster.flatMap((p: any) => who.of(ids.get(p.name)!, p.name, p.agent, map, back)); deck.review = record(teamId, map, back);
    const played = deck.games.map((q: any) => `${q.seriesId}-${q.gameNumber}`), theirs = own.of(teamId, map, deck.roster.map((p: any) => ({ id: ids.get(p.name)!, ...p })), played); deck.today = live.of(teamId, map, played);
    deck.today.spots = theirs.spots; deck.today.games.forEach((q: any, i: number) => { q.spots = theirs.games[i].spots; q.tape = q.tape.map(([n, side, keys]: [number, string, string[]]) => [n, side, [...keys, ...(theirs.games[i].saw.get(n) ?? [])]]); });
    const each: PlayerSpots[] = deck.roster.map((p: any) => stand.of(ids.get(p.name)!, p.name, p.agent, key, back)); writeSpots(out, key, each);
    deck.ways = each.flatMap(p => p.ways.filter(w => w.stands).map(w => ({ who: p.name, ...w })));
    writeFileSync(path.join(decksDir, `${teamId}__${map}.json`), JSON.stringify(deck));
    const count = (t: string) => deck.drills.filter((d: any) => d.type === t && d.game >= deck.held).length;   // for practice
    if (!teamMaps.has(teamId)) teamMaps.set(teamId, {});
    teamMaps.get(teamId)[map] = { games: list.length, used: use.length, held: deck.held, site: count('site'), op: count('op'), trap: count('trap'), next: count('next'), aim: count('aim'), last: list[0].date };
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
