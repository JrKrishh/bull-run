// "Playbook": the set plays of a team (src/playsview.ts), where it puts each ability and who has its Operator, with filters,
// other teams beside every number, and what to expect next match. Each opens the real rounds behind it. The counting of the
// single abilities is in src/utility.ts.
import { loadDeck, loadIndex, loadMap, loadMoments, loadPlaysCheck, loadUtility, loadUtilityCheck, nearest, titleCase } from './data.ts';
import { abilityName } from './habits.ts';
import { COLORS, MapView } from './mapview.ts';
import { settle } from './matchup.ts';
import { playsView } from './playsview.ts';
import type { Buy } from './together.ts';
import { app, esc, h, pct, running, saveSel, sel, visit } from './ui.ts';
import { abilitiesOf, ABILITIES, fiveOf, operator, PLACED, roundsOf, SORTS, unlike, type Ask, type Operator, type Side, type Sort, type Spot, type UFight } from './utility.ts';
import { watch } from './watch.ts';

const state = { whose: 'them' as 'them' | 'us', side: 'atk' as Side, sort: 'set' as Sort | 'op' | 'set', buy: 'all' as Buy | 'all', who: null as string | null, time: 0, games: '16', five: '' };
const BUYS: [Buy | 'all', string][] = [['all', 'All buys'], ['pistol', 'Pistol'], ['eco', 'Eco'], ['force', 'Force'], ['full', 'Full buy']];
const TIMES: [string, number, number][] = [['Any time', -99, 999], ['Before the round', -99, 0], ['0 to 20 s', 0, 20], ['20 to 40 s', 20, 40], ['After 40 s', 40, 999]];
/** Seconds into the round, in words. */
export const when = (t: number) => (t < -1 ? `${Math.round(-t)} s before the round` : t < 1 ? 'as the round starts' : `${Math.round(t)} s in`);

document.addEventListener('teams', () => { state.who = null; });
export async function showUtility(): Promise<void> {
  const gone = visit();
  const index = await loadIndex().catch(() => null); if (!index) { app.replaceChildren(h('<div class="empty">No data yet. Run <code>npm run prep</code> first (see README).</div>')); return; }
  const { us, them } = settle(index), team = state.whose === 'us' && us.maps[sel.map] ? us : them, [map, U, check, M, playsCheck, deck] = await Promise.all([loadMap(sel.map), loadUtility(sel.map).catch(() => null), loadUtilityCheck().catch(() => null), loadMoments(sel.map).catch(() => null), loadPlaysCheck().catch(() => null), loadDeck(team.id, sel.map).catch(() => null)]);
  if (!U || !map.callouts.length) { app.replaceChildren(h('<div class="empty">This map has no abilities yet. Run <code>node prep/utility.ts</code>, then reload.</div>')); return; }
  const sites = map.callouts.filter(c => / Site$/.test(c.name)), color = team === us ? COLORS.accent : COLORS.them, place = (x: number, y: number) => nearest(map.callouts, x, y).name, their = U.games.filter(g => g.teams.includes(team.id));
  if (/^[\d.]+\.[\d.]+$/.test(state.games) && !their.some(g => g.patch === state.games)) state.games = '16';
  if (state.five && !their.some(g => fiveOf(g, team.id) === state.five)) state.five = '';
  const el = h(`<div class="screen planpage calling together util">
    <div class="stage"><canvas></canvas><div class="pick"><div class="chips"></div></div>
      <div class="bar"><b class="clock"></b><button class="cta" data-go="play">Run it</button><div class="run"><div class="tl"></div><input type="range" min="-3" max="40" step="0.5" value="40" aria-label="Round clock"></div></div></div>
    <aside class="side"><div class="calls"></div></aside></div>`);
  if (gone()) return; app.replaceChildren(el);
  const $ = <T extends HTMLElement>(s: string) => el.querySelector(s) as T, view = new MapView($<HTMLCanvasElement>('canvas'), map), box = $('.calls'), chips = $('.chips');
  const again = () => { saveSel(); running.stop?.(); void showUtility(); };

  const sets = playsView({ U, M, map, view, stage: $('.stage'), color, team: team.name, own: state.whose === 'us', roster: deck?.roster.map(p => p.name) ?? [], place, check: playsCheck });
  let stop: (() => void) | null = null, spots: Spot[] = [], kinds: ReturnType<typeof abilitiesOf> = [], op: Operator | null = null, R = { games: [] as number[], mine: [] as number[], others: [] as number[] }, on = 0;
  const ask = (): Ask => { const [, from, to] = TIMES[state.time], last = Number(state.games), patch = /\./.test(state.games) ? state.games : undefined; return { team: team.id, side: state.side, buy: state.buy, who: state.who, from: state.sort === 'op' ? -99 : from, to: state.sort === 'op' ? 999 : to, last: patch || !last ? undefined : last, patch, five: state.five || undefined }; };
  const count = () => { const q = ask(); on = 0; el.classList.toggle('plays', state.sort === 'set'); view.fit(); sets.halt(); if (state.sort === 'set') { const b = sets.count(q); R = { games: b.games, mine: [], others: [] }; op = null; kinds = []; spots = []; return; } R = roundsOf(U, q); if (state.sort === 'op') { op = operator(U, q, sites, R); kinds = []; spots = []; } else { op = null; kinds = abilitiesOf(U, q, state.sort, R); spots = kinds.flatMap(k => k.spots); } };

  // ---------- The map ----------
  const fight = (f: UFight, alpha: number) => { if (f.how === 'h') view.ghost(f.x, f.y, color); else { view.line(f.x, f.y, f.ex, f.ey, f.how === 'kill' ? COLORS.good : COLORS.label, 1.5, alpha, true); if (f.how === 'death') view.cross(f.x, f.y, color, 4); } };
  const draw = () => {
    if (stop) return; view.drawBase(); const put: [number, number][] = [], stack = (x: number, y: number) => { const [a, b] = view.toScreen(x, y), n = put.filter(p => Math.hypot(p[0] - a, p[1] - b) < 20).length; put.push([a, b]); return n; };
    if (state.sort === 'set') { sets.draw(stack); return; }
    if (op) { const s = op.spots[on], lit = new Set(s?.seen); for (const f of op.fights) if (!lit.has(f.r)) fight(f, 0.3); for (const f of op.fights) if (lit.has(f.r)) fight(f, 1); op.spots.forEach((q, i) => view.badge(q.x, q.y, String(i + 1), color, i === on, stack(q.x, q.y))); return; }
    const s = spots[on]; if (s) { view.heat(s.casts.map(c => ({ x: c.x, y: c.y })), color, 1.8); if (!s.placed) for (const c of s.casts) view.arrow(c.x, c.y, Math.cos(c.a), Math.sin(c.a), color, 8, 0.35); }
    spots.forEach((q, i) => { if (i !== on && !q.placed) view.arrow(q.x, q.y, Math.cos(q.a), Math.sin(q.a), color, 6, 0.6); }); if (s && !s.placed) view.arrow(s.x, s.y, Math.cos(s.a), Math.sin(s.a), '#ffffff', 10);
    spots.forEach((q, i) => { if (i !== on) view.badge(q.x, q.y, String(i + 1), color, false, stack(q.x, q.y)); }); if (s) { view.badge(s.x, s.y, String(on + 1), color, true); const [x, y] = view.toScreen(s.x, s.y), text = `${abilityName(s.ab)}, ${place(s.x, s.y)}`, wide = text.length * 6; if (view.canvas.clientWidth > 480) view.note(x + 24 + wide > view.canvas.clientWidth ? x - 24 - wide : x + 20, y, text, '#ffffff'); }
  };

  // ---------- The words ----------
  const toward = (s: Spot) => { if (s.placed) return ''; const from = place(s.x, s.y), to = place(s.x + 1500 * Math.cos(s.a), s.y + 1500 * Math.sin(s.a)); return to === from ? '' : `, toward ${to}`; };
  const others = (u: number | null) => (u == null ? 'other teams: too few rounds' : `others ${pct(u)}`), doing = state.whose === 'us' ? 'You' : team.name;
  const buttons = () => {
    const chip = (key: string, lit: boolean, text: string) => `<button class="chip ${lit ? 'on' : ''}" data-chip="${key}">${text}</button>`, gap = '<i class="gap"></i>';
    chips.innerHTML = `${us.maps[sel.map] && us.id !== them.id ? `${chip('whose:them', team === them, esc(them.name))}${chip('whose:us', team === us, esc(us.name))}${gap}` : ''}${chip('side:def', state.side === 'def', 'Defence')}${chip('side:atk', state.side === 'atk', 'Attack')}${gap}${[['set', 'Set plays'] as const, ...SORTS, ['op', 'Operator'] as const].map(([k, n]) => chip(`sort:${k}`, state.sort === k, n)).join('')}`;
    chips.querySelectorAll<HTMLElement>('[data-chip]').forEach(b => (b.onclick = () => { const [k, v] = b.dataset.chip!.split(':'); (state as Record<string, unknown>)[k] = v; if (k === 'whose') { state.who = null; state.five = ''; again(); return; } render(); }));
  };
  const filters = () => {
    const fives = new Map<string, number>(); for (const g of their) fives.set(fiveOf(g, team.id), (fives.get(fiveOf(g, team.id)) ?? 0) + 1); const patches = [...new Set(their.map(g => g.patch))].reverse(), opt = (v: string, text: string, lit: boolean) => `<option value="${esc(v)}" ${lit ? 'selected' : ''}>${esc(text)}</option>`;
    const names = new Map<string, number>(); for (const g of R.games.map(i => U.games[i])) { const i = g.teams.indexOf(team.id) * 5; for (const n of g.names.slice(i, i + 5)) names.set(n, (names.get(n) ?? 0) + 1); } if (state.who && !names.has(state.who)) names.set(state.who, 0);
    return `<div class="filters"><select data-f="games" title="Matches">${opt('16', `Last ${Math.min(16, their.length)} games`, state.games === '16')}${their.length > 5 ? opt('5', 'Last 5 games', state.games === '5') : ''}${their.length > 16 ? opt('0', `All ${their.length} games`, state.games === '0') : ''}${patches.map(p => opt(p, `Patch ${p} (${their.filter(g => g.patch === p).length})`, state.games === p)).join('')}</select>
      <select data-f="five" title="Agents">${opt('', 'Any five agents', !state.five)}${[...fives].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([f, n]) => opt(f, `${f.split(' ').map(titleCase).join(', ')} (${n})`, state.five === f)).join('')}</select>${state.sort === 'set' ? '</div>' : `<select data-f="buy" title="Buy">${BUYS.map(([k, n]) => opt(k, n, state.buy === k)).join('')}</select>${state.sort === 'op' ? '' : `<select data-f="time" title="When">${TIMES.map(([n], i) => opt(String(i), n, state.time === i)).join('')}</select>`}</div>
      <div class="chips who"><button class="chip ${state.who ? '' : 'on'}" data-who="">All five</button>${[...names].sort((a, b) => b[1] - a[1]).slice(0, 7).map(([n]) => `<button class="chip ${state.who === n ? 'on' : ''}" data-who="${esc(n)}">${esc(n)}</button>`).join('')}</div>`}`;
  };
  const few = (n: number) => (n < 8 ? `<p class="note warn">Only ${n} round${n === 1 ? '' : 's'}: look at them, but do not call it a habit.</p>` : '');
  const utilWords = () => {
    const best = [...spots].filter(s => s.n >= 8).sort((a, b) => b.p - (b.usual ?? b.p) - (a.p - (a.usual ?? a.p)))[0], main = best && unlike(best) === 'more' ? best : [...spots].sort((a, b) => b.p - a.p)[0], sort = SORTS.find(([k]) => k === state.sort)![1];
    let i = -1; return `<h2>${sort}</h2>${main ? `<p class="lead"><b>${esc(doing)}</b> ${main.placed ? 'put' : 'use'} ${state.whose === 'us' ? 'the' : `${esc(main.who)}’s`} ${abilityName(main.ab)} ${main.placed ? 'at' : 'from'} <b>${esc(place(main.x, main.y))}</b>${esc(toward(main))} in <b>${pct(main.k / main.n)}</b> of ${main.n < R.mine.length ? `the ${main.n} rounds they had ${titleCase(ABILITIES[main.ab].agent)}` : 'rounds'}${main.usual == null ? '' : `. Other teams with ${titleCase(ABILITIES[main.ab].agent)}: ${pct(main.usual)}`}.</p>` : ''}
      ${kinds.length ? kinds.map(k => `<div class="card"><div class="evid">${esc(abilityName(k.ability).toUpperCase())} · ${esc(titleCase(k.agent).toUpperCase())} · USED IN ${k.used} OF ${k.n} ROUNDS</div>${few(k.n)}${k.spots.map(s => { i++; const u = unlike(s); return `<div class="spot ${i === on ? 'on' : ''}" data-spot="${i}" tabindex="0"><b class="num">${i + 1}</b><span>${esc(place(s.x, s.y) + toward(s))}${u ? ` <i class="tag ${u}">${u === 'more' ? 'More than others' : 'Less than others'}</i>` : ''}</span><small>${s.k} of ${s.n} (${pct(s.k / s.n)}) · <b>expect ${pct(s.p)}</b> · ${others(s.usual)} · ${when(s.t)}</small>${i === on ? `<button class="see" data-watch="${i}">Watch ${Math.min(12, s.seen.length)} round${s.seen.length === 1 ? '' : 's'}</button>` : ''}</div>`; }).join('') || '<div class="l">No spot in one round of eight or more: they mix it.</div>'}</div>`).join('') : '<p class="note">None used in these rounds.</p>'}
      <p class="note">${kinds.some(k => PLACED.has(k.ability)) ? 'Placed abilities are shown where they end up, worked out from where the player stood and aimed.' : ''} ${kinds.some(k => !PLACED.has(k.ability)) ? 'Thrown abilities are shown where the player stood and which way they aimed: where they land is not in the data.' : ''} Same spot: within 5 m. “Others”: every other team with that agent on this map.</p>
      ${check ? `<p class="note">“Expect” was checked on ${check.rounds.toLocaleString('en-US')} later rounds: where it said ${pct(check.over.ours.said)} on average, it came true in ${pct(check.over.ours.was)}. A plain count said ${pct(check.over.raw.said)} and came true in ${pct(check.over.raw.was)}. Spots marked “More than others” came back in ${pct(check.more.was)} of rounds, against ${pct(check.more.usual)} for other teams.</p>` : ''}`;
  };
  const opWords = (o: Operator) => {
    const [top] = o.holders, full = o.buys[3], row = (name: string, c: { k: number; n: number; usual: number | null }) => `<tr><td>${name}</td><td>${c.k} of ${c.n}</td><td>${c.n >= 8 ? pct(c.k / c.n) : ''}</td><td>${c.usual == null ? '' : pct(c.usual)}</td></tr>`, C = check?.operator;
    return `<h2>Operator</h2>${top ? `<p class="lead"><b>${esc(top.name)}</b> has it in <b>${top.k} of ${top.n}</b> Operator rounds${full.n ? `. ${esc(doing)} buy it in <b>${pct(full.k / full.n)}</b> of full buys${full.usual == null ? '' : ` (others ${pct(full.usual)})`}` : ''}.</p>` : `<p class="lead">No Operator in these ${o.rounds} rounds.</p>`}${o.with ? few(o.with) : ''}${o.fights.length ? `<p><button class="see all" data-watch="all">Watch ${o.fights.length > 12 ? 'the latest 12' : 'all'} Operator rounds</button></p>` : ''}
      ${top ? `<div class="card"><div class="evid">WHO HAS IT</div><table class="mini"><tr><th>Player</th><th>Rounds</th><th></th><th>Expect</th></tr>${o.holders.slice(0, 5).map(x => `<tr><td><b>${esc(x.name)}</b><small>${x.agents.map(titleCase).join(', ')}</small></td><td>${x.k} of ${x.n}</td><td>${x.n >= 8 ? pct(x.k / x.n) : ''}</td><td>${x.p == null ? 'left' : `<b>${pct(x.p)}</b>`}</td></tr>`).join('')}</table><div class="l">${o.shared.n > 1 ? `In ${o.shared.k} of ${o.shared.n} matches more than one player had it. ` : ''}Expect: chance that an Operator round next match is theirs.</div></div>` : ''}
      <div class="card"><div class="evid">HOW OFTEN THEY BUY IT</div><table class="mini"><tr><th>Buy</th><th>Rounds</th><th></th><th>Expect</th><th>Others</th></tr>${o.buys.filter(b => b.n).map(b => `<tr><td>${BUYS.find(([k]) => k === b.buy)![1]}</td><td>${b.k} of ${b.n}</td><td>${b.n >= 8 ? pct(b.k / b.n) : ''}</td><td>${b.p == null ? '' : `<b>${pct(b.p)}</b>`}</td><td>${b.usual == null ? '' : pct(b.usual)}</td></tr>`).join('')}</table></div>
      ${o.with ? `<div class="card"><div class="evid">WHERE THEY FIGHT FIRST</div>${o.spots.map((s, i) => `<div class="spot ${i === on ? 'on' : ''}" data-spot="${i}" tabindex="0"><b class="num">${i + 1}</b><span>${esc(place(s.x, s.y))}${s.kills + s.deaths && place(s.ex, s.ey) !== place(s.x, s.y) ? `, toward ${esc(place(s.ex, s.ey))}` : ''}</span><small>${s.k} of ${s.n} rounds · ${s.kills} first kill${s.kills === 1 ? '' : 's'}, ${s.deaths} death${s.deaths === 1 ? '' : 's'} · mostly ${esc(s.who)}</small>${i === on ? `<button class="see" data-watch="${i}">Watch ${Math.min(12, s.seen.length)} rounds</button>` : ''}</div>`).join('') || '<div class="l">Never twice in the same place.</div>'}<div class="l">On the map: green lines are kills, a cross is where they died, a ring is where they stood at 20 s without a fight.</div></div>
      <div class="card"><div class="evid">WHEN, AND HOW FAR FORWARD</div><table class="mini"><tr><th>First fight</th><th>Rounds</th><th></th><th>Others</th></tr>${o.times.map(t => row(t.name, t)).join('')}${row('No fight', o.none)}${row(`More than 25 m from a site`, o.forward)}</table>
      ${C ? `<div class="l"><b>Do not plan on their timing.</b> In later matches a team that was ${Math.round(100 * C.time.said)} points away from the others here was ${C.time.was < 0.005 ? 'less than 1' : Math.round(100 * C.time.was)} away the next time, and ${C.forward.was < 0.005 ? 'less than 1' : Math.round(100 * C.forward.was)} instead of ${Math.round(100 * C.forward.said)} for how far forward. Use the “Others” column. Who has it and how often they buy it did come back.</div>` : ''}</div>` : ''}`;
  };
  const words = () => { box.innerHTML = `${filters()}<p class="note">${esc(team.name)} on ${titleCase(sel.map)}, ${state.side === 'atk' ? 'attack' : 'defence'}: ${state.sort === 'set' ? '' : `${R.mine.length} rounds in `}${R.games.length} games.</p>${state.sort === 'set' ? sets.words() : op ? opWords(op) : utilWords()}`;
    box.querySelectorAll<HTMLSelectElement>('[data-f]').forEach(s => (s.onchange = () => { const f = s.dataset.f as 'games' | 'five' | 'buy' | 'time'; if (f === 'time') state.time = Number(s.value); else (state as Record<string, unknown>)[f] = s.value; render(); }));
    box.querySelectorAll<HTMLElement>('[data-who]').forEach(b => (b.onclick = () => { state.who = b.dataset.who || null; render(); }));
    box.querySelectorAll<HTMLElement>('[data-spot]').forEach(b => { const go = () => { on = Number(b.dataset.spot); if (state.sort === 'set') sets.choose(on); close(); words(); draw(); }; b.onclick = go; b.onkeydown = e => { if (e.key === 'Enter' && e.target === b) go(); }; });
    box.querySelectorAll<HTMLElement>('[data-watch]').forEach(b => (b.onclick = e => { e.stopPropagation(); play(b.dataset.watch === 'all'); }));
  };
  /** The rounds behind the spot that is picked, or every Operator round, newest first. */
  const play = (every = false) => {
    close(); sets.halt(); const games = R.games.map(i => { const g = U.games[i]; return { seriesId: g.id, gameNumber: g.n, date: g.date, opp: U.teams[g.teams[1 - g.teams.indexOf(team.id)]] }; }), at = (r: number) => R.games.indexOf(U.rounds[r].g), s = spots[on], o = op?.spots[on], shot = (r: number) => { const f = op!.fights.find(x => x.r === r)!; return [at(r), U.rounds[r].n, f.x, f.y, Math.round(f.t * 1000)] as const; }, whose = team === us ? 'you' as const : 'them' as const, done = () => { stop = null; draw(); };
    const show = (ev: Parameters<typeof watch>[3]) => { $('.stage').scrollIntoView({ block: 'nearest' }); stop = watch(view, $('.stage'), { team: { id: team.id, name: team.name }, games }, ev, done, { back: state.sort === 'set' ? 'Back to the plays' : 'Back to the spots' }); };
    const set = state.sort === 'set' ? sets.picked() : undefined; if (set) { const c = set.pieces[0]; show({ key: 'like:', group: whose, text: `${sets.title(set)}. ${set.k} of ${set.n} gun rounds.`, seen: set.seen.map(r => [at(r), U.rounds[r].n, c.x, c.y, 2000] as const) }); return; }
    if (every && op) { show({ key: 'moment:', group: whose, text: 'The first fight of whoever had the Operator.', seen: op.fights.map(f => f.r).sort((a, b) => b - a).map(shot) }); return; } if (!s && !o) return;
    const seen = o ? o.seen.map(shot) : s.seen.map(r => { const c = s.casts.find(x => x.r === r)!; return [at(r), U.rounds[r].n, c.x, c.y, Math.round(c.t * 1000)] as const; }), x = o ?? s, name = place(x.x, x.y);
    show({ key: `moment:${x.who}`, group: whose, text: o ? `${x.who} with the Operator at ${name}: ${o.k} of ${o.n} Operator rounds.` : `${x.who}, ${abilityName(s.ab)} ${s.placed ? 'at' : 'from'} ${name}: ${s.k} of ${s.n} rounds.`, seen, spot: { x: x.x, y: x.y, name } });
  };
  const close = () => { stop?.(); stop = null; }, render = () => { close(); count(); buttons(); words(); draw(); };
  view.canvas.addEventListener('click', e => { if (stop) return; const r = view.canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, l: { x: number; y: number }[] = state.sort === 'set' ? [] : op?.spots ?? spots, near = l.map((s, i) => { const [a, b] = view.toScreen(s.x, s.y); return { i, d: Math.hypot(a - x, b - y) }; }).sort((a, b) => a.d - b.d)[0]; if (near && near.d < 22) { on = near.i; words(); draw(); } });
  const resize = () => { view.fit(); draw(); }; window.addEventListener('resize', resize); view.redraw = () => draw();
  sets.onDraw(draw); running.stop = () => { close(); sets.halt(); window.removeEventListener('resize', resize); }; render();
}
