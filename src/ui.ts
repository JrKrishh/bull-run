// Small shared bits of the interface: building elements, the current selection, drill names.
import type { DrillType } from './data.ts';

export const app = document.getElementById('app')!;
export const h = (html: string) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild as HTMLElement; };
export const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
export const pct = (v: number) => `${Math.round(100 * v)}%`;
/** Set by whichever screen is running an animation, so leaving the screen can stop it. */
export const running: { stop: (() => void) | null } = { stop: null };

const KEY = 'read-the-round.sel';
const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; } })();
export const sel = { us: (saved.us ?? '79') as string, team: (saved.team ?? '') as string, map: (saved.map ?? '') as string, types: new Set<DrillType>(saved.types ?? ['site', 'next', 'aim', 'op', 'trap']) };
export const saveSel = () => localStorage.setItem(KEY, JSON.stringify({ ...sel, types: [...sel.types] }));

export const TYPE_INFO: Record<DrillType, [string, string]> = {
  site: ['Which site?', 'Their attack, paused before they commit'],
  next: ['Where next?', 'A player shows themselves: where are they 10 s later?'],
  aim: ['Which way do they shoot?', 'A player holding a spot: call the angle'],
  op: ['Where is their Operator?', 'Their defense: where the Op takes its first fight'],
  trap: ['Where is the trap?', 'Their sentinel utility, set before the round'],
};
