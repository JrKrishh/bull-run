// Where each player is at round time t. GRID gives everyone's position at each event (about one
// snapshot every 1-3 s); between two snapshots a dot holds, then slides over the last 1.2 s, so it never
// "walks through walls" across a long gap. Dead players drop off at their death.
import type { Drill } from './data.ts';

const SLIDE = 1200;

export interface PlayerAt { s: number; x: number; y: number; alive: boolean; seenAgo: number }

export function playersAt(d: Pick<Drill, 'players' | 'snaps' | 'kills'>, t: number): PlayerAt[] {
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
        const tb = b[0] as number, start = Math.max(a[0] as number, tb - SLIDE);
        if (t > start) {
          const k = (t - start) / (tb - start);
          x += ((b[1 + s * 2] as number) - x) * k; y += ((b[2 + s * 2] as number) - y) * k;
        }
      }
    }
    if (death && t >= death.t) { x = death.vx; y = death.vy; }
    out.push({ s, x, y, alive: !death || t < death.t, seenAgo: seen });
  }
  return out;
}

export const agentTag = (agent: string) => (agent === 'kay/o' ? 'KO' : agent.slice(0, 2).toUpperCase());
