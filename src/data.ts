// Shapes of the files prep/ writes into local-data/, and their loaders.
import type { After } from './after.ts';
import type { AgentsCheck, Characters, UsedFile } from './agents.ts';
import type { Said } from './ahead.ts';
import type { Flights } from './flight.ts';
import type { More } from './gameplan.ts';
import type { PlaybookCheck } from './playbook.ts';
import type { Stood, Utility, UtilityCheck } from './utility.ts';
import type { Moments } from './moments.ts';
import { unpack, unseen, type Block, type Net } from './net.ts';
export interface Callout { name: string; sup: string; x: number; y: number }
export interface MapView { xMul: number; yMul: number; xAdd: number; yAdd: number }
/** A piece of floor (rings in cm, outer ones and holes): level at `z`, a box that can be stood on, or sloping (z: null; plane: z = ax + by + c, else heights from the grid). */
export interface Region { k: 'floor' | 'box' | 'slope'; z: number | null; rings: [number, number][][]; plane?: [number, number, number] }
/** Something nobody can walk through. top: height of its upper side if shots went over it, null if it reaches up like a wall. */
export interface Solid { top: number | null; foot: number; ring: [number, number][]; round?: boolean }
/** A map as measured (prep/shape.ts). height: base64 Int16 per square, 10000 added, 0 is no floor. outline: rings around all floor; hull: around the outside of the walls; ropes: where people go straight up and down; sites: where the spike was planted. */
export interface Shape { x: number; y: number; cell: number; w: number; h: number; height: string; regions: Region[]; solids: Solid[]; outline: [number, number][][]; hull: [number, number][][]; ropes?: [x: number, y: number, from: number, to: number][]; sites?: { name: string; ring: [number, number][] }[] }
export interface MapData { shape?: Shape;
  map: string; cell: number; bounds: { min: { x: number; y: number }; max: { x: number; y: number } };
  w: number; h: number; density: string; callouts: Callout[]; view: MapView | null;
}
export interface Cast { t: number; s: number; ab: string; sl: string; x: number; y: number; z: number; dx: number; dy: number; dz: number; q: string }
export interface Kill { t: number; k: number; v: number; w: string; kx: number; ky: number; vx: number; vy: number }
export type DrillType = 'site' | 'op' | 'trap' | 'next' | 'aim';
export interface Why { name: string; v: number }
export interface AimRead { angle: number; share: number; n: number }
/** What the model said before this match was played (it had only seen earlier ones). */
export interface ModelRead {
  p?: Record<string, number>; why?: Why[]; rounds?: number;                 // which site
  top?: { name: string; p: number; x: number; y: number }[]; n?: number;     // where next
  aim?: AimRead | null;
}
export interface Drill {
  type: DrillType; game: number; n: number; side: 'atk' | 'def'; econ: string; oppEcon: string; win: boolean;
  players: { name: string; agent: string; us: boolean }[];
  freeze: number; look?: string; holder?: number; ability?: string; plan?: string;
  answer: { site?: string; t: number; x: number; y: number; region: string; how?: string; aim?: number | null; from?: string; fx?: number; fy?: number; vx?: number; vy?: number; gun?: string; at?: string };
  model?: ModelRead | null;
  past?: number[][];                     // aim drills: their earlier fights from this callout [x, y, target x, target y]
  pastTo?: [string, number][]; points?: { x: number; y: number }[]; // where-next drills: where they went from here before
  shots?: { t: number; s: number; x: number; y: number }[];
  snaps: (number | null)[][]; casts: Cast[]; kills: Kill[];
}
/** What to expect from a habit: `k` of `n` rounds so far, `p` next match, `usual` for any team in the same spot. */
export interface Expect { out: string; k: number; n: number; maps: number; p: number; usual: number }
export interface Habit extends Expect {
  kind: 'look' | 'buy' | 'route' | 'hold' | 'op' | 'start' | 'trap' | 'smokeAtk' | 'smokeDef' | 'stand'; who?: string; what: string; x: number; y: number;
  seen: [number, number, number, number, number?][];                 // rounds it happened in, newest first: [index into games, round, x, y, ms if it has a moment]
  before: Expect | null; then: { hit: number; of: number } | null;   // what was expected before their latest `held` games, and what they did
}
/** A player's own place to look for today. `what`: the agent, or the ability the first smoke is thrown with. In a tape (and in ticks) `key` means they were there, `!key` that they had the chance and were somewhere else. */
export interface TodaySpot { key: string; kind: 'start' | 'smokeAtk' | 'smokeDef'; who: string; what: string; out: string; p: number }
export type Trait = 'hitTime' | 'atkUtil' | 'defUtil' | 'operator' | 'lurk' | 'earlyAtk' | 'earlyDef' | 'force' | 'save' | 'tradeAtk' | 'arrive' | 'push';
export type Job = 'duelAtk' | 'duelDef' | 'entry' | 'far' | 'op';
export interface Deck {
  team: { id: string; name: string }; map: string; rounds: { atk: number; def: number };
  games: { seriesId: string; gameNumber: number; date: string; event: string; opp: string; patch: string }[];
  drills: Drill[];
  held: number;                          // the latest games (index 0..held-1) are kept out of practice, for the match-day test
  habits: Habit[];
  style: Record<Trait, { value: number; usual: number; rounds: number; stands: 'high' | 'low' | null } | null>;   // stands: far enough from the usual to say so, in a direction that came true later
  roles: { job: Job; who: string; agent: string; p: number; any: number; n: number; seen: [number, number, number, number][] }[];   // players who do a job more than an even share
  review: { id: string; kept: number; n: number; usual: number; lost: [number, number, number, number, number][] }[];               // their own rounds against the plays that work; lost: [index into games, round, x, y, hit at ms]
  today: { plan: Record<string, number>; spots: TodaySpot[]; games: { before: Record<string, number>; spots: TodaySpot[]; tape: [number, 'atk' | 'def', string[]][] }[] };   // for the timeout card: how often to expect each thing, and what was seen in each full-buy round of `games` (`spots`: what was expected before that match)
  ways: (Way & { who: string })[];       // how their players fight and smoke, where it is clearly not like others
  hits: [number, number, number, string, string][];                  // [index into games, round, seconds in, site, buy]
  roster: { name: string; agent: string }[];
}
/** Where a player holds, aims, peeks, smokes, enters and stands (prep/positions.ts). m: metres to the enemy [short, middle, long]; spread: 1 always the same direction; t: seconds into the round; usual: how often any player is there. */
export type Step = 'start' | 'smoke' | 'aim' | 'peek' | 'enter' | 'hit' | 'post';
export interface SpotRow { out: string; to?: string; k: number; usual: number; x: number; y: number; tx?: number; ty?: number; m?: [number, number, number]; spread?: number; t?: number; seen: [number, number, number, number, number][] }
export interface SpotGroup { step: Step; what: string; n: number; rows: SpotRow[]; areas?: [string, number][] }   // areas: where their fights went, from anywhere
export type WayId = 'peekAtk' | 'peekDef' | 'rangeAtk' | 'rangeDef' | 'aloneAtk' | 'aloneDef' | 'usedAtk' | 'usedDef' | 'smokeAtk' | 'smokeDef';
export interface Way { id: WayId; value: number; usual: number; rounds: number; stands: 'high' | 'low' | null }
export interface PlayerSpots { name: string; agent: string; atk: SpotGroup[]; def: SpotGroup[]; ways: Way[] }
/** From a spot, where fights usually go, any player. */
export interface Line { to: string; p: number; n: number; m: [number, number, number]; x: number; y: number; tx: number; ty: number }
/** When: on defence before the plant, on attack before the plant, or guarding the spike after it. */
export type NookView = 'def' | 'atk' | 'post';
/** A place that matters (prep/nooks.ts). n: rounds, all teams; tx, ty, to: where they shot, or who they ran into (for a peek or a kill from behind both ends are those of one real fight, the most usual one); see: metres away when those who came near could see it (the middle of `came` of them), and fx, fy: where many of them were then; won: [fights won, of]; bare: with nothing thrown first; t: the same for one team's latest matches. */
export interface Nook { k: 'camp' | 'peek' | 'caught'; v: NookView; x: number; y: number; out: string; n: number; tx?: number; ty?: number; to?: string; see?: number; came?: number; fx?: number; fy?: number; kills?: number; won?: [number, number]; bare?: number; t: Record<string, { n: number; who: [string, number][]; seen: [number, number, number, number, number][]; again?: [them: number, usual: number] }> }
/** base, teams: rounds played, all teams and one team's latest matches; late: for squares of 60 cm from the shape's corner where the other side stands, how close people get before they see it (dm). */
/** One real way into a site: x, y every 50 cm, the plant zone begins at point `in`. n of `of` players who came in went about this way. */
export interface Walk { v: 'def' | 'post'; site: string; name: string; n: number; of: number; in: number; p: number[] }
export interface NookFile { walks?: Walk[]; base: Record<NookView, number>; teams: Record<string, Record<NookView, number>>; spots: Nook[]; late: { w: number; h: number; def: string; post: string } }
export interface TeamEntry {
  id: string; name: string; events: string[]; games: number;
  maps: Record<string, { games: number; used: number; held: number; site: number; op: number; trap: number; next: number; aim: number; last: string }>;
}
export interface Index { built: string; maps: string[]; teams: TeamEntry[] }

const cache = new Map<string, Promise<any>>();
function get<T>(url: string): Promise<T> {
  if (!cache.has(url)) cache.set(url, fetch(url).then(r => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); }));
  return cache.get(url)!;
}
export const loadIndex = () => get<Index>('/local-data/index.json');
export const loadNooks = (map: string) => get<NookFile>(`/local-data/nooks/${map}.json`);
export const loadCharacters = (teamId: string) => get<Characters>(`/local-data/agents/${teamId}.json`);
export const loadUsed = (teamId: string, map: string) => get<UsedFile>(`/local-data/agents/${teamId}__${map}.json`);
export const loadAgentsCheck = () => get<AgentsCheck>('/local-data/agents/check.json');
export const loadAfter = (map: string) => get<After>(`/local-data/after/${map}.json`);
/** What the game plan takes from "Characters" and "After the plant"; a part that is not there is left out. */
export const loadMore = async (teamId: string, map: string): Promise<More> => { const [people, used, check, after, stood] = await Promise.all([loadCharacters(teamId), loadUsed(teamId, map), loadAgentsCheck(), loadAfter(map), get<Record<string, Stood>>(`/local-data/utility/${map}.op.json`)].map(p => (p as Promise<unknown>).catch(() => null))) as [Characters | null, UsedFile | null, AgentsCheck | null, After | null, Record<string, Stood> | null]; return { people, used, check, after, stood: stood?.[teamId] }; };
export const loadFlights = () => get<Flights>('/local-data/flight.json');
export const loadMap = (map: string) => get<MapData>(`/local-data/maps/${map}.json`);
export interface GunRow { gun: string; w: number; l: number; rate: number; usual: number; est: number; edge: number; sure: number; head: number; usualHead: number; hits: number }
export interface SideFile {
  starts: [string, number][]; startsN: number; moments: number; stays: number; moves: number[][];
  flow: { from: string; to: string; n: number; ax: number; ay: number; bx: number; by: number }[];
  aims: { region: string; n: number; x: number; y: number; angle: number; focus: number }[];
  fights: number[][]; early: number; fightsN: number; deaths: number[][]; deathsN: number; deathAt: [string, number][];
}
export interface PlayerFile { id: string; name: string; now: boolean; games: number; agents: string[]; sides: { atk: SideFile; def: SideFile }; guns: { rows: GunRow[]; rifle: { better: string; sure: number } | null } }
export interface TeamFile {
  games: number; players: PlayerFile[]; order: string[]; meaning: Record<string, string>;
  plans: { n: number; econ: string; plan: string; site: string | null; win: boolean }[]; setups: { n: number; econ: string; setup: string; win: boolean }[];
}
export const loadTeamFile = (teamId: string, map: string) => get<TeamFile>(`/local-data/profiles/${teamId}__${map}.json`);
export interface Reliability { from: number; claims: number; rounds: number; said: number; was: number }
export interface Over { claims: number; rounds: number; said: number; was: number }
/** Advice that was measured on every round before it may be given (prep/plays.ts). Points are the change in the chance to win the round. */
export interface Play { id: string; side: 'atk' | 'def'; at: 'hit' | 'plant' | 'early' | 'first' | 'duel'; name: string; step: string; outcome?: 'traded' | 'fight'; early: number; late: number; seEarly: number; seLate: number; n: number; verdict: 'holds' | 'unproven' | 'nothing'; won?: { early: number; late: number } }
export interface Follow { side: 'atk' | 'def'; at: 'hit' | 'plant' | 'early' | 'first' | 'duel'; plays: string[]; rounds: number; most: number; least: number; points: number; se: number }
export interface ForecastFile {
  habits: Record<Habit['kind'] | 'all', { raw: Reliability[]; ours: Reliability[]; rawOver70: Over; oursOver70: Over }>;
  style: Record<Trait, Record<'high' | 'low', { said: number; was: number; rounds: number; holds: boolean }>>;   // how far from the usual teams were said to be, and were
  roles: Record<Job, { said: number; was: number; any: number; rounds: number }>;
  rules: { id: string; side: 'atk' | 'def'; name: string; broke: string; early: number; late: number; kept: number; verdict: Play['verdict'] }[];
  routes: Record<string, Record<string, { out: string; p: number }[]>>;
  advice: { plays: Play[]; follow: Follow[] } | null;
  today: { kinds: Record<'trap' | 'op' | 'opAtk' | 'site' | 'fake' | 'split' | 'lurk' | 'first' | 'opSpot', Trust>; pause: Record<'early' | 'late', { points: number; se: number }> & { n: number };
    /** A player's own place, missed `after` times running or more: how often they were back there the next time, on later matches (prep/spots.ts). holds: clearly less than half the time. */
    spots: { after: number; kinds: Record<'start' | 'smoke', { plan: number; came: number; rounds: number; holds: boolean }> } | null };
  finder: Record<'atk' | 'def', Record<'others' | 'site', { usual: number; near: number; search: number; said: number; n: number }>> | null;   // how often "Where are they?" was right, against two simple guesses (prep/moments.ts)
  ways: Record<WayId, Record<'high' | 'low', { said: number; was: number; rounds: number; holds: boolean }>>;
  lines: Record<string, Record<'atk' | 'def', Record<string, Line>>>; linesCheck: { fights: number; said: number; came: number };   // map > side > callout
}
/** How far today's rounds may be trusted over the plan (prep/today.ts). rule: how it does that (src/today.ts); null: today says nothing. */
export interface Trust {
  rule: { last: boolean; k: [number, number] } | null; gain: number; again: Record<'early' | 'late', { came: number; plan: number; rounds: number }>;
  up: { plan: number; card: number; came: number; rounds: number; holds: boolean }; down: Trust['up'];
}
/** "Call the match", checked on later matches (prep/ahead.ts). Shares: first: the first place named was right; three: one of the first three; near: one of the three nearest places; stay: they had not moved on; close, stayClose: within 10 m of the arrow, or of where they stood. sure: only the calls drawn as sure ones. */
export interface AheadCheck {
  after: AheadCheck['move'] | null;   // the same after the plant, where only the trained model calls
  moments: number; move: { n: number; first: number; three: number; near: number; stay: number; close: number; stayClose: number; said: number; sure: { n: number; said: number; came: number } };
  site: { from: number; to: number; n: number; right: number; said: number; usual: number; near: number }[]; soon: { from: number; to: number; n: number; said: number; came: number }[];   // from, to: seconds into the round; and the chance given
}
export const loadAhead = () => get<AheadCheck | null>('/local-data/ahead.json');
/** Said before each round of a match (prep/predict.ts): for each defender (slot) the three likeliest places to set up, as [callout, percent, ...], and where they stood. */
export interface SetupFile { learned: number; rounds: Record<string, [slot: number, top: number[], was: number][]> }
export const loadSetups = (seriesId: string, gameNumber: number) => get<SetupFile>(`/local-data/setups/${seriesId}-${gameNumber}.json`);
/** The model behind "Call the match" that has not seen this match (prep/net.py), or null: then the search calls alone. */
export async function loadNet(map: string, match: number): Promise<Net | null> {
  const b = unseen(await get<Block[]>('/local-data/net/blocks.json').catch(() => []), map, match); if (!b) return null;
  const [head, bytes] = await Promise.all([get<Parameters<typeof unpack>[0]>(`/local-data/net/${b.file}.json`), fetch(`/local-data/net/${b.file}.bin`).then(r => r.arrayBuffer())]); return unpack(head, bytes);
}
export const loadForecast = () => get<ForecastFile>('/local-data/forecast.json');
export const loadModel = () => get<any>('/local-data/model.json');
export const loadSpots = (teamId: string, map: string) => get<{ players: PlayerSpots[] }>(`/local-data/spots/${teamId}__${map}.json`);
export const loadDeck = (teamId: string, map: string) => get<Deck>(`/local-data/decks/${teamId}__${map}.json`);

const pos = new Map<string, Promise<Moments>>();
export const loadMoments = (map: string) => {
  if (!pos.has(map)) pos.set(map, Promise.all([get<Omit<Moments, 'at'>>(`/local-data/moments/${map}.json`), fetch(`/local-data/moments/${map}.bin`).then(r => r.arrayBuffer())]).then(([m, b]) => ({ ...m, at: new Uint8Array(b) })));
  return pos.get(map)!;
};

const casts = new Map<string, Promise<Utility>>();
export const loadUtility = (map: string) => {
  if (!casts.has(map)) casts.set(map, Promise.all([get<Omit<Utility, 'casts'>>(`/local-data/utility/${map}.json`), fetch(`/local-data/utility/${map}.bin`).then(r => r.arrayBuffer())]).then(([u, b]) => ({ ...u, casts: new Int16Array(b) })));
  return casts.get(map)!;
};
export const loadPlaysCheck = () => get<PlaybookCheck>('/local-data/utility/plays.json');
export const loadUtilityCheck = () => get<UtilityCheck>('/local-data/utility/check.json');

/** A whole game, as extracted: for watching the rounds behind a habit. calls: only in the demo (prep/demo.ts), what "Call the match" says about a team, by round and ms, worked out beforehand; model: whether the trained model had a say. */
export interface GameFile { calls?: Record<string, { model: boolean; at: Record<string, Record<string, Said>> }>; players: { name: string; agent: string; team: string }[]; rounds: { n: number; atk: string; len: number; snaps: (number | null)[][]; casts: Cast[]; kills: Kill[]; plant: { t: number; x: number; y: number } | null; win: string | null; gun: string[]; load: number[]; hits: { t: number; a: number; v: number; d: number; ax: number; ay: number; vx: number; vy: number }[]; spike: { t: number; s: number; on: boolean }[] }[] }
export const loadGame = (seriesId: string, gameNumber: number) => get<GameFile>(`/local-data/games/${seriesId}-${gameNumber}.json`);

export const nearest = (cs: Callout[], x: number, y: number) => {
  let best = cs[0], bd = Infinity;
  for (const c of cs) { const d = (c.x - x) ** 2 + (c.y - y) ** 2; if (d < bd) { bd = d; best = c; } }
  return best;
};

export const angDiff = (a: number, b: number) => { const d = Math.abs(a - b) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; };
export const ABILITY_NAMES: Record<string, string> = {
  trapwire: 'Trapwire', spycam: 'Spycam', alarmbot: 'Alarmbot', turret: 'Turret', trademark: 'Trademark',
  'sonic-sensor': 'Sonic Sensor', shear: 'Shear', razorvine: 'Razorvine', 'barrier-mesh': 'Barrier Mesh',
  'nebula-dissipate': 'Nebula', gravnet: 'GravNet', 'zero-point': 'ZERO/point', 'flash-drive': 'FLASH/drive', 'frag-ment': 'FRAG/ment', 'light-speed': 'Lightspeed', 'm-pulse': 'M-pulse', 'pick-me-up': 'Pick-me-up',
};
export const titleCase = (s: string) => (s === 'kay/o' ? 'KAY/O' : s.split(/[-/ ]/).map(w => w[0]?.toUpperCase() + w.slice(1)).join(' '));
export const fmtTime = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
