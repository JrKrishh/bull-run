// Spots: camp spots, hiding spots, blind spots and blind peeks on the measured 3D map, counted from real rounds.
// A click flies there and lights what can be seen from the spot; "Stand here" puts you in it, walls around you.
import { loadDeck, loadIndex, loadMap, loadNooks, titleCase, type Nook, type NookView } from './data.ts';
import { COLORS, MapView } from './mapview.ts';
import { settle } from './matchup.ts';
import { again, lateFloor, ranked, TABS, VIEWS, words, type Row, type Tab } from './nooks.ts';
import { sight } from './sight.ts';
import { app, esc, h, running, sel, visit } from './ui.ts';
import { watch } from './watch.ts';

const state = { tab: 'camp' as Tab, view: 'def' as NookView, whose: 'them' as 'them' | 'us' | 'all', at: 0 };

export async function showNooks() {
  const gone = visit(), index = await loadIndex().catch(() => null); if (!index) { app.replaceChildren(h('<div class="empty">No data yet. See the README for the build.</div>')); return; }
  const { us, them } = settle(index), [map, file, theirs, ours] = await Promise.all([loadMap(sel.map), loadNooks(sel.map).catch(() => null), loadDeck(them.id, sel.map), us.maps[sel.map] ? loadDeck(us.id, sel.map) : null]);
  if (gone()) return; if (!file || !map.shape) { app.replaceChildren(h('<div class="empty">No spots for this map yet. Run <code>node prep/shape.ts</code> and <code>node prep/nooks.ts</code>.</div>')); return; } if (!ours && state.whose === 'us') state.whose = 'them';
  const el = h(`<div class="screen spots"><div class="stage"><canvas></canvas><div class="hud wrap" id="tools"></div><div class="legend"><span id="ask"></span></div></div><aside class="side" id="info"></aside></div>`); app.replaceChildren(el);
  const stage = el.querySelector<HTMLElement>('.stage')!, view = new MapView(el.querySelector('canvas')!, map), side = el.querySelector<HTMLElement>('#info')!, S = sight(map.shape), { w, h: high } = map.shape; let stop: (() => void) | null = null, raf = 0, seat: 'spot' | 'way' | null = null;
  const team = () => (state.whose === 'them' ? them : state.whose === 'us' ? us : null), rows = () => { const r = ranked(file, state.tab, state.view, team()?.id ?? null); return [...r.own, ...r.others]; }, color = () => (state.whose === 'us' ? COLORS.accent : COLORS.them), on = (): Row | undefined => rows()[state.at];
  const aimOf = (s: Nook) => (s.tx == null ? 0 : Math.atan2(s.ty! - s.y, s.tx - s.x));

  view.redraw = () => draw(); const draw = () => {
    if (stop) return; if (seat && !view.standing) { seat = null; light(); list(); }   // left with the map's own buttons
    view.drawBase({ labels: !seat }); const l = rows(), now = on(), c = color(), pair = state.tab === 'peek' || state.tab === 'blind';
    if (seat) { const s = now!.s; if (seat === 'way') view.dot(s.x, s.y, c, 'HERE', { id: 'spot', fixed: true, aim: s.fx == null ? aimOf(s) : Math.atan2(s.fy! - s.y, s.fx - s.x) }); else if (s.fx != null) view.dot(s.fx, s.fy!, COLORS.us, 'COMING IN', { id: 'way', fixed: true, aim: Math.atan2(s.y - s.fy!, s.x - s.fx) }); else if (pair && s.tx != null) view.dot(s.tx, s.ty!, COLORS.us, state.tab === 'peek' ? 'WAITING' : 'WALKING AWAY', { id: 'way', fixed: true, aim: state.tab === 'peek' ? aimOf(s) + Math.PI : aimOf(s) }); return; }
    l.forEach((r, k) => { if (r === now || (k === state.at)) return; if (pair && r.s.tx != null) view.line(r.s.x, r.s.y, r.s.tx, r.s.ty!, c, 1.5, r.n ? 0.5 : 0.2, true); });
    l.forEach((r, k) => { if (k !== state.at) view.badge(r.s.x, r.s.y, String(k + 1), r.n ? c : '#7f93a7', false); }); if (!now) return; const s = now.s;
    if (pair && s.tx != null) view.line(s.x, s.y, s.tx, s.ty!, '#fff', 3.5, 0.95, true); view.dot(s.x, s.y, c, String(state.at + 1), { ring: '#fff', aim: s.tx == null ? null : aimOf(s) });
  };
  /** Light the floor: what somebody sees from the chosen spot, or, for blind spots, what others see late. */
  const light = () => { const now = on(); if (state.tab === 'blind') view.mark(state.view === 'atk' ? null : lateFloor(file, state.view, w, high), '#ff3b2f'); else if (now && seat !== 'spot') view.mark(S.sweep(now.s.x, now.s.y).map(v => v * (seat ? 110 : 215)), '#ffd873'); else view.mark(null); };
  /** Look that way, but turned to the open side when a wall is in your face. */
  const open = (x: number, y: number, aim: number) => { const V = S.sweep(x, y, 1200); let sum = 0, n = 0; for (let k = 0; k < V.length; k++) if (V[k]) { const a = Math.atan2(S.y + (Math.floor(k / S.w) + 0.5) * S.cell - y, S.x + ((k % S.w) + 0.5) * S.cell - x) - aim, d = Math.atan2(Math.sin(a), Math.cos(a)); if (Math.abs(d) < 0.9) { sum += d; n++; } } return aim + (n ? sum / n : 0); };
  /** Draw for as long as the camera is under way. */
  const roll = (ms: number) => { cancelAnimationFrame(raf); const end = performance.now() + ms, step = () => { draw(); if (performance.now() < end) raf = requestAnimationFrame(step); }; step(); };
  const go = (k: number) => { close(); state.at = k; light(); list(); const s = on()?.s; if (s) { stage.scrollIntoView({ block: 'nearest' }); view.fly(s.tx != null && Math.hypot(s.tx - s.x, s.ty! - s.y) < 3500 ? [[s.x, s.y], [s.tx, s.ty!]] : [[s.x, s.y]], 9, 900); roll(1000); } };
  const sit = async (how: 'spot' | 'way' | null) => { const s = on()?.s; if (!s) return; stage.scrollIntoView({ block: 'nearest' }); await view.stand(!how ? null : how === 'spot' ? { x: s.x, y: s.y, aim: open(s.x, s.y, s.fx != null ? Math.atan2(s.fy! - s.y, s.fx - s.x) : aimOf(s)) } : { x: s.fx!, y: s.fy!, aim: open(s.fx!, s.fy!, Math.atan2(s.y - s.fy!, s.x - s.fx!)) }); if (gone()) return; seat = how; light(); list(); draw(); };
  const close = () => { stop?.(); stop = null; if (seat) { seat = null; light(); void view.stand(null); } };

  const tools = () => {
    const chip = (yes: boolean, data: string, text: string) => `<button class="chip ${yes ? 'on' : ''}" ${data}>${esc(text)}</button>`, box = el.querySelector('#tools')!;
    box.innerHTML = `${(Object.keys(TABS) as Tab[]).map(t => chip(state.tab === t, `data-tab="${t}"`, TABS[t].name)).join('')}<span class="gap"></span>${TABS[state.tab].views.map(v => chip(state.view === v, `data-view="${v}"`, VIEWS[v])).join('')}<span class="gap"></span>${chip(state.whose === 'them', 'data-whose="them"', them.name)}${ours ? chip(state.whose === 'us', 'data-whose="us"', us.name) : ''}${chip(state.whose === 'all', 'data-whose="all"', 'All teams')}`;
    box.querySelectorAll<HTMLButtonElement>('button').forEach(b => (b.onclick = () => { close(); const d = b.dataset; if (d.tab) { state.tab = d.tab as Tab; if (!TABS[state.tab].views.includes(state.view)) state.view = TABS[state.tab].views[0]; } if (d.view) state.view = d.view as NookView; if (d.whose) state.whose = d.whose as typeof state.whose; render(); }));
  };
  const list = () => {
    const r = ranked(file, state.tab, state.view, team()?.id ?? null), T = team(), deck = state.whose === 'us' ? ours : theirs, of = T ? file.teams[T.id]?.[state.view] ?? 0 : file.base[state.view], now = deck?.roster.map(p => p.name) ?? [];
    const item = (q: Row, k: number) => { const t = words(state.tab, q, T?.name ?? null), lit = k === state.at, s = q.s; return `<div class="spot ${lit ? 'on' : ''}" data-row="${k}"><b class="num">${k + 1}</b><span>${esc(t.title)}</span><small>${esc(t.often)}${q.mine ? `<br>${q.mine.who.map(([n, c]) => `${esc(n)} ${c}${now.length && !now.includes(n) ? ' (left)' : ''}`).join(', ')}` : ''}</small>${again(q) ? `<small class="own">${esc(again(q))}</small>` : ''}${lit ? `<small>${esc(t.more)}</small><div class="acts">${seat ? '<button class="ghost" data-seat="">Back to the map</button>' : ''}${seat !== 'spot' ? '<button class="ghost" data-seat="spot">Stand here</button>' : ''}${s.fx != null && seat !== 'way' ? '<button class="ghost" data-seat="way">See it walking in</button>' : ''}${q.mine ? `<button class="ghost" data-watch>Watch ${q.mine.seen.length} round${q.mine.seen.length === 1 ? '' : 's'}</button>` : ''}</div>` : ''}</div>`; };
    side.innerHTML = `<div><div class="q">${esc(T?.name ?? 'All teams')}: ${esc(TABS[state.tab].name.toLowerCase())}</div><div class="meta">${titleCase(sel.map)} · ${esc(VIEWS[state.view].toLowerCase())} · ${T ? `their last ${deck!.games.length} games here, ` : ''}${of.toLocaleString('en')} rounds</div></div><p class="note">${esc(state.view === 'atk' ? TABS[state.tab].what.replace(/^Red floor[^.]*\. /, '') : TABS[state.tab].what)}</p>
      <div class="rows">${r.own.map(item).join('') || `<p class="note">No place ${esc(T?.name ?? 'anybody')} used twice or more lately.</p>`}</div>${r.others.length ? `<div class="evid">COMMON WITH OTHER TEAMS</div><div class="rows dim">${r.others.map((q, k) => item(q, r.own.length + k)).join('')}</div>` : ''}`;
    side.querySelectorAll<HTMLElement>('[data-row]').forEach(b => (b.onclick = () => { if (Number(b.dataset.row) !== state.at || stop) go(Number(b.dataset.row)); }));
    side.querySelectorAll<HTMLButtonElement>('[data-seat]').forEach(b => (b.onclick = e => { e.stopPropagation(); stop?.(); stop = null; void sit((b.dataset.seat || null) as typeof seat); }));
    side.querySelector<HTMLButtonElement>('[data-watch]')?.addEventListener('click', e => { e.stopPropagation(); const q = on()!, t = words(state.tab, q, T!.name); close(); list(); view.mark(null); stop = watch(view, stage, deck!, { key: 'moment:spot', group: state.whose === 'us' ? 'you' : 'them', text: t.title, seen: q.mine!.seen, spot: { x: q.s.x, y: q.s.y, name: q.s.out } }, () => { stop = null; light(); draw(); }, { back: 'Back to the spots' }); });
    el.querySelector('#ask')!.textContent = seat === 'way' ? `Where many first see somebody there, ${on()!.s.see} m away. Lit floor: they can see you. Drag to look around.` : seat ? 'The view from this spot. Drag to look around.' : state.tab === 'blind' && state.view !== 'atk' ? 'Red: seen late by those who walk in. Numbers match the list.' : 'Numbers match the list.';
  };
  const render = () => { state.at = 0; tools(); light(); list(); view.fly([], 0, 600); roll(700); }, resize = () => { view.fit(); draw(); };
  window.addEventListener('resize', resize); running.stop = () => { close(); cancelAnimationFrame(raf); window.removeEventListener('resize', resize); }; render();
}
