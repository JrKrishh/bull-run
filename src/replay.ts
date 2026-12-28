// Where each player is at round time t. GRID gives everyone's position at each event (about one snapshot every 1-3 s).
// Between two snapshots a player walks there, around the walls, and arrives on time; across a long gap they stay put and
// leave as late as a walk allows. Dead players drop off at their death.
import type { Drill, GameFile } from './data.ts';
import { along, long, type Way } from './terrain.ts';

const WALK = 2.8, EVEN = 4000;   // m/s; a gap this long (ms) or shorter is one even walk

export interface PlayerAt { s: number; x: number; y: number; alive: boolean; seenAgo: number }

/** path: the way around the walls (MapView.path); a straight line without it. */
export function playersAt(d: Pick<Drill, 'players' | 'snaps' | 'kills'>, t: number, path?: (ax: number, ay: number, bx: number, by: number) => Way): PlayerAt[] {
  const out: PlayerAt[] = [];
  for (let s = 0; s < d.players.length; s++) {
    let a: (number | null)[] | null = null, b: (number | null)[] | null = null;
    for (const sn of d.snaps) {
      if (sn[1 + s * 2] == null) continue;
      if ((sn[0] as number) <= t) a = sn; else { b = sn; break; }
    }
    const death = d.kills.find(k => k.v === s);
    if (!a && !b) continue;
    let x: number, y: number, seen: number;
    if (!a) { x = b![1 + s * 2] as number; y = b![2 + s * 2] as number; seen = 0; }
    else {
      x = a[1 + s * 2] as number; y = a[2 + s * 2] as number; seen = t - (a[0] as number);
      if (b) {
        const ta = a[0] as number, tb = b[0] as number, bx = b[1 + s * 2] as number, by = b[2 + s * 2] as number, way = path && t > tb - 60000 ? path(x, y, bx, by) : [[x, y], [bx, by]] as Way, take = Math.min(tb - ta, Math.max(EVEN, (long(way) / 100 / WALK) * 1000)); if (take) [x, y] = along(way, (t - (tb - take)) / take);
      }
    }
    if (death && t >= death.t) { x = death.vx; y = death.vy; }
    out.push({ s, x, y, alive: !death || t < death.t, seenAgo: seen });
  }
  return out;
}

export const agentTag = (agent: string) => (agent === 'kay/o' ? 'KO' : agent.slice(0, 2).toUpperCase());

/** Where each living player has been in the last `ms`, oldest first: their trail on the map. */
export function trails(d: Parameters<typeof playersAt>[0], t: number, path?: Parameters<typeof playersAt>[2], ms = 7000): { s: number; way: Way }[] {
  const at = Array.from({ length: 15 }, (_, k) => playersAt(d, t - ms + (ms * k) / 14, path)); return at[14].flatMap((p, i) => (p.alive ? [{ s: p.s, way: at.map(l => [l[i].x, l[i].y] as [number, number]) }] : []));
}

/** What the figure of player `s` does at `t`: where they look, known only as they use an ability or hit somebody (there is no crosshair track), and whether they are firing. */
export function pose(r: { casts: Pick<GameFile['rounds'][number]['casts'][number], 't' | 's' | 'dx' | 'dy' | 'sl'>[]; kills: Drill['kills']; hits?: GameFile['rounds'][number]['hits'] }, s: number, t: number): { id: string; t: number; aim: number | null; shot?: number } {
  let off = 900, aim: number | null = null, shot: number | undefined; const see = (at: number, dx: number, dy: number) => { const d = at > t ? (at - t) * 3 : t - at; if (d < off && (dx || dy)) { off = d; aim = Math.atan2(dy, dx); } };
  for (const c of r.casts) if (c.s === s && c.sl !== 'PASSIVE') see(c.t, c.dx, c.dy); for (const k of r.kills) if (k.k === s && k.v !== s && k.kx != null) { see(k.t, k.vx - k.kx, k.vy - k.ky); if (t >= k.t && t - k.t < (shot ?? 450)) shot = t - k.t; }
  for (const q of r.hits ?? []) if (q.a === s && q.ax != null) { see(q.t, q.vx - q.ax, q.vy - q.ay); if (t >= q.t && t - q.t < (shot ?? 450)) shot = t - q.t; } return { id: `p${s}`, t, aim, shot };
}

/** The player a piece of evidence is about, to ring them on the map; empty for a habit of the team. */
export const whoIn = (key: string) => { const [kind, a, b] = key.split(':'); return kind === 'job' ? b : /^(?:op|start|trap|moment|stand|smokeAtk|smokeDef)$/.test(kind) ? a : ''; };

/** When there is nothing more to see in a round: after the last kill, or the plant if that came later. */
export const over = (r: { plant: { t: number } | null; len: number; kills: { t: number }[] }) => Math.min(Math.max(r.len, 0), Math.max(r.kills.at(-1)?.t ?? r.len, (r.plant?.t ?? 0) + 3000));

/** Which part of a round shows a piece of evidence of this kind, in ms: from, to. */
export function part(kind: string, r: { plant: { t: number } | null; len: number }, end: number, at?: number): [number, number] {
  if (kind === 'broke') return at ? [at - 12000, Math.min(end, at + 12000)] : [(r.plant?.t ?? 0) - 6000, Math.min(end, (r.plant?.t ?? 0) + 30000)];   // a hit, or a retake
  if (/^(?:moment|stand|smoke|camp|open|throw|swarm)/.test(kind)) return [(at ?? 0) - 6000, Math.min(end, (at ?? 0) + 5000)];
  if (kind === 'like') return [at! - 3000, Math.min(end, at! + 25000)];
  if (kind === 'trap') return [-25000, 6000];
  if (kind === 'start') return [-6000, 9000];
  if (kind === 'op') return [0, Math.min(46000, end)];
  if (kind === 'hold') return [r.plant ? r.plant.t - 3000 : 0, Math.min(end, (r.plant?.t ?? 0) + 25000)];
  return [0, Math.min(end, r.plant ? r.plant.t + 3000 : end)];
}
