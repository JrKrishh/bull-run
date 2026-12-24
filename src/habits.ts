// The evidence behind each drill: what this team usually does in the same spot, counted over the deck.
import { ABILITY_NAMES, titleCase, type Deck, type Drill } from './data.ts';

export interface Evidence {
  key: string;                       // habit id used for spaced repetition
  label: string;                     // the habit itself, not tied to one round (coach board)
  headline: string;                  // one sentence with counts, about this round
  lines: string[];                   // supporting counts
  bars: { label: string; n: number; hit: boolean }[];
  total: number;
  points: { x: number; y: number }[]; // every round behind the habit, for the heat overlay
}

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
      key: `site:${d.look}`, label, headline, bars, total: basis.length,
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
      total: mine.length,
      lines: [
        `First fight before 0:20 in ${early} of ${mine.length} rounds (${pct(early, mine.length)}%), after 0:20 in ${mine.length - early}.`,
        `Who holds ${team}'s Operator on defense: ${holders.map(([n, c]) => `${n} ${c}`).join(' · ')} (n = ${all.length})`,
      ],
      points: mine.map(x => ({ x: x.answer.x, y: x.answer.y })),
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
    total: mine.length,
    lines: [`Set ${mine.filter(x => x.answer.t < 0).length} of ${mine.length} times during the buy phase.`],
    points: mine.map(x => ({ x: x.answer.x, y: x.answer.y })),
  };
}

/** Distance-based score for click questions: full marks within 3 m, nothing past 25 m; same callout counts as correct. */
export function scoreClick(distM: number, sameRegion: boolean) {
  const pts = Math.round(Math.max(0, Math.min(100, (100 * (25 - distM)) / 22)));
  return { pts: sameRegion ? Math.max(pts, 70) : pts, correct: distM <= 7 || sameRegion };
}
