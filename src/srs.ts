// Players, and what each has learned, kept in this browser (localStorage). Leitner boxes per habit:
// a right answer moves a habit up a box, a wrong one sends it back to box 1; low boxes come up more often.
import type { Deck, Drill, DrillType } from './data.ts';
import { evidence } from './habits.ts';

export interface Profile { id: string; name: string; role: string }
export interface HabitStat { box: number; seen: number; right: number; last: number }
interface Store { profiles: Profile[]; current: string | null; progress: Record<string, Record<string, Record<string, HabitStat>>> }

const KEY = 'read-the-round.v1';
const load = (): Store => { try { return JSON.parse(localStorage.getItem(KEY) ?? '') as Store; } catch { return { profiles: [], current: null, progress: {} }; } };
let store = load();
const save = () => localStorage.setItem(KEY, JSON.stringify(store));

export const ROLES = ['IGL', 'Duelist', 'Initiator', 'Controller', 'Sentinel', 'Coach'];
export const profiles = () => store.profiles;
export const current = () => store.profiles.find(p => p.id === store.current) ?? null;
export function addProfile(name: string, role: string) {
  const p = { id: Math.random().toString(36).slice(2, 9), name: name.trim() || 'Player', role };
  store.profiles.push(p); store.current = p.id; save(); return p;
}
export function setCurrent(id: string) { store.current = id; save(); }
export function removeProfile(id: string) { store.profiles = store.profiles.filter(p => p.id !== id); delete store.progress[id]; if (store.current === id) store.current = store.profiles[0]?.id ?? null; save(); }

export const deckKey = (deck: Deck) => `${deck.team.id}__${deck.map}`;
export function stats(profileId: string, deck: Deck): Record<string, HabitStat> { return store.progress[profileId]?.[deckKey(deck)] ?? {}; }

export function record(profileId: string, deck: Deck, habit: string, correct: boolean) {
  const p = (store.progress[profileId] ??= {}), d = (p[deckKey(deck)] ??= {});
  const h = (d[habit] ??= { box: 1, seen: 0, right: 0, last: 0 });
  h.seen++; if (correct) { h.right++; h.box = Math.min(5, h.box + 1); } else h.box = 1;
  h.last = Date.now(); save();
}

/** Roles get the questions that matter to them; everyone gets "which site". */
export function typesFor(role: string): DrillType[] {
  if (role === 'Duelist') return ['op', 'site'];
  if (role === 'Initiator' || role === 'Controller') return ['site', 'trap', 'op'];
  if (role === 'Sentinel') return ['site', 'op'];
  return ['site', 'op', 'trap'];
}

/** Pick a session: weakest habits first (lowest box, least recently seen), a mix of types, no round twice. */
export function buildSession(deck: Deck, profileId: string, types: DrillType[], size = 10): Drill[] {
  const st = stats(profileId, deck);
  const pool = deck.drills.filter(d => types.includes(d.type));
  const scored = pool.map(d => {
    const h = st[evidence(deck, d).key];
    const box = h?.box ?? 0, age = h ? (Date.now() - h.last) / 3.6e6 : 999;
    return { d, s: box * 10 - Math.min(age, 48) / 8 + Math.random() * 6 };
  }).sort((a, b) => a.s - b.s);
  const out: Drill[] = [], used = new Set<string>(), perType = new Map<string, number>();
  const cap = Math.ceil(size / Math.max(1, types.filter(t => pool.some(d => d.type === t)).length)) + 1;
  for (const { d } of scored) {
    const id = `${d.game}:${d.n}`;
    if (used.has(id) || (perType.get(d.type) ?? 0) >= cap) continue;
    used.add(id); perType.set(d.type, (perType.get(d.type) ?? 0) + 1); out.push(d);
    if (out.length >= size) break;
  }
  return out;
}
