// "Brief the team": the plan as slides. Which calls, what each one points at, and which real round shows it best.
// The words are the plan's own, already checked; nothing is added here. The screen is src/briefing.ts.
import type { Evidence, Phase, Plan } from './gameplan.ts';
import { over, part } from './replay.ts';

export type Seen = readonly [number, number, number, number, number?];   // index into the team's games, round, x, y, ms
/** One real round: whose games, the evidence it stands for, and the sentence to put under it. */
export interface Clip { of: 'them' | 'us'; key: string; text: string; seen: Seen; spot?: Evidence['spot'] }
export interface Slide { phase: Phase | null; no: number; title: string; do: string; why: string; marks: Evidence[]; clip: Clip | null; extra: string[] }
/** Rounds of the team's own that were lost without a play, by the play's id. */
export type Lost = Record<string, { text: string; seen: Seen[] }>;

/** What ten seconds of film show well comes first: a place at a moment, then a way in, then habits of a whole round. */
const BEST = ['stand', 'throw', 'open', 'smokeAtk', 'smokeDef', 'start', 'job', 'route', 'trap', 'hold', 'buy', 'look'];
const kind = (e: Pick<Evidence, 'key'>) => e.key.split(':')[0];

export function slides(plan: Plan, evidence: Evidence[], odd: Evidence[], lost: Lost, them: string): Slide[] {
  const by = new Map(evidence.map(e => [e.id, e])), told = new Set<string>(), shown = new Set<string>(), out: Slide[] = [{ phase: null, no: 0, title: `Against ${them}`, do: plan.idea, why: '', marks: [], clip: null, extra: odd.map(e => e.so!).filter(Boolean) }];
  /** The newest of these rounds that has not been on screen yet. */
  const fresh = (of: Clip['of'], l: readonly Seen[]) => { const s = l.find(q => !shown.has(`${of}${q[0]}:${q[1]}`)) ?? l[0]; shown.add(`${of}${s[0]}:${s[1]}`); return s; };
  for (const phase of ['defend', 'attack', 'plant', 'mirror'] as Phase[]) plan.calls.filter(c => c.phase === phase).forEach((c, i) => {
    // A crosshair is a sum over many fights, so it has no rounds of its own: the same player set up in that spot shows it.
    const E = c.cites.flatMap(id => by.get(id) ?? []), stands = E.filter(e => kind(e) === 'aim').flatMap(e => evidence.filter(q => q.group === e.group && q.key.startsWith(`start:${e.key.split(':')[1]}:`) && q.spot?.name === e.spot?.name)), film = [...E, ...stands].filter(e => e.seen?.length && BEST.includes(kind(e))).sort((a, b) => Number(told.has(a.id)) - Number(told.has(b.id)) || BEST.indexOf(kind(a)) - BEST.indexOf(kind(b)))[0], play = E.map(e => (e.group === 'works' && e.key.startsWith('play:') ? e.key.slice(5) : '')).find(id => lost[id]?.seen.length);
    let clip: Clip | null = null;
    if (film) { told.add(film.id); const of = film.group === 'you' ? 'us' : 'them'; clip = { of, key: film.key, text: film.text, seen: fresh(of, film.seen!), spot: film.spot }; } else if (play) clip = { of: 'us', key: `broke:${play}`, text: lost[play].text, seen: fresh('us', lost[play].seen) };
    out.push({ phase, no: i + 1, title: c.title, do: c.do, why: c.why, marks: E.filter(e => e.spot && e.group !== 'out'), clip, extra: [] });
  });
  return out;
}

/** The seconds of a round to play for a clip (ms), and how fast, so that no clip takes much longer than ten seconds. who: the player it is about. */
export function moment(c: Pick<Clip, 'key' | 'seen'>, r: { plant: { t: number } | null; len: number; kills: { t: number; k: number | null; v: number }[]; snaps?: (number | null)[][] }, who = -1): { from: number; to: number; speed: number } {
  const [k, sub] = c.key.split(':'), end = over(r), at = c.seen[4], plant = r.plant?.t ?? end, first = r.kills[0]?.t ?? 20000, own = r.kills.find(q => q.k === who || q.v === who)?.t ?? 24000;
  // Who came first or stayed away was measured as they reached the site: the second in which the player was seen just there. If they stood still: the first one for who came first, the middle one for who waited.
  const there = who < 0 ? [] : (r.snaps ?? []).filter(q => q[1 + who * 2] === c.seen[2] && q[2 + who * 2] === c.seen[3]), hit = (there[sub === 'entry' ? 0 : there.length >> 1]?.[0] as number | undefined) ?? plant - 5000;
  const [from, to] = k === 'job' ? (sub.startsWith('duel') ? [first - 8000, first + 2500] : sub === 'op' ? [own - 8000, own + 2500] : [hit - 8000, hit + 4000]) : k === 'route' || k === 'buy' ? [plant - 14000, plant + 1000] : k === 'hold' ? [plant - 2000, Math.min(end, plant + 18000)] : k === 'broke' && at ? [at - 9000, Math.min(end, at + 9000)] : part(k, r, end, at);
  const last = Math.max(to, from + 5000); return { from, to: last, speed: Math.max(1.5, Math.round((2 * (last - from)) / 11000) / 2) };
}
/** Milliseconds a slide stays on the map before its round plays (or before the next slide). The words stay while the round plays, so with a round half the reading time is enough. */
export const reading = (s: Pick<Slide, 'title' | 'do' | 'why' | 'extra' | 'clip'>) => Math.max(5000, Math.min(18000, 1500 + 310 * [s.title, s.do, s.why, ...s.extra].join(' ').split(/\s+/).filter(Boolean).length) * (s.clip ? 0.5 : 1));
