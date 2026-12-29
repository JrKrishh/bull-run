// "Utility and Operator": where a team puts each ability, how often, when, and whether other teams do the same; and who has
// their Operator, when it fights and from where. The counting, apart from the screen (src/utilityview.ts) and the builder
// (prep/utility.ts). One file per map holds every cast of every team, so that any filter can be counted at once.
import type { Buy } from './together.ts';

/** In the order coaches asked for: what is put down first, then recon, smokes, what holds people up, flashes. */
export type Sort = 'trap' | 'recon' | 'smoke' | 'stall' | 'flash';
export const SORTS: [Sort, string][] = [['trap', 'Traps'], ['recon', 'Recon'], ['smoke', 'Smokes'], ['stall', 'Stall'], ['flash', 'Flashes']];
const OF: Record<Sort, Record<string, string>> = {
  trap: { cypher: 'trapwire spycam', killjoy: 'turret alarmbot nanoswarm', chamber: 'trademark', deadlock: 'sonic-sensor barrier-mesh', vyse: 'shear razorvine', veto: 'chokehold interceptor' },
  recon: { sova: 'recon-bolt owl-drone', fade: 'haunt prowler', skye: 'trailblazer', tejo: 'stealth-drone', 'kay/o': 'zero-point' },
  smoke: { omen: 'dark-cover', brimstone: 'sky-smoke', clove: 'ruse', viper: 'poison-cloud toxic-screen', astra: 'nebula-dissipate', harbor: 'cove high-tide cascade', jett: 'cloudburst', neon: 'fast-lane', phoenix: 'blaze' },
  stall: { cypher: 'cyber-cage', viper: 'snake-bite', brimstone: 'incendiary', breach: 'aftershock fault-line', astra: 'gravity-well nova-pulse', deadlock: 'gravnet', fade: 'seize', sage: 'slow-orb barrier-orb', sova: 'shock-bolt', 'kay/o': 'frag-ment', raze: 'paint-shells', tejo: 'special-delivery guided-salvo', phoenix: 'hot-hands', gekko: 'mosh-pit', waylay: 'saturate', neon: 'relay-bolt', clove: 'meddle' },
  flash: { omen: 'paranoia', breach: 'flashpoint', phoenix: 'curveball', 'kay/o': 'flash-drive', skye: 'guiding-light', yoru: 'blindside', reyna: 'leer', gekko: 'dizzy', vyse: 'arc-rose' },
};
export const ABILITIES: Record<string, { sort: Sort; agent: string }> = Object.fromEntries(Object.entries(OF).flatMap(([sort, by]) => Object.entries(by).flatMap(([agent, l]) => l.split(' ').map(a => [a, { sort: sort as Sort, agent }]))));
/** Shown where it ends up (estimated, prep/round.ts `landing`); everything else is shown where it was thrown from, with the direction. */
export const PLACED = new Set(['trapwire', 'spycam', 'alarmbot', 'turret', 'trademark', 'sonic-sensor', 'shear', 'razorvine', 'barrier-mesh']);

export type Side = 'atk' | 'def';
export const BUYS: Buy[] = ['pistol', 'eco', 'force', 'full'];
export interface UGame { id: string; n: number; date: string; patch: string; teams: [string, string]; names: string[]; agents: string[] }   // slots 0-4: teams[0]
/** g: index into games; atk: which of its teams attacks; buy, op: of the attackers and the defenders (op: slot, -1 nobody). site: hit by three or more; won: 1 for the attackers. */
export interface URound { g: number; n: number; atk: 0 | 1; buy: [Buy, Buy]; op: [number, number]; site?: string; won?: 0 | 1 }
/** The first fight of an Operator player: where they stood and where the enemy was. how: h, no fight, where they stood at 20 s. */
export interface UFight { r: number; s: number; t: number; x: number; y: number; ex: number; ey: number; how: 'kill' | 'death' | 'h' }
/** Where an Operator player stood as the barriers dropped, and the name of that place. */
export interface UStand { r: number; s: number; x: number; y: number; at: string }
/** A throw of the attackers at a trap (prep/clear.ts): the round, who, the ability, where they stood (feet, cm) and aimed, and where the trap was. lands: it came down on the trap; otherwise it was sent that way in the ten seconds before the first of them walked up. off: how far from the trap it came down or passed (cm). */
export interface USent { r: number; s: number; ab: string; p: [number, number, number]; d: [number, number, number]; t: number; x: number; y: number; lands: boolean; off?: number }
/** The same for the Odin as rounds[].op, fights and stands hold for the Operator. */
export interface UGun { has: [number, number][]; fights: UFight[]; stands: UStand[] }
/** walks: round and place of every trap an attacker walked up to. casts: six numbers each, see `cast`. Games are in date order, rounds in the order of games, casts in the order of rounds. */
export interface Utility { teams: Record<string, string>; abilities: string[]; games: UGame[]; rounds: URound[]; fights: UFight[]; stands?: UStand[]; odin?: UGun; walks?: [r: number, x: number, y: number][]; sent?: USent[]; casts: Int16Array; ready?: Record<string, unknown> }
/** ready: only in the demo (prep/demo.ts), which carries what was counted instead of other teams' rounds. */
export const readyKey = (kind: string, q: { team: string; side: Side; buy?: Buy | 'all'; last?: number; patch?: string }) => `${kind} ${q.team} ${q.side} ${q.buy ?? 'all'} ${q.patch ?? q.last ?? 0}`;
export const WIDE = 6;
/** Round, player slot, ability, seconds into the round, centimetres, direction in radians. */
export const cast = (U: Utility, i: number) => { const c = U.casts, k = i * WIDE; return { r: c[k], s: c[k + 1] & 15, ab: c[k + 1] >> 4, t: c[k + 2] / 10, x: c[k + 3] * 10, y: c[k + 4] * 10, a: c[k + 5] / 1000 }; };
export type Cast = ReturnType<typeof cast>;

/** What is asked for. last: only their latest matches; five: only with these agents; upto: only matches before this one (for the check on later matches). */
export interface Ask { team: string; side: Side; buy: Buy | 'all'; who: string | null; from: number; to: number; last?: number; upto?: number; patch?: string; five?: string }
/** The five agents a team played in a match, in one word. */
export const fiveOf = (g: UGame, team: string) => { const i = g.teams.indexOf(team) * 5; return g.agents.slice(i, i + 5).sort().join(' '); };
const sideOf = (r: URound, g: UGame, team: string): Side | null => { const i = g.teams.indexOf(team); return i < 0 ? null : r.atk === i ? 'atk' : 'def'; };
const five = (r: URound, side: Side) => ((side === 'atk') === (r.atk === 0) ? [0, 1, 2, 3, 4] : [5, 6, 7, 8, 9]), nth = (side: Side) => (side === 'atk' ? 0 : 1);

/** Rounds of the team that was asked for, and of everybody else on the same map, side and buy. */
export function roundsOf(U: Utility, q: Ask) {
  const upto = q.upto ?? U.games.length, their = U.games.flatMap((g, i) => (i < upto && g.teams.includes(q.team) && (!q.patch || g.patch === q.patch) && (!q.five || fiveOf(g, q.team) === q.five) ? [i] : [])), games = new Set(q.last ? their.slice(-q.last) : their), mine: number[] = [], others: number[] = [];
  U.rounds.forEach((r, i) => { if (r.g >= upto || (q.buy !== 'all' && r.buy[nth(q.side)] !== q.buy)) return; const s = sideOf(r, U.games[r.g], q.team); if (s === q.side) { if (games.has(r.g)) mine.push(i); } else if (s === null) others.push(i); });
  return { games: [...games], mine, others };
}

/** Casts of one ability by one side, kept in the order of rounds. */
const lists = new WeakMap<Utility, Map<string, number[]>>();
function castsOf(U: Utility, ab: number, side: Side): number[] {
  let by = lists.get(U); if (!by) { by = new Map(); lists.set(U, by); for (let i = 0; i < U.casts.length / WIDE; i++) { const c = cast(U, i), r = U.rounds[c.r], k = `${c.ab}${(c.s < 5) === (r.atk === 0) ? 'atk' : 'def'}`, l = by.get(k); if (l) l.push(i); else by.set(k, [i]); } }
  return by.get(`${ab}${side}`) ?? [];
}

/** How far apart two casts may be to count as the same spot (cm), and how far their directions may differ. */
export const NEAR = 500, TURN = Math.PI / 4;
const turn = (a: number, b: number) => { const d = Math.abs(a - b) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; };
const same = (a: { x: number; y: number; a: number }, b: { x: number; y: number; a: number }, placed: boolean) => Math.hypot(a.x - b.x, a.y - b.y) <= NEAR && (placed || turn(a.a, b.a) <= TURN);

export interface Spot {
  ab: string; who: string; x: number; y: number; a: number; placed: boolean;
  k: number; n: number;            // rounds with it here, of rounds with this agent in the team
  usual: number | null;            // how often other teams with this agent do; nothing from too few rounds
  p: number;                       // what to expect next match
  t: number;                       // usual second into the round (the middle one)
  casts: Cast[]; seen: number[];   // rounds, newest first
}
/** How a record becomes an expectation: as in prep/forecast.ts. Picked on the 40-70% stretch of matches, checked on the last 30% (prep/utility.ts). */
export const SETTING: Setting = { strength: 8, fade: 0.75, same: 0.2 };
export interface Setting { strength: number; fade: number; same: number }
export function expect(games: { k: number; n: number }[], usual: number, set: Setting = SETTING): number {
  let kw = 0, nw = 0; games.forEach((g, i) => { if (!g.n) return; const w = set.fade ** (games.length - 1 - i) / (1 + set.same * (g.n - 1)); kw += w * g.k; nw += w * g.n; });
  return (kw + set.strength * usual) / (nw + set.strength);
}
/** Fewer rounds than this and no share of other teams is given; a spot needs this many rounds, and this share. */
const ENOUGH = 40, LEAST = 3, SHARE = 0.12;

/** The spots of one ability, most used first. */
export function spotsOf(U: Utility, q: Ask, ability: string, R = roundsOf(U, q), set = SETTING): Spot[] {
  const ab = U.abilities.indexOf(ability), agent = ABILITIES[ability]?.agent, placed = PLACED.has(ability); if (ab < 0 || !agent) return [];
  const has = (i: number, side: Side) => five(U.rounds[i], side).some(s => U.games[U.rounds[i].g].agents[s] === agent && (!q.who || U.games[U.rounds[i].g].names[s] === q.who));
  const mine = new Set(R.mine.filter(i => has(i, q.side))), n = mine.size; if (n < LEAST) return [];
  const fits = (c: Cast) => c.t >= q.from && c.t < q.to, all = castsOf(U, ab, q.side), left = all.map(i => cast(U, i)).filter(c => mine.has(c.r) && fits(c) && (!q.who || U.games[U.rounds[c.r].g].names[c.s] === q.who)), out: Spot[] = [];
  const count = (l: Cast[]) => new Set(l.map(c => c.r)).size;
  let others: { n: number; casts: Cast[] } | null = null;
  while (out.length < 6 && left.length) {
    let best: Cast[] = [], most = 0; for (const c of left) { const l = left.filter(d => same(c, d, placed)), k = count(l); if (k > most) { most = k; best = l; } }
    if (most < LEAST || most / n < SHARE) break;
    const mid = { x: best.reduce((a, c) => a + c.x, 0) / best.length, y: best.reduce((a, c) => a + c.y, 0) / best.length, a: Math.atan2(best.reduce((a, c) => a + Math.sin(c.a), 0), best.reduce((a, c) => a + Math.cos(c.a), 0)) }, l = left.filter(c => same(mid, c, placed)), k = count(l);
    for (const c of new Set([...best, ...l])) left.splice(left.indexOf(c), 1); if (k < LEAST || k / n < SHARE) continue;   // around its middle there are too few
    if (!others) { const set2 = new Set(R.others.filter(i => (['atk', 'def'] as const).some(s => s === q.side && five(U.rounds[i], s).some(x => U.games[U.rounds[i].g].agents[x] === agent)))); others = { n: set2.size, casts: all.map(i => cast(U, i)).filter(c => set2.has(c.r) && fits(c)) }; }
    const usual = others.n >= ENOUGH ? count(others.casts.filter(c => same(mid, c, placed))) / others.n : null, names = new Map<string, number>(); for (const c of l) { const w = U.games[U.rounds[c.r].g].names[c.s]; names.set(w, (names.get(w) ?? 0) + 1); }
    const per = R.games.map(g => ({ k: new Set(l.filter(c => U.rounds[c.r].g === g).map(c => c.r)).size, n: [...mine].filter(i => U.rounds[i].g === g).length })), ts = l.map(c => c.t).sort((a, b) => a - b);
    out.push({ ab: ability, who: [...names].sort((a, b) => b[1] - a[1])[0][0], ...mid, placed, k, n, usual, p: expect(per, usual ?? k / n, set), t: ts[ts.length >> 1], casts: l, seen: [...new Set(l.map(c => c.r))].sort((a, b) => b - a) });
  }
  return out.sort((a, b) => b.k / b.n - a.k / a.n);
}

/** Every ability of a sort that this team has used, with its spots; for the list and the map. */
export function abilitiesOf(U: Utility, q: Ask, sort: Sort, R = roundsOf(U, q)): { ability: string; agent: string; n: number; used: number; spots: Spot[] }[] {
  if (U.ready) return (U.ready[readyKey(sort, q)] ?? []) as ReturnType<typeof abilitiesOf>;
  return Object.entries(ABILITIES).filter(([, v]) => v.sort === sort).flatMap(([ability, v]) => {
    const n = R.mine.filter(i => five(U.rounds[i], q.side).some(s => U.games[U.rounds[i].g].agents[s] === v.agent && (!q.who || U.games[U.rounds[i].g].names[s] === q.who))).length; if (n < LEAST) return [];
    const mine = new Set(R.mine), used = new Set(castsOf(U, U.abilities.indexOf(ability), q.side).map(i => cast(U, i)).filter(c => mine.has(c.r) && c.t >= q.from && c.t < q.to && (!q.who || U.games[U.rounds[c.r].g].names[c.s] === q.who)).map(c => c.r)).size; if (!used) return [];
    return [{ ability, agent: v.agent, n, used, spots: spotsOf(U, q, ability, R) }];
  }).sort((a, b) => (b.spots[0]?.k ?? 0) - (a.spots[0]?.k ?? 0));
}
/** Clearly more, or clearly less, than other teams: the expectation is this far from the usual. */
export const APART = 0.15;
export const unlike = (s: { p: number; usual: number | null }): 'more' | 'less' | null => (s.usual == null ? null : s.p - s.usual >= APART ? 'more' : s.usual - s.p >= APART ? 'less' : null);

// ---------- Getting past a trap ----------
/** One way to throw at the traps of a spot: rounds and teams that did it from here, seconds into the round, and the throw most like the rest to be drawn: from the middle of where they stood, down closest to the spot. */
export interface Throw { ab: string; agent: string; x: number; y: number; k: number; teams: number; t: number; lands: boolean; show: Pick<USent, 'p' | 'd'>; /** round and second, newest first */ seen: [r: number, t: number][] }
export interface Clearing { walks: number; throws: Throw[] }
export const clearKey = (team: string, s: { x: number; y: number }) => `clear ${team} ${Math.round(s.x)} ${Math.round(s.y)}`;
/** What teams threw at a trap here, most used first, against anybody's trap: `team` is the one whose spot it is, so its own attacks are left out. Three rounds and two teams at least. */
export function clearing(U: Utility, team: string, s: { x: number; y: number }): Clearing {
  if (U.ready) return (U.ready[clearKey(team, s)] ?? { walks: 0, throws: [] }) as Clearing;
  const by = (r: number) => U.games[U.rounds[r].g].teams[U.rounds[r].atk], here = (x: number, y: number) => Math.hypot(x - s.x, y - s.y) <= NEAR, all = (U.sent ?? []).filter(q => here(q.x, q.y) && by(q.r) !== team), throws: Throw[] = [], rounds = (l: USent[]) => new Set(l.map(q => q.r)).size;
  for (const lands of [true, false]) for (const ab of new Set(all.map(q => q.ab))) {
    const left = all.filter(q => q.ab === ab && q.lands === lands);
    while (left.length) {
      let best: USent[] = []; for (const q of left) { const l = left.filter(o => Math.hypot(o.p[0] - q.p[0], o.p[1] - q.p[1]) <= NEAR); if (rounds(l) > rounds(best)) best = l; }
      const k = rounds(best), teams = new Set(best.map(q => by(q.r))).size; if (k < LEAST) break; for (const q of best) left.splice(left.indexOf(q), 1); if (teams < 2) continue;
      const x = best.reduce((a, q) => a + q.p[0], 0) / best.length, y = best.reduce((a, q) => a + q.p[1], 0) / best.length, miss = (q: USent) => Math.hypot(q.x - s.x, q.y - s.y) + (q.off ?? 0) + Math.hypot(q.p[0] - x, q.p[1] - y), like = best.reduce((a, q) => (miss(q) < miss(a) ? q : a)), t = best.map(q => q.t).sort((a, b) => a - b); throws.push({ ab, agent: ABILITIES[ab].agent, x, y, k, teams, t: t[t.length >> 1], lands, show: { p: like.p, d: like.d }, seen: [...new Map(best.map(q => [q.r, q.t]))].sort((a, b) => b[0] - a[0]) });
    }
  }
  return { walks: new Set((U.walks ?? []).filter(([r, x, y]) => here(x, y) && by(r) !== team).map(w => w[0])).size, throws: throws.sort((a, b) => b.k - a.k) };
}
/** Who of a team would throw it: the player with that agent in the team's latest match on this map. */
export function carriers(U: Utility, team: string): Map<string, string> { const g = U.games.filter(q => q.teams.includes(team)).at(-1), i = g ? g.teams.indexOf(team) * 5 : 0; return new Map(g?.agents.slice(i, i + 5).map((a, k) => [a, g.names[i + k]])); }
/** What prep/clear.ts found over all walk-ups to a trap. yes, no: the share with and without; gap and err in points; halves: the gap in the earlier and the later matches. */
export interface Effect { n: number; yes: number; no: number; gap: number; err: number; halves: [number, number]; held: boolean }
export interface ClearCheck { walks: number; owner: { died: Effect; won: Effect }; close: { traded: Effect; won: Effect }; landed: { died: Effect; won: Effect } }

interface Kept { said: number; was: number; rounds: number }
/** What came of these numbers in later matches (prep/utility.ts): spots expected in 60% of rounds and more, by plain count (raw) and as printed (ours); spots a team uses clearly more than others; and the Operator. */
export interface UtilityCheck {
  spots: number; rounds: number; bins: (Kept & { from: number })[]; over: { from: number; raw: Kept; ours: Kept }; more: Kept & { usual: number; beat: number; spots: number };
  clear?: ClearCheck; odin?: OperatorCheck; operator: OperatorCheck;
}
export interface OperatorCheck {
  bought: Kept; time: Kept; forward: Kept; held: Kept; /** The place an Operator was expected at most, and how often any team's Operator is there. */ stood?: Record<Side, Kept & { usual: number }>;
}

// ---------- The Operator ----------
export const WINDOWS: [string, number, number][] = [['0 to 20 s', 0, 20], ['20 to 40 s', 20, 40], ['after 40 s', 40, 999]];
/** Further than this from every site (cm) is a forward angle. */
export const FORWARD = 2500;
/** Who has it, and how often it is bought, do come back in later matches; when it fights and how far forward do not (prep/utility.ts). Where it sets up hardly does: what everybody's Operator does on the map weighs as much as 14 of their own rounds. */
const BOUGHT: Setting = { strength: 10, fade: 0.75, same: 0.2 }, HELD: Setting = { strength: 3, fade: 0.85, same: 0.2 }, STOOD: Setting = { strength: 14, fade: 0.75, same: 0.3 };
/** The same file, read for another gun: everything below then counts the Odin instead of the Operator. */
export type Gun = 'operator' | 'odin';
const odins = new WeakMap<Utility, Utility>();
export function forGun(U: Utility, gun: Gun): Utility {
  if (gun === 'operator') return U; let V = odins.get(U);
  if (!V) { const { has = [], fights = [], stands = [] } = U.odin ?? {}, ready = U.ready && Object.fromEntries(Object.entries(U.ready).flatMap(([k, v]) => (k.startsWith('odin ') ? [[k.replace('odin', 'op'), v]] : []))); V = { ...U, rounds: U.rounds.map((r, i) => ({ ...r, op: has[i] ?? [-1, -1] })), fights, stands, ready }; odins.set(U, V); }
  return V;
}
export interface Count { k: number; n: number; usual: number | null }
export interface Operator {
  rounds: number; with: number;                                            // rounds asked for, and those with an Operator
  holders: { name: string; agents: string[]; k: number; n: number; p: number | null }[]; shared: { k: number; n: number };   // p: only for today's five; shared: matches in which more than one player had it, of matches with one
  buys: (Count & { buy: Buy; p: number | null })[]; times: (Count & { name: string })[]; none: Count; forward: Count;
  spots: { x: number; y: number; ex: number; ey: number; k: number; n: number; who: string; kills: number; deaths: number; seen: number[] }[]; fights: UFight[];
  setups: (Count & { name: string; x: number; y: number; p: number; seen: number[] })[]; stands: UStand[];   // where it stands as the barriers drop, the likeliest place first
}
export function operator(U: Utility, q: Ask, sites: { x: number; y: number }[], R = roundsOf(U, q)): Operator {
  if (U.ready) return U.ready[readyKey('op', q)] as Operator;
  const at = nth(q.side), name = (i: number) => U.games[U.rounds[i].g].names[U.rounds[i].op[at]], has = (i: number) => U.rounds[i].op[at] >= 0, far = (f: UFight) => sites.length > 0 && Math.min(...sites.map(s => Math.hypot(s.x - f.x, s.y - f.y))) > FORWARD;
  const wanted = R.mine.filter(i => has(i) && (!q.who || name(i) === q.who)), W = new Set(wanted), O = new Set(R.others.filter(has)), of = <T extends { r: number; s: number }>(l: T[], S: Set<number>) => l.filter(f => S.has(f.r) && U.rounds[f.r].op[at] === f.s), mine = of(U.fights, W), others = of(U.fights, O), enough = (n: number) => n >= ENOUGH;
  const share = (test: (f: UFight) => boolean): Count => ({ k: mine.filter(test).length, n: mine.length, usual: enough(others.length) ? others.filter(test).length / others.length : null });
  const armed = R.mine.filter(has), per = R.games.map(g => armed.filter(i => U.rounds[i].g === g)).filter(l => l.length), latest = U.games[R.games.at(-1)!], five = latest?.names.slice(latest.teams.indexOf(q.team) * 5).slice(0, 5) ?? [];
  const holders = [...new Set(armed.map(name))].map(n => { const l = armed.filter(i => name(i) === n); return { name: n, agents: [...new Set(l.map(i => U.games[U.rounds[i].g].agents[U.rounds[i].op[at]]))], k: l.length, n: armed.length, p: five.includes(n) ? expect(per.slice(-10).map(m => ({ k: m.filter(i => name(i) === n).length, n: m.length })), 0.2, HELD) : null }; });
  const stands = of(U.stands ?? [], W), theirs = of(U.stands ?? [], O), middle = (l: number[]) => l.sort((a, b) => a - b)[l.length >> 1];
  const setups = !enough(theirs.length) ? [] : [...new Set([...stands, ...theirs].map(s => s.at))].map(name => {
    const own = stands.filter(s => s.at === name), rest = theirs.filter(s => s.at === name), usual = rest.length / theirs.length, all = [...own, ...rest], in1 = (l: UStand[], g: number) => l.filter(s => U.rounds[s.r].g === g).length;
    return { name, x: middle(all.map(s => s.x)), y: middle(all.map(s => s.y)), k: own.length, n: stands.length, usual, p: expect(R.games.map(g => ({ k: in1(own, g), n: in1(stands, g) })), usual, STOOD), seen: own.map(s => s.r).sort((a, b) => b - a) };
  }).filter(s => s.p >= 0.05).sort((a, b) => b.p - a.p).slice(0, 6);
  const left = [...mine], spots: Operator['spots'] = [], near = (a: { x: number; y: number }, b: UFight) => Math.hypot(a.x - b.x, a.y - b.y) <= 700;
  while (spots.length < 5 && left.length) {
    let best: UFight[] = []; for (const f of left) { const l = left.filter(d => near(f, d)); if (l.length > best.length) best = l; } if (best.length < 2) break;
    const x = best.reduce((a, f) => a + f.x, 0) / best.length, y = best.reduce((a, f) => a + f.y, 0) / best.length, l = left.filter(f => near({ x, y }, f)), use = l.length ? l : best, duel = use.filter(f => f.how !== 'h'), names = new Map<string, number>(); for (const f of use) { const w = U.games[U.rounds[f.r].g].names[f.s]; names.set(w, (names.get(w) ?? 0) + 1); }
    for (const f of new Set([...best, ...use])) left.splice(left.indexOf(f), 1);
    spots.push({ x, y, ex: duel.length ? duel.reduce((a, f) => a + f.ex, 0) / duel.length : x, ey: duel.length ? duel.reduce((a, f) => a + f.ey, 0) / duel.length : y, k: use.length, n: mine.length, who: [...names].sort((a, b) => b[1] - a[1])[0][0], kills: use.filter(f => f.how === 'kill').length, deaths: use.filter(f => f.how === 'death').length, seen: use.map(f => f.r).sort((a, b) => b - a) });
  }
  return {
    rounds: R.mine.length, with: wanted.length, holders: holders.sort((a, b) => b.k - a.k), shared: { k: per.filter(m => new Set(m.map(name)).size > 1).length, n: per.length },
    buys: BUYS.map(buy => { const n = R.mine.filter(i => U.rounds[i].buy[at] === buy), o = R.others.filter(i => U.rounds[i].buy[at] === buy); const usual = enough(o.length) ? o.filter(has).length / o.length : null; return { buy, k: n.filter(i => W.has(i)).length, n: n.length, usual, p: usual == null || !n.length ? null : expect(R.games.map(g => { const l = n.filter(i => U.rounds[i].g === g); return { k: l.filter(i => W.has(i)).length, n: l.length }; }), usual, BOUGHT) }; }),
    times: WINDOWS.map(([name, a, b]) => ({ name, ...share(f => f.how !== 'h' && f.t >= a && f.t < b) })), none: share(f => f.how === 'h'), forward: share(far), spots: spots.sort((a, b) => b.k - a.k), fights: mine, setups, stands,
  };
}
/** Where a team's Operator sets up on defence, in short, for the game plan: it does not load every ability for one line. */
export interface Stood { places: { name: string; x: number; y: number; p: number; usual: number }[]; n: number; seen: [id: string, n: number, round: number][] }
export function stoodOf(U: Utility, team: string): Stood | null {
  const { setups: l } = operator(U, { team, side: 'def', buy: 'all', who: null, from: -99, to: 999, last: 16 }, []); if (!l.length || !l[0].n) return null;
  return { places: l.slice(0, 3).map(({ name, x, y, p, usual }) => ({ name, x, y, p, usual: usual! })), n: l[0].n, seen: l[0].seen.map(i => { const r = U.rounds[i], g = U.games[r.g]; return [g.id, g.n, r.n]; }) };
}
/** What the game plan takes from here, in one small file per map. odin: how often they buy it on full defence buys, who has had it most (sure: expected in at least half of its rounds) and where it stands. past: the trap spot to expect most, what teams throw at it, and how often a death there is traded with three or more close, and without (nothing if that did not hold up). */
export interface Odin { p: number; usual: number; who: string | null; sure: boolean; at: string[]; seen: Stood['seen'] }
export interface Past { ab: string; agent: string; name: string; x: number; y: number; p: number; throws: (Pick<Throw, 'ab' | 'agent' | 'k' | 'teams' | 'lands'> & { at: string })[]; traded: [three: number, fewer: number] | null; seen: Stood['seen'] }
export interface Short { stood: Stood | null; odin: Odin | null; past: Past | null }
export function shortOf(U: Utility, team: string, place: (x: number, y: number) => string, check?: ClearCheck): Short {
  const q: Ask = { team, side: 'def', buy: 'all', who: null, from: -99, to: 999, last: 16 }, seen = (l: number[]): Stood['seen'] => l.map(i => { const r = U.rounds[i], g = U.games[r.g]; return [g.id, g.n, r.n]; }), o = operator(forGun(U, 'odin'), q, []), full = o.buys[3], top = o.holders.filter(h => h.p != null).sort((a, b) => b.p! - a.p!)[0], now = carriers(U, team);
  const s = abilitiesOf(U, q, 'trap').flatMap(k => (now.has(k.agent) ? k.spots : [])).sort((a, b) => b.p - a.p)[0], c = s && clearing(U, team, s);
  return {
    stood: stoodOf(U, team), odin: full.p == null || full.usual == null ? null : { p: full.p, usual: full.usual, who: top && top.k >= 3 ? top.name : null, sure: !!top && top.p! >= 0.5, at: (stoodOf(forGun(U, 'odin'), team)?.places ?? []).slice(0, 2).map(q => q.name), seen: seen(o.fights.map(f => f.r).sort((a, b) => b - a)) },
    past: !s || s.p < 0.3 || !c.throws.length ? null : { ab: s.ab, agent: ABILITIES[s.ab].agent, name: place(s.x, s.y), x: s.x, y: s.y, p: s.p, throws: c.throws.slice(0, 12).map(({ ab, agent, k, teams, lands, x, y }) => ({ ab, agent, k, teams, lands, at: place(x, y) })), traded: check?.close.traded.held ? [check.close.traded.yes, check.close.traded.no] : null, seen: seen(s.seen) },
  };
}
