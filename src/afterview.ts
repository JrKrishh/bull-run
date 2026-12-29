// After the plant: where they put the spike, what is thrown at it from where, how it flies and how long the ground stays
// blocked, and where everybody waits. The places are counted from real rounds (prep/after.ts); a landing nobody was hurt by
// is worked out from the throw through the measured map (src/flight.ts), and the screen says so.
import { burns, DEFUSE, FUSE, five, habits, HALF, near, often, places, plantsOf, spots, wayOf, type AfterCheck, type How, type Place, type Thrown } from './after.ts';
import { loadAfter, loadFlights, loadIndex, loadMap, titleCase } from './data.ts';
import { field, RADIUS, type Field, type Flight } from './flight.ts';
import { abilityName } from './habits.ts';
import { OWNERS } from './kits.ts';
import { COLORS, MapView } from './mapview.ts';
import { settle } from './matchup.ts';
import { agentTag } from './replay.ts';
import { sight } from './sight.ts';
import { app, esc, h, pct, running, sel, visit } from './ui.ts';
import { ABILITIES } from './utility.ts';
import { watch } from './watch.ts';

type Tab = 'plant' | 'throw' | 'swarm' | 'hold';
const TABS: Record<Tab, string> = { throw: 'Thrown at the spike', swarm: 'Nanoswarms', plant: 'Where they plant', hold: 'Where they wait' };
const state = { tab: 'throw' as Tab, site: '', whose: 'them' as 'them' | 'us' | 'all', at: 0 };
/** Their latest matches on the map, for where they plant and wait. */
const LAST = 12, FIRE = '#ff8a3d', PEGS = ['#ff5a4e', '#ffc857', '#3ddc97', '#5aa9ff', '#c58bff'];
const HOW: Record<How, string> = { seen: 'A defender was hurt there, so this is where it came down.', flight: 'Where it came down is worked out from where they stood and aimed.', twin: 'The same shot from the same place hurt a defender there in another round.', likely: 'How far the bow was drawn is not in the data. One of the possible shots comes down on the spike.', aimed: 'Thrown high and straight at the spike. How far it went is not sure.' };
const fields = new Map<string, Field>(), s1 = (v: number) => `${v.toFixed(1)} s`, times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
type Row = Place & { mine: [string, number][]; own: number };

/** What the counts say about timing, the same for every team. */
function timing(C: AfterCheck): string {
  const { tap, land, stay, worth } = C;
  return `<div class="card"><div class="evid">WHEN IT COMES · ALL TEAMS</div><div class="l">Right after a defuse is started, a throw onto the spike is <b>${tap.times.toFixed(0)} times as likely</b>. It comes down <b>${s1(land.middle)}</b> after the start (mostly ${s1(land.early)} to ${s1(land.late)}).</div>
    <div class="l">Do not count on a fake: one start draws the throw ${pct(tap.draws)} of the time, a quick tap no more than a long one (${pct(tap.quick.draws)}).</div>
    <div class="l">Let go when you hear it: ${pct(stay.hurt / stay.on)} of the throws hurt a defender when the defuser stayed on, ${pct(stay.offHurt / stay.off)} when they had let go.</div>
    <div class="l dimmed">On its own such a throw changes little: attackers won ${pct(worth.won)} of these rounds, and ${pct(worth.usual)} of rounds with the same time and players left.</div></div>`;
}
/** The seconds that matter once it has come down. */
function clock(burn: number): string { const whole = FUSE - DEFUSE, half = FUSE - HALF; return burn > 2 ? `It keeps the spike blocked for ${s1(burn)}. A whole defuse has to start by 0:${whole} after the plant, the second half by 0:${Math.floor(half)}: if it comes down after 0:${Math.floor(whole - burn)}, you need the half already done or you go through it.` : 'It goes off and is gone: step off, then go straight back on.'; }

export async function showAfter() {
  const gone = visit(), index = await loadIndex().catch(() => null); if (!index) { app.replaceChildren(h('<div class="empty">No data yet. See the README for the build.</div>')); return; }
  const { us, them } = settle(index), [map, A, FL] = await Promise.all([loadMap(sel.map), loadAfter(sel.map).catch(() => null), loadFlights().catch(() => null)]);
  if (gone()) return; if (!A || !FL || !map.shape) { app.replaceChildren(h('<div class="empty">Nothing here for this map yet. Run <code>node prep/throws.ts</code>, <code>node prep/flight.ts</code> and <code>node prep/after.ts</code>.</div>')); return; }
  if (!us.maps[sel.map] && state.whose === 'us') state.whose = 'them';
  const el = h(`<div class="screen spots calling together walkin after"><div class="stage"><canvas></canvas><div class="hud wrap" id="tools"></div><div class="bar"><button class="cta" data-go="play">Throw it</button><button class="ghost" data-go="map">Back to the map</button><div class="run"><div class="tl"></div><input type="range" min="0" step="0.05" aria-label="Seconds since the throw"></div><b class="clock"></b></div></div><aside class="side" id="info"></aside></div>`); app.replaceChildren(el);
  const $ = <T extends HTMLElement>(s: string) => el.querySelector(s) as T, stage = $('.stage'), view = new MapView($<HTMLCanvasElement>('canvas'), map), side = $('#info'), range = $<HTMLInputElement>('input'), S = sight(map.shape), ways = new Map<Thrown, Flight['path'] | null>();
  let F = fields.get(sel.map); if (!F) fields.set(sel.map, F = field(map.shape)); const way = (t: Thrown) => { if (!ways.has(t)) ways.set(t, wayOf(F!, FL, t)); return ways.get(t)!; };
  const sites = [...new Set(A.plants.map(p => p.site))].sort(), team = () => (state.whose === 'them' ? them : state.whose === 'us' ? us : null), color = () => (state.whose === 'us' ? COLORS.accent : COLORS.them), name = (x: number, y: number) => near(map.callouts, x, y);
  let rows: Row[] = [], put: ReturnType<typeof spots> = [], wait: ReturnType<typeof habits> = [], mine: number[] = [], games = 0, usual: number[] = [], t = Infinity, going = false, seat = false, stop: (() => void) | null = null, raf = 0, last = 0;
  const thrown = () => state.tab === 'throw' || state.tab === 'swarm', on = () => (thrown() ? rows[state.at] : undefined), tint = (r: Row) => (!team() || r.own ? color() : '#7f93a7'), burn = (r: Row) => burns(A, r.ab), end = () => { const r = on(); return r ? r.show.air + Math.max(0.6, burn(r)) : 1; };

  view.redraw = () => draw(); const draw = () => {
    if (stop) return; if (seat && !view.standing) { seat = false; list(); bar(); } view.drawBase({ labels: !seat });
    if (state.tab === 'plant') { put.forEach((q, k) => { if (k !== state.at) view.badge(q.x, q.y, String(k + 1), color(), false); }); const q = put[state.at]; if (q) { view.pool(q.x, q.y, 2, COLORS.good, 0.25); view.badge(q.x, q.y, String(state.at + 1), color(), true); } return; }
    if (state.tab === 'hold') { const names = wait.map(w => w.name), l = mine.flatMap(i => { const p = A.plants[i], g = A.games[p.g]; return p.hold.flatMap((q, k) => { const n = names.indexOf(g.names[p.atk * 5 + k]); return q && n >= 0 ? [{ x: q[0], y: q[1], color: PEGS[n % 5], dim: state.at >= 0 && n !== state.at }] : []; }); }); for (const q of put.slice(0, 3)) view.pin(q.x, q.y, COLORS.good); view.crowd(l); return; }
    view.crowd([]); const r = on(); if (!seat) rows.forEach((q, k) => { if (q !== r) view.badge(q.x, q.y, String(k + 1), tint(q), false); }); if (!r) return; const w = r.show, path = way(w), [sx, sy] = w.spike;
    if (w.to && t >= w.air) view.pool(w.to[0], w.to[1], RADIUS[r.ab], FIRE, t === Infinity ? 0.28 : 0.42 * Math.max(0.25, 1 - (t - w.air) / Math.max(0.6, burn(r)))); view.pin(sx, sy, COLORS.good, seat ? undefined : 'SPIKE');
    if (path) view.flight(path, FIRE, t); if (!seat) view.dot(w.from[0], w.from[1], tint(r), String(state.at + 1), { id: 'thrower', fixed: true, ring: '#fff', aim: Math.atan2(w.d[1], w.d[0]) });
  };
  const roll = (ms: number) => { cancelAnimationFrame(raf); const stopAt = performance.now() + ms, step = () => { draw(); if (performance.now() < stopAt) raf = requestAnimationFrame(step); }; step(); };
  /** From the throw to the last flame: as fast as it was while it flies, three times as fast while it burns. */
  const step = (now: number) => { if (!going) return; const dt = Math.min(100, now - last) / 1000; last = now; t = Math.min(end(), t + dt * (t < (on()?.show.air ?? 0) ? 1 : 3)); draw(); bar(); if (t >= end()) { going = false; bar(); return; } raf = requestAnimationFrame(step); };
  const play = () => { const r = on(); if (!r || stop) return; if (going) { going = false; bar(); return; } if (t >= end()) t = 0; going = true; last = performance.now(); cancelAnimationFrame(raf); bar(); raf = requestAnimationFrame(step); };
  const sit = async (yes: boolean) => { const r = on(); if (yes && !r) return; stage.scrollIntoView({ block: 'nearest' }); if (yes) view.mark(null); const w = r?.show; await view.stand(yes ? { x: w!.from[0], y: w!.from[1], aim: Math.atan2(w!.d[1], w!.d[0]), tilt: Math.asin(w!.d[2]) } : null); if (gone()) return; seat = yes && view.standing; if (!seat) light(); list(); bar(); draw(); };
  const close = () => { going = false; cancelAnimationFrame(raf); stop?.(); stop = null; if (seat) { seat = false; void view.stand(null); } };
  /** Light the floor from which the thrower, or the spike, can be seen. */
  const light = () => { const r = on(), q = put[state.at], at = r ? [r.x, r.y] : state.tab === 'plant' && q ? [q.x, q.y] : null; view.mark(at && !seat ? S.sweep(at[0], at[1]).map(v => v * 150) : null, '#ffd873'); };
  const go = (k: number) => { close(); state.at = k; t = Infinity; light(); list(); bar(); const r = on(), q = put[k]; stage.scrollIntoView({ block: 'nearest' }); if (r) view.fly([[r.x, r.y], r.show.spike], 9, 800); else if (state.tab === 'plant' && q) view.fly([[q.x, q.y]], 12, 800); roll(900); };

  const bar = () => {
    const r = on(), box = $('.bar'); box.hidden = !r; if (!r) return; const E = end(), a = r.show.air; $('[data-go="play"]').textContent = going ? 'Pause' : 'Throw it'; $('[data-go="map"]').hidden = !seat; range.max = String(E); range.value = String(Math.min(E, t));
    $('.clock').textContent = t === Infinity || t >= E ? `${s1(a)} in the air` : t < a ? `in the air ${s1(t)}` : `down for ${s1(t - a)}`; const at = (v: number) => (100 * v) / E; $('.tl').innerHTML = `<i style="left:0;width:${at(a)}%;background:#e8eef5"></i><i style="left:${at(a)}%;width:${100 - at(a)}%;background:${FIRE}"></i>${t < Infinity ? `<b style="left:${at(Math.min(E, t))}%"></b>` : ''}`;
  };
  const tools = () => {
    const chip = (yes: boolean, data: string, text: string) => `<button class="chip ${yes ? 'on' : ''}" ${data}>${esc(text)}</button>`, box = $('#tools'), gap = '<span class="gap"></span>';
    box.innerHTML = `${(Object.keys(TABS) as Tab[]).map(k => chip(state.tab === k, `data-tab="${k}"`, TABS[k])).join('')}${gap}${sites.map(s => chip(state.site === s, `data-site="${esc(s)}"`, `${s} Site`)).join('')}${gap}${chip(state.whose === 'them', 'data-whose="them"', them.name)}${us.maps[sel.map] ? chip(state.whose === 'us', 'data-whose="us"', us.name) : ''}${thrown() ? chip(state.whose === 'all', 'data-whose="all"', 'All teams') : ''}`;
    box.querySelectorAll<HTMLButtonElement>('button').forEach(b => (b.onclick = () => { const d = b.dataset; close(); if (d.tab) state.tab = d.tab as Tab; if (d.site) state.site = d.site; if (d.whose) state.whose = d.whose as typeof state.whose; if (!thrown() && state.whose === 'all') state.whose = 'them'; render(); }));
  };
  const seenFrom = (r: Row) => map.callouts.filter(c => Math.hypot(c.x - r.x, c.y - r.y) > 700 && S.sees(c.x, c.y, r.x, r.y)).sort((a, b) => Math.hypot(a.x - r.x, a.y - r.y) - Math.hypot(b.x - r.x, b.y - r.y)).slice(0, 4).map(c => c.name);
  const item = (r: Row, k: number) => {
    const now = k === state.at, own = team() && r.own, packed = r.seen.filter(q => A.games[q[0]]?.id), more = now ? `<small>${esc(HOW[r.show.how!])}</small><small>${esc(`${s1(r.show.air)} in the air. ${clock(burn(r))}`)}</small>${seenFrom(r).length ? `<small>You can see the thrower from ${esc(seenFrom(r).join(', '))}, and from the lit floor.</small>` : '<small>The lit floor is where the thrower can be seen from.</small>'}<div class="acts"><button class="ghost" data-seat="${seat ? '' : 'yes'}">${seat ? 'Back to the map' : 'Stand where they stood'}</button>${packed.length ? `<button class="ghost" data-watch>Watch ${Math.min(12, packed.length)} round${packed.length === 1 ? '' : 's'}</button>` : ''}</div>` : '';
    return `<div class="spot ${now ? 'on' : ''}" data-row="${k}" tabindex="0"><b class="num" ${team() && !r.own ? '' : `style="background:${color()};color:#0b1016"`}>${k + 1}</b><span>${esc(abilityName(r.ab))} from ${esc(name(r.x, r.y))}</span><small>${Math.round(r.far / 100)} m away · ${times(r.n)} by ${r.who.length} player${r.who.length === 1 ? '' : 's'} · ${r.hurt ? `${r.hurt} hurt a defender` : 'hurt nobody'}${r.tapped ? ` · ${r.tapped} right after a defuse start` : ''}</small>${own ? `<small class="own">${r.mine.map(([n, c]) => `${esc(n)} ${times(c)}`).join(', ')}</small>` : ''}${more}</div>`;
  };
  /** How often this team does it at all, next to everybody on this map, and which of its players do it elsewhere. */
  const seldom = (T: { id: string; name: string }) => {
    const [k, n] = often(A, T.id), [ka, na] = often(A, null), now = five(A, T.id).names, by = new Map<string, { n: number; maps: string[] }>(); if (!n || !na) return '';
    for (const [who, ab, m, c] of A.own?.[T.id] ?? []) if (now.includes(who) && m !== sel.map) { const key = `${who}|${ab}`, q = by.get(key) ?? { n: 0, maps: [] }; q.n += c; q.maps.push(titleCase(m)); by.set(key, q); }
    const more = [...by].sort((a, b) => b[1].n - a[1].n).slice(0, 2).map(([key, q]) => { const [who, ab] = key.split('|'), agent = OWNERS.get(abilityName(ab))?.[0]; return `<div class="l"><b>${esc(who)}</b> has done it ${times(q.n)} on ${q.maps.length > 1 ? `${q.maps.slice(0, -1).join(', ')} and ${q.maps.at(-1)}` : q.maps[0]}, with ${agent ? `${agent}’s ` : ''}${esc(abilityName(ab))}.</div>`; });
    return `<div class="card"><div class="l"><b>${k ? `${esc(T.name)} did this after ${k} of ${n} plants` : `${esc(T.name)} did this after none of their ${n} plants`}</b> on ${titleCase(sel.map)}. All teams: after ${pct(ka / na)}${ka / na < 0.05 ? ', so it is rare on this map' : ''}.</div>${more.join('')}</div>`;
  };
  const list = () => {
    const T = team(), all = A.ready?.plants[state.site] ?? A.plants.filter(p => p.site === state.site).length, C = A.check, head = (q: string, meta: string) => `<div><div class="q">${esc(q)}</div><div class="meta">${titleCase(sel.map)} · ${esc(meta)}</div></div>`;
    if (thrown()) {
      const swarm = state.tab === 'swarm', rare = T && !swarm ? seldom(T) : '', agents = T ? [...five(A, T.id).agents] : [], own = rows.filter(r => r.own), rest = rows.filter(r => !r.own), show = (l: Row[]) => l.map(r => item(r, rows.indexOf(r))).join('');
      side.innerHTML = `${head(`${state.site} Site: ${swarm ? 'nanoswarms at the spike' : 'thrown at the spike'}`, `${all.toLocaleString('en')} plants there by all teams${T ? ` · ${T.name} lately play ${agents.map(titleCase).join(', ')}` : ''}`)}
        ${rare}${T ? `<div class="evid">BY ${esc(T.name.toUpperCase())}’S FIVE</div><div class="rows">${show(own) || `<p class="note">${swarm ? 'None of the five who played their last match here has left one at the spike' : `Nothing on ${esc(state.site)} by the five who played their last match here`}.</p>`}</div>${rest.length ? '<div class="evid">WHERE OTHER TEAMS DO IT, WITH THE SAME AGENTS</div>' : ''}<div class="rows">${show(rest)}</div>` : `<div class="rows">${show(rows) || '<p class="note">Nothing thrown from the same place twice.</p>'}</div>`}
        ${swarm ? '<p class="note">Thrown from up to 15 s before the plant, and set off later by the player. Where it lies is worked out from the throw.</p>' : `<p class="note">Look at the other teams’ places too: ${pct(C.known.any / C.known.n)} of later throws came from a place somebody had used before, and a player’s own old places were only a little better than others’ (${pct(C.own.own / C.own.n)} against ${pct(C.own.others / C.own.n)}).</p>${timing(C)}<p class="note">Thrown from more than 10 m away. Landings were checked on later matches: from far away, ${pct(C.onSpike.hit / C.onSpike.n)} of throws come down on the spike, ${pct(C.onSpike.turned / C.onSpike.n)} if you turn the aim away.</p>`}`;
    } else if (state.tab === 'plant') {
      const n = mine.length; side.innerHTML = `${head(`${T!.name}: where they plant on ${state.site}`, `${n} plants in their last ${games} games here`)}<p class="note">Spots two metres wide. The lit floor can see the spike there.</p><div class="rows">${put.map((q, k) => { const u = usual.filter(i => Math.hypot(A.plants[i].x - q.x, A.plants[i].y - q.y) <= 200).length / Math.max(1, usual.length); return `<div class="spot ${k === state.at ? 'on' : ''}" data-row="${k}" tabindex="0"><b class="num" style="background:${color()};color:#0b1016">${k + 1}</b><span>${times(q.n)[0].toUpperCase()}${times(q.n).slice(1)}, ${pct(q.n / n)} of their plants</span><small>All teams: ${pct(u)} · ${q.who.map(([a, c]) => `${esc(a)} ${c}`).join(', ')}</small></div>`; }).join('') || `<p class="note">They have not planted here lately.</p>`}</div>`;
    } else side.innerHTML = `${head(`${T!.name}: where they wait on ${state.site}`, `${mine.length} plants in their last ${games} games here`)}<p class="note">Where each of them stood eight seconds after the plant.</p><div class="rows">${wait.map((w, k) => `<div class="spot ${k === state.at ? 'on' : ''}" data-row="${k}" tabindex="0"><b class="num" style="background:${PEGS[k % 5]};color:#0b1016">${agentTag(w.agent)}</b><span>${esc(w.name)}</span><small>${w.hold.slice(0, 3).map(([a, c]) => `${esc(a)} ${c}`).join(', ') || 'never alive that long'} · of ${w.plants}</small><small>In the middle ${Math.round(w.near)} m from the spike · planted ${w.planted}${w.onto ? ` · threw something onto it ${times(w.onto)}` : ''}</small></div>`).join('') || '<p class="note">They have not planted here lately.</p>'}</div><p class="note">Click a player to see only them, again for everybody. How often others stand there: Spots, “Attack, after the plant”.</p>`;
    side.querySelectorAll<HTMLElement>('[data-row]').forEach(b => { const k = Number(b.dataset.row), act = () => { if (state.tab === 'hold') { state.at = state.at === k ? -1 : k; list(); draw(); } else if (k !== state.at || stop) go(k); }; b.onclick = act; b.onkeydown = e => { if (e.key === 'Enter' && e.target === b) act(); }; });
    side.querySelector<HTMLButtonElement>('[data-seat]')?.addEventListener('click', e => { e.stopPropagation(); void sit(!seat); });
    side.querySelector<HTMLButtonElement>('[data-watch]')?.addEventListener('click', e => { e.stopPropagation(); film(on()!); });
  };
  /** The real rounds, with everything that was thrown at the spike flying in. */
  const film = (r: Row) => {
    close(); view.mark(null); list(); const at = new Map(A.plants.map((p, i) => [`${p.g}:${p.n}`, i])), by = new Map<number, Thrown[]>(); for (const q of A.throws) { const l = by.get(q.p); if (l) l.push(q); else by.set(q.p, [q]); }
    const games = A.games.map((g, i) => { const p = A.plants[at.get(`${i}:${r.seen.find(q => q[0] === i)?.[1]}`) ?? -1], a = p?.atk ?? 0; return { seriesId: g.id, gameNumber: g.n, date: g.date, opp: A.teams[g.teams[1 - a]] ?? '', team: { id: g.teams[a], name: A.teams[g.teams[a]] ?? '' } }; });
    stop = watch(view, stage, { team: { id: '', name: '' }, games }, { key: 'moment:after', group: state.whose === 'us' ? 'you' : 'them', text: `${abilityName(r.ab)} from ${name(r.x, r.y)}`, seen: r.seen.filter(q => A.games[q[0]].id).map(([g, n, ms]) => [g, n, 0, 0, ms] as const) }, () => { stop = null; light(); list(); bar(); draw(); }, { back: 'Back to the throws', over: (g, n, ms) => {
      const i = at.get(`${g}:${n}`); if (i == null) return; for (const q of by.get(i) ?? []) { const ago = (ms - A.plants[i].at - q.t) / 1000, path = way(q); if (ago < 0 || !path || !q.to) continue; const b = q.ab === 'nanoswarm' ? 0 : burns(A, q.ab); if (ago < q.air) view.flight(path, FIRE, ago); else if (ago < q.air + b) view.pool(q.to[0], q.to[1], RADIUS[q.ab], FIRE, 0.4); } } });
  };
  const render = () => {
    const T = team(), planted = (site: string) => (T ? plantsOf(A, { team: T.id, site, last: LAST }).length : 0); if (!sites.includes(state.site)) state.site = [...sites].sort((a, b) => planted(b) - planted(a))[0]; state.at = state.tab === 'hold' ? -1 : 0; t = Infinity; const here = plantsOf(A, { team: null, site: state.site }); mine = T ? plantsOf(A, { team: T.id, site: state.site, last: LAST }) : []; usual = here; games = T ? Math.min(LAST, A.games.filter(g => g.teams.includes(T.id)).length) : 0; put = T ? spots(A, mine).slice(0, 8) : []; const names = T ? five(A, T.id) : null;
    wait = T ? habits(A, mine, map.callouts).filter(w => names!.names.includes(w.name)) : [];
    rows = !thrown() ? [] : (A.ready?.places.filter(p => p.site === state.site) ?? places(A, here)).filter(p => (p.ab === 'nanoswarm') === (state.tab === 'swarm')).map(p => { const m = p.who.filter(([n]) => names?.names.includes(n)); return { ...p, mine: m, own: m.reduce((s, q) => s + q[1], 0) }; }).filter(r => r.own || (r.n >= 2 && (!names || names.agents.has(ABILITIES[r.ab]?.agent)))).sort((a, b) => b.own - a.own || b.n - a.n).slice(0, 14);
    if (state.tab !== 'hold') view.crowd([]); tools(); light(); list(); bar(); side.scrollTop = 0; const near2 = rows.slice(0, 8).flatMap((r): [number, number][] => [[r.x, r.y], r.show.spike]).concat(put.map(q => [q.x, q.y])); view.fly(near2, thrown() ? 8 : 16, 700); roll(800);
  };
  $('[data-go="play"]').onclick = play; $('[data-go="map"]').onclick = () => void sit(false); range.oninput = () => { going = false; t = Number(range.value); draw(); bar(); };
  const key = (e: KeyboardEvent) => { if (stop || e.target instanceof HTMLInputElement) return; if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); play(); } else if (e.key === 'Escape' && seat) void sit(false); }, resize = () => { view.fit(); draw(); };
  window.addEventListener('keydown', key); window.addEventListener('resize', resize); running.stop = () => { close(); view.crowd([]); window.removeEventListener('keydown', key); window.removeEventListener('resize', resize); }; render();
}
