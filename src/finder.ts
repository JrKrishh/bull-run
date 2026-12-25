// "Where are they?": put down the opponents you can see, at a time on the clock. The app finds the earlier rounds that
// looked like that and shows where the others were, which site was hit, and the rounds themselves. It can also start from
// a real moment (here, or from any round being watched), so the answer can be held against what happened.
import { fmtTime, loadForecast, loadIndex, loadMap, loadMoments, titleCase } from './data.ts';
import { COLORS, MapView } from './mapview.ts';
import { alive, CLOSE, find, front, next, others, STEP, toCell, toWorld, weight, zones, type Moments } from './moments.ts';
import { options, settle } from './plan.ts';
import { app, esc, h, pct, running, saveSel, sel } from './ui.ts';
import { watch } from './watch.ts';

type Spot = { x: number; y: number };
const LAST = 40, state = { key: '', side: 'atk' as 'atk' | 'def', step: 10, spots: [] as Spot[], them: 5, us: 5, real: null as { r: number; s: number } | null, told: false };   // LAST: 0:20 on the clock; later moments are too few
let asked: { series: string; game: number; n: number; t: number } | null = null;
/** Open the screen on a moment of a real round: t in ms after the barriers dropped. */
export function aim(g: { seriesId: string; gameNumber: number }, n: number, t: number): void { asked = { series: g.seriesId, game: g.gameNumber, n, t }; document.querySelector<HTMLButtonElement>('[data-nav="finder"]')!.click(); }

/** The feed has gaps of several seconds: is everybody alive on this side somewhere on the map at this moment? */
const known = (M: Moments, r: number, s: number, side: 'atk' | 'def') => { const n = alive(M, M.rounds[r], s, side); return n > 0 && front(M, M.rounds[r], s, side).length === n; };
/** Take over a real moment, or the nearest one with everybody's place known: the two players nearest to the fight are put down, the others are left for the search. */
function take(M: Moments, r: number, s: number, side: 'atk' | 'def'): void {
  const R = M.rounds[r], end = Math.min(R.k - 1, LAST), want = Math.max(0, Math.min(end, s)); s = [0, -1, 1, -2, 2, -3, 3, -4, 4].map(d => want + d).find(q => q >= 0 && q <= end && known(M, r, q, side)) ?? want; const line = front(M, R, s, side);
  Object.assign(state, { side, step: s, them: alive(M, R, s, side), us: alive(M, R, s, side === 'atk' ? 'def' : 'atk'), spots: line.slice(0, Math.min(2, Math.max(1, line.length - 1))).map(c => toWorld(M, c)), real: { r, s }, told: false });
}
/** Some moment, 14 to 34 s in, of one of their own later rounds with at least four of them alive. */
function anyMoment(M: Moments, team: string, side: 'atk' | 'def'): void {
  const l = M.rounds.flatMap((r, i) => ((side === 'atk' ? r.atk : r.def) === team ? [i] : [])).slice(-80).flatMap(i => Array.from({ length: 11 }, (_, d) => [i, 7 + d]).filter(([, q]) => q < M.rounds[i].k && alive(M, M.rounds[i], q, side) >= 4 && known(M, i, q, side)));
  if (l.length) { const [r, q] = l[Math.floor(Math.random() * l.length)]; take(M, r, q, side); } else Object.assign(state, { side, spots: [], real: null, told: false });
}

export async function showFinder(): Promise<void> {
  const index = await loadIndex().catch(() => null); if (!index) { app.replaceChildren(h('<div class="empty">No data yet. Run <code>npm run prep</code> first (see README).</div>')); return; }
  const { them } = settle(index), [map, F, M] = await Promise.all([loadMap(sel.map), loadForecast(), loadMoments(sel.map).catch(() => null)]);
  if (!M || !map.callouts.length) { app.replaceChildren(h('<div class="empty">This map has no positions yet. Run <code>npm run prep -- --aggregate-only</code>, then reload.</div>')); return; }
  const zone = zones(M, map.callouts), key = `${them.id}${sel.map}`, q = asked; asked = null;
  const at = q ? M.rounds.findIndex(r => r.n === q.n && M.games[r.g][0] === q.series && M.games[r.g][1] === q.game) : -1;
  if (at >= 0) { state.key = key; take(M, at, Math.floor(q!.t / 1000 / STEP), M.rounds[at].atk === them.id ? 'atk' : 'def'); } else if (state.key !== key) { state.key = key; anyMoment(M, them.id, state.side); }

  const el = h(`<div class="screen planpage finder">
    <div class="stage"><canvas class="picking"></canvas>
      <div class="pick"><select id="them" title="Opponent">${options(index, them.id)}</select><span>on</span><select id="map" title="Map">${Object.entries(them.maps).sort((a, b) => b[1].games - a[1].games).map(([m, v]) => `<option value="${m}" ${m === sel.map ? 'selected' : ''}>${titleCase(m)} (${v.games})</option>`).join('')}</select></div>
      <label class="clockbar"><b></b><input type="range" min="0" max="${LAST}" title="Time on the round clock"><span>round clock</span></label></div>
    <aside class="side"><div class="calls"></div></aside></div>`);
  app.replaceChildren(el);
  const $ = <T extends HTMLElement>(s: string) => el.querySelector(s) as T, stage = $('.stage'), canvas = $<HTMLCanvasElement>('canvas'), view = new MapView(canvas, map), slider = $<HTMLInputElement>('input[type=range]'); let stop: (() => void) | null = null;
  $<HTMLSelectElement>('#them').onchange = e => { sel.team = (e.target as HTMLSelectElement).value; sel.map = ''; saveSel(); running.stop?.(); void showFinder(); };
  $<HTMLSelectElement>('#map').onchange = e => { sel.map = (e.target as HTMLSelectElement).value; saveSel(); running.stop?.(); void showFinder(); };

  const search = () => { const r = state.real && M.rounds[state.real.r]; return find(M, { side: state.side, step: state.step, spots: state.spots.map(p => toCell(M, p.x, p.y)), them: state.them, us: state.us, team: them.id, skip: r ? r.g : undefined }, zone); };
  let F0 = search();
  const hidden = () => (state.real ? front(M, M.rounds[state.real.r], state.real.s, state.side).slice(state.spots.length) : []);
  view.redraw = () => draw(); const draw = () => {
    if (stop) return; view.drawBase(); const p = others(F0, zone), left = state.them - state.spots.length;
    if (left > 0) {
      const l = F0.like.slice(0, 60), top = l.length ? weight(l[0]) : 1; view.heat(l.flatMap(q => q.rest.map(c => ({ ...toWorld(M, c), a: 0.5 * Math.min(1, weight(q) / top) }))), COLORS.them, 3);
      for (const q of p.slice(0, 3)) {   // drawn where they stood in that callout, not on its label
        const c = map.callouts[q.z], in_ = l.flatMap(k => k.rest.filter(r => zone[r[1] * 256 + r[0]] === q.z).map(r => ({ ...toWorld(M, r), w: weight(k) }))), w = in_.reduce((a, k) => a + k.w, 0);
        view.chance(w ? in_.reduce((a, k) => a + k.x * k.w, 0) / w : c.x, w ? in_.reduce((a, k) => a + k.y * k.w, 0) / w : c.y, q.p, c.name, COLORS.warn);
      }
    }
    state.spots.forEach((s, i) => view.dot(s.x, s.y, COLORS.them, String(i + 1), { r: 12, ring: '#fff' }));
    if (state.told) for (const c of hidden()) { const w = toWorld(M, c); view.dot(w.x, w.y, COLORS.good, '', { r: 9, ring: '#fff' }); }
  };
  const bar = (name: string, p: number, more = '') => `<div class="odds"><span>${esc(name)}</span><i><u style="width:${Math.round(100 * p)}%"></u></i><b>${pct(p)}</b><small>${more}</small></div>`;
  const words = () => {
    const { side, spots } = state, left = state.them - spots.length, p = others(F0, zone), close = F0.like.filter(l => l.v <= CLOSE), own = close.filter(l => l.own).length, go = next(M, F0, state.step), atk = side === 'atk', C = F.finder?.[side], r = state.real && M.rounds[state.real.r], G = r && M.games[r.g];
    const pickOf = (id: string, v: number, name: string) => `<label class="lives">${name} <select ${id}>${[5, 4, 3, 2, 1].map(k => `<option ${k === v ? 'selected' : ''}>${k}</option>`).join('')}</select></label>`;
    $('.clockbar b').textContent = fmtTime(100000 - state.step * STEP * 1000); slider.value = String(state.step);
    $('.calls').innerHTML = `<h2>Where are the others?</h2><p class="note">Click the map where you see an opponent. Drag to move, click again to take away. Set the clock under the map.</p>
      <div class="tbar"><button class="chip ${atk ? 'on' : ''}" data-side="atk">They attack</button><button class="chip ${atk ? '' : 'on'}" data-side="def">They defend</button>${pickOf('data-them', state.them, 'Alive: them')}${pickOf('data-us', state.us, 'us')}</div>
      <div class="tbar"><button class="ghost" data-any>Another real moment</button>${spots.length ? '<button class="ghost" data-clear>Clear the map</button>' : ''}</div>
      ${r && G ? `<div class="say"><b>A real moment: ${esc(M.teams[r.atk])} vs ${esc(M.teams[r.def])}, round ${r.n}</b><small>${new Date(G[2]).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}. This match is left out of the search. ${state.told ? told() : '<button class="see" data-tell>Show where they were</button>'}</small></div>` : ''}
      ${left > 0 ? `<h3>${spots.length ? (left === 1 ? 'The last one is most likely at' : `Each of the other ${left} is most likely at`) : 'Usually, at this time, each of them is at'}</h3>${p.slice(0, 4).map(q => bar(map.callouts[q.z].name, q.p)).join('')}${C ? `<p class="note">${atk ? '' : 'Only a hint. '}Checked on ${C.others.n.toLocaleString('en')} hidden players in the latest 30% of matches: ${pct(C.others.search)} were in the top three places. Guessing the usual places: ${pct(C.others.usual)}. Guessing close by: ${pct(C.others.near)}.</p>` : ''}` : ''}
      ${atk ? `<h3>Where they go</h3>${go.map(q => bar(q.site === '-' ? 'No hit' : `Site ${q.site}`, q.p, q.site !== '-' && q.secs != null && q.p >= 0.1 ? `in about ${q.secs} s` : '')).join('')}${C ? `<p class="note">Checked on ${C.site.n.toLocaleString('en')} rounds with a hit: right in ${pct(C.site.search)}. Guessing the nearest site: ${pct(C.site.near)}. Guessing the usual site: ${pct(C.site.usual)}.</p>` : ''}` : ''}
      ${spots.length ? `<h3>Rounds like it</h3><p>${close.length ? `<b>${close.length >= 250 ? '250 or more' : close.length}</b> round${close.length === 1 ? '' : 's'} with players this close to yours, <b>${own}</b> by ${esc(them.name)}. <button class="see" data-watch>Watch the ${Math.min(12, close.length)} closest${own && own < close.length ? ', theirs first' : ''}</button>` : 'No earlier round looked like this. The numbers above come from the nearest ones and lean on the usual.'}</p>` : ''}`;
    const on = (s: string, f: (b: HTMLElement) => void) => el.querySelectorAll<HTMLElement>(`.calls ${s}`).forEach(b => (b.onclick = () => f(b)));
    on('[data-side]', b => { state.side = b.dataset.side as 'atk'; if (state.real || !state.spots.length) anyMoment(M, them.id, state.side); again(); });
    on('[data-any]', () => { anyMoment(M, them.id, state.side); again(); }); on('[data-clear]', () => { own_(); state.spots = []; again(); });
    on('[data-tell]', () => { state.told = true; words(); draw(); }); on('[data-watch]', () => play(close));
    $<HTMLSelectElement>('[data-them]').onchange = e => { own_(); state.them = Number((e.target as HTMLSelectElement).value); state.spots = state.spots.slice(0, state.them); again(); };
    $<HTMLSelectElement>('[data-us]').onchange = e => { own_(); state.us = Number((e.target as HTMLSelectElement).value); again(); };
  };
  /** What really happened in the moment on screen. */
  const told = () => {
    const r = M.rounds[state.real!.r], where = hidden().map(c => map.callouts[zone[c[1] * 256 + c[0]]].name), top = others(F0, zone).slice(0, 3).map(q => map.callouts[q.z].name), hit = where.filter(w => top.includes(w)).length;
    return `<b class="truth">They were at ${esc(where.join(', '))}${where.length ? ` (${hit} of ${where.length} in the top three)` : ''}.${state.side === 'atk' ? ` ${r.site ? `They hit ${r.site}${r.hit! > state.step * STEP ? ` ${r.hit! - state.step * STEP} s later` : ''}.` : 'They hit no site.'}` : ''}</b>`;
  };
  const own_ = () => { state.real = null; state.told = false; };   // changed by hand: no longer a real moment
  const again = () => { stop?.(); stop = null; F0 = search(); words(); draw(); };
  const play = (close: typeof F0.like) => {
    const l = [...close.filter(q => q.own), ...close.filter(q => !q.own)].slice(0, 12), id = (r: number) => (state.side === 'atk' ? M.rounds[r].atk : M.rounds[r].def), opp = (r: number) => (state.side === 'atk' ? M.rounds[r].def : M.rounds[r].atk); stop?.(); stage.scrollIntoView({ block: 'nearest' });
    stop = watch(view, stage, { team: them, games: l.map(q => { const G = M.games[M.rounds[q.r].g]; return { seriesId: G[0], gameNumber: G[1], date: G[2], opp: M.teams[opp(q.r)], team: { id: id(q.r), name: M.teams[id(q.r)] } }; }) },
      { key: 'like:', group: 'them', text: 'The rings are the players you put down.', marks: state.spots.map(s => ({ ...s })), seen: l.map((q, i) => [i, M.rounds[q.r].n, 0, 0, q.s * STEP * 1000] as const) }, () => { stop = null; draw(); }, { back: 'Back to the map' });
  };

  // ---------- Putting players down ----------
  const den = view.densityBytes(), floor = (x: number, y: number) => { const i = Math.floor((x - map.bounds.min.x) / map.cell), j = Math.floor((y - map.bounds.min.y) / map.cell); for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) if (den[(j + b) * map.w + i + a] && i + a >= 0 && i + a < map.w) return true; return false; };
  let held = -1, moved = false, due = 0;
  const where = (e: PointerEvent): [number, number] => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.onpointerdown = e => {
    if (e.button || !e.isPrimary) return;
    if (stop) return; const [x, y] = where(e); moved = false; held = state.spots.findIndex(s => { const [a, b] = view.toScreen(s.x, s.y); return Math.hypot(a - x, b - y) < 18; });
    if (held < 0) { const [wx, wy] = view.toWorld(x, y); if (state.spots.length >= state.them || !floor(wx, wy)) return; own_(); state.spots.push({ x: wx, y: wy }); held = state.spots.length - 1; moved = true; again(); }
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = e => {
    if (held < 0 || stop) return; const [wx, wy] = view.toWorld(...where(e)), s = state.spots[held], [a, b] = view.toScreen(s.x, s.y), [x, y] = where(e); if (!moved && Math.hypot(a - x, b - y) < 4) return;
    moved = true; if (!floor(wx, wy)) return; own_(); state.spots[held] = { x: wx, y: wy }; if (!due) due = requestAnimationFrame(() => { due = 0; if (el.isConnected) again(); });
  };
  canvas.onpointerup = () => { if (held >= 0 && !moved) { own_(); state.spots.splice(held, 1); again(); } held = -1; }; canvas.onpointercancel = () => { held = -1; };
  slider.oninput = () => { own_(); state.step = Number(slider.value); again(); };
  running.stop = () => { stop?.(); stop = null; draw(); };
  const resize = () => { if (!el.isConnected) { window.removeEventListener('resize', resize); return; } view.fit(); draw(); }; window.addEventListener('resize', resize);
  words(); draw();
}
