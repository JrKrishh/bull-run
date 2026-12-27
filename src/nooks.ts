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
/** The places of a tab: those a team used in two rounds or more, by how often; then the most common ones of all teams. */
export function ranked(f: NookFile, tab: Tab, v: NookView, team: string | null): { own: Row[]; others: Row[] } {
  const l = f.spots.filter(s => s.k === TABS[tab].k && s.v === v && (tab !== 'hide' || (s.see != null && s.see <= HIDDEN))), of = team ? f.teams[team]?.[v] ?? 0 : f.base[v];
  const row = (s: Nook, n: number, mine: Row['mine']): Row => ({ s, mine, n, of, usual: f.base[v] ? (s.n / f.base[v]) * of : 0 }), all = [...l].sort((a, b) => b.n - a.n); if (!team) return { own: all.slice(0, 16).map(s => row(s, s.n, null)), others: [] };
  const own = l.filter(s => s.t[team]?.n >= 2).map(s => row(s, s.t[team].n, s.t[team])).sort((a, b) => b.n - a.n || b.s.n - a.s.n).slice(0, 14), has = new Set(own.map(r => r.s)); return { own, others: all.filter(s => !has.has(s)).slice(0, own.length < 5 ? 12 : 6).map(s => row(s, s.t[team]?.n ?? 0, s.t[team] ?? null)) };
}

const times = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** Where it is, how often, and what is special about it. `them`: the team's name, or null for everybody. */
export function words(tab: Tab, r: Row, them: string | null): { title: string; often: string; more: string } {
  const { s } = r, usual = r.usual < 1 ? 'less than 1' : String(Math.round(r.usual));
  const far = s.tx == null ? '' : `, ${Math.round(Math.hypot(s.tx - s.x, s.ty! - s.y) / 100)} m`;
  const title = tab === 'peek' ? `${s.to && s.to !== s.out ? `${s.out} → ${s.to}` : s.out}${far}` : tab === 'blind' ? `From ${s.out}${far}` : s.to && s.to !== s.out ? `${s.out}, toward ${s.to}` : s.out;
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
