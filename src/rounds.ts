// "All rounds": every round of one side and buy, played together on one map and one clock, to see what they always do and
// when. Opens on one side and one buy, because all of them at once is a crowd; a player, a place or one round can be singled out.
import { fmtTime, loadDeck, loadGame, loadIndex, loadMap, loadMoments, titleCase, type GameFile } from './data.ts';
import { COLORS, MapView } from './mapview.ts';
import { zones } from './moments.ts';
import { options, settle } from './plan.ts';
import { agentTag, playersAt, pose, trails } from './replay.ts';
import { areas, buyOf, FEW, mostly, SPAN, spotAt, track, type Buy } from './together.ts';
import { app, esc, h, pct, running, saveSel, sel } from './ui.ts';
import { watch } from './watch.ts';

const state = { side: 'atk' as 'atk' | 'def', buy: 'full' as Buy | 'all', site: '', who: null as string | null, whose: 'them' as 'them' | 'us' };
/** From another screen: one player's rounds, or everybody's. */
export function openRounds(who: string | null = null, side: 'atk' | 'def' = 'atk', whose: 'them' | 'us' = 'them') { Object.assign(state, { side, buy: 'full', site: '', who, whose }); document.querySelector<HTMLElement>('[data-nav=rounds]')!.click(); }
const BUYS: [Buy | 'all', string][] = [['full', 'Full buy'], ['pistol', 'Pistol'], ['force', 'Force'], ['eco', 'Eco'], ['all', 'All buys']], NONE = '#a9bccf';
/** g: index into the team's matches; way: where its five were (src/together.ts), worked out when first needed; hit: ms. */
interface One { g: number; r: GameFile['rounds'][number]; players: { name: string; agent: string; us: boolean }[]; slots: number[]; side: 'atk' | 'def'; buy: Buy; site: string | null; hit: number | null; way: Float32Array | null }

export async function showRounds(): Promise<void> {
  const index = await loadIndex().catch(() => null); if (!index) { app.replaceChildren(h('<div class="empty">No data yet. Run <code>npm run prep</code> first (see README).</div>')); return; }
  const { us, them } = settle(index), team = state.whose === 'us' && us.maps[sel.map] ? us : them, [deck, map, M] = await Promise.all([loadDeck(team.id, sel.map), loadMap(sel.map), loadMoments(sel.map).catch(() => null)]);
  if (!M || !map.callouts.length) { app.replaceChildren(h('<div class="empty">This map has no positions yet. Run <code>npm run prep -- --aggregate-only</code>, then reload.</div>')); return; }
  const area = zones(M, map.callouts), zoneAt = (x: number, y: number) => { const f = (v: number) => Math.max(0, Math.min(253, Math.floor(v / 100))); return area[f(y - M.min.y) * 256 + f(x - M.min.x)]; };
  const letters = [...new Set(map.callouts.filter(c => / Site$/.test(c.name)).map(c => c.sup))].sort(), shade = (s: string | null) => (s ? [COLORS.them, COLORS.warn, '#c78bff'][letters.indexOf(s)] : null) ?? NONE, name = (z: number) => map.callouts[z]?.name ?? '?';

  const el = h(`<div class="screen planpage calling together">
    <div class="stage"><canvas></canvas>
      <div class="pick"><select id="them" title="Opponent">${options(index, them.id)}</select><span>on</span><select id="map" title="Map">${Object.entries(them.maps).sort((a, b) => b[1].games - a[1].games).map(([m, v]) => `<option value="${m}" ${m === sel.map ? 'selected' : ''}>${titleCase(m)} (${v.games})</option>`).join('')}</select><div class="chips"></div></div>
      <div class="bar"><b class="clock"></b><button class="cta" data-go="play">Pause</button><button class="ghost" data-go="speed" title="Playing speed"></button><div class="run"><div class="tl"></div><input type="range" min="0" max="${SPAN}" step="500" value="0" aria-label="Round clock"></div></div></div>
    <aside class="side"><div class="calls"><div class="told"></div><h3></h3><div class="strip"></div></div></aside></div>`);
  app.replaceChildren(el);
  const $ = <T extends HTMLElement>(s: string) => el.querySelector(s) as T, view = new MapView($<HTMLCanvasElement>('canvas'), map), box = $('.calls'), told = $('.told'), chips = $('.chips'), range = $<HTMLInputElement>('input[type=range]'), tl = $('.tl'), playBtn = $('[data-go=play]');
  const days = deck.games.map(g => new Date(g.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }));
  const again = () => { saveSel(); running.stop?.(); void showRounds(); };
  $<HTMLSelectElement>('#them').onchange = e => { sel.team = (e.target as HTMLSelectElement).value; sel.map = ''; state.who = null; again(); }; $<HTMLSelectElement>('#map').onchange = e => { sel.map = (e.target as HTMLSelectElement).value; again(); };

  const all: One[] = []; let shown: One[] = [], games = 0, t = 0, speed = 4, playing = true, alive = true, raf = 0, stamp = 0, said = '', listed = '';
  /** Singled out: one player (by name), one round, or the rounds that had somebody in a place at a time. */
  let who = state.who, one: One | null = null, only: { z: number; t: number; in: Set<One> } | null = null, stop: (() => void) | null = null;
  const fits = (o: One) => o.side === state.side && (state.buy === 'all' || o.buy === state.buy) && (!state.site || o.site === state.site), over = (o: One) => t > o.r.len;
  const choose = () => { shown = all.filter(o => fits(o) && (!only || only.in.has(o))); if (one && !shown.includes(one)) one = null; };
  /** The players of a round that count now: the five, or the one that was picked. */
  const mine = (o: One) => o.slots.flatMap((s, i) => (who && o.players[s].name !== who ? [] : [i]));
  const live = () => shown.filter(o => o.way && !over(o) && mine(o).length);

  // ---------- The map ----------
  const draw = () => {
    if (stop) return; view.drawBase(); const pegs: { x: number; y: number; color: string; dim?: boolean; o: One }[] = [];
    if (who) for (const o of live()) for (const i of mine(o)) { const way = [5, 4, 3, 2, 1, 0].flatMap(k => { const p = t - k * 800 >= 0 && spotAt(o.way!, 5, i, t - k * 800); return p ? [p] : []; }); if (spotAt(o.way!, 5, i, t)) view.trail(way, shade(o.site), one && one !== o ? 0.12 : 0.5); }
    for (const o of shown) if (o.way && !over(o) && o !== one) o.slots.forEach((s, i) => { const p = spotAt(o.way!, 5, i, t); if (p) pegs.push({ x: p[0], y: p[1], color: shade(o.site), dim: !!one || (!!who && o.players[s].name !== who), o }); });
    view.crowd(pegs); order = pegs.map(p => p.o);
    if (one) {
      const { r, players } = one, D = { players, snaps: r.snaps, kills: r.kills }; for (const x of trails(D, t, view.path)) if (players[x.s].us) view.trail(x.way, shade(one.site), 0.7);
      for (const k of r.kills) if (k.t <= t && players[k.v]?.us) view.cross(k.vx, k.vy, shade(one.site), 5, { id: `p${k.v}`, t, ago: t - k.t });
      for (const p of playersAt(D, t, view.path)) if (p.alive && players[p.s].us && !over(one)) view.dot(p.x, p.y, shade(one.site), agentTag(players[p.s].agent), { ...pose(r, p.s, t), ring: players[p.s].name === who ? '#fff' : undefined });
    } else { const n = live().length, put: [number, number][] = []; if (n >= FEW) for (const a of now().slice(0, 7)) if (a.rounds.length / n >= 0.15) { const c = map.callouts[a.z], [x, y] = view.toScreen(c.x, c.y); if (put.some(q => Math.abs(q[0] - x) < 36 && Math.abs(q[1] - y) < 16)) continue; put.push([x, y]); view.share(c.x, c.y, pct(a.rounds.length / n)); } }
    $('.clock').textContent = fmtTime(SPAN - t); if (document.activeElement !== range || playing) range.value = String(t); $('.tl b').style.left = `${(100 * t) / SPAN}%`;
    const say = `${Math.floor(t / 1000)} ${shown.length} ${shown.filter(o => o.way).length} ${who} ${one?.g}:${one?.r.n} ${!!only} ${games}`; if (say !== said) { said = say; words(); }
  };
  let order: One[] = [];
  const now = () => areas(live().map(o => ({ at: mine(o).map(i => spotAt(o.way!, 5, i, t)), site: o.site })), zoneAt);

  // ---------- The words ----------
  const buttons = () => {
    const chip = (key: string, on: boolean, text: string) => `<button class="chip ${on ? 'on' : ''}" data-chip="${key}">${text}</button>`, sites = state.side === 'atk' ? 'They hit' : 'Hit against them';
    chips.innerHTML = `${us.maps[sel.map] ? `${chip('whose:them', team === them, esc(them.name))}${chip('whose:us', team === us, esc(us.name))}<i class="gap"></i>` : ''}${chip('side:atk', state.side === 'atk', 'Attack')}${chip('side:def', state.side === 'def', 'Defense')}<i class="gap"></i>${BUYS.map(([k, n]) => chip(`buy:${k}`, state.buy === k, n)).join('')}<i class="gap"></i>${chip('site:', !state.site, 'Any site')}${letters.map(s => `<button class="chip ${state.site === s ? 'on' : ''}" data-chip="site:${s}" title="${sites} ${s}"><i style="background:${shade(s)}"></i>${s}</button>`).join('')}`;
    chips.querySelectorAll<HTMLElement>('[data-chip]').forEach(b => (b.onclick = () => { const [k, v] = b.dataset.chip!.split(':'); (state as Record<string, unknown>)[k] = v; if (k === 'whose') { state.who = null; again(); return; } only = null; one = null; buttons(); ticks(); void work(); }));
  };
  const ticks = () => { choose(); tl.innerHTML = `${shown.map(o => (o.hit != null && o.hit <= SPAN ? `<i style="left:${(100 * o.hit) / SPAN}%;background:${shade(o.site)}"></i>` : '')).join('')}<b></b>`; };
  const roster = () => { const by = new Map<string, number>(); for (const o of all) for (const s of o.slots) by.set(o.players[s].name, (by.get(o.players[s].name) ?? 0) + 1); return [...by].sort((a, b) => b[1] - a[1]).slice(0, 7); };
  const words = () => {
    const l = live(), A = now(), hits = letters.map(s => ({ s, n: shown.filter(o => o.site === s && o.hit != null && o.hit <= t).length })), done = hits.reduce((a, x) => a + x.n, 0), base: Record<string, number> = {}; for (const o of l) if (o.site) base[o.site] = (base[o.site] ?? 0) + 1;
    const usual = mostly(base), dot = (s: string | null) => `<i class="dot" style="background:${shade(s)}"></i>`, clock = fmtTime(SPAN - t), G = one && deck.games[one.g], atk = state.side === 'atk';
    told.innerHTML = `<h2>All rounds</h2><p class="note">Every round ${esc(team.name)} ${atk ? 'attacked' : 'defended'} on ${titleCase(sel.map)} in their last ${deck.games.length} games here, on one clock. Each peg is one of their players in one round. Its color is the site that was hit in that round:</p>
      <p class="key">${letters.map(s => `<span>${dot(s)}${s}</span>`).join('')}<span>${dot(null)}no hit</span></p>
      ${games < deck.games.length ? `<p class="note">Loading game ${games + 1} of ${deck.games.length}...</p>` : ''}
      <div class="chips who"><button class="chip ${who ? '' : 'on'}" data-who="">All five</button>${roster().map(([n]) => `<button class="chip ${who === n ? 'on' : ''}" data-who="${esc(n)}">${esc(n)}</button>`).join('')}</div>
      ${only ? `<p><button class="chip clear" data-only="x">Only the ${only.in.size} rounds with ${who ? esc(who) : 'somebody'} at ${esc(name(only.z))} at ${fmtTime(SPAN - only.t)} ✕</button></p>` : ''}
      ${one && G ? `<div class="say"><b>Round ${one.r.n} vs ${esc(G.opp)}, ${days[one.g]}</b><small>${one.r.win === team.id ? 'Won' : 'Lost'}. ${one.site && one.hit != null ? `${atk ? 'They hit' : 'Hit on'} ${one.site} at ${fmtTime(SPAN - one.hit)}.` : 'No site was hit.'}</small><button class="see" data-one="watch">Watch this round</button><button class="see" data-one="x">Back to all</button></div>` : ''}
      <h3>At ${clock}</h3><p class="note">${l.length} of ${shown.length} rounds still going${done ? `. Hit by now: ${hits.filter(x => x.n).map(x => `${x.s} ${x.n}`).join(', ')}` : ', no site hit yet'}.</p>
      ${shown.length && shown.length < 8 && games >= deck.games.length ? `<p class="note warn">Only ${shown.length} round${shown.length === 1 ? '' : 's'}: look at them, but do not call it a habit.</p>` : ''}
      ${A.length ? `<table class="mini next"><tr><th>${who ? `${esc(who)} is at` : 'Somebody is at'}</th><th>Rounds</th><th></th><th>Site in those rounds${usual ? `<small>all of these: ${usual.site} ${pct(usual.k / usual.n)}</small>` : ''}</th></tr>${A.slice(0, 9).map(a => { const m = mostly(a.sites); return `<tr data-area="${a.z}" tabindex="0" title="Play only these rounds"><td><b>${esc(name(a.z))}</b></td><td>${a.rounds.length} of ${l.length}</td><td>${l.length >= FEW ? pct(a.rounds.length / l.length) : ''}</td><td>${m ? `${dot(m.site)}${m.site} in ${m.k} of ${m.n}` : '<span class="no">too few</span>'}</td></tr>`; }).join('')}</table>
      <p class="note">Counted from these rounds, not a forecast. Click a place to play only its rounds, or a peg to see one round.</p>` : `<p class="note">${shown.length ? 'Nobody left in these rounds.' : games < deck.games.length ? '' : 'No rounds like this.'}</p>`}`;
    const list = shown.map((o, k) => `<button data-round="${k}" class="${o === one ? 'on' : ''}" style="box-shadow: inset 0 -3px 0 ${shade(o.site)}" title="Round ${o.r.n} vs ${esc(deck.games[o.g].opp)}, ${days[o.g]}${o.site ? `, ${o.site}` : ''}">${o.r.n}</button>`).join(''); if (list !== listed) { listed = list; box.querySelector(':scope > h3')!.textContent = `The ${shown.length} rounds`; box.querySelector('.strip')!.innerHTML = list; }
    playBtn.textContent = playing ? 'Pause' : t >= SPAN ? 'Again' : 'Play'; $('[data-go=speed]').textContent = `Speed ×${speed}`;
  };
  const soon = () => { said = ''; draw(); };
  const play = () => {
    if (!one) return; const o = one, was = playing, at = Math.min(t, Math.max(0, o.r.len - 5000)); playing = false;
    stop = watch(view, $('.stage'), deck, { key: 'like:', group: team === us ? 'you' : 'them', text: `From ${fmtTime(SPAN - Math.max(0, at - 3000))} on the clock, both teams.`, seen: [[o.g, o.r.n, 0, 0, Math.max(3000, at)]] }, () => { stop = null; playing = was; soon(); }, { back: 'Back to all rounds' });
  };
  // The list is written again every second, so a press counts at once: the button may be gone by the time it is let go.
  const press = (e: Event) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-who], [data-area], [data-round], [data-only], [data-one]'); if (!b) return; const { who: w, area: z, round: k, one: o } = b.dataset; e.preventDefault();
    if (w != null) { who = state.who = w || null; only = null; choose(); } else if (b.dataset.only) { only = null; choose(); ticks(); } else if (z != null) { const at = Number(z); only = { z: at, t, in: new Set(live().filter(x => mine(x).some(i => { const p = spotAt(x.way!, 5, i, t); return p && zoneAt(...p) === at; }))) }; ticks(); }
    else if (k != null) one = shown[Number(k)] === one ? null : shown[Number(k)]; else if (o === 'watch') { play(); return; } else one = null;
    view.follow = null; soon();
  };
  box.addEventListener('pointerdown', e => { if (e.button === 0) press(e); }); box.addEventListener('keydown', e => { if (e.key === 'Enter') press(e); });
  let down = [0, 0]; view.canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
  view.canvas.addEventListener('click', e => { if (stop || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return; const r = view.canvas.getBoundingClientRect(), k = view.peg(e.clientX - r.left, e.clientY - r.top); if (k != null) { one = order[k]; soon(); } });

  // ---------- Loading, and the clock ----------
  /** Works out where everybody walked, a round at a time, so that the page never stands still. */
  let busy = 0; const work = async () => { const mineNow = ++busy; soon(); for (const o of all.filter(fits)) { if (!alive || mineNow !== busy) return; if (o.way) continue; o.way = track(o.players, o.r, o.slots, view.path); await new Promise(f => setTimeout(f)); } };
  const load = async () => {
    for (const [g, G] of deck.games.entries()) {
      const file = await loadGame(G.seriesId, G.gameNumber).catch(() => null), m = M.games.findIndex(x => x[0] === G.seriesId && x[1] === G.gameNumber); if (!alive) return; games = g + 1; if (!file) continue;
      const players = file.players.map(p => ({ name: p.name, agent: p.agent, us: p.team === team.id })), slots = players.flatMap((p, i) => (p.us ? [i] : [])); if (slots.length !== 5) continue;
      for (const r of file.rounds) { const R = M.rounds.find(x => x.g === m && x.n === r.n); all.push({ g, r, players, slots, side: r.atk === team.id ? 'atk' : 'def', buy: buyOf(r, slots), site: R?.site ?? null, hit: R?.hit != null ? R.hit * 1000 : null, way: null }); }
      ticks(); void work();
    }
  };
  const act = (go: string) => { if (go === 'play') { if (t >= SPAN) t = 0; playing = !playing || t === 0; } else speed = speed === 8 ? 2 : speed * 2; soon(); };
  el.querySelectorAll<HTMLButtonElement>('.bar [data-go]').forEach(b => (b.onclick = () => { b.blur(); act(b.dataset.go!); })); range.oninput = () => { t = Number(range.value); playing = false; soon(); };
  const key = (e: KeyboardEvent) => { if (stop || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLButtonElement) return; if (e.key === ' ') { e.preventDefault(); act('play'); } else if (e.key === 'Escape') { one = null; only = null; ticks(); soon(); } }; window.addEventListener('keydown', key);
  const resize = () => { view.fit(); draw(); }; window.addEventListener('resize', resize); view.redraw = () => draw();
  const tick = (at: number) => { if (!alive) return; const dt = Math.min(250, at - stamp); stamp = at; if (playing && !stop && shown.length) { t = Math.min(SPAN, t + dt * speed); if (t >= SPAN) { playing = false; said = ''; } } if (!stop && (playing || one)) draw(); raf = requestAnimationFrame(tick); };
  running.stop = () => { alive = false; stop?.(); cancelAnimationFrame(raf); window.removeEventListener('keydown', key); window.removeEventListener('resize', resize); };
  buttons(); ticks(); soon(); void load(); raf = requestAnimationFrame(at => { stamp = at; tick(at); });
}
