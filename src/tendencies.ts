// What a player's own reads say about them: where they guess wrong, in which direction, and how they compare to the model.
import type { Drill, DrillType } from './data.ts';

export interface Read {
  at: number; deck: string; type: DrillType; key: string; correct: boolean; model: boolean | null; secs: number;
  guess?: string; truth?: string; sites?: number;       // which site
  look?: string; plan?: string;
  farGuess?: number; farTruth?: number;                 // where next: metres moved, guessed and real
}
export interface Tendency { text: string; kind: 'miss' | 'good' | 'info'; n: number }

const rate = (rs: Read[]) => (rs.length ? rs.filter(r => r.correct).length / rs.length : 0);

/** Chance this player misses a drill like this one: their record on similar drills, pulled toward 50% while there are few. */
export function missChance(reads: Read[], d: Pick<Drill, 'type' | 'look' | 'plan'>): number {
  const same = reads.filter(r => r.type === d.type), close = same.filter(r => (d.plan && r.plan === d.plan) || (d.look && r.look === d.look));
  const base = (same.filter(r => !r.correct).length + 2) / (same.length + 4);
  return (close.filter(r => !r.correct).length + 4 * base) / (close.length + 4);
}

export function tendencies(reads: Read[]): Tendency[] {
  const out: Tendency[] = [], site = reads.filter(r => r.type === 'site');
  if (site.length >= 8) {
    for (const s of new Set(site.flatMap(r => [r.guess!, r.truth!]))) {
      const g = site.filter(r => r.guess === s).length / site.length, t = site.filter(r => r.truth === s).length / site.length;
      if (g - t >= 0.15) out.push({ kind: 'miss', n: site.length, text: `You call ${s} too often: ${Math.round(100 * g)}% of your reads, but it was ${s} in ${Math.round(100 * t)}% of them.` });
    }
    for (const plan of new Set(site.map(r => r.plan))) {
      const p = site.filter(r => r.plan === plan), rest = site.filter(r => r.plan !== plan);
      if (plan && p.length >= 4 && rest.length >= 4 && rate(rest) - rate(p) >= 0.2) out.push({ kind: 'miss', n: p.length, text: `"${plan}" rounds fool you: ${p.filter(r => r.correct).length} of ${p.length} right, against ${rest.filter(r => r.correct).length} of ${rest.length} on the others.` });
    }
  }
  const next = reads.filter(r => r.type === 'next' && r.farGuess != null);
  if (next.length >= 6) {
    const d = next.reduce((a, r) => a + r.farGuess! - r.farTruth!, 0) / next.length;
    if (Math.abs(d) >= 4) out.push({ kind: 'miss', n: next.length, text: d > 0 ? `You send players too far: ${Math.round(d)} m further than they really went, on average.` : `You expect players to hold still too much: they went ${Math.round(-d)} m further than you guessed, on average.` });
  }
  const both = reads.filter(r => r.model != null);
  if (both.length >= 10) {
    const you = both.filter(r => r.correct).length, it = both.filter(r => r.model).length;
    out.push({ kind: you >= it ? 'good' : 'info', n: both.length, text: `On the same ${both.length} rounds, you read ${you} right and the model ${it}.` });
    const beat = both.filter(r => r.correct && !r.model).length;
    if (beat) out.push({ kind: 'good', n: both.length, text: `You were right ${beat} time${beat > 1 ? 's' : ''} when the model was wrong.` });
  }
  const fast = reads.filter(r => r.secs < 4), slow = reads.filter(r => r.secs >= 4);
  if (fast.length >= 6 && slow.length >= 6 && Math.abs(rate(fast) - rate(slow)) >= 0.2)
    out.push({ kind: 'info', n: reads.length, text: rate(slow) > rate(fast) ? `Slow down: ${Math.round(100 * rate(slow))}% right when you take 4 s or more, ${Math.round(100 * rate(fast))}% when you snap.` : `Trust your first read: ${Math.round(100 * rate(fast))}% right when you answer inside 4 s, ${Math.round(100 * rate(slow))}% when you think longer.` });
  return out;
}
