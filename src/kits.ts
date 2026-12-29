// What each character can do, in our own words: so that the strategist hands out jobs a player can carry out, and the
// checker can tell when an ability is put into the wrong hands. Ultimates are left out: nobody knows before the match
// when one is ready. The names are the ones in the match files (abilityName in src/habits.ts).
import { ABILITY_NAMES, titleCase } from './data.ts';
import { ABILITIES, type Sort } from './utility.ts';

const DOES: Record<string, Record<string, string>> = {
  astra: { 'nebula-dissipate': 'smoke', 'nova-pulse': 'stuns', 'gravity-well': 'pulls players together' },
  breach: { flashpoint: 'flash through a wall', 'fault-line': 'long stun through walls', aftershock: 'clears a corner behind a wall' },
  brimstone: { 'sky-smoke': 'smokes', incendiary: 'fire on the floor', 'stim-beacon': 'speeds teammates up' },
  chamber: { trademark: 'trap that slows', rendezvous: 'teleport back to safety', headhunter: 'heavy pistol' },
  clove: { ruse: 'smokes', meddle: 'weakens whoever it hits', 'pick-me-up': 'speed after a kill' },
  cypher: { trapwire: 'wire that catches and shows who walks in', spycam: 'camera', 'cyber-cage': 'small smoke that gives a sound' },
  deadlock: { 'sonic-sensor': 'trap that stuns on noise', gravnet: 'net that holds players down', 'barrier-mesh': 'wall that stops movement' },
  fade: { haunt: 'shows who is in sight of it', prowler: 'hunts a player and blinds them', seize: 'holds players in one place' },
  gekko: { dizzy: 'blinds', wingman: 'stuns, or plants and defuses', 'mosh-pit': 'damage on the floor' },
  harbor: { cove: 'smoke', 'high-tide': 'long wall that blocks the view', 'storm-surge': 'blinds and slows', cascade: 'moving wall that blocks the view' },
  iso: { undercut: 'makes whoever it hits easier to kill', contingency: 'moving wall that blocks the view', 'double-tap': 'shield' },
  jett: { cloudburst: 'short smoke', tailwind: 'dash', updraft: 'jump up' },
  'kay/o': { 'zero-point': 'takes abilities away from whoever is near it', 'flash-drive': 'flash', 'frag-ment': 'damage on the floor' },
  killjoy: { turret: 'shoots and shows who comes', alarmbot: 'trap that makes players easier to kill', nanoswarm: 'hidden damage on the floor' },
  miks: { waveform: 'smokes', 'm-pulse': 'stuns, or heals teammates', harmonize: 'speeds a teammate up' },
  neon: { 'fast-lane': 'two walls that hide a run', 'relay-bolt': 'stuns', 'high-gear': 'sprint and slide' },
  omen: { 'dark-cover': 'smokes', paranoia: 'blinds, passes through walls', 'shrouded-step': 'short teleport' },
  phoenix: { curveball: 'flash around a corner', 'hot-hands': 'fire on the floor', blaze: 'fire wall that blocks the view' },
  raze: { 'boom-bot': 'hunts the first player it sees', 'paint-shells': 'grenade', 'blast-pack': 'jump, or a small explosion' },
  reyna: { leer: 'blinds whoever looks at it', devour: 'heals after a kill', dismiss: 'escape after a kill' },
  sage: { 'slow-orb': 'slows', 'barrier-orb': 'wall', 'healing-orb': 'heals' },
  skye: { 'guiding-light': 'flash', trailblazer: 'searches and stuns', regrowth: 'heals teammates' },
  sova: { 'recon-bolt': 'shows who is in sight of it', 'owl-drone': 'scouts ahead', 'shock-bolt': 'damage' },
  tejo: { 'stealth-drone': 'scouts ahead and takes abilities away', 'special-delivery': 'stuns', 'guided-salvo': 'damage at a marked place' },
  veto: { chokehold: 'trap that holds players in one place', interceptor: 'destroys what they throw', crosscut: 'teleport' },
  viper: { 'poison-cloud': 'smoke', 'toxic-screen': 'long wall that blocks the view', 'snake-bite': 'damage on the floor' },
  vyse: { razorvine: 'hidden slow and damage', 'arc-rose': 'flash set up beforehand', shear: 'trap that closes a way in' },
  waylay: { saturate: 'slows', refract: 'return to a marked place', 'light-speed': 'dash' },
  yoru: { blindside: 'flash off a wall', fakeout: 'decoy that blinds', gatecrash: 'teleport' },
};
export interface Tool { ab: string; name: string; does: string; sort: Sort | null }
const nameOf = (ab: string) => ABILITY_NAMES[ab] ?? titleCase(ab);
/** Every character by the name on screen, with what they carry. */
export const KITS: Record<string, Tool[]> = Object.fromEntries(Object.entries(DOES).map(([agent, l]) => [titleCase(agent), Object.entries(l).map(([ab, does]) => ({ ab, name: nameOf(ab), does, sort: ABILITIES[ab]?.sort ?? null }))]));
/** An ability by its name: the characters that have it. */
export const OWNERS = new Map<string, string[]>(); for (const [agent, l] of Object.entries(KITS)) for (const t of l) OWNERS.set(t.name, [...(OWNERS.get(t.name) ?? []), agent]);
