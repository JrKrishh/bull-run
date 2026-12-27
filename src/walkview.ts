// Walk in: go into a site the way players really go, eyes at head height, and check every place they camp at in the order it
// comes into view. The way is one real walk (prep/nooks.ts), what is seen from it is measured on the map (src/sight.ts).
import { loadDeck, loadIndex, loadMap, loadNooks, titleCase, type Walk } from './data.ts';
import { COLORS, MapView } from './mapview.ts';
import { settle } from './matchup.ts';
import { again, words, type Row } from './nooks.ts';
import { sight } from './sight.ts';
import { app, esc, h, pct, running, sel, visit } from './ui.ts';
import { between, clearing, late, names, points, pose, when, type Check } from './walk.ts';

const state = { v: 'def' as Walk['v'], site: '', way: 0, whose: 'them' as 'them' | 'us' | 'all' };
const SPEED = 3.2, LOOK = 900;   // metres a second, and how long to look at each place (ms)

export async function showWalk() {
  const gone = visit(), index = await loadIndex().catch(() => null); if (!index) { app.replaceChildren(h('<div class="empty">No data yet. See the README for the build.</div>')); return; }
  const { us, them } = settle(index), [map, file, ours] = await Promise.all([loadMap(sel.map), loadNooks(sel.map).catch(() => null), us.maps[sel.map] ? loadDeck(us.id, sel.map) : null]);
  if (gone()) return; if (!file?.walks?.length || !map.shape) { app.replaceChildren(h(`<div class="empty">${file?.walks ? `Too few matches on ${titleCase(sel.map)} to know the usual ways into a site.` : 'No ways in for this map yet. Run <code>node prep/nooks.ts</code>.'}</div>`)); return; } if (!ours && state.whose === 'us') state.whose = 'them';
  const el = h(`<div class="screen spots calling together walkin"><div class="stage"><canvas></canvas><div class="hud wrap" id="tools"></div><div class="bar"><button class="cta" data-go="play"></button><button class="ghost" data-go="map">Back to the map</button><div class="run"><div class="tl"></div><input type="range" min="0" step="0.25" aria-label="How far along the way"></div><b class="clock"></b></div></div><aside class="side" id="info"></aside></div>`); app.replaceChildren(el);
  const $ = <T extends HTMLElement>(s: string) => el.querySelector(s) as T, stage = $('.stage'), view = new MapView($<HTMLCanvasElement>('canvas'), map), side = $('#info'), range = $<HTMLInputElement>('input'), S = sight(map.shape);
  const team = () => (state.whose === 'them' ? them : state.whose === 'us' ? us : null), color = () => (state.whose === 'us' ? COLORS.accent : COLORS.them), tint = (r: Row) => (!team() || r.n >= 2 ? color() : '#7f93a7');
  const sites = () => [...new Set(file.walks!.filter(w => w.v === state.v).map(w => w.site))], ways = () => file.walks!.filter(w => w.v === state.v && w.site === state.site);
  let way = file.walks[0], all: Check[] = [], hidden: Row[] = [], k = 0, on = -1, yaw = 0, inside = false, going = false, raf = 0, last = 0, look = 0;

  const toward = (c: Check) => { const p = pose(way, k); return Math.atan2(c.row.s.y - p.y, c.row.s.x - p.x); }, facing = (r: Row) => (r.s.tx == null ? r.s.fx == null ? 0 : Math.atan2(r.s.fy! - r.s.y, r.s.fx - r.s.x) : Math.atan2(r.s.ty! - r.s.y, r.s.tx - r.s.x));
  view.redraw = () => draw(); const draw = () => {
    if (inside && !view.standing) { inside = going = false; view.mark(null); list(); bar(); }   // left with the map's own buttons
    view.drawBase({ labels: !inside }); const p = pose(way, k);
    if (inside) { all.forEach((c, i) => { if (S.sees(p.x, p.y, c.row.s.x, c.row.s.y)) view.dot(c.row.s.x, c.row.s.y, tint(c.row), String(i + 1), { id: `spot${i}`, fixed: true, aim: facing(c.row), ring: i === on ? '#fff' : undefined }); }); return; }
    for (let i = 0; i < points(way) - 4; i += 4) { const a = pose(way, i), b = pose(way, i + 4); view.line(a.x, a.y, b.x, b.y, '#fff', 3, i < way.in ? 0.9 : 0.45, i + 8 >= points(way) - 1); }
    const c = all[on]; if (c) { const at = pose(way, c.step); view.line(at.x, at.y, c.row.s.x, c.row.s.y, tint(c.row), 2.5, 0.95, true); }
    all.forEach((c, i) => view.badge(c.row.s.x, c.row.s.y, String(i + 1), tint(c.row), i === on)); for (const r of hidden) view.badge(r.s.x, r.s.y, '?', tint(r), false);
    view.dot(p.x, p.y, COLORS.us, 'YOU', { id: 'you', fixed: true, aim: p.aim });
  };

  /** Eyes at this point of the way. */
  const stand = async () => { const p = pose(way, k); await view.stand({ x: p.x, y: p.y, aim: yaw }); };
  const enter = async () => { if (inside) return; stage.scrollIntoView({ block: 'nearest' }); yaw = pose(way, k).aim; view.mark(null); await stand(); if (gone() || !view.standing) return; inside = true; bar(); };
  const leave = () => { going = false; cancelAnimationFrame(raf); if (inside) { inside = false; void view.stand(null); } bar(); };
  const step = (now: number) => {
    if (!going) return; const dt = Math.min(120, now - last); last = now; const c = all[on];
    if (look > 0) look -= dt; else { const to = Math.min(points(way) - 1, k + (SPEED * dt) / 500), next = all.findIndex((q, i) => i > on && q.step <= to); if (next >= 0) { k = Math.max(k, all[next].step); on = next; look = LOOK; list(); } else k = to; }
    const want = look > 0 && all[on] ? toward(all[on]) : pose(way, k).aim; yaw += between(want - yaw) * Math.min(1, dt / 130); void stand(); bar();
    if (k >= points(way) - 1 && look <= 0) { going = false; bar(); if (c) list(); return; } raf = requestAnimationFrame(step);
  };
  const play = async () => { if (going) { going = false; bar(); return; } if (k >= points(way) - 1) { k = 0; on = -1; look = 0; list(); } await enter(); if (!inside) return; going = true; last = performance.now(); bar(); raf = requestAnimationFrame(step); };
  /** Stop where this place comes into view and turn to it. */
  const jump = async (i: number) => { going = false; look = 0; on = i; k = Math.min(points(way) - 1, all[i].step + 1); if (inside) { yaw = toward(all[i]); await stand(); } list(); bar(); draw(); };

  const bar = () => {
    $('[data-go="play"]').textContent = going ? 'Pause' : k >= points(way) - 1 ? 'Again' : k > 0 ? 'Go on' : 'Walk in'; $('[data-go="map"]').hidden = !inside; range.max = String(points(way) - 1); range.value = String(k); $('.clock').textContent = `${Math.round(k / 2)} m`;
    const at = (v: number) => `left:${(100 * v) / (points(way) - 1)}%`; $('.tl').innerHTML = `${all.map(c => `<i style="${at(c.step)};background:${tint(c.row)}"></i>`).join('')}<b style="${at(k)}"></b>`;
  };
  const tools = () => {
    const chip = (yes: boolean, data: string, text: string, title = '') => `<button class="chip ${yes ? 'on' : ''}" ${data} title="${esc(title)}">${esc(text)}</button>`, box = $('#tools'), gap = '<span class="gap"></span>';
    box.innerHTML = `${chip(state.v === 'def', 'data-v="def"', 'Attack')}${chip(state.v === 'post', 'data-v="post"', 'Retake')}${gap}${sites().map(s => chip(state.site === s, `data-site="${esc(s)}"`, `${s} Site`)).join('')}${gap}${ways().map((w, i, l) => chip(state.way === i, `data-way="${i}"`, `${names(l)[i]} ${pct(w.n / w.of)}`, 'The way in, and how many of those who come to this site take it')).join('')}${gap}${chip(state.whose === 'them', 'data-whose="them"', them.name)}${ours ? chip(state.whose === 'us', 'data-whose="us"', us.name) : ''}${chip(state.whose === 'all', 'data-whose="all"', 'All teams')}`;
    box.querySelectorAll<HTMLButtonElement>('button').forEach(b => (b.onclick = () => { const d = b.dataset; if (d.v) { state.v = d.v as Walk['v']; state.way = 0; } if (d.site) { state.site = d.site; state.way = 0; } if (d.way) state.way = Number(d.way); if (d.whose) state.whose = d.whose as typeof state.whose; render(); }));
  };
  const list = () => {
    const T = team(), text = (r: Row) => { const w = words('camp', r, T?.name ?? null); return `<span>${esc(w.title)}</span>`; }, small = (r: Row) => `<small>${esc(words('camp', r, T?.name ?? null).often)}${r.mine && r.n >= 2 ? `<br>${r.mine.who.map(([n, c]) => `${esc(n)} ${c}`).join(', ')}` : ''}</small>${again(r) ? `<small class="own">${esc(again(r))}</small>` : ''}`;
    side.innerHTML = `<div><div class="q">${state.v === 'def' ? 'Walk into' : 'Retake'} ${esc(state.site)} Site</div><div class="meta">${titleCase(sel.map)} · by ${esc(names(ways())[ways().indexOf(way)])} · ${pct(way.n / way.of)} of those who come to ${esc(state.site)} come this way</div></div><p class="note">Where ${esc(T ? T.name : 'players')} ${state.v === 'def' ? 'stay for five seconds or more on defense' : 'wait after their plant'}, in the order you see it.${T ? ' Gray: not theirs, but common with other teams.' : ''} Red: you see it late.</p>
      <div class="rows">${all.map((c, i) => `<div class="spot ${i === on ? 'on' : ''}" data-row="${i}" tabindex="0"><b class="num" ${T && c.row.n < 2 ? '' : `style="background:${color()};color:#0b1016"`}>${i + 1}</b>${text(c.row)}<small><b class="${late(c) ? 'warn' : ''}">${esc(when(c))}</b></small>${small(c.row)}</div>`).join('') || '<p class="note">Nobody camps in sight of this way.</p>'}</div>${hidden.length ? `<div class="evid">STILL OUT OF SIGHT AT THE END</div><div class="rows dim">${hidden.map(r => `<div class="spot"><b class="num">?</b>${text(r)}${small(r)}</div>`).join('')}</div>` : ''}<p class="note">The way is one real walk, the one most like the others. Walls are measured from where players went; doors and windows are not in the data.</p>`;
    side.querySelectorAll<HTMLElement>('[data-row]').forEach(b => { b.onclick = () => void jump(Number(b.dataset.row)); b.onkeydown = e => { if (e.key === 'Enter') void jump(Number(b.dataset.row)); }; }); if (going) side.querySelector('.spot.on')?.scrollIntoView({ block: 'nearest' });
  };
  const render = () => { leave(); if (!sites().includes(state.site)) state.site = sites()[0]; way = ways()[state.way] ?? ways()[0]; ({ seen: all, hidden } = clearing(S, file, way, team()?.id ?? null)); k = look = 0; on = -1; tools(); list(); side.scrollTop = 0; bar(); const l = [...all.map(c => c.row), ...hidden].map((r): [number, number] => [r.s.x, r.s.y]); for (let i = 0; i < points(way); i += 6) { const p = pose(way, i); l.push([p.x, p.y]); } view.fly(l, 7, 700); const end = performance.now() + 800, roll = () => { draw(); if (!inside && performance.now() < end) raf = requestAnimationFrame(roll); }; roll(); };

  $('[data-go="play"]').onclick = () => void play(); $('[data-go="map"]').onclick = () => { leave(); draw(); };
  range.oninput = () => { going = false; look = 0; k = Number(range.value); on = all.filter(c => c.step <= k).length - 1; yaw = pose(way, k).aim; if (inside) void stand(); list(); bar(); draw(); };
  const key = (e: KeyboardEvent) => { if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); void play(); } else if (e.key === 'Escape' && inside) { leave(); draw(); } }, resize = () => { view.fit(); draw(); };
  window.addEventListener('keydown', key); window.addEventListener('resize', resize); running.stop = () => { leave(); window.removeEventListener('keydown', key); window.removeEventListener('resize', resize); }; render();
}
