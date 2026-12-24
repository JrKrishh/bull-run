// Turn one VALORANT series feed (+ its ability supplement) into compact per-map round files.
// Usage: node prep/extract.ts <seriesId> [outDir]
// Output (local-data/games/<seriesId>-<gameNumber>.json) is derived GRID data: never commit it.
import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createZstdDecompress } from 'node:zlib';
import path from 'node:path';
import { DATA_DIR } from './grid.ts';

async function* lines(file: string): AsyncGenerator<string> {
  const s = createReadStream(file, { highWaterMark: 1 << 20 }).pipe(createZstdDecompress({ chunkSize: 1 << 20 }));
  let rest = '';
  for await (const chunk of s) {
    const parts = (rest + chunk.toString('utf8')).split('\n');
    rest = parts.pop()!;
    for (const p of parts) if (p) yield p;
  }
  if (rest) yield rest;
}

export interface Cast { t: number; s: number; ab: string; sl: string; x: number; y: number; z: number; dx: number; dy: number; dz: number; q: string }
export interface Kill { t: number; k: number; v: number; w: string; kx: number; ky: number; vx: number; vy: number }
export interface Round {
  n: number;
  fe: number;                       // freeze end, epoch ms; every t below is ms after it
  len: number;                      // round length after freeze end, ms
  atk: string;                      // attacking team id
  win: string | null; winType: string | null;
  snaps: (number | null)[][];       // [t, x0, y0, ..., x9, y9]
  casts: Cast[];
  kills: Kill[];
  plant: { t: number; s: number; x: number; y: number } | null;
  defuse: number | null;
  load: number[];                   // loadout value per slot at freeze end
  gun: string[];                    // main weapon per slot at freeze end
  op: { t: number; s: number; on: boolean }[]; // Operator picked up / dropped during the round
}
export interface Game {
  seriesId: string; gameId: string; gameNumber: number; map: string; patch: string;
  event: string; startedAt: string; bounds: any;
  teams: { id: string; name: string }[];
  players: { id: string; name: string; team: string; agent: string }[]; // index = slot
  rounds: Round[];
}

const GUN_RANK = ['operator', 'odin', 'outlaw', 'marshal', 'vandal', 'phantom', 'guardian', 'bulldog', 'ares', 'judge', 'bucky',
  'spectre', 'stinger', 'sheriff', 'ghost', 'frenzy', 'shorty', 'classic'];
const r1 = (v: number) => Math.round(v);

export async function extract(sid: string, outDir: string, meta: { event: string } = { event: '' }) {
  const feed = path.join(DATA_DIR, 'val', `events_${sid}_grid.jsonl.zst`);
  const suppFile = path.join(DATA_DIR, 'val-ability-supplements', `${sid}.jsonl.zst`);
  const supp = new Map<string, any>();
  if (existsSync(suppFile)) for await (const l of lines(suppFile)) { const c = JSON.parse(l); if (c.grid_event_id) supp.set(c.grid_event_id, c); }

  const games = new Map<string, Game>();
  const rolledBack = new Set<string>();
  const slotOf = new Map<string, Map<string, number>>(); // gameId -> playerId -> slot
  let g: Game | null = null, round: Round | null = null, sessions = 0;

  const ensureGame = (st: any) => {
    const gs = st?.games; if (!gs?.length) return;
    const last = gs[gs.length - 1];
    if (!last?.id) return;
    if (!games.has(last.id)) {
      if (!last.map?.name || !last.teams?.length) return;  // need a full state to start a game
      const players: Game['players'] = [], slots = new Map<string, number>();
      for (const t of last.teams) for (const p of t.players ?? []) { slots.set(p.id, players.length); players.push({ id: p.id, name: p.name, team: t.id, agent: p.character?.id ?? '' }); }
      if (players.length !== 10) return;
      games.set(last.id, {
        seriesId: sid, gameId: last.id, gameNumber: last.sequenceNumber ?? games.size + 1, map: last.map.name,
        patch: last.titleVersion?.name ?? '', event: meta.event, startedAt: last.startedAt ?? '', bounds: last.map.bounds ?? null,
        teams: last.teams.map((t: any) => ({ id: t.id, name: t.name })), players, rounds: [],
      });
      slotOf.set(last.id, slots);
    }
    const ng = games.get(last.id)!;
    if (ng !== g) { g = ng; round = null; }
  };

  const positions = (st: any): (number | null)[] | null => {
    const gm = st?.games?.[st.games.length - 1];
    if (!g || gm?.id !== g.gameId || !gm.teams) return null;
    const out: (number | null)[] = new Array(20).fill(null); let any = false;
    const slots = slotOf.get(g.gameId)!;
    for (const t of gm.teams) for (const p of t.players ?? []) {
      const s = slots.get(p.id); if (s === undefined || !p.position) continue;
      out[s * 2] = r1(p.position.x); out[s * 2 + 1] = r1(p.position.y); any = true;
    }
    return any ? out : null;
  };

  for await (const l of lines(feed)) {
    const env = JSON.parse(l);
    const at = Date.parse(env.occurredAt);
    for (const e of env.events) {
      const type: string = e.type;
      if (type === 'grid-started-feed') { sessions++; if (sessions > 1) { g = null; round = null; } }
      if (sessions > 1) continue; // second feed sessions are short, invalid fragments (see README caveats)
      if (type === 'series-!started-game') { const id = e.target?.id ?? e.actor?.id; if (id) rolledBack.add(id); }
      ensureGame(e.seriesState);
      if (!g) continue;
      const G: Game = g;
      const slots = slotOf.get(G.gameId)!;
      const sl = (id: string) => slots.get(id) ?? -1;
      const tRel = () => (round ? at - round.fe : 0);

      if (type === 'game-started-round') {
        const id = [e.actor, e.target].find((x: any) => x?.type === 'round')?.id ?? '';
        const n = Number(/round-(\d+)/.exec(id)?.[1] ?? G.rounds.length + 1);
        round = { n, fe: at + 30000, len: 0, atk: '', win: null, winType: null, snaps: [], casts: [], kills: [], plant: null, defuse: null, load: [], gun: [], op: [] };
        G.rounds = G.rounds.filter(r => r.n !== n); // a replayed round replaces the earlier attempt
        G.rounds.push(round);
        continue;
      }
      if (!round) continue;
      const R: Round = round;

      if (type === 'round-ended-freezetime') {
        R.fe = at;
        const gm = e.seriesState?.games?.find((x: any) => x.id === G.gameId);
        for (const t of gm?.teams ?? []) {
          if (t.side === 'attacker') R.atk = t.id;
          for (const p of t.players ?? []) {
            const s = sl(p.id); if (s < 0) continue;
            R.load[s] = p.loadoutValue ?? 0;
            const items: string[] = (p.inventory?.items ?? []).map((i: any) => i.id);
            R.gun[s] = GUN_RANK.find(w => items.includes(w)) ?? '';
            if (p.character?.id) G.players[s].agent = p.character.id;
          }
        }
      }

      const pos = positions(e.seriesState);
      if (pos) {
        const t = tRel();
        const last = R.snaps[R.snaps.length - 1];
        if (!last || last.slice(1).some((v, i) => v !== pos[i])) {
          if (last && last[0] === t) R.snaps[R.snaps.length - 1] = [t, ...pos]; else R.snaps.push([t, ...pos]);
        }
      }

      if (type === 'player-used-ability') {
        const s = sl(e.actor?.id); if (s < 0) continue;
        const c = supp.get(e.id);
        const ip = c?.interpolated, fb = c?.frame_before, fa = c?.frame_after;
        let src = ip;
        if (c?.quality === 'gap_exceeded') src = (Math.abs(fb?.offset_ms ?? 1e9) <= Math.abs(fa?.offset_ms ?? 1e9)) ? fb : fa;
        const gp = e.actor?.state?.game?.position;
        R.casts.push({
          t: tRel(), s, ab: e.target?.id ?? c?.ability ?? '', sl: c?.slot ?? '',
          x: r1(src?.position?.x ?? gp?.x ?? 0), y: r1(src?.position?.y ?? gp?.y ?? 0), z: r1(src?.position?.z ?? 0),
          dx: +(src?.view?.x ?? 0).toFixed(3), dy: +(src?.view?.y ?? 0).toFixed(3), dz: +(src?.view?.z ?? 0).toFixed(3),
          q: c ? c.quality : 'grid-only',
        });
      } else if (type === 'player-killed-player') {
        const k = sl(e.actor?.id), v = sl(e.target?.id);
        const wk = e.actor?.stateDelta?.round?.weaponKills ?? e.actor?.stateDelta?.game?.weaponKills ?? {};
        const kp = e.actor?.state?.game?.position, vp = e.target?.state?.game?.position;
        R.kills.push({ t: tRel(), k, v, w: Object.keys(wk)[0] ?? '', kx: r1(kp?.x ?? 0), ky: r1(kp?.y ?? 0), vx: r1(vp?.x ?? 0), vy: r1(vp?.y ?? 0) });
      } else if (type === 'player-completed-plantBomb') {
        const p = e.actor?.state?.game?.position;
        if (p) R.plant = { t: tRel(), s: sl(e.actor.id), x: r1(p.x), y: r1(p.y) };
      } else if (type === 'player-completed-defuseBomb') {
        R.defuse = tRel();
      } else if (type === 'player-pickedUp-item' || type === 'player-dropped-item') {
        if (e.target?.id === 'operator') R.op.push({ t: tRel(), s: sl(e.actor?.id), on: type === 'player-pickedUp-item' });
      } else if (type === 'team-won-round') {
        R.win = e.actor?.id ?? null;
        R.winType = e.actor?.stateDelta?.round?.winType ?? null;
      } else if (type === 'game-ended-round') {
        R.len = tRel();
      }
    }
  }

  mkdirSync(outDir, { recursive: true });
  const written: string[] = [];
  for (const gm of games.values()) {
    if (rolledBack.has(gm.gameId)) continue;
    gm.rounds = gm.rounds.filter(r => r.atk && r.win).sort((a, b) => a.n - b.n);
    if (gm.rounds.length < 10) continue;
    const f = path.join(outDir, `${sid}-${gm.gameNumber}.json`);
    writeFileSync(f, JSON.stringify(gm));
    written.push(f);
  }
  return written;
}

if (import.meta.main) {
  const sid = process.argv[2];
  const out = path.resolve(process.argv[3] ?? 'local-data/games');
  const t = Date.now();
  const files = await extract(sid, out, { event: process.argv[4] ?? '' });
  console.log(sid, files.map(f => path.basename(f)).join(' '), ((Date.now() - t) / 1000).toFixed(1) + 's');
}
