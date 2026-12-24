// The evidence behind each drill: what this team usually does in the same spot, counted over the deck.
import { ABILITY_NAMES, angDiff, titleCase, type Deck, type Drill, type Expect, type Habit } from './data.ts';

export interface Evidence {
  key: string;                       // habit id used for spaced repetition
  label: string;                     // the habit itself, not tied to one round (coach board)
  headline: string;                  // one sentence with counts, about this round
  lines: string[];                   // supporting counts
  bars: { label: string; n: number; hit: boolean }[];
  total: number;
  points: { x: number; y: number }[]; // every round behind the habit, for the heat overlay
  next?: Expect | null;              // what to expect next match
}

/** A habit in one sentence, without numbers. */
export function habitText(h: Habit): string {
  if (h.kind === 'look') return `${lookPhrase(h.what)}, they go ${h.out}`;
  if (h.kind === 'buy') return `On ${h.what === 'pistol' ? 'pistol rounds' : `${h.what} buys`}, they go ${h.out}`;
  if (h.kind === 'op') return `${h.who} takes the first Operator fight at ${h.out}`;
  if (h.kind === 'start') return `${h.who} (${titleCase(h.what)}) starts the defense at ${h.out}`;
  return `${h.who} sets the ${abilityName(h.what)} at ${h.out}`;
}
/** What to plan around, what this team does clearly more than others, and what only looks strong. The rest is not worth a line. */
export function sortHabits(hs: Habit[]) {
  const by = [...hs].sort((a, b) => b.p - a.p), bank = by.filter(h => h.p >= 0.6), own = by.filter(h => h.p < 0.6 && h.p >= 0.35 && h.p - h.usual >= 0.12);
  return { bank, own, fades: by.filter(h => !own.includes(h) && h.p < 0.55 && h.k / h.n >= 0.65).sort((a, b) => b.k / b.n - b.p - (a.k / a.n - a.p)) };
}
/** The part of a deck players practise on: everything but the latest games, which the match-day test needs unseen. */
export const practiceDeck = (deck: Deck): Deck => ({ ...deck, drills: deck.drills.filter(d => d.game >= deck.held), habits: deck.habits.map(h => (deck.held && h.before ? { ...h, ...h.before } : h)) });
const expected = (deck: Deck, kind: Habit['kind'], what: string, who?: string) => deck.habits.find(h => h.kind === kind && h.what === what && h.who === who) ?? null;

const lookPhrase = (look: string) =>
  look === 'no utility yet' ? 'With no utility used by this point' : look === 'utility split' ? 'With their early utility split across the map' : `With most early utility going ${look.replace('utility ', '')}`;
const pct = (k: number, n: number) => (n ? Math.round((100 * k) / n) : 0);
const count = <T,>(xs: T[], f: (x: T) => string) => { const m = new Map<string, number>(); for (const x of xs) m.set(f(x), (m.get(f(x)) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); };
export const holderName = (d: Drill) => (d.holder != null ? d.players[d.holder].name : '');
export const abilityName = (ab = '') => ABILITY_NAMES[ab] ?? titleCase(ab);

export function evidence(deck: Deck, d: Drill): Evidence {
  const team = deck.team.name;
  if (d.type === 'site') {
    const all = deck.drills.filter(x => x.type === 'site');
    const same = all.filter(x => x.look === d.look);
    const econ = all.filter(x => x.econ === d.econ);
    const site = d.answer.site!;
    const bars = count(same.length >= 3 ? same : all, x => x.answer.site!).map(([label, n]) => ({ label, n, hit: label === site }));
    const k = same.filter(x => x.answer.site === site).length;
    const top = bars[0];
    const headline = same.length >= 3
      ? (top.label === site
        ? `${lookPhrase(d.look!)}, ${team} went ${site} in ${k} of ${same.length} rounds (${pct(k, same.length)}%).`
        : `${lookPhrase(d.look!)}, they usually go ${top.label} (${top.n} of ${same.length}); this round they went ${site}.`)
      : `${team} planted ${site} in ${all.filter(x => x.answer.site === site).length} of ${all.length} attack rounds on this map.`;
    const basis = same.length >= 3 ? same : all;
    const label = `${lookPhrase(d.look!)}: ${count(basis, x => x.answer.site!).map(([s2, n]) => `${s2} ${n}`).join(', ')} of ${basis.length} rounds`;
    return {
      key: `site:${d.look}`, label, headline, bars, total: basis.length, next: expected(deck, 'look', d.look!),
      lines: [
        `All planted attack rounds: ${count(all, x => x.answer.site!).map(([s, n]) => `${s} ${n}`).join(' · ')} (n = ${all.length})`,
        `${titleCase(d.econ)} rounds: ${count(econ, x => x.answer.site!).map(([s, n]) => `${s} ${n}`).join(' · ')} (n = ${econ.length})`,
      ],
      points: (same.length >= 3 ? same : all).map(x => ({ x: x.answer.x, y: x.answer.y })),
    };
  }
  if (d.type === 'op') {
    const all = deck.drills.filter(x => x.type === 'op');
    const who = holderName(d);
    const mine = all.filter(x => holderName(x) === who);
    const region = d.answer.region;
    const k = mine.filter(x => x.answer.region === region).length;
    const early = mine.filter(x => x.answer.t <= 20000).length;
    const holders = count(all, holderName);
    return {
      key: `op:${who}:${region}`, label: `${who}'s first Operator fight at ${region}: ${k} of ${mine.length} rounds`,
      headline: `${who} (${titleCase(d.players[d.holder!].agent)}) took the first Operator fight from ${region} in ${k} of ${mine.length} rounds.`,
      bars: count(mine, x => x.answer.region).slice(0, 5).map(([label, n]) => ({ label, n, hit: label === region })),
      total: mine.length, next: deck.habits.find(h => h.kind === 'op' && h.who === who) ?? null,
      lines: [
        `First fight before 0:20 in ${early} of ${mine.length} rounds (${pct(early, mine.length)}%), after 0:20 in ${mine.length - early}.`,
        `Who holds ${team}'s Operator on defense: ${holders.map(([n, c]) => `${n} ${c}`).join(' · ')} (n = ${all.length})`,
      ],
      points: mine.map(x => ({ x: x.answer.x, y: x.answer.y })),
    };
  }
  if (d.type === 'next') {
    const who = holderName(d), from = d.answer.from!, past = d.pastTo ?? [], n = d.model?.n ?? 0, k = past.find(p => p[0] === d.answer.region)?.[1] ?? 0;
    return {
      key: `next:${who}:${d.side}:${from}`, label: `${who} from ${from} (${d.side === 'atk' ? 'attack' : 'defense'}): 10 s later`,
      headline: n >= 5 ? `Ten seconds after being at ${from}, ${who} was at ${d.answer.region} in ${k} of ${n} earlier moments.` : `${who} was ${n ? `rarely seen at ${from} before (${n} moment${n === 1 ? '' : 's'})` : `never seen at ${from} before`}, so this one leans on what other pros do there.`,
      bars: n >= 5 ? past.map(([label, c]) => ({ label, n: c, hit: label === d.answer.region })) : [], total: n,
      lines: ['Counted from matches before this one.'], points: d.points ?? [],
    };
  }
  if (d.type === 'aim') {
    const who = holderName(d), past = d.past ?? [], ang = past.map(p => Math.atan2(p[3] - p[1], p[2] - p[0])), k = ang.filter(a => angDiff(a, d.answer.aim!) <= Math.PI / 6).length;
    return {
      key: `aim:${who}:${d.side}:${d.answer.region}`, label: `${who} shooting from ${d.answer.region} (${d.side === 'atk' ? 'attack' : 'defense'})`,
      headline: past.length >= 4 ? `From ${d.answer.region}, ${who} shot this way (within 30°) in ${k} of the last ${past.length} fights there.` : `${who} has ${past.length ? `only ${past.length}` : 'no'} earlier fight${past.length === 1 ? '' : 's'} from ${d.answer.region}, so this one leans on what other pros do there.`,
      bars: [], total: past.length, lines: [`This time: ${titleCase(d.answer.gun ?? 'gun')}, at someone in ${d.answer.at}.`, 'Counted from matches before this one.'], points: [],
    };
  }
  const who = holderName(d), ab = abilityName(d.ability);
  const mine = deck.drills.filter(x => x.type === 'trap' && holderName(x) === who && x.ability === d.ability);
  const region = d.answer.region;
  const k = mine.filter(x => x.answer.region === region).length;
  return {
    key: `trap:${who}:${d.ability}:${region}`, label: `${who}'s ${ab} at ${region}: ${k} of ${mine.length} defense rounds`,
    headline: `${who}'s ${ab} goes at ${region} in ${k} of ${mine.length} defense rounds.`,
    bars: count(mine, x => x.answer.region).slice(0, 5).map(([label, n]) => ({ label, n, hit: label === region })),
    total: mine.length, next: expected(deck, 'trap', d.ability!, who),
    lines: [`Set ${mine.filter(x => x.answer.t < 0).length} of ${mine.length} times during the buy phase.`],
    points: mine.map(x => ({ x: x.answer.x, y: x.answer.y })),
  };
}

/** Direction score: full marks within 10 degrees, nothing past 90; within 30 counts as correct. */
export function scoreAim(diffRad: number) {
  const deg = (diffRad * 180) / Math.PI;
  return { pts: Math.round(Math.max(0, Math.min(100, (100 * (90 - deg)) / 80))), correct: deg <= 30 };
}

/** Distance-based score for click questions: full marks within 3 m, nothing past 25 m; same callout counts as correct. */
export function scoreClick(distM: number, sameRegion: boolean) {
  const pts = Math.round(Math.max(0, Math.min(100, (100 * (25 - distM)) / 22)));
  return { pts: sameRegion ? Math.max(pts, 70) : pts, correct: distM <= 7 || sameRegion };
}
