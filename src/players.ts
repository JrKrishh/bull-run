// Players: both teams on one map, all five or one of them. Step by step: where they set up, aim, peek, smoke, go in and
// stand after a plant, each spot one click from the rounds behind it. "Movement and guns" has the older view of one
// player: where they go and die, their guns, and what the team runs. There, click the map: "if they are here, what next?".
import { angDiff, loadDeck, loadForecast, loadIndex, loadMap, loadModel, loadSpots, loadTeamFile, nearest, titleCase, type Deck, type GunRow, type PlayerFile, type PlayerSpots, type SpotGroup, type SpotRow, type Step, type TeamFile } from './data.ts';
import { COLORS, MapView } from './mapview.ts';
import { openRounds } from './rounds.ts';
import { settle } from './matchup.ts';
import { agentTag } from './replay.ts';
import { best, forecastOf, groupName, LIMITS, personal, rowText, STEPS, waysOf, WHAT, type Side } from './spots.ts';
import { app, esc, h, pct, running, sel, visit } from './ui.ts';
import { watch } from './watch.ts';

const state = { whose: 'them' as 'them' | 'us', player: '', step: 'start' as Step | 'files', site: '', row: 0, side: 'def' as Side, layers: new Set(['moves', 'aim']), time: 0, econ: 'all' };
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

type Team = { deck: Deck; file: TeamFile; players: PlayerSpots[]; color: string };
export async function showPlayers() {
  const gone = visit();
  const index = await loadIndex().catch(() => null); if (!index) { app.replaceChildren(h('<div class="empty">No data yet. See the README for the build.</div>')); return; }
  const { us, them } = settle(index), get = async (id: string, color: string): Promise<Team> => { const [deck, file, s] = await Promise.all([loadDeck(id, sel.map), loadTeamFile(id, sel.map), loadSpots(id, sel.map)]); return { deck, file, players: s.players, color }; };
  const [map, model, F, theirs, ours] = await Promise.all([loadMap(sel.map), loadModel().catch(() => null), loadForecast(), get(them.id, COLORS.them), us.maps[sel.map] ? get(us.id, COLORS.accent) : null]);
  if (!ours) state.whose = 'them';
  const el = h(`<div class="screen files">
    <section class="col"><div class="list" id="who2"></div></section>
    <div class="stage"><canvas class="picking"></canvas><div class="hud wrap" id="tools"></div><div class="legend"><span id="ask"></span></div></div>
    <aside class="side" id="info"></aside></div>`);
  if (gone()) return; app.replaceChildren(el);
  const stage = el.querySelector<HTMLElement>('.stage')!, view = new MapView(el.querySelector('canvas')!, map), side$ = el.querySelector('#info')!; let q: { x: number; y: number } | null = null, stop: (() => void) | null = null;
  const T = () => (state.whose === 'us' && ours ? ours : theirs), one = () => T().players.find(p => p.name === state.player) ?? null;
  const P = () => T().file.players.find(p => p.name === state.player) ?? T().file.players[0], S = () => P().sides[state.side];

  const near = () => {
    if (!q) return null;
    const [, a, b] = TIMES[state.time], ms = S().moves.filter(m => m[0] >= a && m[0] < b && Math.hypot(m[1] - q!.x, m[2] - q!.y) <= 900);
    const to = new Map<string, number>(); for (const m of ms) { const n = nearest(map.callouts, m[3], m[4]).name; to.set(n, (to.get(n) ?? 0) + 1); }
    const fights = S().fights.filter(f => Math.hypot(f[0] - q!.x, f[1] - q!.y) <= 900);
    return { ms, fights, to: [...to].sort((x, y) => y[1] - x[1]) };
  };

  // ---------- The map ----------
  const sites = () => [...new Set(T().players.flatMap(p => p[state.side].filter(g => g.step === state.step && /^[A-C]$/.test(g.what)).map(g => g.what)))].sort();
  /** One spot: a place, a crosshair or a way. */
  const spot = (r: SpotRow, col: string, a: number) => {
    const step = state.step, dist = r.tx == null ? 0 : Math.hypot(r.tx - r.x, r.ty! - r.y) / 100, ang = r.tx == null ? 0 : Math.atan2(r.ty! - r.y, r.tx - r.x);
    if (step === 'aim') view.wedge(r.x, r.y, ang, 8 + 30 * (1 - (r.spread ?? 1)), r.m![2], col, 0.42 * a);
    if (step === 'peek' || step === 'enter') view.line(r.x, r.y, r.tx!, r.ty!, col, 3.5, 0.9 * a, true);
    if (step === 'smoke' && dist) view.arrow(r.x, r.y, Math.cos(ang), Math.sin(ang), col, 9, 0.9 * a);
  };
  /** What is written on the map already, left, right and height: the names of the places, then ours. */
  let taken: [number, number, number][] = []; const wide = (s: string) => s.length * 6;
  const places = () => map.callouts.filter(c => !/ Site$/.test(c.name)).map((c): [number, number, number] => { const [x, y] = view.toScreen(c.x, c.y), w = wide(c.name.replace(/^(Attacker|Defender) Side /, '')); return [x - w / 2, x + w / 2, y]; });
  const label = (x: number, y: number, text: string, col: string) => { const [px, sy] = view.toScreen(x, y), sx = px + 13, w = wide(text), y0 = [0, 12, -12, 24, -24, 36, 48].map(d => sy + d).find(q => !taken.some(t => sx < t[1] + 3 && sx + w > t[0] - 3 && Math.abs(t[2] - q) < 11)) ?? sy; taken.push([sx, sx + w, y0]); view.note(sx, y0, text, col); };
  view.redraw = () => draw(); const draw = () => {
    if (stop) return; view.drawBase(); taken = places(); const t = T(), p = one();
    if (state.step === 'files') { drawFiles(); return; }
    if (!p) { for (const x of t.players) { const b = best(x, state.side, state.step, state.site); if (b) spot(b.r, t.color, 1); } for (const x of t.players) { const b = best(x, state.side, state.step, state.site); if (b) { view.dot(b.r.x, b.r.y, t.color, agentTag(x.agent), { aim: b.r.tx == null ? null : Math.atan2(b.r.ty! - b.r.y, b.r.tx - b.r.x) }); label(b.r.x, b.r.y, x.name, '#e8eef5'); } } return; }
    const rows = list(p); rows.forEach(({ r }, i) => { if (i !== state.row) spot(r, t.color, 0.35); }); rows.forEach(({ r }, i) => { if (i !== state.row) view.dot(r.x, r.y, t.color, String(i + 1), { alpha: 0.45 }); });
    const on = rows[state.row]; if (!on) return; spot(on.r, t.color, 1); view.heat(on.r.seen.map(s => ({ x: s[2], y: s[3] })), t.color, 1.6); view.dot(on.r.x, on.r.y, t.color, String(state.row + 1), { ring: '#fff', r: 11 }); label(on.r.x, on.r.y, on.r.out, '#e8eef5');
  };
  const drawFiles = () => {
    const s = S(), [, a, b] = TIMES[state.time], n = near();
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

  // ---------- The words ----------
  const list = (p: PlayerSpots): { g: SpotGroup; r: SpotRow }[] => p[state.side].filter(g => g.step === state.step && (!state.site || g.what === state.site || !/^[A-C]$/.test(g.what))).flatMap(g => g.rows.map(r => ({ g, r })));
  const tools = () => {
    const t = el.querySelector('#tools')!, chip = (on: boolean, data: string, text: string) => `<button class="chip ${on ? 'on' : ''}" ${data}>${text}</button>`, files = state.step === 'files';
    t.innerHTML = `${(['def', 'atk'] as const).map(k => chip(state.side === k, `data-side="${k}"`, k === 'atk' ? 'Attack' : 'Defence')).join('')}<span class="gap"></span>${STEPS[state.side].map(([k, n]) => chip(state.step === k, `data-step="${k}"`, n)).join('')}<span class="gap"></span>${chip(files, 'data-step="files"', 'Movement and guns')}
      ${!files && sites().length > 1 ? `<span class="gap"></span>${sites().map(s => chip(state.site === s, `data-site="${s}"`, s)).join('')}` : ''}
      ${files ? `<span class="gap"></span>${[['moves', 'Movement'], ['aim', 'Aim'], ['deaths', 'Deaths']].map(([k, n]) => chip(state.layers.has(k), `data-layer="${k}"`, n)).join('')}<span class="gap"></span>${TIMES.map(([n], i) => chip(state.time === i, `data-time="${i}"`, n)).join('')}${q ? '<button class="chip clear" data-clear>Clear pin</button>' : ''}` : ''}`;
    t.querySelectorAll<HTMLButtonElement>('button').forEach(b => (b.onclick = () => {
      if (b.dataset.side) { state.side = b.dataset.side as Side; if (state.step !== 'files' && !STEPS[state.side].some(([k]) => k === state.step)) state.step = STEPS[state.side][0][0]; }
      if (b.dataset.step) state.step = b.dataset.step as Step | 'files';
      if (b.dataset.layer) state.layers.has(b.dataset.layer) ? state.layers.delete(b.dataset.layer) : state.layers.add(b.dataset.layer);
      if (b.dataset.time) state.time = Number(b.dataset.time);
      if ('clear' in b.dataset) q = null;
      if (b.dataset.site) state.site = state.site === b.dataset.site ? '' : b.dataset.site; else if (b.dataset.side || b.dataset.step) state.site = '';
      state.row = 0; close(); render();
    }));
  };
  const pick = (whose: 'them' | 'us', player: string) => { state.whose = whose; state.player = player; state.row = 0; q = null; close(); render(); };
  const people = () => {
    const team = (whose: 'them' | 'us', t: Team, title: string) => [h(`<h2 class="${whose}">${esc(title)}</h2>`), ...['', ...t.players.map(p => p.name)].map(name => {
      const p = t.players.find(x => x.name === name), on = state.whose === whose && state.player === name, b = h(`<button class="item ${on ? 'on' : ''}"><span>${name ? esc(name) : 'All five'}</span>${p ? `<small>${titleCase(p.agent)}</small>` : ''}</button>`); b.onclick = () => pick(whose, name); return b;
    })];
    el.querySelector('#who2')!.replaceChildren(...team('them', theirs, them.name), ...(ours ? team('us', ours, us.name) : []));
  };
  /** What a spot is worth next match: a forecast if it is their own habit, else what everybody does there. */
  const worth = (p: PlayerSpots, g: SpotGroup, r: SpotRow) => {
    const f = forecastOf(T().deck, p, state.side, g, r), l = g.step === 'aim' ? F.lines[sel.map]?.[state.side][r.out] : undefined;
    return `${r.k} of ${g.n} (${pct(r.k / g.n)})${f ? ` · <b>expect ${pct(f.p)}</b>` : ''} · others ${pct(r.usual)}${l ? `<br>Anybody from here: most often ${l.to === r.out ? `inside ${esc(l.to)}` : `toward ${esc(l.to)}`} (${pct(l.p)}), ${l.m[0]}–${l.m[2]} m` : ''}`;
  };
  const rounds = (r: SpotRow) => { const n = new Set(r.seen.map(s => `${s[0]}:${s[1]}`)).size; return `${n} round${n > 1 ? 's' : ''}`; };
  const words = () => { wording(); side$.querySelector<HTMLButtonElement>('[data-together]')?.addEventListener('click', () => openRounds(state.player || null, state.side, state.whose)); };
  const wording = () => {
    const step = state.step as Step, t = T(), p = one(), key = `${state.side} ${step}` as const, name = STEPS[state.side].find(([k]) => k === step)![1];
    const note = `<p class="note">${WHAT[key]} ${personal(state.side, step) ? 'In later matches this stayed with the player, so it comes with a forecast.' : 'In later matches this followed the map, not the player: their own past did not reliably say it better than the usual.'}${LIMITS[step] ? ` ${LIMITS[step]}` : ''}</p>`;
    const watchKey = (x: PlayerSpots, r: SpotRow) => ({ key: `moment:${x.name}`, group: state.whose === 'us' ? 'you' as const : 'them' as const, text: `${x.name}: ${rowText(step, r)}`, seen: r.seen, spot: { x: r.x, y: r.y, name: r.out } });
    if (!p) {
      side$.innerHTML = `<div><div class="q">${esc(state.whose === 'us' ? us.name : them.name)}: ${esc(name.toLowerCase())}</div><div class="meta">${titleCase(sel.map)} · ${state.side === 'atk' ? 'attack' : 'defence'} · last ${t.deck.games.length} games here · each player's most used spot</div><button class="see" data-together>Play all their rounds at once</button></div>${note}
        ${t.players.map((x, i) => { const b = best(x, state.side, step, state.site); return b ? `<button class="card spot" data-p="${i}"><b>${esc(x.name)}</b> <small>${titleCase(x.agent)}${b.g.what && /^[A-C]$/.test(b.g.what) ? ` · ${b.g.what}` : ''}</small><span>${esc(rowText(step, b.r))}</span><small>${worth(x, b.g, b.r)}</small></button>` : ''; }).join('') || '<div class="empty">Nothing seen here yet.</div>'}`;
      side$.querySelectorAll<HTMLButtonElement>('[data-p]').forEach(b => (b.onclick = () => pick(state.whose, t.players[Number(b.dataset.p)].name))); return;
    }
    const rows = list(p), groups = [...new Set(rows.map(x => x.g))], ways = waysOf(p, state.side);
    side$.innerHTML = `<div><div class="q">${esc(p.name)}: ${esc(name.toLowerCase())}</div><div class="meta">${titleCase(p.agent)} · ${titleCase(sel.map)} · ${state.side === 'atk' ? 'attack' : 'defence'}</div><button class="see" data-together>Play all ${esc(p.name)}’s rounds at once</button></div>${note}
      ${groups.map(g => `<div class="card"><div class="evid">${esc(groupName(state.side, g).toUpperCase())}</div>${g.areas?.length ? `<div class="l">${step === 'peek' ? 'Areas they peek most' : 'Areas they hold most'}: ${g.areas.map(([a, n]) => `${esc(a)} ${pct(n / g.n)}`).join(', ')}.</div>` : ''}${rows.map((x, i) => (x.g !== g ? '' : `<div class="spot ${i === state.row ? 'on' : ''}" data-row="${i}"><b class="num">${i + 1}</b><span>${esc(rowText(step, x.r))}</span><small>${worth(p, g, x.r)}</small>${i === state.row ? `<button class="see" data-watch="${i}">Watch ${rounds(x.r)}</button>` : ''}</div>`)).join('')}</div>`).join('') || '<div class="empty">Nothing seen here yet.</div>'}
      ${ways.length ? `<div class="card"><div class="evid">HOW THEY FIGHT ON ${state.side === 'atk' ? 'ATTACK' : 'DEFENCE'} · ALL MAPS</div><table class="mini"><tr><th></th><th>${esc(p.name)}</th><th>Others</th></tr>${ways.map(w => `<tr class="${w.stands ? 'own' : ''}"><td>${w.name}</td><td>${w.own}</td><td>${w.usual}</td></tr>`).join('')}</table><div class="l">What to expect next match. Bold: far enough from others to plan on, and gaps like it came true again in later matches.</div></div>` : ''}`;
    side$.querySelectorAll<HTMLElement>('[data-row]').forEach(b => (b.onclick = () => { state.row = Number(b.dataset.row); close(); render(); }));
    side$.querySelectorAll<HTMLButtonElement>('[data-watch]').forEach(b => (b.onclick = e => { e.stopPropagation(); close(); stage.scrollIntoView({ block: 'nearest' }); stop = watch(view, stage, t.deck, watchKey(p, rows[state.row].r), () => { stop = null; draw(); }, { back: 'Back to the map' }); }));
  };
  const close = () => { stop?.(); stop = null; };
  const render = () => {
    if (state.step === 'files' && !state.player) state.player = T().players[0].name;
    if (state.player && !one()) state.player = '';
    view.canvas.classList.toggle('picking', state.step === 'files'); people(); tools(); el.querySelector('#ask')!.textContent = state.step === 'files' ? 'Click the map: if they are here, what next?' : state.player ? 'Numbers match the list. Click a line to see its rounds.' : 'Each player’s most used spot. Click a name for the rest.';
    if (state.step === 'files') info(side$, T().file, P(), near(), model); else words(); draw();
  };
  view.canvas.onclick = e => { if (state.step !== 'files') return; const r = view.canvas.getBoundingClientRect(), [x, y] = view.toWorld(e.clientX - r.left, e.clientY - r.top); q = { x, y }; render(); };
  const onResize = () => { view.fit(); draw(); };
  window.addEventListener('resize', onResize);
  running.stop = () => { close(); window.removeEventListener('resize', onResize); };
  render();
}

function info(box: Element, file: TeamFile, p: PlayerFile, near: { ms: number[][]; fights: number[][]; to: [string, number][] } | null, model: any) {
  const s = p.sides[state.side], side = state.side === 'atk' ? 'attack' : 'defence', bar = (label: string, n: number, of: number, max: number, hit = false) =>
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
      <div class="l">Defence when the barriers drop, ${su.length} rounds (won)</div><div class="bars">${tally(su, x => x.setup).slice(0, 4).map(([n, l], i, a) => `<div class="bar wide"><span>${esc(n)}</span><div class="track"><div class="fill" style="width:${(100 * l.length) / a[0][1].length}%"></div></div><span class="n">${l.length} (${pct(l.filter(x => x.win).length / l.length)})</span></div>`).join('')}</div></div>`;
  box.querySelectorAll<HTMLButtonElement>('[data-econ]').forEach(b => (b.onclick = () => { state.econ = b.dataset.econ!; info(box, file, p, near, model); }));
}
