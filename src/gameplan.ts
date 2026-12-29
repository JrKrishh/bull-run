// The game plan: what the opponent will probably do (their habits, forecast for the next match) joined to what works
// against it (plays measured on every round). It builds the evidence list, writes a plain plan from it without any AI, and
// checks every call an AI writes against the same evidence. Used by the app and by the strategist server.
import { titleCase, type Deck, type ForecastFile, type Habit, type Job, type MapData, type NookFile, type Trait, type WayId } from './data.ts';
import { near as nearest, places, plantsOf, type After } from './after.ts';
import { next, opener, THEN, WHEN, ways as waysOf, type AgentsCheck, type Characters, type UsedFile } from './agents.ts';
import { abilityName } from './habits.ts';
import { KITS, OWNERS } from './kits.ts';
import { camps, HIDDEN, inTen, placeOf } from './nooks.ts';
import type { Odin, Past, Sort, Stood } from './utility.ts';

export type Phase = 'defend' | 'attack' | 'plant' | 'mirror';
export const PHASES: Record<Phase, string> = { defend: 'When they attack', attack: 'When you attack', plant: 'After the plant', mirror: 'What they will read in you' };
/** `them`: a habit of theirs. `you`: one of yours. `works`: a play that held up. `leans`: went one way twice, not sure. `out`: advice that made no difference. */
export type Group = 'them' | 'you' | 'works' | 'leans' | 'out';
export interface Evidence {
  id: string; key: string; group: Group; text: string; chip: string;
  brief: string;                                     // the same without numbers: what the AI reads
  phase: Phase | null;                               // the part of the plan it belongs to; null: any
  p?: number;                                        // how often to expect it next match
  spot?: { x: number; y: number; name: string };
  line?: { x: number; y: number; tx: number; ty: number };   // a crosshair: from, toward
  seen?: Habit['seen']; side?: 'atk' | 'def';        // the rounds behind it, and the side it is about
  odd?: number; so?: string; vs?: string;            // how far it is from what other teams do (1: just worth a word), what to expect because of it, and the two numbers
}
export interface Call { phase: Phase; title: string; do: string; why: string; cites: string[]; plain?: boolean; added?: boolean }   // plain: a built-in call standing in an AI plan; added: because its evidence came after the AI wrote
export interface Plan { writer: string; idea: string; calls: Call[]; check?: { written: number; first: number; fixed: number; dropped: string[] } }
/** What sort of evidence this is: each play on its own, the rest by the first word of the key. */
export const sortOf = (e: Pick<Evidence, 'key'>) => (e.key.startsWith('play:') ? e.key : e.key.split(':')[0]);
/** What the plan takes from "Characters" and "After the plant". Any part may be missing. */
export interface More { people?: Characters | null; used?: UsedFile | null; check?: AgentsCheck | null; after?: After | null; stood?: Stood | null; odin?: Odin | null; past?: Past | null }
/** five: your players, each with the character they play here. */
export interface Pack { us: string; them: string; map: string; games: number; evidence: Evidence[]; names: string[]; places: string[]; five: { name: string; agent: string }[] }

const pc = (v: number) => `${Math.round(100 * v)}%`, sg = (v: number) => (v ? `${v > 0 ? '+' : '−'}${Math.abs(v)}` : '0'), and = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0]);
const buyName = (b: string) => (b === 'pistol' ? 'pistol rounds' : `${b} buys`);
const lookSite = (h: Habit) => (h.kind === 'look' && h.what.startsWith('utility toward ') ? h.what.slice(15) : null);

/** How a team differs from others on the map: when it is above the usual, when it is below, and what to expect then. Only directions that came true later are ever said (see Style.stands). */
type Way = [brief: string, chip: string, so: string];
const DIFFERENT: Partial<Record<Trait, { phase: Phase; side: 'atk' | 'def'; step: number; text: (v: string, u: string) => string; count?: boolean; high?: Way; low?: Way }>> = {
  lurk: { phase: 'defend', side: 'atk', step: 0.04, text: (v, u) => `In ${v} of their hits somebody is still more than 45 m from the site (usual on this map: ${u}).`,
    high: ['When they hit, somebody lurks far behind more often than with other teams.', 'A lurker', 'Keep somebody watching behind you after they hit.'], low: ['When they hit, they come with everybody more often than other teams.', 'All five come', 'When the hit comes, expect all of them.'] },
  earlyAtk: { phase: 'defend', side: 'atk', step: 0.04, text: (v, u) => `Attacking, the first kill falls in the first 20 seconds in ${v} of rounds (usual on this map: ${u}).`,
    high: ['Attacking, they fight in the opening seconds more often than other teams.', 'Early fights on attack', 'Be ready for a fight as soon as the barriers drop.'], low: ['Attacking, they start quietly more often than other teams.', 'Quiet start on attack', 'Expect a quieter start than usual, and keep your utility for the hit.'] },
  tradeAtk: { phase: 'defend', side: 'atk', step: 0.04, text: (v, u) => `Attacking, a teammate is within 10 m of their first death in ${v} of rounds (usual on this map: ${u}).`,
    high: ['Attacking, their first player has a teammate close by more often than with other teams.', 'Second player close', 'After the first kill, expect the next player at once.'], low: ['Attacking, their first player is alone more often than with other teams.', 'First player alone', 'Their first player is out of reach of help more often than usual.'] },
  earlyDef: { phase: 'attack', side: 'def', step: 0.04, text: (v, u) => `Defending, the first kill falls in the first 20 seconds in ${v} of rounds (usual on this map: ${u}).`,
    high: ['Defending, they fight in the opening seconds more often than other teams.', 'Early fights on defence', 'Expect a fight before you have reached anything.'] },
  push: { phase: 'attack', side: 'def', step: 0.08, count: true, text: (v, u) => `Defending, ${v} of them are within 25 m of the attack after 12 seconds (usual on this map: ${u}).`,
    high: ['Defending, they come forward early more often than other teams.', 'They come forward', 'Expect them further forward than usual in the first seconds.'], low: ['Defending, they stay back early more often than other teams.', 'They stay back', 'Expect little contact early: they wait near the sites.'] },
  arrive: { phase: 'attack', side: 'def', step: 0.1, count: true, text: (v, u) => `They use ${v} abilities toward the site as a hit arrives (usual on this map: ${u}).`,
    high: ['They keep more utility than other teams for the moment you arrive.', 'Utility as you arrive', 'Expect utility at the moment you enter, not before.'], low: ['They have less utility than other teams for the moment you arrive.', 'Little utility as you arrive', 'Expect less utility than usual at the moment you enter.'] },
};
/** A player who does a job more than an even share. */
const JOBS: Record<Job, { phase: Phase; side: 'atk' | 'def'; brief: string; text: string; so: (who: string) => string; chip: string }> = {
  duelAtk: { phase: 'defend', side: 'atk', brief: 'is in the first fight on attack', text: 'is in the first fight in {p} of their attack rounds', so: w => `Expect ${w} first, and meet that fight with two players.`, chip: 'fights first' },
  entry: { phase: 'defend', side: 'atk', brief: 'is the first one on the site', text: 'is the closest to the site in {p} of their hits', so: w => `The first one on the site is most likely ${w}.`, chip: 'enters first' },
  far: { phase: 'defend', side: 'atk', brief: 'lurks: they stay far from the site as the others hit,', text: 'lurks: they are more than 45 m from the site in {p} of their hits', so: w => `If ${w} is not in the hit, watch behind you.`, chip: 'lurks' },
  duelDef: { phase: 'attack', side: 'def', brief: 'is in the first fight on defence', text: 'is in the first fight in {p} of their defence rounds', so: w => `Expect ${w} first when you attack: do not meet them alone.`, chip: 'fights first' },
  op: { phase: 'attack', side: 'def', brief: 'has the Operator on defence', text: 'has an Operator in {p} of their defence rounds', so: w => `Find ${w} before you cross anything long.`, chip: 'Operator' },
};

/** How a player fights or smokes, only where they differ from others in a way that came true later. */
const WAYS: Record<WayId, { step: number; unit?: 'm' | 's'; what: string; high: [brief: string, chip: string, so: string]; low: [brief: string, chip: string, so: string] }> = {
  peekAtk: { step: 0.08, what: 'walks into the fight', high: ['walks into fights more often than other players', 'peeks more', '{w} comes to you more often than others do'], low: ['fights standing still more often than other players', 'peeks less', '{w} stands and waits more often than others do'] },
  peekDef: { step: 0.08, what: 'walks into the fight', high: ['walks into fights more often than other players', 'peeks more', '{w} comes to you more often than others do'], low: ['holds still more often than other players', 'holds still', '{w} stands and waits more often than others do'] },
  rangeAtk: { step: 1.5, unit: 'm', what: 'takes the first fight from', high: ['fights from further away than other players', 'fights from far', 'expect {w} further back than usual'], low: ['fights from closer than other players', 'fights close', 'expect {w} close'] },
  rangeDef: { step: 1.5, unit: 'm', what: 'takes the first fight from', high: ['fights from further away than other players', 'fights from far', 'expect {w} further back than usual'], low: ['fights from closer than other players', 'fights close', 'expect {w} close: check the near corners'] },
  aloneAtk: { step: 0.08, what: 'has nobody within 12 m', high: ['fights alone more often than other players', 'fights alone', 'help for {w} is further away than usual'], low: ['fights next to a teammate more often than other players', 'stays with others', 'after {w} expect the next one at once'] },
  aloneDef: { step: 0.08, what: 'has nobody within 12 m', high: ['fights alone more often than other players', 'fights alone', 'help for {w} is further away than usual'], low: ['fights next to a teammate more often than other players', 'stays with others', 'after {w} expect the next one at once'] },
  usedAtk: { step: 0.07, what: 'has an ability thrown at the enemy just before', high: ['comes in behind an ability more often than other players', 'comes behind an ability', 'an ability toward you means {w} may follow'], low: ['fights without an ability first more often than other players', 'comes without one', '{w} shows up without warning more than usual'] },
  usedDef: { step: 0.06, what: 'has an ability thrown at the enemy just before', high: ['fights behind an ability more often than other players', 'fights behind an ability', 'an ability toward you means {w} may follow'], low: ['fights without an ability first more often than other players', 'fights without one', '{w} shows up without warning more than usual'] },
  smokeAtk: { step: 2, unit: 's', what: 'throws the first smoke at', high: ['throws the first smoke later than other players', 'late first smoke', 'the first smoke from {w} comes late'], low: ['throws the first smoke sooner than other players', 'early first smoke', 'the first smoke from {w} comes early'] },
  smokeDef: { step: 1.5, unit: 's', what: 'throws the first smoke at', high: ['throws the first smoke later than other players', 'late first smoke', 'the first smoke from {w} comes late'], low: ['throws the first smoke sooner than other players', 'early first smoke', 'the first smoke from {w} comes early'] },
};
const OWN = 0.08;   // how far above the usual a habit has to be to be somebody's own

/** Player habits worth a line: people on today's roster, seen in the last five games here, steady enough to plan on. One set-up spot each; one smoke spot a side, and one place in a hit if it is really their own. */
function steady(deck: Deck, min: number) {
  const now = new Set(deck.roster.map(p => p.name)), placed = new Set<string>();
  return deck.habits.filter(h => h.who && now.has(h.who) && h.n >= 8 && h.p >= (h.kind === 'op' ? min - 0.1 : min) && (h.seen[0]?.[0] ?? 99) <= 4).sort((a, b) => b.p - a.p)
    .filter(h => h.kind !== 'stand' || h.p - h.usual >= OWN).filter(h => !/^(?:start|stand|smoke)/.test(h.kind) || (!placed.has(h.kind + h.who) && !!placed.add(h.kind + h.who)));
}

export function buildPack(them: Deck, us: Deck | null, usName: string, map: MapData, F: ForecastFile, nooks: NookFile | null = null, more: More = {}): Pack {
  const evidence: Evidence[] = [], n: Record<string, number> = {};
  const add = (group: Group, phase: Phase | null, key: string, brief: string, text: string, chip: string, more: Partial<Evidence> = {}) => {
    const L = { them: 'T', you: 'Y', works: 'W', leans: 'L', out: 'X' }[group]; n[L] = (n[L] ?? 0) + 1;
    evidence.push({ id: `${L}${n[L]}`, key, group, phase, brief, text, chip, ...more, ...(group === 'you' ? { so: undefined } : {}) });   // what to expect is about them, never about you
  };
  const same = (t: string) => [t, t] as const;
  const said = (h: Habit, any = 'any team here') => `${h.k} of ${h.n} so far, expect ${pc(h.p)} next match (${any}: ${pc(h.usual)})${h.p - h.usual >= 0.08 ? ', clearly more than others' : ''}`;
  const SO: Partial<Record<Habit['kind'], (h: Habit) => string>> = {
    look: h => (h.out === lookSite(h) ? `Their utility there means ${h.out}.` : `Their utility there is a bluff more often than usual: expect ${h.out}.`), buy: h => `Set those rounds up for ${h.out} first.`, route: h => `Keep utility back for ${h.out}.`,
    hold: h => `Clear ${h.out} first on the retake.`, op: h => `Look for ${h.who} at ${h.out} first.`, start: h => `Look for ${h.who} at ${h.out} first.`, trap: h => `Clear ${h.out} on the way.`,
    smokeAtk: h => `When their first smoke goes up, look for ${h.who} at ${h.out}.`, smokeDef: h => `When their first smoke goes up, look for ${h.who} at ${h.out}.`, stand: h => `When they hit ${h.what}, look for ${h.who} at ${h.out}.`,
  };
  const of = (h: Habit, side: 'atk' | 'def'): Partial<Evidence> => ({ p: h.p, spot: { x: h.x, y: h.y, name: h.out }, seen: h.seen, side, ...(h.p - h.usual >= 0.08 ? { odd: (h.p - h.usual) / 0.08, so: SO[h.kind]!(h), vs: `${pc(h.p)}, others ${pc(h.usual)}` } : {}) });
  const habit = (group: 'them' | 'you', h: Habit) => {
    const T = group === 'them' ? 'they' : 'you', their = group === 'them' ? 'their' : 'your', key = `${h.kind}:${h.who ? `${h.who}:` : ''}${h.what}`, phase: Phase = group === 'you' ? 'mirror' : h.kind === 'hold' ? 'plant' : h.kind === 'smokeAtk' || h.kind === 'stand' ? 'defend' : h.who ? 'attack' : 'defend', chip = (s: string) => `${s} ${pc(h.p)}`;
    const often = `${h.p >= 0.7 ? 'usually' : h.p >= 0.5 ? 'more often than not' : h.p >= 0.35 ? 'often' : 'sometimes'}${h.p - h.usual >= 0.08 ? ', more than other teams' : ''}`, line = (what: string, end = said(h)) => [`${what}: ${often}.`, `${what}: ${end}.`] as const;
    if (h.kind === 'buy') add(group, phase, key, ...line(`On ${buyName(h.what)}, ${T} plant ${h.out}`), chip(`${titleCase(h.what)}: ${h.out}`), of(h, 'atk'));
    else if (h.kind === 'look') add(group, phase, key, ...line(`When most of ${their} early utility goes toward ${lookSite(h)}, ${T} plant ${h.out}`), chip(`Utility ${lookSite(h)} → ${h.out}`), of(h, 'atk'));
    else if (h.kind === 'route') add(group, phase, key, ...line(`When ${T} hit ${h.what}, ${T} come in through ${h.out}`), chip(`Into ${h.what} by ${h.out}`), of(h, 'atk'));
    else if (h.kind === 'hold') add(group, phase, key, ...line(`After planting ${h.what}, ${their} most used spot is ${h.out}`, `expect ${pc(h.p)} of ${their} living players there (any team: ${pc(h.usual)})`), chip(`After ${h.what} plant: ${h.out}`), of(h, 'atk'));
    else if (h.kind === 'op') add(group, phase, key, ...line(`${h.who} takes the first Operator fight at ${h.out}`), chip(`${h.who} Op: ${h.out}`), of(h, 'def'));
    else if (h.kind === 'start') add(group, phase, key, ...line(`${h.who} (${titleCase(h.what)}) sets up at ${h.out} on defence`, said(h, 'usual for that agent')), chip(`${h.who}: ${h.out}`), of(h, 'def'));
    else if (h.kind === 'smokeAtk' || h.kind === 'smokeDef') {
      const side = h.kind === 'smokeAtk' ? 'attack' : 'defence', ts = h.seen.flatMap(q => q[4] ?? []).sort((a, b) => a - b), t = Math.max(0, Math.round((ts[ts.length >> 1] ?? 0) / 1000));
      add(group, phase, key, ...line(`${h.who} throws the first smoke (${abilityName(h.what)}) from ${h.out} on ${side}`, `${said(h, 'usual')}. ${t > 1 ? `Mostly around ${t} s into the round` : 'Usually up as the round starts'}`), chip(`${h.who} smokes from ${h.out}`), of(h, h.kind === 'smokeAtk' ? 'atk' : 'def'));
    } else if (h.kind === 'stand') add(group, phase, key, ...line(`When ${T} hit ${h.what}, ${h.who} is at ${h.out}`, said(h, 'any player')), chip(`${h.what} hit: ${h.who} ${h.out}`), of(h, 'atk'));
    else add(group, phase, key, ...line(`${h.who} puts the ${abilityName(h.what)} at ${h.out}`, said(h, 'usual')), chip(`${h.who} ${abilityName(h.what)}: ${h.out}`), of(h, 'def'));
  };

  // What the opponent does.
  add('them', 'attack', 'roster', ...same(`Their players: ${them.roster.map(p => `${p.name} (${titleCase(p.agent)})`).join(', ')}.`), 'Their agents');
  const team = (kind: Habit['kind'], keep: (h: Habit) => boolean) => them.habits.filter(h => h.kind === kind && h.n >= 5 && keep(h)).sort((a, b) => b.p - a.p).forEach(h => habit('them', h));
  team('look', h => lookSite(h) != null && h.out === lookSite(h) && h.p >= 0.5); team('buy', h => h.what === 'full' || h.what === 'pistol' || h.p >= 0.5); team('route', h => h.n >= 8); team('hold', h => h.n >= 12);
  const odd = (t: Trait, step: number, so: string, num: (v: number) => string = pc): Partial<Evidence> => { const s = them.style[t]; return s?.stands ? { odd: Math.abs(s.value - s.usual) / step, so, vs: `${num(s.value)}, others ${num(s.usual)}` } : {}; }, one = (v: number) => v.toFixed(1);
  const S = them.style, diff = (v: { value: number; usual: number }, by: number) => Math.abs(v.value - v.usual) >= by;
  if (S.hitTime) add('them', 'defend', 'pace', `They reach a site ${S.hitTime.stands === 'low' ? 'sooner than most teams' : 'at about the usual time'}.`, `They reach a site about ${Math.round(S.hitTime.value)} seconds into full-buy rounds (usual on this map: ${Math.round(S.hitTime.usual)}).`, `Hit at ~${Math.round(S.hitTime.value)} s`, { side: 'atk', ...odd('hitTime', 2, 'Be in place early: they come sooner than you are used to.', v => `${Math.round(v)} s`) });
  if (S.atkUtil && diff(S.atkUtil, 0.4)) add('them', 'defend', 'atkUtil', `Attacking, they use ${S.atkUtil.value > S.atkUtil.usual ? 'more' : 'less'} early utility than most teams.`, `Attacking, they use ${S.atkUtil.value.toFixed(1)} abilities in the first 15 seconds (usual: ${S.atkUtil.usual.toFixed(1)}).`, `${S.atkUtil.value > S.atkUtil.usual ? 'Heavy' : 'Light'} early utility`, { side: 'atk', ...odd('atkUtil', 0.4, S.atkUtil.value > S.atkUtil.usual ? 'They spend a lot before they hit.' : 'They keep utility for later in the round.', one) });
  const holders = them.habits.filter(h => h.kind === 'op' && them.roster.some(p => p.name === h.who)).sort((a, b) => b.n - a.n).slice(0, 2).map(h => `${h.who} in ${h.n} rounds`);
  if (S.operator) add('them', 'attack', 'opRate', `They have an Operator on defence ${S.operator.value - S.operator.usual >= 0.05 ? 'more often than' : S.operator.usual - S.operator.value >= 0.05 ? 'less often than' : 'about as often as'} most teams.${holders.length ? ` Here it was held by ${holders[0].split(' in ')[0]}.` : ''}`, `They have an Operator in ${pc(S.operator.value)} of full-buy defence rounds (usual on this map: ${pc(S.operator.usual)}).${holders.length ? ` Here it was held by ${holders.join(', ')}.` : ''}`, `Operator ${pc(S.operator.value)}`, { side: 'def', p: S.operator.value, ...odd('operator', 0.05, S.operator.value > S.operator.usual ? 'Plan your first steps as if the Operator is there.' : 'Expect to meet an Operator less often than usual.') });
  if (S.defUtil && diff(S.defUtil, 0.4)) add('them', 'attack', 'defUtil', `Defending, they use ${S.defUtil.value > S.defUtil.usual ? 'more' : 'less'} early utility than most teams.`, `Defending, they use ${S.defUtil.value.toFixed(1)} abilities in the first 15 seconds (usual: ${S.defUtil.usual.toFixed(1)}).`, `${S.defUtil.value > S.defUtil.usual ? 'Heavy' : 'Light'} early defence utility`, { side: 'def', ...odd('defUtil', 0.4, S.defUtil.value > S.defUtil.usual ? 'They spend a lot in the first seconds.' : 'They keep utility for later in the round.', one) });
  for (const [t, q] of Object.entries(DIFFERENT) as [Trait, NonNullable<(typeof DIFFERENT)[Trait]>][]) {
    const s = S[t], way = s?.stands ? q[s.stands] : null, num = q.count ? one : pc; if (!s || !way) continue;
    add('them', q.phase, `trait:${t}`, way[0], q.text(num(s.value), num(s.usual)), `${way[1]} ${num(s.value)}`, { side: q.side, ...odd(t, q.step, way[2], num) });
  }
  for (const [job, j] of Object.entries(JOBS) as [Job, (typeof JOBS)[Job]][]) {
    const r = them.roles.filter(q => q.job === job).sort((a, b) => b.p - a.p)[0]; if (!r) continue;
    add('them', j.phase, `job:${job}:${r.who}`, `${r.who} (${titleCase(r.agent)}) ${j.brief} more often than an even share.`, `${r.who} (${titleCase(r.agent)}) ${j.text.replace('{p}', pc(r.p))} (any player: ${pc(r.any)}).`, `${r.who} ${j.chip} ${pc(r.p)}`, { side: j.side, p: r.p, seen: r.seen, odd: (r.p - r.any) / 0.06, so: j.so(r.who), vs: `${pc(r.p)}, any player ${pc(r.any)}` });
  }
  const own = steady(them, 0.4); for (const h of own) habit('them', h);
  // Where a crosshair will be: from their set-up spot, the way fights usually go for anybody standing there. Their own past did not say it better.
  for (const h of own.filter(h => h.kind === 'start')) {
    const l = F.lines?.[them.map]?.def[h.out]; if (!l || l.p < 0.3) continue; const [a, , b] = l.m, way = l.to === h.out ? `stay inside ${h.out}` : `go toward ${l.to}`;
    add('them', 'attack', `aim:${h.who}`, `${h.who} sets up at ${h.out}: fights from there most often ${way}${l.to === h.out ? '' : `, so they stand at ${h.out} and most likely watch ${l.to}`}.`, `${h.who} sets up at ${h.out}: ${pc(l.p)} of all fights from there ${way}, mostly from ${a} to ${b} m.`, `${h.who} aims ${l.to}`, { side: 'def', p: l.p, spot: { x: l.x, y: l.y, name: h.out }, line: { x: l.x, y: l.y, tx: l.tx, ty: l.ty } });
  }
  const ways = (them.ways ?? []).map(w => ({ w, q: WAYS[w.id], far: Math.abs(w.value - w.usual) / WAYS[w.id].step })).sort((a, b) => b.far - a.far), room = { atk: 4, def: 4 };
  for (const { w, q, far } of ways) {
    const side = w.id.endsWith('Atk') ? 'atk' : 'def', say = q[w.stands!], num = (v: number) => (q.unit ? `${Math.round(v)} ${q.unit}` : pc(v)); if (num(w.value) === num(w.usual) || (q.unit === 'm' && far < 1) || room[side]-- <= 0) continue; const so = say[2].replace('{w}', w.who);
    add('them', side === 'atk' ? 'defend' : 'attack', `way:${w.who}:${w.id}`, `${side === 'atk' ? 'Attacking' : 'Defending'}, ${w.who} ${say[0]}.`, `${side === 'atk' ? 'Attacking' : 'Defending'}, ${w.who} ${q.what} ${q.unit ? `about ${num(w.value)} (others: ${num(w.usual)})` : `in ${num(w.value)} of their first fights (others: ${num(w.usual)})`}.`, `${w.who} ${say[1]}`, { side, odd: far, so: `${so[0].toUpperCase()}${so.slice(1)}.`, vs: `${/^peek/.test(w.id) ? 'walks into ' : ''}${num(w.value)}, others ${num(w.usual)}`, ...(/^smoke/.test(w.id) ? { seen: them.habits.find(h => h.kind === w.id && h.who === w.who)?.seen } : {}) });
  }

  // Corners they keep going back to on defence: only those that came back in later matches too (prep/mapcheck.ts).
  for (const r of nooks ? camps(nooks, them.team.id).slice(0, 3) : []) {
    const { s } = r, at = placeOf(s), who = r.mine!.who.find(([n, k]) => k >= r.n / 2 && them.roster.some(p => p.name === n))?.[0], [p, usual] = r.mine!.again!, near = s.see != null && s.see <= HIDDEN;
    add('them', 'attack', `camp:${at}`, `Defending, ${who ?? 'one of them'} often stays at ${at}, more than other teams do${near ? '; you only see that corner from close by' : ''}.`, `Defending, they stayed at ${at} for 5 seconds or more in ${r.n} of ${r.of} rounds${who ? `, mostly ${who}` : ''}: expect it in ${inTen(p)} matches (any team: ${inTen(usual)}).${near ? ` Walking up, you see it from ${s.see} m.` : ''}`, `Camps at ${s.out}`,
      { side: 'def', p, spot: { x: s.x, y: s.y, name: s.out }, seen: r.mine!.seen, odd: (p - usual) / 0.15, so: `Check ${s.out} before you walk past it.`, vs: `${pc(p)}, others ${pc(usual)}, once a match`, ...(s.tx == null ? {} : { line: { x: s.x, y: s.y, tx: s.tx, ty: s.ty! } }) });
  }

  // Characters: who they will most likely pick, how they open rounds and what they use more or less than others on the same one.
  const { people, used, check, after } = more, on = new Set(them.roster.map(p => p.name)), sites = [...new Set(map.callouts.filter(c => / Site$/.test(c.name)).map(c => c.name[0]))].sort();
  const here = (id: string, num: number) => them.games.findIndex(g => g.seriesId === id && g.gameNumber === num), film = (l: [number, number, number][], games: { id: string; n: number }[], x: number, y: number): Habit['seen'] => l.flatMap(([g, r, ms]) => { const i = here(games[g].id, games[g].n); return i < 0 ? [] : [[i, r, x, y, ms] as Habit['seen'][number]]; }).sort((a, b) => a[0] - b[0]);
  if (people && check) {
    const five = people.five.flatMap((p, who) => { const pick = on.has(p.name) ? next(p, them.map, check) : null; return pick ? [{ p, who, pick }] : []; }), sure = five.filter(q => q.pick.run >= 4).sort((a, b) => b.pick.run - a.pick.run);
    if (sure.length) { const ps = sure.map(q => pc(q.pick.p)); add('them', null, 'picks', `Most likely the same characters again here: ${sure.map(q => `${q.p.name} (${titleCase(q.pick.agent)})`).join(', ')}.`, `Most likely picks here: ${sure.map(q => `${q.p.name} ${titleCase(q.pick.agent)} (${q.pick.run} times in a row)`).join(', ')}. After that many, the same pick came again ${[...new Set([ps.at(-1), ps[0]])].join(' to ')} of the time in later matches.`, `Same picks: ${sure.length} of 5`); }
    if (used) for (const side of ['atk', 'def'] as const) five.flatMap(q => waysOf(used, { who: q.who, agent: q.pick.agent, side, phase: 'open' }).filter(opener).slice(0, 1).map(w => ({ ...q, w }))).sort((a, b) => b.w.k / b.w.of - a.w.k / a.w.of).slice(0, 2).forEach(({ p, pick, w }) => {
      const at = nearest(map.callouts, w.x, w.y), what = `${p.name} (${titleCase(pick.agent)}) opens ${side === 'atk' ? 'attack' : 'defence'} rounds with ${abilityName(w.ab)} from ${at}`;
      add('them', side === 'atk' ? 'defend' : 'attack', `open:${p.name}:${w.ab}`, `${what} more often than not.`, `${what}, ${WHEN.open(w.rel)}: ${w.k} of ${w.of} rounds so far. Openers counted that often came again in ${pc(check.first.late)} of the rounds of the next match.`, `${p.name} ${abilityName(w.ab)}: ${at}`, { side, p: check.first.late, spot: { x: w.x, y: w.y, name: at }, seen: film(w.seen, used.games, w.x, w.y) });
    });
    five.flatMap(({ p, who, pick }) => (p.characters.find(c => c.agent === pick.agent)?.use ?? []).filter(u => u.stands).map(u => ({ p, who, pick, u, far: Math.abs(u.expect - u.usual) }))).sort((a, b) => b.far - a.far).filter((q, i, l) => l.findIndex(z => z.p === q.p) === i).slice(0, 4).forEach(({ p, who, pick, u, far }) => {
      // Its rounds: where it was used then, or used later instead.
      const up = u.expect > u.usual, phase = up ? u.phase : u.phase === 'open' ? 'in' : null, uses = used && phase ? waysOf(used, { who, agent: pick.agent, side: u.side, phase }).filter(w => w.ab === u.ab) : [], rounds = uses.flatMap(w => film(w.seen, used!.games, w.x, w.y)).sort((a, b) => a[0] - b[0]).filter((q, i, l) => l.findIndex(z => z[0] === q[0] && z[1] === q[1]) === i);
      const what = `${p.name} (${titleCase(pick.agent)}) uses ${abilityName(u.ab)} ${THEN[u.side][u.phase]}`;
      add('them', u.phase === 'after' ? 'plant' : u.side === 'atk' ? 'defend' : 'attack', `use:${p.name}:${u.ab}`, `${what} ${up ? 'more' : 'less'} often than others with the same character.`, `${what} ${up ? 'more' : 'less'} often than others with the same character: expect ${pc(u.expect)} of the time (others: ${pc(u.usual)}).`, `${p.name} ${abilityName(u.ab)} ${pc(u.expect)}`, { side: u.side, odd: far / 0.1, so: up ? `Expect ${abilityName(u.ab)} from ${p.name} ${THEN[u.side][u.phase]}.` : `${p.name} may still have ${abilityName(u.ab)} later: it comes less often ${THEN[u.side][u.phase]}.`, vs: `${pc(u.expect)}, others ${pc(u.usual)}`, ...(rounds.length ? { seen: rounds } : {}) });
    });
  }
  // What they throw at a planted spike, from where. Only counted, next to what is known about when such a throw comes down.
  const lobs = after ? sites.flatMap(site => { const of = plantsOf(after, { team: them.team.id, site, last: 16 }), top = places(after, of).find(p => p.ab !== 'nanoswarm' && new Set(p.seen.map(q => `${q[0]}:${q[1]}`)).size >= 3 && p.who.some(([w, k]) => k >= 2 && on.has(w))); return top ? [{ site, top, plants: of.length }] : []; }) : [];
  if (after) for (const { site, top, plants } of lobs) {
    const at = nearest(map.callouts, top.x, top.y), [who, times] = top.who.find(([w]) => on.has(w))!, rounds = new Set(top.seen.map(q => `${q[0]}:${q[1]}`)).size, [tx, ty] = top.show.spike;
    add('them', 'plant', `throw:${site}`, `After planting ${site}, they have thrown ${abilityName(top.ab)} at the spike from ${at} (${who}).`, `After planting ${site}, they threw ${abilityName(top.ab)} at the spike from ${at} in ${rounds} of ${plants} rounds (${who} ${times === 1 ? 'once' : times === 2 ? 'twice' : `${times} times`}).`, `${abilityName(top.ab)} on ${site}: ${at}`, { side: 'atk', spot: { x: top.x, y: top.y, name: at }, line: { x: top.x, y: top.y, tx, ty }, seen: film(top.seen, after.games, top.x, top.y) });
  }
  // A nanoswarm lies there before anybody starts the defuse: another thing to look for.
  if (after) for (const site of sites) {
    const of = plantsOf(after, { team: them.team.id, site, last: 16 }), ok = new Set(of), l = after.throws.filter(t => ok.has(t.p) && t.on && t.ab === 'nanoswarm' && on.has(after.games[after.plants[t.p].g].names[t.s])), rounds = new Set(l.map(t => t.p)), by = new Map<string, number>(); for (const p of rounds) { const q = after.plants[p]; for (const n of new Set(l.filter(t => t.p === p).map(t => after.games[q.g].names[t.s]))) by.set(n, (by.get(n) ?? 0) + 1); }
    const who = [...by].sort((a, b) => b[1] - a[1])[0]; if (!who || rounds.size < 3 || rounds.size / of.length < 0.15) continue; const last = after.plants[l.at(-1)!.p];
    add('them', 'plant', `swarm:${site}`, `After planting ${site}, they have often had a Nanoswarm waiting at the spike (${who[0]}).`, `After planting ${site}, they had a Nanoswarm at the spike in ${rounds.size} of ${of.length} rounds (${who[0]} in ${who[1]}).`, `Nanoswarm at ${site} spike`, { side: 'atk', spot: { x: last.x, y: last.y, name: `${site} spike` }, seen: film(l.filter((t, i) => l.findIndex(u => u.p === t.p) === i).map(t => { const q = after.plants[t.p]; return [q.g, q.n, q.at + Math.max(0, t.went ?? t.t)]; }), after.games, last.x, last.y) });
  }
  if (after && lobs.length) { const { land: l, stay: s, worth: v } = after.check, t = (x: number) => x.toFixed(1); add('works', 'plant', 'land', 'A throw at the spike comes down a few seconds after the defuse is started, and it hurts far less often when the defuser has let go by then.', `Once a defuse is started, a throw at the spike comes down about ${t(l.middle)} seconds later (mostly ${t(l.early)} to ${t(l.late)}). It hurt a defender in ${pc(s.hurt / s.on)} of cases with the defuser still on it, in ${pc(s.offHurt / s.off)} after they had let go. Attackers won ${pc(v.won)} of the rounds with such a throw, ${pc(v.usual)} without.`, `Throw lands after ~${Math.round(l.middle)} s`, { side: 'def' }); }

  // The map itself: the usual ways into each site.
  for (const [site, ways] of Object.entries(F.routes[them.map] ?? {})) if (ways.length > 1) {
    const at = ways.slice(0, 2).map(w => map.callouts.find(c => c.name === w.out)).filter(c => c != null);
    add('works', 'attack', `ways:${site}`, `Most used ways into ${site} by all teams: ${ways.slice(0, 2).map(w => w.out).join(', then ')}.`, `Most used ways into ${site} by all teams: ${ways.slice(0, 3).map(w => `${w.out} (${pc(w.p)})`).join(', ')}.`, `Ways into ${site}`, at[0] ? { spot: { x: at[0].x, y: at[0].y, name: at[0].name } } : {});
  }
  // What works, what leans, and what was thrown out.
  for (const p of F.advice?.plays ?? []) {
    const group: Group = p.verdict === 'holds' ? (p.early > 0 ? 'works' : 'out') : p.early > 0 && p.late > 0 && (p.verdict === 'unproven' || p.outcome) ? 'leans' : 'out';
    add(group, p.at === 'plant' ? 'plant' : p.side === 'atk' ? 'attack' : 'defend', `play:${p.id}`, `${p.at !== 'plant' ? '' : p.side === 'def' ? 'When you retake: ' : 'When you planted: '}${p.name}: ${group === 'works' ? 'works' : group === 'leans' ? (p.outcome === 'fight' ? 'wins more of those fights, but winning more rounds with it is not proven' : p.outcome ? 'a first death is traded far more often, but winning more rounds with it is not proven' : 'looks useful, not proven') : 'tested, made no difference'}.`,
      `${p.name}: ${sg(p.early)} points of ${p.outcome === 'fight' ? 'fight' : p.outcome ? 'trade' : 'win'} chance in earlier matches, ${sg(p.late)} in later ones (${p.step}).${p.won ? ` Rounds won: ${sg(p.won.early)} and ${sg(p.won.late)}, not proven.` : group === 'leans' ? ' Not proven.' : group === 'out' ? ' No reliable effect.' : ''}`,
      group === 'out' ? p.name : `${p.name} ${sg(p.early)} / ${sg(p.late)}`, { side: p.side });
  }

  // What the opponent can read in you.
  if (us) {
    const line = (f: (agent: string) => string) => `Your players: ${us.roster.map(p => `${p.name} (${titleCase(p.agent)}${f(titleCase(p.agent))})`).join(', ')}.`;
    add('you', null, 'roster', line(a => { const l = KITS[a]; return l ? `, ${AGENTS[a]}: ${l.map(t => `${t.name} = ${t.does}`).join('; ')}` : ''; }), line(() => ''), 'Your agents');
    const mine = [...us.habits.filter(h => (h.kind === 'look' || h.kind === 'buy' || h.kind === 'route') && h.n >= 8 && (h.kind !== 'look' || lookSite(h) != null) && h.p >= 0.4), ...steady(us, 0.4)], own = mine.filter(h => h.p - h.usual >= 0.08);
    // Nothing of your own that stands out is good news: show the steadiest shared habits instead.
    if (own.length) own.sort((a, b) => b.p + 2 * (b.p - b.usual) - (a.p + 2 * (a.p - a.usual))).slice(0, 6).forEach(h => habit('you', h));
    else mine.sort((a, b) => b.p - a.p).slice(0, 2).forEach(h => habit('you', h));
  }
  // Where their Operator will be: an old place says little about the next match, so this leans on where everybody's stands.
  if (more.stood) {
    const [a, ...rest] = more.stood.places, often = a.p >= 0.5 ? 'more often than not' : a.p >= 0.35 ? 'often' : 'sometimes', at = (p: (q: typeof a) => string) => rest.map(p).join(' or ');
    add('them', 'attack', 'opAt', `When they have the Operator on defence, expect it at ${a.name} as the round starts: ${often}.${rest.length ? ` Check ${rest.map(q => q.name).join(' and ')} too.` : ''}`, `As the barriers drop, expect their Operator at ${a.name} (${pc(a.p)})${rest.length ? `, ${at(q => `${q.name} (${pc(q.p)})`)}` : ''}. Any team's Operator is at ${a.name} in ${pc(a.usual)} of rounds.`, `Operator at ${a.name} ${pc(a.p)}`,
      { side: 'def', p: a.p, spot: { x: a.x, y: a.y, name: a.name }, seen: more.stood.seen.flatMap(([g, k, r]) => { const i = here(g, k); return i < 0 ? [] : [[i, r, a.x, a.y, 3000] as Habit['seen'][number]]; }).sort((p, q) => p[0] - q[0]) });
  }
  const behind = (l: Stood['seen'], x = 0, y = 0) => l.flatMap(([g, k, r]) => { const i = here(g, k); return i < 0 ? [] : [[i, r, x, y, 3000] as Habit['seen'][number]]; }).sort((p, q) => p[0] - q[0]);
  // How often a team buys an Odin came back in later matches when it was this far from the others (prep/utility.ts).
  if (more.odin && more.odin.p - more.odin.usual < 0.1) { const less = more.odin.usual - more.odin.p >= 0.1; add('them', 'attack', 'odin', `When you attack, an Odin is ${less ? 'less likely than against other teams' : 'no more likely than against other teams: do not prepare for it specially'}.`, `On full buys, expect an Odin in ${pc(more.odin.p)} of their defence rounds (other teams ${pc(more.odin.usual)}).`, `Odin ${pc(more.odin.p)}`, { side: 'def', p: more.odin.p, seen: behind(more.odin.seen) }); }
  else if (more.odin) { const { p, usual, who, sure, at, seen } = more.odin, first = at.length ? ` Look for it at ${at.join(' and ')} as the round starts.` : ''; add('them', 'attack', 'odin', `When you attack, expect an Odin: they buy one on defence more often than other teams${!who ? '' : sure ? `, and ${who} most likely carries it` : `, and ${who} has had it most often`}.${first}`, `On full buys, expect an Odin in ${pc(p)} of their defence rounds (other teams ${pc(usual)})${!who ? '' : sure ? `. ${who} most likely has it` : `. ${who} has had it most often so far`}.${first}`, `Odin ${pc(p)}`, { side: 'def', p, seen: behind(seen) }); }
  // Getting past the trap to expect most: what your five can throw, one thing each, and what lands on it with other agents. No throw is proven to win more; staying close is proven to trade more.
  if (more.past && us) {
    const { ab, agent, name, x, y, p, throws, traded, seen } = more.past, five = new Map(us.roster.map(q => [q.agent, q.name])), often = throws.filter(t => t.k >= 5), own = often.filter(t => five.has(t.agent)).sort((a, b) => Number(b.lands) - Number(a.lands) || b.k - a.k).filter((t, i, l) => l.findIndex(o => o.agent === t.agent) === i).slice(0, 2), other = own.some(t => t.lands) ? undefined : often.find(t => t.lands && !five.has(t.agent));
    const say = (n: boolean) => [...own.map(t => `${t.lands ? 'throw' : 'send'} ${five.get(t.agent)}'s ${abilityName(t.ab)} from ${t.at} ${t.lands ? 'onto it' : 'in first'}${n ? ` (${t.teams} teams did)` : ''}`), ...(other && n ? [`with ${titleCase(other.agent)}, throw ${abilityName(other.ab)} from ${other.at} onto it${n ? ` (${other.teams} teams did)` : ''}`] : [])].join('; '), close = 'Go in with three or more close';
    if (own.length || other) add('them', 'attack', `past:${ab}`, `To get past their ${abilityName(ab)} at ${name}: ${own.length ? say(false) : 'none of your five has an ability that teams often throw at it'}.${traded ? ` ${close}, so that a death is traded.` : ''}`, `To get past their ${abilityName(ab)} at ${name} (expected there in ${pc(p)} of their ${titleCase(agent)} rounds): ${say(true)}.${traded ? ` ${close}: a death at a trap is then traded ${pc(traded[0])} of the time, against ${pc(traded[1])}.` : ''}`, `Past the ${abilityName(ab)}`, { side: 'def', p, spot: { x, y, name }, seen: behind(seen, x, y) });
  }
  const names = [...new Set([...them.roster, ...(us?.roster ?? [])].map(p => p.name).concat(them.habits.flatMap(h => h.who ?? []), (us?.habits ?? []).flatMap(h => h.who ?? [])))];
  return { us: usName, them: them.team.name.replace(/ \(\d+\)$/, ''), map: them.map, games: them.games.length, evidence, names, places: [...new Set(map.callouts.map(c => c.name))], five: (us?.roster ?? []).map(p => ({ name: p.name, agent: titleCase(p.agent) })) };
}

/** What sets this opponent apart, strongest first: one line per player and per kind of habit, so the list does not say one thing twice. */
export function different(K: Pack, most = 4): Evidence[] {
  const seen = new Set<string>();
  return K.evidence.filter(e => e.group === 'them' && e.odd != null && e.odd >= 1).sort((a, b) => b.odd! - a.odd!).filter(e => {
    const who = K.names.find(n => e.key.split(':').includes(n)), k = who ?? e.key.split(':').slice(0, e.key.startsWith('trait') ? 2 : 1).join(); return !seen.has(k) && !!seen.add(k);
  }).slice(0, most);
}

/** The evidence a question is about, by its words: instant, and all there is without a writer. Rare words count most. */
const SAME: [RegExp, string][] = [[/\b(?:op|awp|sniper)\b/g, 'operator'], [/\b(?:lurk\w*|flank\w*)/g, 'lurk'], [/\bpost-?plant/g, 'after plant'], [/\b(?:sentinel|setup|set-up)\w*/g, 'sets'], [/\b(?:eco|force)\w*/g, 'buys'], [/\b(?:trade|trading)\b/g, 'traded'], [/(?<!one )\b(?:entry|entries|duel\w*)|\b(?:goe?s?|going|runs?|walks?|enters?) in first\b|\bfirst (?:one )?(?:in|on (?:the )?site)\b/g, 'goes in first first fight'], [/\bretak\w*/g, 'retake after plant'], [/\b(?:rotat\w+|stack\w*)/g, 'move people early'], [/\b(?:fak(?:e|es|ing)|bluff\w*)\b/g, 'show another site first'], [/\bweak\w*/g, 'lost most often'], [/\b(?:clear|bypass|break)\w*(?: (?:through|out|up))?\b/g, 'past trap']];
const SKIP = new Set('player the and for are how what who when where why with they their them our you your should can could would will does did not this that from have has get gets into about against than then there most more often usually best way play team map round rounds match if we do is it in on at of to'.split(' '));
export function search(K: Pack, question: string, most = 4): Evidence[] {
  if (/\b(?:our|us|we)\b/i.test(question) && /\b(?:habits?|patterns?|read|predict\w*|scout\w*)\b/i.test(question)) return K.evidence.filter(e => e.group === 'you' && e.key !== 'roster').slice(0, most);   // about ourselves
  const words = (s: string) => SAME.reduce((t, [a, b]) => t.replace(a, b), s.toLowerCase()).match(/[a-z0-9/]+/g)?.map(w => (w.length > 4 ? w.replace(/(?:ing|es|s)$/, '') : w)) ?? [];
  // About somebody: only lines that name them, or that match in other ways too. About what we should do: their habits come second.
  const who = K.names.filter(n => has(question, n) || (!SKIP.has(n.toLowerCase()) && has(question.toLowerCase(), n.toLowerCase()))), five = K.five.map(p => p.name), ours = who.length ? who.some(n => five.includes(n)) : /\b(?:should|we|us|our)\b/i.test(question) && !/\b(?:they|them|their)\b/i.test(question);
  const site = [...question.matchAll(/(?<![\w'])([A-C])(?![\w'])/g)].filter(q => q[1] !== 'A' || q.index > 0).map(q => q[1]), want = [...new Set(words(question))].filter(w => w.length > 2 && !SKIP.has(w) && !(site.length && /^(?:attack|defen[ds]|defenc|hit|take|push|enter|hold)$/.test(w)));   // with a site named, the side is not what tells lines apart
  const docs = K.evidence.map(e => ({ e, has: new Set(words(`${e.text} ${e.brief} ${e.chip} ${e.so ?? ''}${/^(?:trap|past):/.test(e.key) ? ' trap' : ''}`)) })), rare = (w: string) => Math.log(1 + docs.length / (1 + docs.filter(d => d.has.has(w)).length));
  const take = ours && /\b(?:take|attack|hit|enter|push|rush|execute|go)\b/i.test(question), any = want.some(w => docs.some(d => d.has.has(w)));
  return docs.map(({ e, has: own }) => { const hit = want.filter(w => own.has(w)).reduce((s, w) => s + rare(w), 0), at = site.some(s => new RegExp(`(?<!\\w)${s}(?!\\w)`).test(e.text)); const of = who.length > 0 && who.some(n => has(e.text, n)); return { e, s: ((e.key === 'roster' ? (ours && e.group === 'you' ? 0.8 : 0.4) : 1) * hit + (at && (hit || !any) ? (take && e.phase === 'attack' ? 2.2 : 1) : 0) + (hit && e.group === 'them' && !ours ? 0.3 : 0) + (of ? (e.key === 'roster' ? 1 : 1.2) : 0)) * (who.length ? (of ? 1 : 0.4) : ours && e.group === 'them' && !at ? 0.6 : 1) }; })
    .filter(q => q.s > 0.9).sort((a, b) => b.s - a.s).filter((q, _, l) => q.s >= l[0].s / 2 && !(ours && !who.length && !site.length && q.e.group === 'them' && l.filter(o => o.e.group !== 'them').length > 1)).slice(0, most).map(q => q.e);
}

// ---------- The plan without AI ----------
export function plainPlan(K: Pack): Plan {
  const E = K.evidence, by = (key: string) => E.find(e => e.key === key), all = (pre: string, g: Group = 'them') => E.filter(e => e.group === g && e.key.startsWith(pre)), calls: Call[] = [];
  const cite = (...es: (Evidence | undefined)[]) => es.filter(e => e != null).map(e => e.id), play = (id: string) => by(`play:${id}`);
  const works = (id: string) => (play(id)?.group === 'works' ? play(id) : undefined);
  const put = (phase: Phase, title: string, act: string, why: string, ...es: (Evidence | undefined)[]) => { const c = cite(...es); if (c.length) calls.push({ phase, title, do: act, why, cites: c }); };
  // Which of your five carries something for the job: the first of each, in the order of the sorts asked for.
  const own5 = E.find(e => e.group === 'you' && e.key === 'roster'), hand = (word: 'and' | 'or', ...sorts: Sort[]) => {
    const l = sorts.flatMap(s => K.five.flatMap(p => (KITS[p.agent] ?? []).filter(t => t.sort === s).map(t => ({ who: p.name, name: t.name })))).filter((t, i, a) => a.findIndex(u => u.who === t.who) === i).slice(0, 3).map(t => `${t.who}'s ${t.name}`);
    return l.length > 1 ? `${l.slice(0, -1).join(', ')} ${word} ${l.at(-1)}` : l[0] ?? '';
  };
  const looks = all('look:'), routes = all('route:'), full = by('buy:full'), pistol = by('buy:pistol'), site = (e: Evidence) => e.spot!.name, routeTo = (s: string) => routes.find(r => r.key === `route:${s}`);

  if (looks.length) put('defend', 'Read where their utility goes', `Call out where most of their early utility lands. ${looks.map(l => `Toward ${site(l)}: expect ${site(l)}.`).join(' ')} Get that side's utility ready, but keep your setup.`,
    `Their utility gives the site away before they commit.${play('rotate')?.group === 'out' ? ' Moving extra defenders there early did not win teams more rounds.' : ''}`, ...looks.slice(0, 3), play('rotate')?.group === 'out' ? play('rotate') : undefined);
  const main = full ? routeTo(site(full)) : routes[0], way = main?.spot?.name;
  const stall = hand('and', 'stall', 'flash');
  if (works('arrive') || works('near')) put('defend', way ? `Break the hit at ${way}` : 'Break the hit as it arrives', `Hold ${stall || 'utility'} back for the moment they show${way ? ` at ${way}` : ''}, and keep a second defender close enough to fight with the first.`,
    `Utility used as the hit arrives and one more body nearby both held up in earlier and later matches. Utility spent there early did not.`, main, by('pace'), works('arrive'), works('near'), play('soon')?.group === 'out' ? play('soon') : undefined, stall ? own5 : undefined);
  if (pistol && pistol.p! >= 0.45) put('defend', `Pistol: lean ${site(pistol)}`, `Set the pistol round up for ${site(pistol)} first.`, 'Their pistol rounds go there more than anywhere else.', pistol, routeTo(site(pistol)));

  const meet = hand('or', 'flash', 'recon', 'stall');
  if (works('stillDef') || works('usedDef')) put('defend', 'Make them walk into you', `${works('stillDef') ? 'Stand still for the first fight and let them come. ' : ''}${works('usedDef') ? `Have ${meet || 'an ability'} ready to use on them just before it.` : ''}`.trim(),
    `Both went with more rounds won, in earlier and in later matches.${play('backDef')?.group === 'out' ? ' Moving to a new spot after you showed one made no difference.' : ''}`.replace(/^Both/, works('stillDef') && works('usedDef') ? 'Both' : 'It'), works('stillDef'), works('usedDef'), play('backDef')?.group === 'out' ? play('backDef') : undefined, works('usedDef') && meet ? own5 : undefined);
  const same = (l: Evidence[], f: (e: Evidence) => string) => [...new Set(l.map(f))].map(k => l.filter(e => f(e) === k));
  const stands = all('stand:').slice(0, 3), smokeA = all('smokeAtk:')[0];
  if (stands.length || smokeA) put('defend', 'Know where they stand in a hit', `${same(stands, e => `${e.key.split(':')[2]}|${e.spot!.name}`).map(l => `When they hit ${l[0].key.split(':')[2]}, look for ${and(l.map(e => e.key.split(':')[1]))} at ${l[0].spot!.name}.`).join(' ')}${smokeA ? ` Their first smoke comes from ${smokeA.key.split(':')[1]} at ${smokeA.spot!.name}.` : ''}`.trim(),
    'These places are their own habit, not just what everyone does here.'.replace(/^.*$/, q => (stands.length ? q : 'It has come from there often enough to plan for.')), ...stands, smokeA);

  // Who comes first and who comes late: the part of the plan that is about these five players and nobody else.
  const job = (j: Job) => all(`job:${j}:`)[0], named = (e: Evidence) => e.key.split(':')[2], first = job('duelAtk') ?? job('entry'), far = job('far'), late = far && (!first || named(far) !== named(first)) ? far : undefined;
  if (first || late) put('defend', first ? `Expect ${named(first)} first` : `Watch for ${named(late!)} behind you`, [first && `Meet ${named(first)} with two players, not one.`, late && `If ${named(late)} is not in the hit, keep somebody watching behind you.`].filter(Boolean).join(' '),
    `${[first && `${named(first)} ${first.key.startsWith('job:entry') ? 'is the first one on the site' : 'is in their first fight'} more often than an even share`, late && `${named(late)} lurks more often than others`].filter(Boolean).join(', and ')}.`, first, late, first && works('near'));

  // How they open rounds, and what they use more than others with the same character.
  const abilities = (phase: Phase) => {
    const open = all('open:').filter(e => e.phase === phase), more = all('use:').filter(e => e.phase === phase && e.brief.includes('more often')).slice(0, 2); if (!open.length && !more.length) return;
    put(phase, open.length ? 'Know what opens the round' : 'Expect these abilities', [...open.map(e => `Expect ${e.key.split(':')[1]}'s ${abilityName(e.key.split(':')[2])} from ${e.spot!.name}${/before the barriers/.test(e.text) ? ' before the barriers drop' : ' in the first seconds'}.`), ...more.map(e => e.so!)].join(' '),
      [open.length && 'They have opened more than half of their rounds here that way.', more.length && 'They use these more often than others with the same character, and such differences mostly held in later matches.'].filter(Boolean).join(' '), ...open, ...more);
  };
  abilities('defend'); abilities('attack');

  const ops = all('op:'), rate = by('opRate');
  if (ops.length || (rate && rate.p! >= 0.25)) put('attack', ops[0] ? `Know ${ops[0].key.split(':')[1]}'s Operator spot` : 'Expect an Operator', `${ops[0] ? `Expect the first Operator fight at ${ops[0].spot!.name}. ` : ''}Nobody crosses it alone: fight it with a teammate close, or leave it.`,
    'With a teammate close, a first death is traded far more often. Utility on the Operator alone, or simply hitting the other site, did not win more rounds.', ops[0], rate, play('tradeAtk'), play('opUtil')?.group === 'out' ? play('opUtil') : undefined, play('offOp')?.group === 'out' ? play('offOp') : undefined);
  const hunter = job('duelDef');
  if (hunter && named(hunter) !== ops[0]?.key.split(':')[1]) put('attack', `${named(hunter)} looks for the first fight`, `Expect ${named(hunter)} first when you attack, and do not go in alone.`, `${named(hunter)} is in the first fight of their defence rounds more often than an even share.`, hunter, by('trait:push'), by('trait:earlyDef'), play('tradeAtk'));
  const starts = all('start:').slice(0, 3);
  if (works('empty')) put('attack', 'Count defenders, then pick the site', `Do not call the site before the round.${starts.length ? ` Check first for ${starts.map(s => `${s.key.split(':')[1]} at ${s.spot!.name}`).join(', ')}.` : ''} Hit where fewer of them are close.`,
    `Every defender fewer near the site helped.${play('weak')?.group === 'out' ? ' Picking the site a team lost most often before did not hold up.' : ''}`, works('empty'), ...starts, play('weak')?.group === 'out' ? play('weak') : undefined);
  const aims = all('aim:').slice(0, 3), smokeD = all('smokeDef:')[0];
  if (aims.length) put('attack', 'Stay out of their crosshairs', `${same(aims, e => e.spot!.name).map(l => { const to = l[0].text.match(/go toward (.+?), mostly/)?.[1]; return `${and(l.map(e => e.key.slice(4)))} at ${l[0].spot!.name}: the crosshair is most likely ${to ? `toward ${to}` : `on ${l[0].spot!.name} itself`}.`; }).join(' ')} Use ${meet || 'an ability'} on the place where they stand${aims.some(e => /most likely watch/.test(e.brief)) ? ', not where they look,' : ''} before you show.`,
    `Fights from these spots most often go that way, whoever holds them.${play('usedAtk')?.group === 'leans' ? ' An ability just before won more of the fights, though not provably more rounds.' : ''}`, ...aims, play('usedAtk')?.group === 'leans' ? play('usedAtk') : undefined, meet ? own5 : undefined);
  const corners = all('camp:'), dark = corners.filter(e => e.brief.includes('close by'));
  if (corners.length) put('attack', 'Clear where they camp', `Check these before you walk past: ${corners.map(e => e.key.slice(5)).join('; ')}.${dark.length ? ` You only see ${and(dark.map(e => e.spot!.name))} from close by, so nobody goes round the corner there alone.` : ''}`, 'They stay in these corners more than other teams do, and corners like these did come back in later matches.', ...corners, dark.length ? play('tradeAtk') : undefined);
  if (smokeD) put('attack', `Find ${smokeD.key.split(':')[1]} by the first smoke`, `When their first smoke goes up, look for ${smokeD.key.split(':')[1]} at ${smokeD.spot!.name}.`, 'It has come from there often enough to plan for.', smokeD, by(`way:${smokeD.key.split(':')[1]}:smokeDef`));
  const w = all('ways:', 'works');
  if (works('angles')) put('attack', 'Arrive from two sides, with space', `Enter from two directions at once and stay spread on the site.${w.length ? ` ${w.slice(0, 3).map(e => { const m = [...e.text.matchAll(/([A-Z][^,(:]+?) \(\d+%\)/g)].map(q => q[1].trim()); return `${e.key.slice(5)}: ${m[0]} with ${m[1]}.`; }).join(' ')}` : ''}`,
    'Wider angles and more space between teammates both held up in earlier and later matches.', works('angles'), works('gap'), ...w.slice(0, 3));
  const traps = all('trap:').slice(0, 3);
  if (traps.length) put('attack', 'Clear their traps on the way', `Expect ${traps.map(t => `${t.text.match(/puts the (.+?) at/)?.[1]} at ${t.spot!.name}`).join(', ')}.${play('offTrap')?.group === 'out' ? ' Clear them; do not give up the site because of them.' : ''}`, 'Each has come back to the same place often enough to plan for.', ...traps, play('offTrap')?.group === 'out' ? play('offTrap') : undefined);

  const holds = all('hold:');
  if (works('retake')) put('plant', 'Retake together, inside 20 seconds', `Start the retake fight early instead of waiting for the perfect setup.${holds.length ? ` Clear ${holds.map(x => `${x.spot!.name} on ${x.key.slice(5)}`).join(', ')} first.` : ''}`,
    'Retakes that began sooner won more, with the same players alive.', works('retake'), works('closer'), ...holds.slice(0, 3));
  const lobs = all('throw:');
  if (lobs.length) put('plant', 'Before you defuse, think of the throw', `Look for it from ${lobs.map(e => `${e.spot!.name} on ${e.key.slice(6)}`).join(', ')}. Start the defuse, listen for the throw, and let go before it comes down.`, 'They have thrown at the spike from there, and a throw hurts far less often when the defuser has let go. It saves health; it did not decide rounds by itself.', ...lobs, by('land'));
  const swarms = all('swarm:');
  if (swarms.length) put('plant', 'Look for a Nanoswarm at the spike', `Before anybody starts the defuse on ${and(swarms.map(e => e.key.slice(6)))}, look on the floor around the spike and shoot what you find.`, 'They have had one waiting there often enough to look every time.', ...swarms);
  if (play('out')?.group === 'leans') put('plant', 'Your plant: play it from distance', 'Give the spike space and make them come to you.', 'It leaned this way in both periods but is not proven, so treat it as a default, not a rule.', play('out'));

  const mine = E.filter(e => e.group === 'you' && e.key !== 'roster'), own = mine.filter(e => e.brief.includes('more than other teams'));
  if (mine.length && !own.length) put('mirror', 'You are hard to read here', 'Keep it that way: nothing to change before this match.', 'Your habits on this map look like everybody else’s, so scouting you tells them little.', ...mine);
  for (const e of own.slice(0, 3)) {
    const [kind, who] = e.key.split(':'), person = /^(?:op|start|trap|smokeAtk|smokeDef|stand)$/.test(kind);
    if (person) put('mirror', `${who} is easy to find`, `${kind === 'trap' ? `Move ${who}'s trap away from` : kind === 'stand' ? `When you hit ${e.key.split(':')[2]}, send ${who} somewhere other than` : kind.startsWith('smoke') ? `Throw ${who}'s first smoke from somewhere other than` : `Start ${who} somewhere other than`} ${e.spot!.name} in some rounds, first on the opening full buys.`, 'You do this more than other teams do, so anyone scouting you sees it.', e);
    else put('mirror', kind === 'look' ? `Your utility gives ${e.spot!.name} away` : kind === 'route' ? `They will wait at ${e.spot!.name}` : `Your ${who} rounds point to ${e.spot!.name}`, kind === 'look' ? `Send some early utility elsewhere too, so it says less about ${e.spot!.name}.` : kind === 'route' ? 'Use another way in on some hits.' : 'Go somewhere else on some of them.', 'You do this more than other teams do, so anyone scouting you sees it.', e);
  }

  const lead = looks[0] ?? full, op0 = ops[0];
  const idea = [`On defence, ${lead ? 'let their utility tell you the site, then break the hit as it arrives' : 'keep your setup and break the hit as it arrives'}.`, `On attack, ${op0 ? `respect the Operator at ${op0.spot!.name}, ` : ''}count defenders before choosing a site and come in from two sides.`, 'After any plant, act early and together.'].join(' ');
  return { writer: 'Built in', idea, calls };
}

// ---------- The checker ----------
const [FIRST, INFO, SMOKE, HOLD] = ['entry', 'info', 'smokes', 'flank'];
const AGENTS: Record<string, string> = {
  Iso: FIRST, Jett: FIRST, Neon: FIRST, Phoenix: FIRST, Raze: FIRST, Reyna: FIRST, Waylay: FIRST, Yoru: FIRST,
  Breach: INFO, Fade: INFO, Gekko: INFO, 'KAY/O': INFO, Skye: INFO, Sova: INFO, Tejo: INFO,
  Astra: SMOKE, Brimstone: SMOKE, Clove: SMOKE, Harbor: SMOKE, Miks: SMOKE, Omen: SMOKE, Viper: SMOKE,
  Chamber: HOLD, Cypher: HOLD, Deadlock: HOLD, Killjoy: HOLD, Sage: HOLD, Veto: HOLD, Vyse: HOLD,
};
/** Words for advice that was tested. If the data threw it out, a call may only mention it to say no. */
const TESTED: [RegExp, string, string][] = [[/\bfak(?:e|es|ing)\b/i, 'fake', 'faking'], [/\bsplit(?:s|ting)?\b/i, 'split', 'splitting'], [/\b(?:rush(?:es|ed|ing)?\b|fast hit|hit fast|early hit)/i, 'fast', 'hitting fast'], [/\b(?:stack|over-?rotate|(?:rotat\w+|mov(?:e|ing))\b[^.!?;]{0,30}\bearly)/i, 'rotate', 'moving people early'], [/\bpush (?:up|out|early)/i, 'push', 'pushing early'], [/\bweak(?:er|est)? (?:site|side)/i, 'weak', 'hitting their weak site']];
const LEANS: [string, RegExp][] = [['out', /\b(?:from (?:a )?distance|15 ?m|fifteen|(?:long|distan)\w*[ -](?:range|distance|plays?))/i], ['apart', /\bdifferent spots/i]];
const WORDS: Record<string, string> = { five: '5', eight: '8', ten: '10', twelve: '12', fifteen: '15', twenty: '20', 'twenty-five': '25', thirty: '30', forty: '40', fifty: '50', sixty: '60' };
const NO = /(?:\bdon['’]t|\bdo not|\bnot\b|\bnever\b|\bno\b|\bskip\b|\bwithout\b|\binstead of\b|\brather than\b|\bavoid\b|\bstop\b)[^.!?;]{0,40}$/i;
/** How people call the opponent: the first word, unless that is an ordinary one ("the luizas", "Team Liquid"). */
const short = (K: Pack) => (/^(?:the|team)$/i.test(K.them.split(' ')[0]) ? K.them : K.them.split(' ')[0]);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const has = (text: string, name: string) => new RegExp(`(?<![\\w/])${esc(name)}(?![\\w/])`).test(text);
/** Does it speak of this ability? Several are ordinary words too: "Seize the site" at the start of a sentence is not Fade's Seize. */
const uses = (part: string, ability: string) => new RegExp(`(?<![\\w/])(?<!^\\s*)${esc(ability)}s?(?![\\w/])|^\\s*${esc(ability)}s?(?![\\w/])(?! (?:the|an?|them|their|your|it|every|[A-C])\\b)`).test(part);
/** Thrown at somebody: a smoke is the exception, it belongs where they look. */
const THROWN = Object.values(KITS).flat().filter(t => t.sort && /^(?:flash|recon|stall)$/.test(t.sort)).map(t => t.name);
const sentences = (s: string) => s.split(/[.!?;](?:\s|$)/), carried = (agent: string) => (KITS[agent] ?? []).map(t => t.name).join(', ');
/** What the fact checker lets pass but a player cannot act on: one of yours "uses utility", and nobody says which. Asked for once more when a plan is written. */
export function vague(K: Pack, c: Pick<Call, 'title' | 'do'>): string[] {
  if ([...OWNERS.keys()].some(a => uses(c.do, a))) return [];
  const who = sentences(c.do).filter(s => /\b(?:utility|abilit(?:y|ies)|flash(?:es)?|smokes?|stuns?|molly|recon)\b/i.test(s)).flatMap(s => K.five.filter(p => has(s, p.name)))[0];
  return who ? [`does not say which ability: ${who.name} plays ${who.agent} and has ${carried(who.agent)}`] : [];
}

/** Evidence for a place, a number or one of our players that a call mentions but forgot to cite, where only one line can be meant. */
export function complete(K: Pack, c: Call, phase: Phase | null): string[] {
  const cites = new Set(c.cites.filter(id => K.evidence.some(e => e.id === id))), text = `${c.title}. ${c.do} ${c.why}`, pool = K.evidence.filter(e => e.group !== 'out' && (!phase || e.phase === phase || e.phase == null));
  const said = (f: (e: Evidence) => boolean) => [...cites].some(id => f(K.evidence.find(e => e.id === id)!)), find = (f: (e: Evidence) => boolean) => { if (said(f)) return; const l = pool.filter(f), them = l.filter(e => e.group === 'them'); if (l.length === 1) cites.add(l[0].id); else if (them.length === 1) cites.add(them[0].id); };
  for (const p of K.places) if (has(text, p) && !/ Site$/.test(p)) find(e => has(e.brief, p));
  for (const q of text.matchAll(/\d+ ?(?:[ms]|seconds)\b/g)) find(e => new RegExp(`\\b${parseInt(q[0], 10)} ?[ms]\\b`).test(e.brief));
  const own = K.evidence.find(e => e.group === 'you' && e.key === 'roster'); if (own && K.names.some(n => has(text, n) && has(own.text, n))) cites.add(own.id);
  return [...cites];
}

/** Everything in a call that its own evidence does not back up. Empty means it passes. It checks numbers, players, agents and places, not the reasoning. */
export function problems(K: Pack, c: Pick<Call, 'title' | 'do' | 'why' | 'cites'> & { phase?: Phase }): string[] {
  const cited = c.cites.map(id => K.evidence.find(e => e.id === id)), bad: string[] = [];
  if (!c.cites.length) return ['cites no evidence'];
  const ghosts = c.cites.filter((_, i) => !cited[i]); if (ghosts.length) bad.push(`cites evidence that does not exist (${ghosts.join(', ')})`);
  const proof = cited.map(e => (e ? `${e.text}\n${e.brief}` : '')).join('\n'), all = `${c.title}. ${c.do} ${c.why}`; let text = all;
  const teams = [K.them, K.us].flatMap(t => [t, ...t.split(' ').filter(w => /\d/.test(w))]); for (const t of teams) text = text.replace(new RegExp(`(?<![\\w/])${esc(t)}(?![\\w/])`, 'g'), '·');   // G2 and 100 Thieves are names, not numbers
  for (const n of [...K.names].sort((a, b) => b.length - a.length)) if (has(text, n)) { if (!has(proof, n)) bad.push(`names ${n}, who is not in the cited evidence`); text = text.replace(new RegExp(`(?<![\\w/])${esc(n)}(?![\\w/])`, 'g'), '·'); }
  for (const a of Object.keys(AGENTS)) if (has(text, a) && !has(proof, a)) bad.push(`names ${a}, who is not in the cited evidence`);
  for (const p of [...K.places].sort((a, b) => b.length - a.length)) if (has(text, p)) { if (!has(proof, p) && !/ Site$/.test(p)) bad.push(`mentions ${p}, which is not in the cited evidence`); text = text.replaceAll(p, / Site$/.test(p) ? `${p[0]}·` : '·'); }
  for (const q of text.matchAll(/(?<![\w/])([A-C] (?!Site)[A-Z][a-z]+)/g)) if (!/^A /.test(q[1]) || !/(?:^|[.!?:] )$/.test(text.slice(0, q.index))) bad.push(`mentions ${q[1]}, which is not a place on this map`);
  for (const q of text.matchAll(/(?<![\w/’'])([A-C])(?![\w/’'])/g)) if (!(q[1] === 'A' && /(?:^|[.!?:]\s)$/.test(text.slice(0, q.index))) && !has(proof, q[1])) bad.push(`talks about ${q[1]}, which the cited evidence does not`);
  for (const [w, v] of Object.entries(WORDS)) text = text.replace(new RegExp(`\\b${w}(?=[ -](?:seconds?|met(?:er|re)s?|percent|rounds?)\\b)`, 'gi'), v);
  const nums = new Set([...proof.matchAll(/\d+(?:\.\d+)?/g)].map(q => String(+q[0])));
  for (const q of text.matchAll(/\d+(?:[.:]\d+)?/g)) { const v = q[0].includes(':') ? String(+q[0].split(':')[0] * 60 + +q[0].split(':')[1]) : String(+q[0]); if (!nums.has(v)) bad.push(`uses ${q[0]}, which is not in the cited evidence`); }
  for (const [re, id, say] of TESTED) {
    const e = K.evidence.find(x => x.key === `play:${id}`); if (e?.group !== 'out') continue;
    for (const part of [c.title, c.do]) { const q = part.match(re); if (q && !NO.test(part.slice(0, q.index)) && !/\bno (?:reliable |real )?(?:difference|effect)\b|\bnot worth\b/i.test(part.slice(q.index))) bad.push(`recommends ${say}, which made no reliable difference`); }
  }
  for (const [id, re] of LEANS) if (K.evidence.find(x => x.key === `play:${id}`)?.group === 'leans') for (const part of [c.title, ...sentences(c.do)]) { const q = part.match(re), before = part.slice(0, q?.index).replace(/\bnot (?:yet |been )?proven\b/gi, ''); if (q && (NO.test(before) || /\b(?:ignore|forget|over)\b[^.!?;]{0,40}$/i.test(before))) bad.push('tells the team not to do something that leaned useful'); }
  // One of their players and a place in the same sentence: a single line of evidence has to say so.
  const own = K.evidence.find(e => e.group === 'you' && e.key === 'roster')?.text ?? '';
  // "avery at A Rafters or may2 at B Site" names two pairs: a name goes with the place right after it, and the others only have to belong to somebody there.
  for (const part of `${c.title}. ${c.do} ${c.why}`.split(/[.!?;,](?:\s|$)/)) {
    const who = K.names.filter(n => has(part, n) && !has(own, n)), where = K.places.filter(p => has(part, p)), ok = (n: string, p: string) => cited.some(e => e && has(e.text, n) && has(e.text, p));
    const next = (n: string, p: string) => { const from = part.indexOf(n) + n.length, to = part.indexOf(p, from); return to > 0 && ![...who, ...where].some(x => x !== p && has(part.slice(from, to), x)); };
    for (const n of who) for (const p of where) if (!ok(n, p) && (next(n, p) || !where.some(q => ok(n, q)) || !who.some(m => ok(m, p)))) bad.push(`puts ${n} and ${p} together, which no cited evidence does`);
  }
  // An ability in the wrong hands: one of yours named with it has to play a character that has it.
  const five = K.five.map(p => p.name);
  for (const part of sentences(all)) for (const [ability, agents] of OWNERS) {
    if (!uses(part, ability)) continue;
    const ours = K.five.filter(p => agents.includes(p.agent)), named = K.five.filter(p => has(part, p.name)), theirs = cited.some(e => e?.group === 'them' && !e.key.startsWith('past:') && uses(`: ${e.text}`, ability));
    if (cited.some(e => e?.key.startsWith('past:') && abilityName(e.key.slice(5)) === ability)) continue;   // the trap you want to get past
    const given = K.five.filter(p => !agents.includes(p.agent) && new RegExp(`(?<![\\w/])${esc(p.name)}(?:['’]s| (?:can |should |could |will )?(?:uses?|throws?|sends?|puts?|fires?)(?: (?:the|their|an?))?) ${esc(ability)}(?![\\w/])`).test(part));
    if (given.length && !ours.length) { bad.push(`gives ${ability} to ${given.map(p => `${p.name}, who plays ${p.agent} and has ${carried(p.agent)}`).join(' and ')}`); continue; }
    if (theirs && (!ours.length || /\b(?:they|their|them)\b/i.test(part) || K.names.some(n => !five.includes(n) && has(part, n)))) continue;
    if (!ours.length) bad.push(`uses ${ability}, which none of your players has`);
    else if (named.length && !named.some(p => ours.includes(p))) bad.push(`gives ${ability} to ${named.map(p => `${p.name}, who plays ${p.agent} and has ${carried(p.agent)}`).join(' and ')}; ${ability} belongs to ${ours.map(p => p.name).join(' and ')}`);
  }
  // An ability against a crosshair goes to where they stand. The place they watch is where your own players come from.
  for (const e of cited) { const to = e?.key.startsWith('aim:') && e.brief.match(/most likely watch (.+)\.$/)?.[1], at = e?.spot?.name; if (!to || !at) continue;
    for (const part of `${c.title}. ${c.do}`.split(/[.!?;](?:\s|$)/)) if (!/\b(?:on|in|your) defen[cs]e\b|\bthey (?:arrive|attack|hit)\b/i.test(part) && has(part, to) && !has(part, at) && !new RegExp(`\\bfrom ${esc(to)}`).test(part) && (/\b(?:abilit(?:y|ies)|utility|flash(?:es)?|blind(?:s|ing)?|grenades?|molly)\b/i.test(part) || THROWN.some(a => uses(part, a)))) bad.push(`sends an ability to ${to}, which is where they look: they stand at ${at}, so it has to go to ${at}`); }
  // A reason that talks about the opponent has to rest on something they do.
  if ((/\b(?:they|their)\b/i.test(c.why) || has(c.why, K.them) || has(c.why, short(K))) && !cited.some(e => e && (e.group === 'them' || e.group === 'you') && e.key !== 'roster')) bad.push('explains itself with a claim about the opponent but cites no habit of theirs');
  // Your own setup told as theirs: the sentence is about them, and only a habit of yours knows the place.
  if (c.phase !== 'mirror') for (const part of all.split(/[.!?;](?:\s|$)/)) if ((/\bthey\b/i.test(part) || has(part, short(K))) && !/\byou(?:rs?)?\b/i.test(part) && !K.names.some(n => has(part, n) && has(own, n)))
    for (const p of K.places) if (has(part, p) && cited.some(e => e?.group === 'you' && has(e.text, p)) && !cited.some(e => e && e.group !== 'you' && has(`${e.text} ${e.brief}`, p))) bad.push(`says of them what the evidence says of you (${p})`);
  const pace = K.evidence.find(e => e.key === 'pace'), slow = pace && !pace.brief.includes('sooner');
  for (const part of all.split(/[.!?;](?:\s|$)/)) if (slow && (/\bthey\b/i.test(part) || has(part, short(K))) && /\b(?:hits?|push(?:es)?|attacks?|commits?|rush(?:es)?|arrives?)\b[^,]{0,30}\b(?:early|fast|quick(?:ly)?)\b/i.test(part)) bad.push(`says they hit early, but the evidence says: ${pace.brief.replace(/\.$/, '')}`);
  if (c.phase === 'mirror' && !cited.some(e => e?.group === 'you' && e.key !== 'roster')) bad.push('is about your own habits but cites none');
  if (c.phase === 'mirror' && has(c.why, short(K)) && !/\b(?:can|could|may|might|will|would|if|lets?|helps?)\b/i.test(c.why)) bad.push(`claims ${K.them} already do something about your habits; say what they could do`);
  const sides = new Set(cited.flatMap(e => (e?.key.startsWith('play:') && e.side) || [])); if (sides.size > 1) bad.push('mixes advice for attacking with advice for defending');
  for (const q of all.matchAll(/(\d+) ?m(?:et(?:er|re)s?)? (?:apart|away|from)\b/g)) if (new RegExp(`within ${q[1]} m\\b`).test(proof)) bad.push(`says ${q[1]} m apart where the evidence says within ${q[1]} m`);
  const weak = all.match(/\bweak\w*/i); if (weak && !NO.test(all.slice(0, weak.index))) bad.push('calls something weak, which past results could not predict');
  if (/\b(?:he|she|him|his|hers?)\b/i.test(all)) bad.push('calls a player he or she; write "they" or the name');
  if (/\bguarantee|\bwill win\b|\bsecures? (?:the |a )?(?:wins?|rounds?|match)\b|can['’]t lose|\bfree (?:win|round)/i.test(all)) bad.push('promises a result');
  return [...new Set(bad)];
}

/** The summary the team reads first: a few plain sentences. Not a title, not every call again, not the model talking about its orders. */
export function goodIdea(s: string): boolean {
  const words = s.split(/\s+/).length, n = s.split(/(?<=[.!?])\s+/).length;
  return words >= 15 && words <= 75 && n >= 2 && n <= 5 && /[.!?]$/.test(s) && !/\b(?:prompt|evidence|summar\w*|cit(?:e|es|ed|ing)|instructions?|sentences?)\b/i.test(s);
}
/** The AI's summary if it is one and the evidence of its calls carries it, else the built-in summary. */
export const ideaFor = (K: Pack, s: string, calls: Call[]): string => goodIdea(s) && !problems(K, { title: '', do: s, why: '', cites: [...new Set(calls.flatMap(c => c.cites))] }).some(p => !p.startsWith('mixes')) ? s : plainPlan(K).idea;
