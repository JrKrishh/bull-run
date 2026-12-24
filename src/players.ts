// Player files: one opponent player on one map. Where they go, which way they shoot, where they die, how they do
// with each gun, and what the team tends to run. Click the map to ask "if they are here, what next?".
import { angDiff, loadMap, loadModel, loadTeamFile, nearest, titleCase, type GunRow, type PlayerFile, type TeamFile } from './data.ts';
import { COLORS, MapView } from './mapview.ts';
import { app, esc, h, pct, running, sel } from './ui.ts';

const state = { player: '', side: 'atk' as 'atk' | 'def', layers: new Set(['moves', 'aim']), time: 0, econ: 'all' };
const TIMES: [string, number, number][] = [['Any time', 0, 1e9], ['First 15 s', 0, 15000], ['15–35 s', 15000, 35000], ['After 35 s', 35000, 1e9]];

export function gunVerdict(rows: GunRow[], rifle: { better: string; sure: number } | null): string {
  const parts: string[] = [];
  if (rifle) parts.push(rifle.sure >= 0.95 ? `Better with the <b>${titleCase(rifle.better)}</b> than the ${rifle.better === 'vandal' ? 'Phantom' : 'Vandal'} (${pct(rifle.sure)} sure).`
    : `No clear difference between Vandal and Phantom: the ${titleCase(rifle.better)} is ahead, but only ${pct(rifle.sure)} sure.`);
  const best = rows.filter(r => r.sure >= 0.95 && r.edge > 0).sort((a, b) => b.edge - a.edge)[0], worst = rows.filter(r => r.sure <= 0.05 && r.edge < 0).sort((a, b) => a.edge - b.edge)[0];
  if (best) parts.push(`Wins more with the <b>${titleCase(best.gun)}</b> than pros usually do.`);
  if (worst) parts.push(`Wins less with the <b>${titleCase(worst.gun)}</b> than pros usually do.`);
  return parts.join(' ') || 'Too few fights to say anything about guns.';
}

export async function showPlayers() {
  if (!sel.team || !sel.map) { app.replaceChildren(h('<div class="empty">Pick an opponent and map on the Game plan screen first.</div>')); return; }
  const [file, map, model] = await Promise.all([loadTeamFile(sel.team, sel.map), loadMap(sel.map), loadModel().catch(() => null)]);
  if (!file.players.some(p => p.id === state.player)) state.player = file.players[0].id;
  const el = h(`<div class="screen files">
    <section class="col"><h2>Players · ${titleCase(sel.map)}</h2><div class="list" id="who2"></div></section>
    <div class="stage"><canvas class="picking"></canvas>
      <div class="hud wrap" id="tools"></div>
      <div class="legend"><span id="ask">Click the map: if they are here, what next?</span></div></div>
    <aside class="side" id="info"></aside></div>`);
  app.replaceChildren(el);
  const view = new MapView(el.querySelector('canvas')!, map);
  let q: { x: number; y: number } | null = null;
  const P = () => file.players.find(p => p.id === state.player)!, S = () => P().sides[state.side];

  const near = () => {
    if (!q) return null;
    const [, a, b] = TIMES[state.time], ms = S().moves.filter(m => m[0] >= a && m[0] < b && Math.hypot(m[1] - q!.x, m[2] - q!.y) <= 900);
    const to = new Map<string, number>(); for (const m of ms) { const n = nearest(map.callouts, m[3], m[4]).name; to.set(n, (to.get(n) ?? 0) + 1); }
    const fights = S().fights.filter(f => Math.hypot(f[0] - q!.x, f[1] - q!.y) <= 900);
    return { ms, fights, to: [...to].sort((x, y) => y[1] - x[1]) };
  };

  const draw = () => {
    const s = S(), [, a, b] = TIMES[state.time], n = near();
    view.drawBase();
    if (n) {
      for (const m of n.ms) view.line(m[1], m[2], m[3], m[4], COLORS.accent, 1.5, 0.55, true);
      for (const f of n.fights) view.line(f[0], f[1], f[2], f[3], COLORS.them, 1.5, 0.5, true);
      view.pin(q!.x, q!.y, COLORS.warn, 'IF HERE');
      return;
    }
    if (state.layers.has('moves')) {
      view.heat(s.moves.filter(m => m[0] >= a && m[0] < b).map(m => ({ x: m[1], y: m[2] })), COLORS.accent, 2.2);
      const max = Math.max(...s.flow.map(f => f.n), 1);
      for (const f of s.flow) view.line(f.ax, f.ay, f.bx, f.by, '#ffffff', 1 + (4 * f.n) / max, 0.35 + (0.5 * f.n) / max, true);
    }
    if (state.layers.has('aim')) for (const w of s.aims) view.wedge(w.x, w.y, w.angle, 15 + 45 * (1 - w.focus), 10, COLORS.them, 0.18 + 0.4 * Math.min(1, w.n / 12));
    if (state.layers.has('deaths')) for (const d of s.deaths) { view.line(d[2], d[3], d[0], d[1], COLORS.us, 1, 0.35, true); view.cross(d[0], d[1], COLORS.us, 4); }
  };

  const tools = () => {
    const t = el.querySelector('#tools')!;
    t.innerHTML = `${(['atk', 'def'] as const).map(k => `<button class="chip ${state.side === k ? 'on' : ''}" data-side="${k}">${k === 'atk' ? 'Attack' : 'Defense'}</button>`).join('')}<span class="gap"></span>
      ${[['moves', 'Movement'], ['aim', 'Aim'], ['deaths', 'Deaths']].map(([k, n]) => `<button class="chip ${state.layers.has(k) ? 'on' : ''}" data-layer="${k}">${n}</button>`).join('')}<span class="gap"></span>
      ${TIMES.map(([n], i) => `<button class="chip ${state.time === i ? 'on' : ''}" data-time="${i}">${n}</button>`).join('')}${q ? '<button class="chip clear" data-clear>Clear pin</button>' : ''}`;
    t.querySelectorAll<HTMLButtonElement>('button').forEach(b => (b.onclick = () => {
      if (b.dataset.side) state.side = b.dataset.side as 'atk' | 'def';
      if (b.dataset.layer) state.layers.has(b.dataset.layer) ? state.layers.delete(b.dataset.layer) : state.layers.add(b.dataset.layer);
      if (b.dataset.time) state.time = Number(b.dataset.time);
      if ('clear' in b.dataset) q = null;
      render();
    }));
  };

  const list = () => el.querySelector('#who2')!.replaceChildren(...file.players.map(p => {
    const b = h(`<button class="item ${p.id === state.player ? 'on' : ''}"><span>${esc(p.name)}</span><small>${p.agents.slice(0, 2).map(titleCase).join(', ')} · ${p.games} maps${p.now ? '' : ' · not in the latest lineup'}</small></button>`);
    b.onclick = () => { state.player = p.id; render(); };
    return b;
  }));

  const render = () => { list(); tools(); info(el.querySelector('#info')!, file, P(), near(), model); draw(); };
  view.canvas.onclick = e => { const r = view.canvas.getBoundingClientRect(), [x, y] = view.toWorld(e.clientX - r.left, e.clientY - r.top); q = { x, y }; render(); };
  const onResize = () => { view.fit(); draw(); };
  window.addEventListener('resize', onResize);
  running.stop = () => window.removeEventListener('resize', onResize);
  render();
}

function info(box: Element, file: TeamFile, p: PlayerFile, near: { ms: number[][]; fights: number[][]; to: [string, number][] } | null, model: any) {
  const s = p.sides[state.side], side = state.side === 'atk' ? 'attack' : 'defense', bar = (label: string, n: number, of: number, max: number, hit = false) =>
    `<div class="bar ${hit ? 'hit' : ''}"><span>${esc(label)}</span><div class="track"><div class="fill" style="width:${(100 * n) / Math.max(1, max)}%"></div></div><span class="n">${n} / ${of}</span></div>`;
  let ask = '';
  if (near) {
    const angs = near.fights.map(f => Math.atan2(f[3] - f[1], f[2] - f[0])), best = angs.map(a => angs.filter(b => angDiff(a, b) <= Math.PI / 6).length).sort((a, b) => b - a)[0] ?? 0;
    ask = `<div class="card model"><div class="evid">IF ${esc(p.name.toUpperCase())} IS HERE · ${near.ms.length} PAST MOMENTS WITHIN 9 M</div>
      ${near.ms.length < 3 ? `<div class="l">Rarely seen here on ${side}${state.time ? ' at that time' : ''}, so there is no habit to show.</div>` : `<div class="h">10 seconds later: ${esc(near.to[0][0])} in ${near.to[0][1]} of ${near.ms.length}.</div><div class="bars">${near.to.slice(0, 4).map(([n, k], i) => bar(n, k, near.ms.length, near.to[0][1], !i)).join('')}</div>`}
      <div class="l">${near.fights.length < 3 ? `Only ${near.fights.length} fight${near.fights.length === 1 ? '' : 's'} from here.` : `${best} of ${near.fights.length} fights from here went the same way (within 30°). Red lines: who they shot at.`}</div></div>`;
  }
  const econs = ['all', 'full', 'force', 'eco', 'pistol'], pl = file.plans.filter(x => state.econ === 'all' || x.econ === state.econ), su = file.setups.filter(x => state.econ === 'all' || x.econ === state.econ);
  const tally = <T,>(xs: T[], f: (x: T) => string) => { const m = new Map<string, T[]>(); for (const x of xs) m.set(f(x), [...(m.get(f(x)) ?? []), x]); return [...m].sort((a, b) => b[1].length - a[1].length); };
  const own = model?.duel, gunHelps = own && own['plus the player with that gun'].logLoss < own['plus the player'].logLoss;
  box.innerHTML = `<div><div class="q">${esc(p.name)}</div><div class="meta">${p.agents.map(titleCase).join(', ')} · ${p.games} maps on ${titleCase(sel.map)} · showing ${side}</div></div>${ask}
    <div class="card"><div class="evid">HABITS ON ${side.toUpperCase()} · ${s.moments} MOMENTS</div>
      ${s.moments < 10 ? '<div class="l">Too little to go on.</div>' : `<div class="h">Holds the same area for 10 s ${pct(s.stays)} of the time.${s.flow[0] ? ` Most common move: ${esc(s.flow[0].from)} to ${esc(s.flow[0].to)} (${s.flow[0].n} times).` : ''}</div>`}
      ${s.startsN >= 5 ? `<div class="l">Where they stand when the barriers drop, ${s.startsN} rounds</div><div class="bars">${s.starts.map(([n, k], i) => bar(n, k, s.startsN, s.starts[0][1], !i)).join('')}</div>` : ''}
      <div class="l">${s.fightsN} gun fights, ${s.early} of them in the first 20 s.${s.deathAt[0] ? ` Dies most at ${esc(s.deathAt[0][0])} (${s.deathAt[0][1]} of ${s.deathsN}).` : ''}</div></div>
    <div class="card"><div class="evid">GUNS · ALL MAPS</div><div class="h">${gunVerdict(p.guns.rows, p.guns.rifle)}</div>
      <table class="mini"><tr><th>Gun</th><th>Won–lost</th><th>Win rate</th><th>Pros usually</th><th>Headshots</th></tr>
      ${p.guns.rows.slice(0, 7).map(r => `<tr><td>${titleCase(r.gun)}</td><td>${r.w}–${r.l}</td><td style="color:${r.sure >= 0.95 ? 'var(--good)' : r.sure <= 0.05 ? 'var(--bad)' : 'inherit'}">${pct(r.rate)}</td><td>${pct(r.usual)}</td><td>${r.hits ? pct(r.head) : '-'}</td></tr>`).join('')}</table>
      <div class="l">Fights that ended in a kill. Colour only where the gap is unlikely to be luck.${own ? ` ${gunHelps ? 'On unseen matches, a player’s record with one gun did help predict fights, a little.' : 'On unseen matches, a player’s record with one gun did not help predict who wins, so treat this as a hint.'}` : ''}</div></div>
    <div class="card"><div class="evid">TEAM STRATEGY</div><div class="chips">${econs.map(e => `<button class="chip ${state.econ === e ? 'on' : ''}" data-econ="${e}">${e === 'all' ? 'All buys' : titleCase(e)}</button>`).join('')}</div>
      <div class="l">Attack, ${pl.length} rounds (won)</div><div class="bars">${tally(pl, x => x.plan).map(([n, l], i, a) => `<div class="bar" title="${esc(file.meaning[n] ?? '')}"><span>${esc(n)}</span><div class="track"><div class="fill" style="width:${(100 * l.length) / a[0][1].length}%"></div></div><span class="n">${l.length} (${pct(l.filter(x => x.win).length / l.length)})</span></div>`).join('')}</div>
      <div class="l">Defense when the barriers drop, ${su.length} rounds (won)</div><div class="bars">${tally(su, x => x.setup).slice(0, 4).map(([n, l], i, a) => `<div class="bar wide"><span>${esc(n)}</span><div class="track"><div class="fill" style="width:${(100 * l.length) / a[0][1].length}%"></div></div><span class="n">${l.length} (${pct(l.filter(x => x.win).length / l.length)})</span></div>`).join('')}</div></div>`;
  box.querySelectorAll<HTMLButtonElement>('[data-econ]').forEach(b => (b.onclick = () => { state.econ = b.dataset.econ!; info(box, file, p, near, model); }));
}
