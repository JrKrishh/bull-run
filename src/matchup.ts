// The header's one choice: your team, the opponent, the map. Every screen reads it, and a change opens the screen on show again.
import { titleCase, type Index } from './data.ts';
import { esc, running, saveSel, sel, shell } from './ui.ts';

/** An opponent to start with: someone from our own latest event, on the map both teams played most. Draws the header too. */
export function settle(index: Index) {
  const us = index.teams.find(t => t.id === sel.us) ?? index.teams.find(t => t.name === 'Cloud9') ?? index.teams[0]; sel.us = us.id;
  let them = index.teams.find(t => t.id === sel.team);
  if (!them || them.id === us.id) { them = index.teams.filter(t => t.id !== us.id && t.events.includes(us.events.at(-1)!)).sort((a, b) => b.games - a.games)[0] ?? index.teams.find(t => t.id !== us.id)!; sel.map = ''; }
  sel.team = them.id;
  if (!them.maps[sel.map]) sel.map = Object.keys(them.maps).sort((a, b) => Math.min(them!.maps[b].games, us.maps[b]?.games ?? 0) - Math.min(them!.maps[a].games, us.maps[a]?.games ?? 0) || them!.maps[b].games - them!.maps[a].games)[0];
  saveSel(); bar(index, us, them); return { us, them };
}

/** Teams grouped by the last event they played, newest event names first. */
function options(index: Index, on: string) {
  const by = new Map<string, Index['teams']>(); for (const t of index.teams) { const e = t.events.at(-1) ?? 'Other'; by.set(e, [...(by.get(e) ?? []), t]); }
  return [...by].sort((a, b) => Number(/Americas/.test(b[0])) - Number(/Americas/.test(a[0])) || b[1].length - a[1].length)
    .map(([e, l]) => `<optgroup label="${esc(e)}">${l.map(t => `<option value="${t.id}" ${t.id === on ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</optgroup>`).join('');
}

function bar(index: Index, us: Index['teams'][number], them: Index['teams'][number]) {
  const box = document.getElementById('matchup')!, maps = Object.entries(them.maps).sort((a, b) => b[1].games - a[1].games);
  box.innerHTML = `<label class="us"><small>Your team</small><select id="us">${options(index, us.id)}</select></label><i>vs</i><label class="them"><small>Opponent</small><select id="them">${options(index, them.id)}</select></label><i>on</i>
    <label><small>Map</small><select id="map">${maps.map(([m, v]) => `<option value="${m}" ${m === sel.map ? 'selected' : ''}>${titleCase(m)} · ${v.games} game${v.games > 1 ? 's' : ''}</option>`).join('')}</select></label>`;
  const on = (id: string, set: (v: string) => void) => { box.querySelector<HTMLSelectElement>(id)!.onchange = e => { set((e.target as HTMLSelectElement).value); settle(index); running.stop?.(); shell.again(); }; };
  const teams = () => document.dispatchEvent(new Event('teams'));   // a screen may have one of the old team's players picked
  on('#us', v => { sel.us = v; teams(); }); on('#them', v => { sel.team = v; sel.map = ''; teams(); }); on('#map', v => { sel.map = v; });
}
