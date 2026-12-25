// "Call the match": a real match that has already been played, watched as if it were live. Before each round, and every ten
// seconds in it, the app says what the opponents will do next, from earlier matches and from what had been seen by then.
// Then the round runs on, every call is held against what happened, and the score is kept next to the simplest guess.
import { AHEAD, callTimes, came, ENOUGH, hit, join, joinHit, known, moves, SURE, zoneOf, type Hit, type Move } from './ahead.ts';
import { fmtTime, loadAhead, loadDeck, loadForecast, loadGame, loadIndex, loadMap, loadMoments, loadNet, loadSetups, nearest, titleCase, type GameFile } from './data.ts';
import { COLORS, MapView } from './mapview.ts';
import { STEP, toWorld, zones, type MomentRound } from './moments.ts';
import { ask, placeIn, standing, type Before } from './net.ts';
import { options, settle } from './plan.ts';
import { along } from './terrain.ts';
import { agentTag, playersAt, pose, trails } from './replay.ts';
import { kindOf, read, siteOf } from './today.ts';
import { app, esc, h, pct, running, saveSel, sel } from './ui.ts';

const state = { key: '', game: -1, n: 1, speed: 2, each: false };
const BEFORE = -4000, HOLD = 2800, LOOK = 1300;   // ms: the clock before the barriers drop; how long a call stands still; how long the last one's result is shown first

type Round = GameFile['rounds'][number];
/** One moment that was called. was: the place each player was at ten seconds later, or why that is not known. */
interface Called { t: number; moves: (Move & { was: number | null; why?: string })[]; hit: Hit | null }
/** end: the plant, or the end of the round (ms); known: what stood before it. */
interface Rnd { r: Round; R: MomentRound; atk: boolean; slots: number[]; known: Before; end: number; to: number; times: number[]; at: Map<number, Called> }
interface Score { site: { n: number; start: number; last: number; usual: number }; next: { n: number; first: number; three: number; stay: number }; setup: { n: number; first: number; three: number } }

export async function showMatch(): Promise<void> {
  const index = await loadIndex().catch(() => null); if (!index) { app.replaceChildren(h('<div class="empty">No data yet. Run <code>npm run prep</code> first (see README).</div>')); return; }
  const { us, them } = settle(index), [deck, map, F, M, check] = await Promise.all([loadDeck(them.id, sel.map), loadMap(sel.map), loadForecast(), loadMoments(sel.map).catch(() => null), loadAhead().catch(() => null)]);
  if (!M || !map.callouts.length) { app.replaceChildren(h('<div class="empty">This map has no positions yet. Run <code>npm run prep -- --aggregate-only</code>, then reload.</div>')); return; }
  const key = `${them.id}${sel.map}`; if (state.key !== key || !deck.games[state.game]) Object.assign(state, { key, game: Math.max(0, deck.games.findIndex(g => g.opp === us.name)), n: 1 });
  const G = deck.games[state.game], before = M.games.findIndex(g => g[0] === G.seriesId && g[1] === G.gameNumber), [file, setups] = await Promise.all([loadGame(G.seriesId, G.gameNumber).catch(() => null), loadSetups(G.seriesId, G.gameNumber).catch(() => null)]);
  if (!file || before < 0) { app.replaceChildren(h('<div class="empty">This match is not in the built files. Run <code>npm run prep -- --aggregate-only</code>, then reload.</div>')); return; }
  const few = before < ENOUGH, zone = zones(M, map.callouts), sites = map.callouts.filter(c => / Site$/.test(c.name)), name = (z: number) => map.callouts[z]?.name ?? '?', players = file.players.map(p => ({ name: p.name, agent: p.agent, us: p.team !== them.id }));
  const net = few ? null : await loadNet(sel.map, before).catch(() => null), place = net && placeIn(net, sel.map, { zone, min: M.min, sites }, map.callouts.length);
  const rounds: Rnd[] = file.rounds.flatMap(r => {
    const R = M.rounds.find(q => q.g === before && q.n === r.n); if (!R) return []; const A = file.players.flatMap((p, i) => (p.team === r.atk ? [i] : [])), D = file.players.flatMap((p, i) => (p.team === r.atk ? [] : [i])), end = R.k * STEP * 1000, slots = [...A, ...D];
    return [{ r, R, atk: r.atk === them.id, slots, known: standing(M, file, r, before, slots), end, times: few ? [] : callTimes(r, place ? r.len - 1000 : Math.min(end, 95000)), to: place ? r.len : Math.min(r.len, end + AHEAD * 1000), at: new Map() }];
  });
  if (!rounds.length) { app.replaceChildren(h('<div class="empty">This match has no complete rounds.</div>')); return; }
  const tape = deck.today.games[state.game], plan = tape?.before ?? {};

  // ---------- The calls ----------
  /** What is said at `t`: known() and ask() read nothing later, and only matches before this one were searched and learned from. The search ends at the plant; the model goes on. */
  const callAt = (q: Rnd, t: number): Called => {
    let c = q.at.get(t); if (c) return c; const now = known(M, q.r, q.slots, t), side = q.atk ? 'atk' : 'def', T = net && place ? ask(net, place, file, q.r, t, q.known) : null, open = t < Math.min(q.end, 95000);
    c = { t, hit: q.atk && open && !(q.R.hit != null && q.R.hit * 1000 <= t) ? joinHit(hit(M, now, sites, them.id, before, zone), T) : null,
      moves: join(open ? moves(M, now, side, before, zone) : [], T, now, side, zone).map(m => { const s = q.slots[m.slot], at = t + AHEAD * 1000, p = came(M, q.r, s, at); return { ...m, was: p && zoneOf(zone, p), why: q.r.kills.some(k => k.v === s && k.t <= at) ? 'died' : at >= q.r.len ? 'round over' : 'not seen' }; }) };
    q.at.set(t, c); return c;
  };
  /** Operator and traps, for rounds in which both teams had a full buy: the plan for this match, moved by its earlier rounds. Nothing where there was no plan yet: today's plan already knows this match. */
  const buys = (q: Rnd) => { const side = q.atk ? 'atk' : 'def', did = few ? null : tape?.tape.find(x => x[0] === q.r.n); return did ? read(deck, F, side, tape.tape.filter(x => x[1] === side && x[0] < q.r.n).map(x => x[2]), plan).filter(l => kindOf(l.key) !== 'site').map(l => ({ name: kindOf(l.key) === 'trap' ? `Set a trap on ${siteOf(l.key)}` : 'Have an Operator', p: l.now, came: did[2].includes(l.key) })) : []; };
  const setupOf = (q: Rnd) => (q.atk || few ? [] : (setups?.rounds[q.r.n] ?? []).map(([s, top, was]) => ({ s, to: top.flatMap((z, i) => (i % 2 ? [] : [{ z, p: top[i + 1] / 100 }])), was })));
  const scored = new Map<number, Score>();
  const score = (q: Rnd): Score => {
    const S: Score = { site: { n: 0, start: 0, last: 0, usual: 0 }, next: { n: 0, first: 0, three: 0, stay: 0 }, setup: { n: 0, first: 0, three: 0 } }, C = q.times.map(t => callAt(q, t)), hits = C.flatMap(c => c.hit ?? []);
    for (const c of C) for (const m of c.moves) if (m.was != null) { S.next.n++; S.next.first += +(m.to[0].z === m.was); S.next.three += +m.to.slice(0, 3).some(x => x.z === m.was); S.next.stay += +(m.from === m.was); }
    for (const x of setupOf(q)) { S.setup.n++; S.setup.first += +(x.to[0].z === x.was); S.setup.three += +x.to.some(y => y.z === x.was); }
    if (q.R.site && C[0]?.hit) { const usual = Object.entries(C[0].hit.found.sites).filter(x => x[0] !== '-').sort((a, b) => b[1] - a[1])[0]?.[0]; S.site = { n: 1, start: +(C[0].hit.sites[0].site === q.R.site), last: +(hits.at(-1)!.sites[0].site === q.R.site), usual: +(usual === q.R.site) }; }
    return S;
  };

  // ---------- The page ----------
  const el = h(`<div class="screen planpage calling">
    <div class="stage"><canvas></canvas>
      <div class="pick"><select id="them" title="Opponent">${options(index, them.id)}</select><span>on</span><select id="map" title="Map">${Object.entries(them.maps).sort((a, b) => b[1].games - a[1].games).map(([m, v]) => `<option value="${m}" ${m === sel.map ? 'selected' : ''}>${titleCase(m)} (${v.games})</option>`).join('')}</select>
        <select id="game" title="A match they already played">${deck.games.map((g, i) => `<option value="${i}" ${i === state.game ? 'selected' : ''}>vs ${esc(g.opp)}, ${new Date(g.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</option>`).join('')}</select></div>
      <div class="bar"><b class="clock"></b><button class="cta" data-go="play">Play</button><button class="ghost" data-go="next" title="Jump to the next call">Next call</button><button class="ghost" data-go="speed" title="Playing speed"></button><label title="Wait at every call until you press Play"><input type="checkbox" ${state.each ? 'checked' : ''}> Stop at every call</label></div></div>
    <aside class="side"><div class="calls"></div></aside></div>`);
  app.replaceChildren(el);
  const $ = <T extends HTMLElement>(s: string) => el.querySelector(s) as T, view = new MapView($<HTMLCanvasElement>('canvas'), map), box = $('.calls'), playBtn = $('[data-go=play]');
  const again = () => { saveSel(); running.stop?.(); void showMatch(); };
  $<HTMLSelectElement>('#them').onchange = e => { sel.team = (e.target as HTMLSelectElement).value; sel.map = ''; again(); }; $<HTMLSelectElement>('#map').onchange = e => { sel.map = (e.target as HTMLSelectElement).value; again(); };
  $<HTMLSelectElement>('#game').onchange = e => { state.game = Number((e.target as HTMLSelectElement).value); state.n = 1; again(); };

  let q = rounds.find(x => x.r.n === state.n) ?? rounds[0], t = BEFORE, playing = false, age = 0, cur: Called | null = null, last: Called | null = null, who: number | null = null, alive = true, raf = 0, stamp = 0, whole = false;
  const open = (n: Rnd) => { q = n; state.n = n.r.n; t = BEFORE; age = 0; cur = last = null; who = null; view.follow = null; words(); };
  const done = () => { if (!scored.has(q.r.n)) scored.set(q.r.n, score(q)); };
  /** At a call: the clock stands still until it has been read. */
  const reach = (at: number) => { t = at; last = cur; cur = callAt(q, at); age = 0; if (state.each) playing = false; words(); };
  const step = (dt: number) => {
    age += dt; if (!playing || age < HOLD) return;
    const due = q.times.find(x => x > (cur?.t ?? BEFORE)), to = t + dt * state.speed;
    if (due != null && to >= due) { reach(due); return; }
    if (t < q.to) { const was = t; t = Math.min(q.to, to); if (t >= q.to) { done(); age = 0; words(); } else if ((cur && was < cur.t + AHEAD * 1000 && t >= cur.t + AHEAD * 1000) || (was < 5000 && t >= 5000) || (q.R.hit != null && was < q.R.hit * 1000 && t >= q.R.hit * 1000)) words(); return; }
    const n = rounds[rounds.indexOf(q) + 1]; if (n) open(n); else { playing = false; words(); }
  };

  const clock = (at: number) => (at < 0 ? `-${fmtTime(-at)}` : q.r.plant && at >= q.r.plant.t ? fmtTime(q.r.plant.t + 45000 - at) : fmtTime(100000 - at)), when = (at: number) => `Called at ${clock(at)}${q.r.plant && at >= q.r.plant.t ? ' on the spike' : ''}`;
  const mark = (m: Called['moves'][number]) => (m.was == null ? 'no' : m.to[0].z === m.was ? 'ok' : m.to.slice(0, 3).some(x => x.z === m.was) ? 'near' : 'no'), SHADE = { ok: COLORS.good, near: COLORS.warn, no: '#6b7d8f' };
  const draw = () => {
    view.drawBase(); const { r } = q, shown = cur && last && age < LOOK && t === cur.t ? last : cur, over = !!shown && t >= shown.t + AHEAD * 1000;
    if (t < 0) {   // the set-ups that were called; one ring for players sent to the same place
      const by = new Map<number, { n: string[]; p: number }>(); for (const x of setupOf(q)) { const b = by.get(x.to[0].z) ?? { n: [], p: 0 }; b.n.push(players[x.s].name); b.p += x.to[0].p; by.set(x.to[0].z, b); }
      for (const [z, b] of by) { const c = map.callouts[z]; if (c) view.chance(c.x, c.y, b.p / b.n.length, b.n.join(', '), COLORS.warn); }
    }
    if (cur?.hit) { const s = cur.hit.sites[0], c = sites.find(x => x.sup === s.site)!; view.chance(c.x, c.y, s.p, `${s.site}`, COLORS.them); }
    for (const c of r.casts) { const a = t - c.t; if (a >= 0 && a < 2500 && c.sl !== 'PASSIVE' && (players[c.s]?.us || q.atk || t > BEFORE)) view.arrow(c.x, c.y, c.dx, c.dy, players[c.s]?.us ? COLORS.us : COLORS.them, 5, 0.6 * (1 - a / 2500)); }
    for (const k of r.kills) if (k.t <= t) view.cross(k.vx, k.vy, players[k.v]?.us ? COLORS.us : COLORS.them, 5, { id: `p${k.v}`, t, ago: t - k.t });
    for (const x of r.hits) { const a = t - x.t; if (a >= 0 && a < 220) view.shot(x.ax, x.ay, x.vx, x.vy, players[x.a]?.us ? COLORS.us : COLORS.them, 1 - a / 220); }
    if (r.plant && t >= r.plant.t) view.pin(r.plant.x, r.plant.y, COLORS.good, `SPIKE ${nearest(sites, r.plant.x, r.plant.y).sup}`);
    const D = { players, snaps: r.snaps, kills: r.kills }; for (const x of trails(D, t, view.path)) if (players[x.s].us || q.atk) view.trail(x.way, players[x.s].us ? COLORS.us : COLORS.them, players[x.s].us ? 0.35 : 0.7);
    for (const p of playersAt(D, t, view.path)) if (p.alive && (players[p.s].us || q.atk || t > BEFORE)) view.dot(p.x, p.y, players[p.s].us ? COLORS.us : COLORS.them, agentTag(players[p.s].agent), { ...pose(r, p.s, t), dim: players[p.s].us, ring: who === p.s ? '#fff' : undefined });
    if (shown) { const now = known(M, r, q.slots, shown.t), put: [number, number][] = []; for (const m of shown.moves) {
      const s = q.slots[m.slot], a = toWorld(M, [now.at[m.slot]![0] - 0.5, now.at[m.slot]![1] - 0.5]), b = toWorld(M, [m.x - 0.5, m.y - 0.5]), far = Math.hypot(a.x - b.x, a.y - b.y) > 500, sure = m.to[0].p >= SURE, col = over ? SHADE[mark(m)] : sure ? COLORS.warn : '#cfd9e3', dim = who != null && who !== s ? 0.15 : over || sure ? 0.95 : 0.55; if (over && m.was == null) continue;
      if (far) {   // the way they are said to go, and while it plays a pale figure that goes it, next to the real one
        const way = view.path(a.x, a.y, b.x, b.y), part = (t - shown.t) / (AHEAD * 1000); view.route(way, col, sure ? 3 : 1.8, dim); if (part > 0 && !over && !r.kills.some(k => k.v === s && k.t <= t)) view.dot(...along(way, part), '#e6eef7', '', { id: `g${s}`, t, alpha: 0.5 * dim, r: 5 });
      } else view.ghost(b.x, b.y, col);
      const [x, y0] = view.toScreen(b.x, b.y); let y = y0; while (put.some(o => Math.abs(o[0] - x) < 90 && Math.abs(o[1] - y) < 13)) y += 13; put.push([x, y]); view.note(x + 9, y + 11, `${players[s].name} ${pct(m.to[0].p)}`, col, dim);
      if (who === s && !over) for (const z of m.to.slice(0, 3)) { const c = map.callouts[z.z]; view.chance(c.x, c.y, z.p, c.name, COLORS.warn); }
    } }
    $('.clock').textContent = clock(t);
  };

  const words = () => {
    const S = [...scored.values()], sum = (f: (s: Score) => number) => S.reduce((a, s) => a + f(s), 0), ns = sum(s => s.site.n), nn = sum(s => s.next.n), nu = sum(s => s.setup.n), over = !!cur && t >= cur.t + AHEAD * 1000, old = over ? cur : last, reached = q.R.hit != null && t >= q.R.hit * 1000, bar = (n: string, p: number) => `<div class="odds"><span>${n}</span><i><u style="width:${Math.round(100 * p)}%"></u></i><b>${pct(p)}</b><small></small></div>`;
    const tick = (ok: boolean, yes: string, no: string) => (ok ? `<span class="ok">✓ ${yes}</span>` : `<span class="no">✗ ${no}</span>`), result = (m: Called['moves'][number] | undefined) => (!m ? '' : m.was == null ? `<span class="no">${m.why ?? ''}</span>` : mark(m) === 'ok' ? `<span class="ok">✓ ${esc(name(m.was))}</span>` : `<span class="${mark(m)}">${mark(m) === 'near' ? '~' : '✗'} ${esc(name(m.was))}</span>`);
    const first = q.atk && q.R.site && q.times.length ? callAt(q, q.times[0]).hit : null, B = buys(q), U = setupOf(q), known5 = t >= 5000, more = (to: { z: number; p: number }[]) => to.slice(1, 3).map(x => `${esc(name(x.z))} ${pct(x.p)}`).join(', ');
    playBtn.textContent = playing ? 'Pause' : 'Play'; $('[data-go=speed]').textContent = `Speed ×${state.speed}`;
    box.innerHTML = `<h2>Call the match</h2><p class="note">${esc(them.name)} vs ${esc(G.opp)}, already played. Every ten seconds the app says what ${esc(them.name)} will do next, then you watch it happen. It knows only earlier matches (${before} on ${titleCase(sel.map)}) and what an observer had seen by that second.</p>
      <div class="strip">${rounds.map(x => { const s = scored.get(x.r.n); return `<button data-round="${x.r.n}" class="${x === q ? 'on' : ''} ${s ? 'seen' : ''} ${x.atk ? (s?.site.n ? (s.site.start ? 'ok' : 'no') : 'atk') : ''}" title="Round ${x.r.n}: they ${x.atk ? 'attack' : 'defend'}${s?.site.n ? (s.site.start ? ', site called right from the start' : ', site called wrong at the start') : ''}">${x.r.n}</button>`; }).join('')}</div>
      ${few ? `<div class="say change"><b>Too early in the data to call.</b><small>Only ${before} earlier match${before === 1 ? '' : 'es'} on ${titleCase(sel.map)}, and it needs ${ENOUGH}. Pick a later match; this one can only be watched.</small></div>` : ''}
      ${S.length && !few ? `<div class="score"><div><b>${ns ? `${sum(s => s.site.start)} of ${ns}` : 'No hit yet'}</b>${ns ? 'sites right as the barriers dropped' : 'to hold a site call against'}${ns ? `. Last call before the hit: ${sum(s => s.site.last)}. Guessing the usual site: ${sum(s => s.site.usual)}` : ''}</div><div><b>${pct(sum(s => s.next.first) / Math.max(1, nn))}</b>of ${nn} "in ten seconds" calls named the right place. Guessing nobody moves: ${pct(sum(s => s.next.stay) / Math.max(1, nn))}. One of the first three: ${pct(sum(s => s.next.three) / Math.max(1, nn))}</div><div><b>${nu ? `${sum(s => s.setup.three)} of ${nu}` : 'None yet'}</b>set-ups were one of the three places named${nu ? `, ${sum(s => s.setup.first)} the first one` : ''}</div></div><p class="note">${S.length} of ${rounds.length} rounds scored.</p>` : ''}
      ${S.length < rounds.length && !few ? `<button class="ghost" data-all ${whole ? 'disabled' : ''}>${whole ? 'Scoring every round...' : 'Score the whole match now'}</button>` : ''}
      <h3>Round ${q.r.n}: they ${q.atk ? 'attack' : 'defend'}</h3>
      ${B.length ? `<table class="mini next"><tr><th>Said before the round</th><th>Chance</th><th>What came</th></tr>${B.map(b => `<tr><td>${b.name}</td><td>${pct(b.p)}</td><td>${known5 ? tick((b.p >= 0.5) === b.came, b.came ? 'they did' : 'they did not', b.came ? 'they did' : 'they did not') : ''}</td></tr>`).join('')}</table>` : ''}
      ${U.length && t < (q.times[1] ?? 1e9) ? `<table class="mini next"><tr><th>Set-up</th><th>Most likely at</th><th></th><th>Was at</th></tr>${U.map(x => `<tr><td>${esc(players[x.s].name)}</td><td><b>${esc(name(x.to[0].z))}</b><small>or ${more(x.to)}</small></td><td>${pct(x.to[0].p)}</td><td>${known5 ? result({ to: x.to, was: x.was } as Called['moves'][number]) : ''}</td></tr>`).join('')}</table>` : ''}
      ${!cur && q.atk && !few ? '<p class="note">The site and every move are called from the second the barriers drop.</p>' : ''}${!cur && U.length && t === BEFORE ? '<p class="note">They are hidden on the map until you press Play.</p>' : ''}
      ${reached && first ? `<div class="say"><b>They hit ${q.R.site} at ${fmtTime(100000 - q.R.hit! * 1000)} on the clock. ${first.sites[0].site === q.R.site ? 'Called right' : `The call was ${first.sites[0].site}`} as the barriers dropped (${pct(first.sites[0].p)}).</b></div>` : cur?.hit ? `<h3>Where they go</h3>${cur.hit.sites.map(s => bar(`Site ${s.site}`, s.p)).join('')}${bar('Hit in 10 s', cur.hit.soon)}` : ''}
      ${cur ? `<h3>${over ? `${when(cur.t)}, and what happened` : `${when(cur.t)}: in ten seconds`}</h3><table class="mini next"><tr><th>Player</th><th>Will be at</th><th>Chance</th><th>${over ? 'Was at' : 'Last call'}</th></tr>${cur.moves.map(m => { const s = q.slots[m.slot]; return `<tr data-who="${s}" class="${m.to[0].p >= SURE ? 'sure' : ''} ${who === s ? 'on' : ''}"><td>${esc(players[s].name)}<small>${titleCase(players[s].agent)}</small></td><td><b>${m.to[0].z === m.from ? 'Stays: ' : ''}${esc(name(m.to[0].z))}</b><small>or ${more(m.to)}</small></td><td>${pct(m.to[0].p)}</td><td>${result(old?.moves.find(x => x.slot === m.slot))}</td></tr>`; }).join('')}</table><p class="note">✓ the first place was right, ~ the second or third. Click a player to see all three on the map.</p>` : ''}
      ${check ? proof(check) : ''}`;
    box.querySelectorAll<HTMLElement>('[data-round]').forEach(b => (b.onclick = () => open(rounds.find(x => x.r.n === Number(b.dataset.round))!)));
    box.querySelectorAll<HTMLElement>('[data-who]').forEach(b => (b.onclick = () => { who = who === Number(b.dataset.who) ? null : Number(b.dataset.who); view.follow = who == null ? null : `p${who}`; words(); }));
    const all = box.querySelector<HTMLButtonElement>('[data-all]'); if (all) all.onclick = async () => { whole = true; words(); for (const x of rounds) { if (!scored.has(x.r.n)) scored.set(x.r.n, score(x)); await new Promise(f => setTimeout(f)); if (!alive) return; } whole = false; words(); };
  };

  const act = (go: string) => {
    if (go === 'play') { playing = !playing; if (playing) age = HOLD; words(); }
    else if (go === 'next') { const due = q.times.find(x => x > (cur?.t ?? BEFORE)); if (due != null) reach(due); else { done(); const n = rounds[rounds.indexOf(q) + 1]; if (n) open(n); else words(); } }
    else if (go === 'speed') { state.speed = state.speed === 4 ? 1 : state.speed * 2; words(); }
  };
  el.querySelectorAll<HTMLButtonElement>('.bar [data-go]').forEach(b => (b.onclick = () => { b.blur(); act(b.dataset.go!); })); $<HTMLInputElement>('.bar input').onchange = e => { state.each = (e.target as HTMLInputElement).checked; };
  const key_ = (e: KeyboardEvent) => { if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return; const go = ({ ' ': 'play', ArrowRight: 'next' } as Record<string, string>)[e.key]; if (go) { e.preventDefault(); act(go); } }; window.addEventListener('keydown', key_);
  const resize = () => { view.fit(); draw(); }; window.addEventListener('resize', resize);
  const tick = (at: number) => { if (!alive) return; const dt = Math.min(250, at - stamp); stamp = at; step(dt); draw(); raf = requestAnimationFrame(tick); };
  running.stop = () => { alive = false; cancelAnimationFrame(raf); window.removeEventListener('keydown', key_); window.removeEventListener('resize', resize); };
  words(); raf = requestAnimationFrame(at => { stamp = at; tick(at); });
}

/** How far to trust it, from matches the settings never saw. */
function proof(C: NonNullable<Awaited<ReturnType<typeof loadAhead>>>): string {
  const m = C.move, s = C.site, soon = C.soon.at(-1)!, a = C.after;
  return `<h3>How far to trust it</h3><p class="note">Checked on the latest 30% of matches, each called from earlier ones only.</p>
    <table class="mini"><tr><th>Which site they hit</th><th>Right</th><th>Said</th><th>Usual site</th><th>Nearest site</th></tr>${s.map(b => `<tr><td>${b.from ? `${b.from} to ${b.to} s in` : 'As the barriers drop'}</td><td><b>${pct(b.right)}</b></td><td>${pct(b.said)}</td><td>${pct(b.usual)}</td><td>${pct(b.near)}</td></tr>`).join('')}</table>
    <p class="note">Where a player is in ten seconds: the first place is right ${pct(m.first)} of the time (guessing they stay: ${pct(m.stay)}), one of the three ${pct(m.three)} (guessing the three nearest: ${pct(m.near)}). Yellow calls: right ${pct(m.sure.came)}. When it gives a hit in ten seconds an even chance or better, it comes ${pct(soon.came)} of the time.${a ? ` After the plant the first place is right ${pct(a.first)} of the time (staying: ${pct(a.stay)}), one of the three ${pct(a.three)}.` : ''}</p>`;
}
