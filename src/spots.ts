// The words for "where does this player hold, aim, peek, smoke, go in": steps of a round, one line per spot, and whether
// a spot is the player's own habit or simply what the map makes everybody do (checked on later matches, prep/positions.ts).
import { type Deck, type Habit, type PlayerSpots, type SpotGroup, type SpotRow, type Step, type WayId } from './data.ts';
import { abilityName } from './habits.ts';

export type Side = 'atk' | 'def';
export const STEPS: Record<Side, [Step, string][]> = {
  def: [['start', 'Set-up'], ['aim', 'Crosshair'], ['peek', 'Peeks'], ['smoke', 'Smokes'], ['hit', 'When a site is hit']],
  atk: [['smoke', 'Smokes'], ['enter', 'Way in'], ['hit', 'As they hit'], ['aim', 'Crosshair'], ['peek', 'Peeks'], ['post', 'After the plant']],
};
const KIND: Partial<Record<`${Side} ${Step}`, Habit['kind']>> = { 'def start': 'start', 'def smoke': 'smokeDef', 'atk smoke': 'smokeAtk', 'atk hit': 'stand' };
/** Steps where a player's own past said more about the next match than the usual did. */
export const personal = (side: Side, step: Step): boolean => `${side} ${step}` in KIND;
export const WHAT: Record<`${Side} ${Step}`, string> = {
  'def start': 'Where they stand as the barriers drop.', 'def aim': 'Fights they took standing still: from where, toward where, and how far.', 'def peek': 'Fights they walked into: from where, and the area they peeked.', 'def smoke': 'Where they stood for the first smoke, which way they looked, and when.', 'def hit': 'Where they stand at the moment the other team reaches a site.',
  'atk start': '', 'atk smoke': 'Where they stood for the first smoke, which way they looked, and when.', 'atk enter': 'Where they were six seconds before the hit, and where they stood on the site.', 'atk hit': 'Where they stand at the moment their team reaches a site.', 'atk aim': 'Fights they took standing still: from where, toward where, and how far.', 'atk peek': 'Fights they walked into: from where, and the area they peeked.', 'atk post': 'Where they stand eight seconds after the plant.',
  'def enter': '', 'def post': '',
};
export const LIMITS: Partial<Record<Step, string>> = {
  aim: 'The data has no crosshair track. This is the line between both players at the first hit of each fight.', peek: 'The data has no crosshair track. This is the line between both players at the first hit of each fight.', smoke: 'Where the smoke lands is not in the data.',
};
const span = (r: SpotRow) => (r.m ? `, ${r.m[0] === r.m[2] ? r.m[0] : `${r.m[0]}–${r.m[2]}`} m` : '');
/** One spot in a line. */
export function rowText(step: Step, r: SpotRow): string {
  if (step === 'aim' || step === 'peek') return r.to === r.out ? `Inside ${r.out}${span(r)}` : `${r.out} → ${r.to}${span(r)}`;
  if (step === 'enter') return r.to === r.out ? r.out : `${r.out} → ${r.to}`;
  if (step === 'smoke') return `${r.out}, ${r.to === r.out ? '' : `toward ${r.to}, `}${(r.t ?? 0) > 1 ? `about ${r.t} s in` : 'as the round starts'}`;
  return r.out;
}
export const groupName = (side: Side, g: Pick<SpotGroup, 'step' | 'what' | 'n'>): string => {
  if (g.step === 'smoke') return `${abilityName(g.what)}, ${g.n} rounds`;
  if (g.step === 'enter' || g.step === 'hit') return `${side === 'atk' ? 'Hitting' : 'Defending'} ${g.what}, ${g.n} rounds`;
  if (g.step === 'post') return `After planting ${g.what}, ${g.n} rounds`;
  return g.step === 'start' ? `${g.n} rounds` : `${g.n} fights`;
};
/** The forecast for the next match, where there is one for this spot. */
export function forecastOf(deck: Pick<Deck, 'habits'>, p: Pick<PlayerSpots, 'name' | 'agent'>, side: Side, g: SpotGroup, r: SpotRow): Habit | undefined {
  const kind = KIND[`${side} ${g.step}`]; return kind && deck.habits.find(h => h.kind === kind && h.who === p.name && h.out === r.out && h.what === (kind === 'start' ? p.agent : g.what));
}
/** The one spot that stands for a player in a step: the most used one, over all groups seen at least five times. */
export function best(p: PlayerSpots, side: Side, step: Step, what = ''): { g: SpotGroup; r: SpotRow } | null {
  return p[side].filter(g => g.step === step && g.n >= 5 && (!what || g.what === what)).map(g => ({ g, r: g.rows[0] })).sort((a, b) => b.r.k - a.r.k)[0] ?? null;
}
const NAME: Record<WayId, [name: string, unit: '%' | 'm' | 's']> = {
  peekAtk: ['Walks into the first fight', '%'], peekDef: ['Walks into the first fight', '%'], rangeAtk: ['Distance of the first fight', 'm'], rangeDef: ['Distance of the first fight', 'm'], aloneAtk: ['Fights with nobody within 12 m', '%'], aloneDef: ['Fights with nobody within 12 m', '%'],
  usedAtk: ['An ability goes in just before', '%'], usedDef: ['An ability goes in just before', '%'], smokeAtk: ['First smoke', 's'], smokeDef: ['First smoke', 's'],
};
export const waysOf = (p: Pick<PlayerSpots, 'ways'>, side: Side) => p.ways.filter(w => w.id.endsWith(side === 'atk' ? 'Atk' : 'Def')).map(w => { const [name, unit] = NAME[w.id], f = (v: number) => (unit === '%' ? `${Math.round(100 * v)}%` : `${Math.round(v)} ${unit}`); return { name, own: f(w.value), usual: f(w.usual), stands: f(w.value) === f(w.usual) ? null : w.stands }; });
