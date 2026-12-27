// What to look for on the Spots screen: which places, in which order, and the words for them.
import type { Nook, NookFile, NookView } from './data.ts';

export type Tab = 'camp' | 'hide' | 'blind' | 'peek';
/** A camp spot counts as a hiding spot when people who walk up to it see it from no further than this (m). */
export const HIDDEN = 6;
export const TABS: Record<Tab, { name: string; k: Nook['k']; views: NookView[]; what: string }> = {
  camp: { name: 'Camp spots', k: 'camp', views: ['def', 'post'], what: 'Where players stayed for five seconds or more. The lit floor is what they see from there.' },
  hide: { name: 'Hiding spots', k: 'camp', views: ['def', 'post'], what: `Camp spots you only see from ${HIDDEN} metres or less as you walk up. Clear these before you walk past.` },
  blind: { name: 'Blind spots', k: 'caught', views: ['def', 'atk', 'post'], what: 'Red floor: the other side stands there, and you see them only when you are close. The arrows are kills on players who were walking the other way.' },
  peek: { name: 'Blind peeks', k: 'peek', views: ['atk', 'def'], what: 'Where players walked out into somebody who stood still and waited.' },
};
export const VIEWS: Record<NookView, string> = { def: 'Defense', atk: 'Attack', post: 'After the plant' };

export interface Row { s: Nook; mine: Nook['t'][string] | null; n: number; of: number; usual: number }
/** One place, and how often this team (null: anybody) used it lately. */
export function rowOf(f: NookFile, s: Nook, v: NookView, team: string | null): Row { const of = team ? f.teams[team]?.[v] ?? 0 : f.base[v], mine = team ? s.t[team] ?? null : null; return { s, mine, n: team ? mine?.n ?? 0 : s.n, of, usual: f.base[v] ? (s.n / f.base[v]) * of : 0 }; }
/** The places of a tab: those a team used in two rounds or more, by how often; then the most common ones of all teams. */
export function ranked(f: NookFile, tab: Tab, v: NookView, team: string | null): { own: Row[]; others: Row[] } {
  const l = f.spots.filter(s => s.k === TABS[tab].k && s.v === v && (tab !== 'hide' || (s.see != null && s.see <= HIDDEN))), row = (s: Nook) => rowOf(f, s, v, team), all = [...l].sort((a, b) => b.n - a.n); if (!team) return { own: all.slice(0, 16).map(row), others: [] };
  const own = l.filter(s => s.t[team]?.n >= 2).map(row).sort((a, b) => b.n - a.n || b.s.n - a.s.n).slice(0, 14), has = new Set(own.map(r => r.s)); return { own, others: all.filter(s => !has.has(s)).slice(0, own.length < 5 ? 12 : 6).map(row) };
}

/** How sure it is to come back, for a team's own spots only: it held up in later matches (prep/mapcheck.ts). */
/** The defence spots of a team that keep coming back, surest first; each place once. */
export function camps(f: NookFile, team: string): Row[] { const l = f.spots.filter(s => s.k === 'camp' && s.v === 'def' && s.t[team]?.again).map(s => rowOf(f, s, 'def', team)).sort((a, b) => b.mine!.again![0] - a.mine!.again![0] || b.n - a.n), said = new Set<string>(); return l.filter(r => !said.has(placeOf(r.s)) && !!said.add(placeOf(r.s))); }
export const again = (r: Row): string => { const a = r.mine?.again; return a ? `Theirs: expect it in ${inTen(a[0])} matches, ${inTen(a[1])} for a usual team` : ''; };
export const inTen = (p: number) => { const n = Math.round(p * 10); return n < 1 ? 'fewer than 1 of 10' : n > 9 ? 'nearly all' : `${n} of 10`; };
/** Where a camp spot is and where it looks. */
export const placeOf = (s: Nook) => (s.to && s.to !== s.out ? `${s.out}, toward ${s.to}` : s.out);
const times = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** Where it is, how often, and what is special about it. `them`: the team's name, or null for everybody. */
export function words(tab: Tab, r: Row, them: string | null): { title: string; often: string; more: string } {
  const { s } = r, usual = r.usual < 1 ? 'less than 1' : String(Math.round(r.usual));
  const far = s.tx == null ? '' : `, ${Math.round(Math.hypot(s.tx - s.x, s.ty! - s.y) / 100)} m`;
  const title = tab === 'peek' ? `${s.to && s.to !== s.out ? `${s.out} → ${s.to}` : s.out}${far}` : tab === 'blind' ? `From ${s.out}${far}` : placeOf(s);
  const often = them && r.n > 1 ? `${r.n} of ${times(r.of, 'round')} · a usual team ${usual}` : them ? `${r.n ? 'Once by them' : 'Not seen from them'} lately · ${times(s.n, 'round')}, all teams` : times(s.n, 'round');
  const more = tab === 'peek' ? `All teams: the one who walked out lost ${s.won![1] - s.won![0]} of ${times(s.won![1], 'fight')}. ${s.bare} of ${s.n} went out with nothing thrown first.`
    : tab === 'blind' ? `Players hit${s.to ? ` around ${s.to}` : ''} were walking the other way. Look back here before you go on.`
      : `${s.see != null ? `Walking up, you see it from ${s.see} m. ` : ''}${s.kills ? `All teams: ${times(s.kills, 'kill')} from here in ${times(s.n, 'round')}.` : ''}`;
  return { title, often, more: more.trim() };
}

/** The floor people see late, as a colour for every square of the map's shape: strongest up to 3 m, gone at 8 m. */
export function lateFloor(f: NookFile, v: 'def' | 'post', w: number, h: number): Uint8Array {
  const d = Uint8Array.from(atob(f.late[v]), c => c.charCodeAt(0)), out = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const a = Math.floor(i / 3), b = Math.floor(j / 3), m = a < f.late.w && b < f.late.h ? d[b * f.late.w + a] / 10 : 0; if (m) out[j * w + i] = Math.round(255 * Math.max(0, Math.min(1, (8 - m) / 5))); }
  return out;
}
