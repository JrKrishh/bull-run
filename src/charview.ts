// Characters: who each player picks and will most likely pick next, what they do with every ability in the opening, going
// into a site and after the plant, from where, and what they buy. Next to everybody else on the same character.
import { next, PHASES, THEN, ways, WHEN, type Character, type Person, type Phase, type Use, type UsedFile, type Way } from './agents.ts';
import { loadAgentsCheck, loadCharacters, loadIndex, loadMap, loadSpots, loadTeamFile, loadUsed, titleCase, type PlayerSpots, type TeamFile } from './data.ts';
import { abilityName } from './habits.ts';
import { COLORS, MapView } from './mapview.ts';
import { settle } from './matchup.ts';
import { near } from './after.ts';
import { gunVerdict } from './players.ts';
import { waysOf, type Side } from './spots.ts';
import { app, esc, h, pct, running, sel, visit } from './ui.ts';
import { watch } from './watch.ts';

const state = { whose: 'them' as 'them' | 'us', player: '', agent: '', side: 'atk' as Side, phase: 'in' as Phase, site: '', at: 0 };
const OF: Record<Side, Record<Phase, string>> = { atk: { open: 'attack rounds', in: 'site hits', after: 'plants' }, def: { open: 'defence rounds', in: 'hits against them', after: 'plants against them' } };
interface Team { id: string; name: string; five: Person[]; used: UsedFile | null; file: TeamFile | null; spots: PlayerSpots[]; color: string }

/** The habits worth a sentence: far enough from the others to plan on, the farthest first. */
const strong = (c: Character) => c.use.filter(u => u.stands).sort((a, b) => Math.abs(b.expect - b.usual) - Math.abs(a.expect - a.usual));
const say = (u: Use) => `${abilityName(u.ab)} ${THEN[u.side][u.phase]}: expect ${pct(u.expect)} of the time, others ${pct(u.usual)}`;
const picks = (n: number) => (n === 1 ? 'the last time' : n === 2 ? 'twice in a row' : `${n} times in a row`);

export async function showCharacters() {
  const gone = visit(), index = await loadIndex().catch(() => null); if (!index) { app.replaceChildren(h('<div class="empty">No data yet. See the README for the build.</div>')); return; }
  const { us, them } = settle(index), get = async (t: { id: string; name: string }, color: string): Promise<Team | null> => { const [c, used, file, s] = await Promise.all([loadCharacters(t.id).catch(() => null), loadUsed(t.id, sel.map).catch(() => null), loadTeamFile(t.id, sel.map).catch(() => null), loadSpots(t.id, sel.map).catch(() => null)]); return c && { id: t.id, name: t.name, five: c.five, used, file, spots: s?.players ?? [], color }; };
  const [map, C, theirs, ours] = await Promise.all([loadMap(sel.map), loadAgentsCheck().catch(() => null), get(them, COLORS.them), get(us, COLORS.accent)]);
  if (gone()) return; if (!C || !theirs) { app.replaceChildren(h('<div class="empty">Nothing here yet. Run <code>node prep/agents.ts</code>.</div>')); return; }
  const el = h(`<div class="screen files chars"><section class="col"><div class="list" id="who2"></div></section><div class="stage"><canvas></canvas><div class="hud wrap" id="tools"></div><div class="legend"><span id="ask"></span></div></div><aside class="side" id="info"></aside></div>`); app.replaceChildren(el);
  const stage = el.querySelector<HTMLElement>('.stage')!, view = new MapView(el.querySelector('canvas')!, map), side = el.querySelector<HTMLElement>('#info')!, here = [...new Set(map.callouts.filter(c => / Site$/.test(c.name)).map(c => c.sup))].sort(); let stop: (() => void) | null = null, list: (Way & { who: number; agent: string })[] = [];
  const T = () => (state.whose === 'us' && ours ? ours : theirs), one = () => T().five.find(p => p.name === state.player) ?? null, agent = () => one()?.characters.find(c => c.agent === state.agent) ?? null, name = (x: number, y: number) => near(map.callouts, x, y);

  const mark = (w: Way, k: number, on: boolean) => { const col = T().color, L = Math.hypot(w.dx, w.dy) || 1; if (w.lx != null) { view.line(w.x, w.y, w.lx, w.ly!, col, on ? 3.5 : 1.8, on ? 0.95 : 0.4, true); if (on) view.pool(w.lx, w.ly!, 2.5, '#ff8a3d', 0.35); } else view.arrow(w.x, w.y, w.dx / L, w.dy / L, col, on ? 9 : 6, on ? 0.95 : 0.45); view.badge(w.x, w.y, String(k + 1), col, on); };
  view.redraw = () => draw(); const draw = () => { if (stop) return; view.drawBase(); list.forEach((w, k) => { if (k !== state.at) mark(w, k, false); }); if (list[state.at]) mark(list[state.at], state.at, true); };
  const close = () => { stop?.(); stop = null; };

  const people = () => {
    const group = (whose: 'them' | 'us', t: Team) => [h(`<h2 class="${whose}">${esc(t.name)}</h2>`), ...['', ...t.five.map(p => p.name)].map(n => { const p = t.five.find(x => x.name === n), on = state.whose === whose && state.player === n, b = h(`<button class="item ${on ? 'on' : ''}"><span>${n ? esc(n) : 'All five'}</span>${p ? `<small>${titleCase(next(p, sel.map, C)?.agent ?? p.characters[0].agent)}</small>` : ''}</button>`); b.onclick = () => { close(); Object.assign(state, { whose, player: n, agent: '', at: 0, site: '' }); render(); }; return b; })];
    el.querySelector('#who2')!.replaceChildren(...group('them', theirs), ...(ours ? group('us', ours) : []));
  };
  const tools = () => {
    const chip = (yes: boolean, data: string, text: string) => `<button class="chip ${yes ? 'on' : ''}" ${data}>${esc(text)}</button>`, gap = '<span class="gap"></span>', box = el.querySelector('#tools')!, p = one();
    box.innerHTML = `${p ? p.characters.slice(0, 6).map(c => chip(c.agent === state.agent, `data-agent="${esc(c.agent)}"`, titleCase(c.agent))).join('') + gap : ''}${(['atk', 'def'] as const).map(s => chip(s === state.side, `data-side="${s}"`, s === 'atk' ? 'Attack' : 'Defence')).join('')}${gap}${(['open', 'in', 'after'] as const).map(k => chip(k === state.phase, `data-phase="${k}"`, PHASES[state.side][k])).join('')}${state.phase === 'open' ? '' : gap + here.map(s => chip(s === state.site, `data-site="${esc(s)}"`, s)).join('')}`;
    box.querySelectorAll<HTMLButtonElement>('button').forEach(b => (b.onclick = () => { close(); const d = b.dataset; if (d.agent) state.agent = d.agent; if (d.side) state.side = d.side as Side; if (d.phase) { state.phase = d.phase as Phase; if (d.phase === 'open') state.site = ''; } if (d.site) state.site = state.site === d.site ? '' : d.site; state.at = 0; render(); }));
  };
  const pick = (p: Person) => { const n = next(p, sel.map, C); return n ? `Picked <b>${titleCase(n.agent)}</b> on ${titleCase(sel.map)} ${picks(n.run)}. After that, the same pick came again ${pct(n.p)} of the time in later matches.` : `Not seen on ${titleCase(sel.map)} yet.`; };
  const rowsOf = () => list.map((w, k) => `<div class="spot ${k === state.at ? 'on' : ''}" data-row="${k}" tabindex="0"><b class="num">${k + 1}</b><span>${esc(abilityName(w.ab))} from ${esc(name(w.x, w.y))}${w.lx != null ? ` to ${esc(name(w.lx, w.ly!))}` : ''}</span><small>${state.player ? '' : `<b>${esc(T().five[w.who].name)}</b>, ${titleCase(w.agent)} · `}${w.k} of ${w.of} ${w.site && !state.site ? `${esc(w.site)} ` : ''}rounds · ${WHEN[state.phase](w.rel)}</small>${k === state.at && w.seen.length ? `<button class="see" data-watch>Watch ${w.seen.length === 1 ? 'the round' : `${Math.min(12, w.seen.length)} rounds`}</button>` : ''}</div>`).join('') || `<div class="l">${T().used ? state.player ? `Nothing used from the same place twice in their last ${T().used!.games.length} games here.` : 'Nothing comes from the same place in a quarter of the rounds. Pick a player to see more.' : 'Their matches on this map are not in the built files.'}</div>`;
  /** The rows and their button. */
  const act = () => {
    const t = T(); side.querySelectorAll<HTMLElement>('[data-row]').forEach(b => { const go = () => { close(); state.at = Number(b.dataset.row); words(); draw(); }; b.onclick = go; b.onkeydown = e => { if (e.key === 'Enter' && e.target === b) go(); }; });
    side.querySelector<HTMLButtonElement>('[data-watch]')?.addEventListener('click', e => { e.stopPropagation(); close(); const w = list[state.at], who = t.five[w.who].name; stage.scrollIntoView({ block: 'nearest' }); stop = watch(view, stage, { team: { id: t.id, name: t.name }, games: t.used!.games.map(g => ({ seriesId: g.id, gameNumber: g.n, date: g.date, opp: g.opp, team: g.team })) }, { key: `moment:${who}`, group: state.whose === 'us' ? 'you' : 'them', text: `${who}: ${abilityName(w.ab)} from ${name(w.x, w.y)}`, seen: w.seen.map(([g, n, ms]) => [g, n, w.x, w.y, ms] as const), spot: { x: w.x, y: w.y, name: name(w.x, w.y) } }, () => { stop = null; draw(); }, { back: 'Back to the map' }); });
  };
  const all = () => {
    const t = T(), B = C.ways[state.phase]; side.innerHTML = `<div><div class="q">${esc(t.name)}: ${esc(state.site && state.phase === 'in' ? (state.side === 'atk' ? `going into ${state.site}` : `as a hit on ${state.site} comes in`) : `${THEN[state.side][state.phase]}${state.site ? ` on ${state.site}` : ''}`)}</div><div class="meta">${titleCase(sel.map)} · the five who played their latest match, each on the character they will most likely pick</div></div>
      <div class="card"><div class="evid">${state.phase === 'in' ? 'IN THIS ORDER' : 'FROM THE SAME PLACE'}</div>${rowsOf()}<div class="l">Done from the same place in a quarter of the rounds or more. In the next match such a thing came again in ${pct(B.was)} of the rounds where we counted ${pct(B.said)}.</div></div>
      <div class="evid">WHO PLAYS WHAT</div>
      ${t.five.map((p, i) => { const n = next(p, sel.map, C), c = p.characters.find(x => x.agent === n?.agent) ?? p.characters[0], s = strong(c).slice(0, 2); return `<button class="card spot" data-p="${i}"><b>${esc(p.name)}</b> <small>${p.characters.slice(0, 3).map(x => `${titleCase(x.agent)} ${x.maps}`).join(', ')} of ${p.maps} maps</small><span>${n ? `Next here most likely ${titleCase(n.agent)} (${pct(n.p)})` : `Not seen on ${titleCase(sel.map)}`}</span><small>${s.map(u => esc(say(u))).join('<br>') || `Uses ${titleCase(c.agent)} much like others do`}</small><small>Buys: ${p.buys.slice(0, 2).map(([g, k]) => `${titleCase(g)} ${pct(k / p.buys.reduce((a, b) => a + b[1], 0))}`).join(', ')}</small></button>`; }).join('')}
      <p class="note">How somebody uses an ability is a habit: on later matches, gaps we put at ${Math.round(100 * C.use.said)} points came in at ${Math.round(100 * C.use.was)}, ${pct(C.use.same)} of ${C.use.claims} on the side we said.</p>`;
    act(); side.querySelectorAll<HTMLButtonElement>('[data-p]').forEach(b => (b.onclick = () => { Object.assign(state, { player: t.five[Number(b.dataset.p)].name, agent: '', at: 0 }); render(); }));
  };
  const words = () => {
    const p = one(), t = T(); if (!p) { all(); return; } const c = agent()!, use = c.use.filter(u => u.side === state.side && u.phase === state.phase).sort((a, b) => b.k / b.n - a.k / a.n), F = t.file?.players.find(x => x.name === p.name), style = (() => { const s = t.spots.find(x => x.name === p.name); return s ? waysOf(s, state.side).filter(w => w.stands) : []; })(), buys = p.buys.reduce((a, b) => a + b[1], 0), hl = strong(c).slice(0, 3), when = (u: Use) => (u.at == null ? '' : WHEN[u.phase](u.at));
    side.innerHTML = `<div><div class="q">${esc(p.name)} on ${titleCase(c.agent)}</div><div class="meta">${p.maps} maps played, ${c.maps} on ${titleCase(c.agent)}</div></div><p class="lead">${pick(p)}</p>
      <div class="card"><div class="evid">WHAT ${esc(p.name.toUpperCase())} DOES DIFFERENTLY ON ${esc(titleCase(c.agent).toUpperCase())} · ALL MAPS</div>${hl.length ? hl.map(u => `<div class="l"><b>${esc(say(u))}.</b></div>`).join('') : `<div class="l">Nothing far enough from other ${titleCase(c.agent)} players to plan on.</div>`}</div>
      <div class="card"><div class="evid">${esc(PHASES[state.side][state.phase].toUpperCase())} · ${state.side === 'atk' ? 'ATTACK' : 'DEFENCE'} · ALL MAPS</div><table class="mini"><tr><th>Ability</th><th>Used in</th><th>Others</th><th>When</th></tr>${use.map(u => `<tr class="${u.stands ? 'own' : ''}"><td>${esc(abilityName(u.ab))}</td><td>${pct(u.k / u.n)}</td><td>${pct(u.usual)}</td><td>${when(u)}</td></tr>`).join('')}</table><div class="l">Share of ${use[0]?.n ?? 0} ${OF[state.side][state.phase]} they were alive for. Bold: far enough from the others to plan on.</div></div>
      <div class="card"><div class="evid">FROM WHERE ON ${esc(titleCase(sel.map).toUpperCase())}${state.site ? ` · ${esc(state.site)} SITE` : ''}</div>${rowsOf()}</div>
      ${style.length ? `<div class="card"><div class="evid">HOW THEY FIGHT ON ${state.side === 'atk' ? 'ATTACK' : 'DEFENCE'} · ALL MAPS</div><table class="mini"><tr><th></th><th>${esc(p.name)}</th><th>Others</th></tr>${style.map(w => `<tr class="own"><td>${w.name}</td><td>${w.own}</td><td>${w.usual}</td></tr>`).join('')}</table></div>` : ''}
      <div class="card"><div class="evid">GUNS · ALL MAPS</div><div class="l">On full buys: ${p.buys.slice(0, 4).map(([g, k]) => `<b>${titleCase(g)}</b> ${pct(k / buys)}`).join(', ')}. The gun somebody bought most stayed the same later for ${C.guns.same} of ${C.guns.players} players.</div>${F ? `<div class="l">${gunVerdict(F.guns.rows, F.guns.rifle)}</div>` : ''}</div>
      <div class="card"><div class="evid">RESULTS BY CHARACTER · ALL MAPS</div><table class="mini"><tr><th></th><th>Maps</th><th>Won</th><th>Rounds won</th><th>Kills–deaths</th></tr>${p.characters.slice(0, 6).map(x => `<tr><td>${titleCase(x.agent)}</td><td>${x.maps}</td><td>${x.won} (${pct(x.won / x.maps)})</td><td>${pct(x.roundsWon / x.rounds)}</td><td>${x.kills}–${x.deaths}</td></tr>`).join('')}</table><div class="l">Do not plan on these. Doing better with one character than with their others did not come again in later matches (${C.results.pairs} cases compared).</div></div>`;
    act();
  };
  const render = () => {
    if (state.player && !one()) state.player = ''; const p = one(); if (!p && !state.site && state.phase !== 'open') state.site = here[0] ?? ''; if (p && !agent()) state.agent = next(p, sel.map, C)?.agent ?? p.characters[0].agent;
    const F = T().used, near5 = (p ? [p] : T().five).flatMap(q => { const who = T().five.indexOf(q), agent = p ? state.agent : next(q, sel.map, C)?.agent; return F && agent ? ways(F, { who, agent, side: state.side, phase: state.phase, site: state.site || undefined }).filter(w => w.k >= 2).map(w => ({ ...w, who, agent })) : []; });
    list = p ? near5.slice(0, 9) : near5.filter(w => w.k / w.of >= 0.25).sort((a, b) => b.k / b.of - a.k / a.of).slice(0, 10).sort((a, b) => a.rel - b.rel);
    el.querySelector('#ask')!.textContent = list.length ? 'Numbers match the list. A line ends where it came down, worked out from the throw; an arrow only shows the aim.' : ''; people(); tools(); words(); draw();
  };
  const resize = () => { view.fit(); draw(); }; window.addEventListener('resize', resize); running.stop = () => { close(); window.removeEventListener('resize', resize); }; render();
}
