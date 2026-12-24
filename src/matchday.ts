// The match-day test: does the training work? The team's latest matches are kept out of practice. A player reads ten
// rounds from them before practising and ten different ones after, with no feedback in between, so a better second
// score is reading, not memory. The model reads the same rounds, which shows if one set happened to be easier.
import type { Deck, Drill, DrillType } from './data.ts';
import type { TestResult } from './srs.ts';

const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

/** Two sets of the same make-up: drills are paired by type and by whether the model read them, one of each pair to each set, and no round is in both. */
export function forms(deck: Deck, types: DrillType[], modelRight: (d: Drill) => boolean | null, size = 10): [Drill[], Drill[]] {
  const groups = new Map<string, Drill[]>();
  for (const d of deck.drills) if (d.game < deck.held && types.includes(d.type)) {
    const k = `${d.type}:${modelRight(d)}`, g = groups.get(k); g ? g.push(d) : groups.set(k, [d]);
  }
  const id = (d: Drill) => `${d.game}:${d.n}`, used = new Set<string>(), a: Drill[] = [], b: Drill[] = [];
  const queues = new Map<string, Drill[][]>();   // per type, its groups in turn
  for (const [k, g] of groups) { g.sort((x, y) => hash(id(x) + k) - hash(id(y) + k)); const t = k.split(':')[0]; queues.set(t, [...(queues.get(t) ?? []), g]); }
  const take = (g: Drill[]) => {                 // the next two drills of a group from two rounds nobody has used
    const free = g.filter(d => !used.has(id(d))), one = free[0], two = free.find(d => id(d) !== id(one)); if (!two) return false;
    for (const d of [one, two]) used.add(id(d)); a.push(one); b.push(two); return true;
  };
  for (let more = true; more && a.length < size;) {
    more = false;
    for (const gs of queues.values()) { if (a.length >= size) break; for (let i = 0; i < gs.length; i++) { const g = gs.shift()!; gs.push(g); if (take(g)) { more = true; break; } } }
  }
  return [a, b];
}
/** Half the players start with one set and half with the other. */
export const formFor = (player: string, sitting: number) => (hash(player) + sitting) % 2;

/** Is the second score really better? Everybody's answers together; never claimed from fewer than 30 reads a side. */
export function gain(pairs: [TestResult, TestResult][]) {
  const s = (i: 0 | 1, k: 'right' | 'of') => pairs.reduce((q, p) => q + p[i][k], 0), a = s(0, 'right'), n = s(0, 'of'), b = s(1, 'right'), m = s(1, 'of');
  if (!n || !m) return null;
  const pool = (a + b) / (n + m), se = Math.sqrt(pool * (1 - pool) * (1 / n + 1 / m)), z = se ? (b / m - a / n) / se : 0;
  return { before: a / n, after: b / m, n, m, real: z >= 1.96 && Math.min(n, m) >= 30 };
}
