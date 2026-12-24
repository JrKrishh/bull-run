// Shapes of the files prep/ writes into local-data/, and their loaders.
export interface Callout { name: string; sup: string; x: number; y: number }
export interface MapView { xMul: number; yMul: number; xAdd: number; yAdd: number }
export interface MapData {
  map: string; cell: number; bounds: { min: { x: number; y: number }; max: { x: number; y: number } };
  w: number; h: number; density: string; callouts: Callout[]; view: MapView | null;
}
export interface Cast { t: number; s: number; ab: string; sl: string; x: number; y: number; z: number; dx: number; dy: number; dz: number; q: string }
export interface Kill { t: number; k: number; v: number; w: string; kx: number; ky: number; vx: number; vy: number }
export type DrillType = 'site' | 'op' | 'trap';
export interface Drill {
  type: DrillType; game: number; n: number; side: 'atk' | 'def'; econ: string; oppEcon: string; win: boolean;
  players: { name: string; agent: string; us: boolean }[];
  freeze: number; look?: string; holder?: number; ability?: string;
  answer: { site?: string; t: number; x: number; y: number; region: string; how?: string };
  snaps: (number | null)[][]; casts: Cast[]; kills: Kill[];
}
export interface Deck {
  team: { id: string; name: string }; map: string; rounds: { atk: number; def: number };
  games: { seriesId: string; gameNumber: number; date: string; event: string; opp: string; patch: string }[];
  drills: Drill[];
}
export interface TeamEntry {
  id: string; name: string; events: string[]; games: number;
  maps: Record<string, { games: number; used: number; site: number; op: number; trap: number; last: string }>;
}
export interface Index { built: string; maps: string[]; teams: TeamEntry[] }

const cache = new Map<string, Promise<any>>();
function get<T>(url: string): Promise<T> {
  if (!cache.has(url)) cache.set(url, fetch(url).then(r => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); }));
  return cache.get(url)!;
}
export const loadIndex = () => get<Index>('/local-data/index.json');
export const loadMap = (map: string) => get<MapData>(`/local-data/maps/${map}.json`);
export const loadDeck = (teamId: string, map: string) => get<Deck>(`/local-data/decks/${teamId}__${map}.json`);

export const nearest = (cs: Callout[], x: number, y: number) => {
  let best = cs[0], bd = Infinity;
  for (const c of cs) { const d = (c.x - x) ** 2 + (c.y - y) ** 2; if (d < bd) { bd = d; best = c; } }
  return best;
};

export const ABILITY_NAMES: Record<string, string> = {
  trapwire: 'Trapwire', spycam: 'Spycam', alarmbot: 'Alarmbot', turret: 'Turret', trademark: 'Trademark',
  'sonic-sensor': 'Sonic Sensor', shear: 'Shear', razorvine: 'Razorvine', 'barrier-mesh': 'Barrier Mesh',
};
export const titleCase = (s: string) => s.split(/[-/ ]/).map(w => w[0]?.toUpperCase() + w.slice(1)).join(' ');
export const fmtTime = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
