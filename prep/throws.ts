// What the round files leave out about abilities: who was hurt by one and where they stood, every start and stop of a
// defuse, and how the caster moved as they cast. Reads the feeds once more and writes local-data/throws/<series>-<game>.json
// next to the round files (same slots, same clock). Alone: `node prep/throws.ts [--jobs 6]`, ~2 min; finished series are kept.
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { createZstdDecompress, zstdDecompressSync } from 'node:zlib';
import { GUNS, type Game } from './extract.ts';
import { DATA_DIR } from './grid.ts';

/** hurt: seconds are ms on the round's clock; who threw, who was hurt (slots), ability, damage, where both stood. */
export type Hurt = [t: number, from: number, who: number, ab: string, damage: number, fx: number, fy: number, x: number, y: number];
export type Tap = [t: number, s: number, what: 'start' | 'stop' | 'half' | 'done' | 'boom'];
/** One cast that is also in the round file (same t and slot): its speed in cm/s, and how far apart the two samples were (ms). */
export type Move = [t: number, s: number, vx: number, vy: number, vz: number, gap: number];
export interface Throws { rounds: Record<number, { hurt: Hurt[]; taps: Tap[]; moves: Move[] }> }

const TAPS: Record<string, Tap[2]> = { 'player-completed-beginDefuseBomb': 'start', 'player-completed-stopDefuseBomb': 'stop', 'player-completed-reachDefuseBombCheckpoint': 'half', 'player-completed-defuseBomb': 'done', 'player-completed-explodeBomb': 'boom' };
const WANTED = /"type":"player-(?:(?:self|team)?damaged-player|completed-(?:beginDefuse|stopDefuse|reachDefuse|defuse|explode))/;

export async function read(sid: string, games: Game[]): Promise<Throws[]> {
  const out: Throws[] = games.map(g => ({ rounds: Object.fromEntries(g.rounds.map(r => [r.n, { hurt: [], taps: [], moves: [] }])) }));
  const slots = games.map(g => new Map(g.players.map((p, i) => [p.id, i]))), spans = games.flatMap((g, i) => g.rounds.map(r => ({ i, r, from: r.fe - 100000, to: r.fe + r.len + 6000 }))).sort((a, b) => a.from - b.from);
  /** The round a moment belongs to: the last one whose barriers dropped before it, or the one being bought for. */
  const roundAt = (at: number) => { let best: typeof spans[0] | null = null; for (const s of spans) if (at >= s.from && at <= s.to && (!best || at >= s.r.fe)) best = s; return best; };
  const supp = path.join(DATA_DIR, 'val-ability-supplements', `${sid}.jsonl.zst`);
  if (existsSync(supp)) for (const l of zstdDecompressSync(readFileSync(supp)).toString().split('\n')) if (l) {
    const c = JSON.parse(l), v = c.interpolated?.velocity; if (!c.in_grid || !v) continue; const at = Date.parse(c.occurred_at), q = roundAt(at); if (!q) continue; const s = slots[q.i].get(c.player_id); if (s === undefined) continue;
    out[q.i].rounds[q.r.n].moves.push([at - q.r.fe, s, Math.round(v.x), Math.round(v.y), Math.round(v.z), (c.frame_after?.offset_ms ?? 0) - (c.frame_before?.offset_ms ?? 0)]);
  }
  let rest = '';
  for await (const chunk of createReadStream(path.join(DATA_DIR, 'val', `events_${sid}_grid.jsonl.zst`), { highWaterMark: 1 << 20 }).pipe(createZstdDecompress({ chunkSize: 1 << 20 }))) {
    const parts = (rest + chunk.toString('utf8')).split('\n'); rest = parts.pop()!;
    for (const l of parts) {
      if (!WANTED.test(l)) continue; const env = JSON.parse(l), at = Date.parse(env.occurredAt), q = roundAt(at); if (!q) continue; const R = out[q.i].rounds[q.r.n], sl = (id: string) => slots[q.i].get(id) ?? -1;
      for (const e of env.events) {
        if (e.type in TAPS) { R.taps.push([at - q.r.fe, sl(e.actor?.id), TAPS[e.type]]); continue; }
        if (!/damaged-player$/.test(e.type)) continue; const dl = e.actor?.stateDelta?.round, w = dl?.damageDealtSources?.[0]?.source?.name, a = e.actor?.state?.game?.position, v = e.target?.state?.game?.position ?? (e.actor?.id === e.target?.id ? a : null);
        if (!w || GUNS.has(w) || w === 'knife' || w === 'unknown' || !v) continue;
        R.hurt.push([at - q.r.fe, sl(e.actor?.id), sl(e.target?.id), w, dl.damageDealt || dl.damageDealtSources[0].damageAmount || 0, Math.round(a?.x ?? 0), Math.round(a?.y ?? 0), Math.round(v.x), Math.round(v.y)]);
      }
    }
  }
  return out;
}

if (import.meta.main) {
  const GAMES = path.resolve('local-data/games'), OUT = path.resolve('local-data/throws');
  if (isMainThread) {
    const jobs = Number(process.argv[process.argv.indexOf('--jobs') + 1]) || 6; mkdirSync(OUT, { recursive: true });
    const by = new Map<string, string[]>(); for (const f of readdirSync(GAMES)) if (f.endsWith('.json')) { const s = f.split('-')[0], l = by.get(s); if (l) l.push(f); else by.set(s, [f]); }
    const todo = [...by].filter(([, l]) => l.some(f => !existsSync(path.join(OUT, f)))), t0 = Date.now(); let next = 0, done = 0; console.log(`series to read: ${todo.length} of ${by.size}`);
    await Promise.all(Array.from({ length: jobs }, () => new Promise<void>((ok, no) => {
      const w = new Worker(new URL(import.meta.url)), more = () => { if (next < todo.length) w.postMessage(todo[next++]); else { w.postMessage(null); ok(); } };
      w.on('message', () => { if (++done % 50 === 0) console.log(`${done}/${todo.length}, ${((Date.now() - t0) / 60000).toFixed(1)} min`); more(); }); w.on('error', no); more();
    })));
    console.log(`read ${done} series in ${((Date.now() - t0) / 60000).toFixed(1)} min`);
  } else parentPort!.on('message', async (m: [string, string[]] | null) => {
    if (!m) { parentPort!.close(); return; } const [sid, files] = m, games = files.map(f => JSON.parse(readFileSync(path.join(GAMES, f), 'utf8')) as Game);
    (await read(sid, games)).forEach((t, i) => writeFileSync(path.join(OUT, files[i]), JSON.stringify(t))); parentPort!.postMessage(sid);
  });
}
