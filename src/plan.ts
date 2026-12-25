// The game plan: the home screen. What to do against this opponent on this map, call by call, each one drawn on the map
// and one click away from the rounds behind it. The words come from the built-in plan or from the AI strategist.
import { loadDeck, loadForecast, loadIndex, loadMap, titleCase, type Deck, type ForecastFile, type Index, type Job, type Play } from './data.ts';
import { buildPack, different, PHASES, plainPlan, search, type Call, type Evidence, type Pack, type Phase, type Plan } from './gameplan.ts';
import { slides } from './brief.ts';
import { briefing } from './briefing.ts';
import { aim } from './finder.ts';
import { COLORS, MapView } from './mapview.ts';
import { openRounds } from './rounds.ts';
import { bindTimeout, realGame, showSheet, timeoutMap, timeoutTab } from './timeout.ts';
import { app, esc, h, pct, running, saveSel, sel } from './ui.ts';
import { watch } from './watch.ts';

type Tab = Phase | 'yours' | 'today' | 'proof';
const TABS: [Tab, string][] = [['defend', 'Defend'], ['attack', 'Attack'], ['plant', 'After plant'], ['mirror', 'Them on you'], ['yours', 'Your rounds'], ['today', 'Timeout'], ['proof', 'Proof']];
const post = (body: object) => fetch('/api/strategist', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
let busy: AbortController | null = null, tab: Tab = 'defend';

/** An opponent to start with: someone from our own latest event, on the map both teams played most. */
export function settle(index: Index) {
  const us = index.teams.find(t => t.id === sel.us) ?? index.teams.find(t => t.name === 'Cloud9') ?? index.teams[0]; sel.us = us.id;
  let them = index.teams.find(t => t.id === sel.team);
  if (!them || them.id === us.id) { them = index.teams.filter(t => t.id !== us.id && t.events.includes(us.events.at(-1)!)).sort((a, b) => b.games - a.games)[0] ?? index.teams.find(t => t.id !== us.id)!; sel.map = ''; }
  sel.team = them.id;
  if (!them.maps[sel.map]) sel.map = Object.keys(them.maps).sort((a, b) => Math.min(them!.maps[b].games, us.maps[b]?.games ?? 0) - Math.min(them!.maps[a].games, us.maps[a]?.games ?? 0) || them!.maps[b].games - them!.maps[a].games)[0];
  saveSel(); return { us, them };
}
/** Teams grouped by the last event they played, newest event names first. */
export function options(index: Index, on: string) {
  const by = new Map<string, Index['teams']>(); for (const t of index.teams) { const e = t.events.at(-1) ?? 'Other'; by.set(e, [...(by.get(e) ?? []), t]); }
  return [...by].sort((a, b) => Number(/Americas/.test(b[0])) - Number(/Americas/.test(a[0])) || b[1].length - a[1].length)
    .map(([e, l]) => `<optgroup label="${esc(e)}">${l.map(t => `<option value="${t.id}" ${t.id === on ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</optgroup>`).join('');
}

export async function showPlan() {
  let index: Index; try { index = await loadIndex(); } catch { app.replaceChildren(h('<div class="empty">No data yet. Run <code>npm run prep</code> with the GRID data next to this folder (see README), then reload.</div>')); return; }
  busy?.abort(); const { us, them } = settle(index);
  const [deck, map, F, mine] = await Promise.all([loadDeck(them.id, sel.map), loadMap(sel.map), loadForecast(), us.maps[sel.map] ? loadDeck(us.id, sel.map) : null]);
  const K = buildPack(deck, mine, us.name, map, F); let plan: Plan = plainPlan(K), lit = 0, status = '', writers: { id: string; name: string }[] = [], reply: { q: string; text: string; cites: string[]; bad: string[]; ai?: boolean } | null = null;
  const ev = (id: string) => K.evidence.find(e => e.id === id), show = (l: string[]) => l.map(ev).filter(e => e != null);

  const el = h(`<div class="screen planpage">
    <div class="stage"><canvas></canvas>
      <div class="pick"><select id="us" title="Your team">${options(index, us.id)}</select><span>against</span><select id="them" title="Opponent">${options(index, them.id)}</select><span>on</span>
        <select id="map" title="Map">${Object.entries(them.maps).sort((a, b) => b[1].games - a[1].games).map(([m, v]) => `<option value="${m}" ${m === sel.map ? 'selected' : ''}>${titleCase(m)} (${v.games})</option>`).join('')}</select></div>
      <div class="times"></div></div>
    <aside class="side"><div class="idea"></div><div class="tabs">${TABS.map(([k, n]) => `<button data-tab="${k}">${n}</button>`).join('')}</div><div class="calls"></div>
      <form class="ask"><input maxlength="300" placeholder="Ask the strategist: what if they get the Operator?"><button class="cta">ASK</button></form></aside></div>`);
  app.replaceChildren(el);
  const $ = <T extends HTMLElement>(q: string) => el.querySelector(q) as T, stage = $('.stage'), view = new MapView($<HTMLCanvasElement>('canvas'), map); let stop: (() => void) | null = null;
  const pickTeam = (id: string, set: (v: string) => void) => { $<HTMLSelectElement>(id).onchange = e => { set((e.target as HTMLSelectElement).value); saveSel(); running.stop?.(); void showPlan(); }; };
  pickTeam('#us', v => { sel.us = v; }); pickTeam('#them', v => { sel.team = v; sel.map = ''; }); pickTeam('#map', v => { sel.map = v; });

  // ---------- The map: what the chosen call is about ----------
  const site = (s: string) => map.callouts.find(c => c.name === `${s} Site`), spotOf = (name: string) => map.callouts.find(c => c.name === name);
  const paint = (e: Evidence) => {
    const kind = e.key.split(':')[0], what = e.key.slice(kind.length + 1), col = e.group === 'you' ? COLORS.accent : COLORS.them;
    if (e.seen) view.heat(e.seen.map(s => ({ x: s[2], y: s[3] })), col, 2.6);
    if (kind === 'ways') { for (const m of e.text.matchAll(/(?:: |, )([^:,(]+?) \(\d+%\)/g)) { const from = spotOf(m[1]), to = site(what); if (from && to) view.line(from.x, from.y, to.x, to.y, COLORS.good, 4, 0.75, true); } return; }
    if (!e.spot) return;
    if (e.line) { const l = e.line; view.wedge(l.x, l.y, Math.atan2(l.ty - l.y, l.tx - l.x), 12, Math.max(12, Math.hypot(l.tx - l.x, l.ty - l.y) / 100), col, 0.4); view.pin(l.x, l.y, COLORS.warn, e.spot.name); const [x, y] = view.toScreen(l.tx, l.ty); view.note(x + 8, y - 14, `${pct(e.p!)} of fights go this way`, '#e8eef5'); return; }
    if (kind === 'route') { const to = site(what); if (to) view.line(e.spot.x, e.spot.y, to.x, to.y, col, 5, 0.8, true); }
    view.chance(e.spot.x, e.spot.y, e.p ?? 0.3, e.spot.name, kind === 'route' || kind === 'look' || kind === 'buy' ? col : COLORS.warn);
  };
  const calls = () => plan.calls.filter(c => c.phase === tab), odd = different(K), broke = mine ? yours(F, mine) : [];
  view.redraw = () => draw(); const draw = () => {
    times.classList.toggle('on', tab === 'defend'); if (stop) return; view.drawBase();
    if (tab === 'today' && !reply) { timeoutMap(view, map, deck, F); return; }
    if (tab === 'yours' && !reply) { const r = broke[lit]; if (r) view.heat(r.lost.map(q => ({ x: q[2], y: q[3] })), COLORS.accent, 3.5); return; }
    const c = reply ? { cites: reply.cites } : calls()[lit]; if (!c) return;
    const seen = new Set<string>(); for (const e of show(c.cites)) { const k = e.spot && !e.key.startsWith('route') ? `${e.key.split(':')[0]}${e.spot.name}` : e.id; if (!seen.has(k)) { seen.add(k); paint(e); } }
  };
  // When they reach a site: one tick per full-buy hit in their last games here.
  const times = $('.times'), full = deck.hits.filter(x => x[4] === 'full'), pace = deck.style.hitTime, letters = [...new Set(map.callouts.filter(c => / Site$/.test(c.name)).map(c => c.sup))].sort(), shade = [COLORS.them, COLORS.warn, '#c78bff'];
  if (full.length && pace) times.innerHTML = `<div class="tl">${full.map(x => `<i style="left:${Math.min(100, x[2])}%;background:${shade[letters.indexOf(x[3])] ?? COLORS.them}" title="${x[3]} at ${Math.round(x[2])} s"></i>`).join('')}<b style="left:${pace.value}%"></b></div><div class="tx"><span>Round start</span><span>When they reached a site, last ${full.length} full-buy hits: ${letters.map((s, i) => `<em style="color:${shade[i]}">${s}</em>`).join(' ')} · white line: expect about ${Math.round(pace.value)} s</span><span>1:40</span></div><button class="see" data-together>Play all their rounds at once</button>`; times.querySelector<HTMLButtonElement>('[data-together]')?.addEventListener('click', () => openRounds());

  // ---------- The words ----------
  const chips = (l: string[]) => show(l).map(e => `<button class="chip ev ${e.group}" data-ev="${e.id}" title="${esc(e.text)}">${esc(e.chip)}</button>`).join('');
  const order: Evidence['group'][] = ['them', 'you', 'works', 'leans', 'out'];
  const see = (e: Evidence) => { const n = Math.min(12, new Set(e.seen?.map(s => `${s[0]}:${s[1]}`)).size); return n ? ` <button class="see" data-watch="${e.id}">Watch ${n} round${n > 1 ? 's' : ''}</button>` : ''; };
  const facts = (l: string[]) => `<ul class="facts">${show(l).sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group)).map(e => `<li class="${e.group}">${esc(e.text)}${see(e)}</li>`).join('')}</ul>`;
  const callCard = (c: Call, i: number) => `<article class="call ${i === lit && !reply ? 'on' : ''}" data-i="${i}"><b class="num">${i + 1}</b><div><h3>${esc(c.title)}${c.plain ? ` <small title="${c.added ? 'From evidence that is newer than the AI’s plan' : 'The AI’s version failed the fact check, so this is the built-in one'}">${c.added ? 'new' : 'built-in'}</small>` : ''}</h3><p>${esc(c.do)}</p>${i === lit && !reply ? `<p class="why">${esc(c.why)}</p>${facts(c.cites)}` : `<div class="chips">${chips(c.cites.filter(id => ev(id)?.group !== 'out').slice(0, 4))}</div>`}</div></article>`;
  const small = (name: string) => / on this machine$/.test(name), by = () => (writers.find(w => w.name === plan.writer) ?? writers[0])?.name ?? '';   // who answers a question: the plan's writer, else the best one here
  const renderIdea = () => {
    const k = plan.check, ai = plan.writer !== 'Built in';
    $('.idea').innerHTML = `<div class="evid">${esc(us.name.toUpperCase())} VS ${esc(deck.team.name.toUpperCase())} · ${titleCase(sel.map).toUpperCase()} · THEIR LAST ${deck.games.length} GAME${deck.games.length > 1 ? 'S' : ''} HERE</div><div class="ihead"><h2>The plan</h2><button class="cta" data-brief title="The plan on the whole screen, call by call, with a real round for each">Brief the team</button></div><p>${esc(plan.idea)}</p>
      ${odd.length ? `<div class="odd"><b>What sets them apart</b><ul>${odd.map(e => `<li data-odd="${e.id}" title="${esc(e.text)}">${esc(e.so!)} <span>${esc(e.vs!)}</span>${see(e)}</li>`).join('')}</ul></div>` : `<p class="note">Nothing they do here stands out from other teams. Play your own game.</p>`}
      <div class="writer">${status ? `<span class="tag live">${esc(status)}</span>` : ai ? `<span>${plan.idea === plainPlan(K).idea ? `Calls written by ${esc(plan.writer)}, summary built-in.` : `Written by ${esc(plan.writer)}.`} ${k ? `Fact check: ${k.first} of ${k.written} calls passed at once${k.fixed ? `, ${k.fixed} rewritten` : ''}${k.dropped.length ? `, <u title="${esc(k.dropped.join('\n'))}">${k.dropped.length} thrown away</u>` : ''}.` : ''}${small(plan.writer) ? ' A small model: its facts are checked, its reasoning is not.' : ''}</span>` : '<span>Written without AI, straight from the evidence.</span>'}
      ${!status ? writers.filter(w => !ai || plan.writer === w.name || !small(w.name)).map(w => `<button class="ghost" data-write="${w.id}">${ai ? (plan.writer === w.name ? 'Write it again' : `Rewrite with ${w.name}`) : `Let ${w.id === 'claude' ? 'Claude' : 'the AI'} write it`}</button>`).join('') : ''}</div>`;
    $('.idea').querySelectorAll<HTMLButtonElement>('[data-write]').forEach(b => (b.onclick = () => void write(b.dataset.write!, true)));
    $('.idea [data-brief]').onclick = () => { closeWatch(); const lost = Object.fromEntries(broke.filter(r => r.lost.length).map(r => [r.id, { text: `${us.name} lost this one, and ${r.broke}.`, seen: r.lost }])); stop = briefing(view, el, slides(plan, K.evidence, odd, lost, deck.team.name), { them: deck, us: mine }, us.name, paint, site, () => { stop = null; draw(); }); };
    $('.idea').querySelectorAll<HTMLElement>('[data-odd]').forEach(li => { li.onmouseenter = () => { if (stop) return; view.drawBase(); paint(ev(li.dataset.odd!)!); }; li.onmouseleave = draw; });
    watchable($('.idea'));
  };
  const watchable = (box: HTMLElement) => box.querySelectorAll<HTMLButtonElement>('[data-watch]').forEach(b => (b.onclick = () => { const e = ev(b.dataset.watch!)!; play(e.group === 'you' ? mine! : deck, e); }));
  const play = (of: Deck, what: Parameters<typeof watch>[3]) => { stop?.(); stage.scrollIntoView({ block: 'nearest' }); stop = watch(view, stage, of, what, () => { stop = null; draw(); }, of === deck ? { find: (gi, n, t) => aim(deck.games[gi], n, t) } : {}); };
  const render = () => {
    renderIdea();
    el.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(b => { const n = plan.calls.filter(c => c.phase === b.dataset.tab).length; b.classList.toggle('on', b.dataset.tab === tab); b.hidden = b.dataset.tab === 'yours' ? !broke.length : b.dataset.tab === 'today' ? !Object.keys(deck.today.plan).length : b.dataset.tab !== 'proof' && !n; });
    const box = $('.calls');
    box.innerHTML = (reply ? `<article class="call on reply"><div><small>${esc(reply.q)}</small>${reply.bad.length ? `<p class="flag" title="It ${esc(reply.bad.join('; it '))}">The AI’s answer failed the fact check twice, so it is not shown. This is the evidence:</p>` : `<p>${esc(reply.text)}</p>${reply.ai && small(by()) ? `<p class="note">Answered by ${esc(by())}. A small model: its facts are checked, its reasoning is not.</p>` : ''}`}${facts(reply.cites)}<button class="see" data-close>Close</button></div></article>` : '')
      + (tab === 'proof' ? proof(F, K) : tab === 'today' ? timeoutTab(deck, F, plan) : tab === 'yours' ? yourRounds(broke, us.name, mine!, lit) : `<p class="note">${esc(PHASES[tab as Phase])}</p>${calls().map(callCard).join('')}`);
    box.querySelectorAll<HTMLElement>('.call[data-i]').forEach(a => (a.onclick = e => { if ((e.target as HTMLElement).closest('button')) return; lit = Number(a.dataset.i); reply = null; running.stop?.(); render(); }));
    box.querySelectorAll<HTMLButtonElement>('[data-ev]').forEach(b => { b.onmouseenter = () => { if (stop) return; view.drawBase(); paint(ev(b.dataset.ev!)!); }; b.onmouseleave = draw; b.onclick = () => { lit = Number((b.closest('.call') as HTMLElement).dataset.i); reply = null; render(); }; });
    watchable(box);
    box.querySelectorAll<HTMLButtonElement>('[data-lost]').forEach(b => (b.onclick = () => { lit = Number(b.dataset.lost); const r = broke[lit]; render(); play(mine!, { key: `broke:${r.id}`, group: 'you', text: `Lost, and ${r.broke}.`, seen: r.lost }); }));
    if (tab === 'today') bindTimeout(box, deck, () => { closeWatch(); render(); }, n => play(deck, { key: 'today', group: 'them', text: 'From the timeout card.', seen: [[realGame(), n, 0, 0]] }), () => { closeWatch(); showSheet(deck, F, plan, us.name, odd, () => void showPlan()); });
    const x = box.querySelector<HTMLButtonElement>('[data-close]'); if (x) x.onclick = () => { reply = null; render(); };
    draw();
  };
  el.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(b => (b.onclick = () => { tab = b.dataset.tab as Tab; lit = 0; reply = null; closeWatch(); render(); }));
  const closeWatch = () => { stop?.(); stop = null; };
  running.stop = () => { closeWatch(); draw(); };

  // ---------- The strategist ----------
  const ids = { us: us.id, them: them.id, map: sel.map };
  async function write(writer: string, fresh = false, peek = false) {
    busy?.abort(); const ctl = (busy = new AbortController()); if (!peek) { status = writer === 'local' ? 'Reading the evidence. A model on a laptop needs several minutes…' : 'Reading the evidence…'; renderIdea(); }
    try {
      const res = await fetch('/api/strategist', { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...ids, writer, fresh, peek }) });
      if (!res.ok) throw new Error((await res.json()).error);
      const rd = res.body!.pipeThrough(new TextDecoderStream()).getReader(); let rest = '';
      for (;;) {
        const { value, done } = await rd.read(); if (done) break; const ls = (rest + value).split('\n'); rest = ls.pop()!;
        for (const l of ls) if (l) { const m = JSON.parse(l); if (m.error) throw new Error(m.error); if (m.plan) { plan = m.plan; status = ''; } else if (m.phase) { plan = { ...plan, calls: [...plan.calls.filter(c => c.phase !== m.phase), ...m.calls] }; status = m.of ? `Explained ${m.done} of ${m.of} calls…` : `Wrote: ${PHASES[m.phase as Phase].toLowerCase()}. Writing on…`; } if (el.isConnected) render(); }
      }
    } catch (e) { if (ctl.signal.aborted || !el.isConnected) return; if (!peek) { status = ''; render(); $('.writer').append(h(`<span class="flag">The AI could not write it (${esc(String((e as Error).message))}). This is the built-in plan.</span>`)); } }
  }
  const toReply = () => $('.calls').scrollIntoView({ block: 'start' });
  $<HTMLFormElement>('.ask').onsubmit = async e => {
    e.preventDefault(); const input = $<HTMLInputElement>('.ask input'), q = input.value.trim(); if (!q) return; input.disabled = true; closeWatch();
    const found = search(K, q).map(e => e.id);   // on screen at once; the AI's answer replaces it when it comes
    reply = { q, text: !writers.length ? (found.length ? 'This is what the evidence says about it:' : 'Nothing in the evidence is about that.') : `${found.length ? 'This is what the evidence says about it. ' : ''}The AI is writing an answer…`, cites: found, bad: [] }; render(); toReply();
    if (!writers.length) { input.disabled = false; return; }
    try { const r = await (await post({ ...ids, writer: writers.find(w => w.name === plan.writer)?.id, question: q })).json(); if (r.error) throw new Error(r.error); reply = { q, text: r.answer, cites: r.problems.length && found.length ? found : [...new Set([...found, ...r.cites as string[]])].slice(0, 6), bad: r.problems, ai: true }; input.value = ''; }
    catch (x) { reply = { q, text: `The AI gave no answer (${(x as Error).message}).${found.length ? ' This is what the evidence says about it:' : ''}`, cites: found, bad: [] }; }
    input.disabled = false; if (el.isConnected) { render(); toReply(); }
  };
  const resize = () => { if (!el.isConnected) { window.removeEventListener('resize', resize); return; } view.fit(); draw(); }; window.addEventListener('resize', resize);
  render();
  writers = await fetch('/api/strategist').then(r => r.json()).then(r => r.writers, () => []); if (!el.isConnected) return;
  if (!writers.length) $('.ask button').textContent = 'FIND'; renderIdea(); await write('', false, true);
}

/** Our own rounds on this map against the plays that work: what we do less often than others first, by what it was worth. */
type Broke = Deck['review'][number] & Pick<ForecastFile['rules'][number], 'name' | 'broke' | 'early' | 'late' | 'side'> & { off: -1 | 0 | 1 };
const yours = (F: ForecastFile, mine: Deck): Broke[] => mine.review.flatMap(r => {
  const q = F.rules.find(x => x.id === r.id), d = r.kept / r.n - r.usual, far = Math.abs(d) >= Math.max(0.05, 1.5 * Math.sqrt((r.usual * (1 - r.usual)) / r.n));   // a few rounds say nothing
  return q?.verdict === 'holds' ? [{ ...q, ...r, off: (far ? Math.sign(d) : 0) as Broke['off'] }] : [];
}).sort((a, b) => a.off - b.off || (b.usual - b.kept / b.n) * (b.early + b.late) - (a.usual - a.kept / a.n) * (a.early + a.late));
function yourRounds(l: Broke[], us: string, mine: Deck, lit: number): string {
  const row = (r: Broke, i: number) => `<article class="call ${i === lit ? 'on' : ''}" data-i="${i}"><b class="num">${i + 1}</b><div><h3>${esc(r.name)}</h3>
      <p class="${r.off < 0 ? 'less' : ''}">${esc(us)}: <b>${pct(r.kept / r.n)}</b> of ${r.n} rounds · all teams here: ${pct(r.usual)}${r.off < 0 ? ' · less than others' : r.off > 0 ? ' · more than others' : ''}</p>
      <p class="why">Goes with +${r.early.toFixed(1)} points of win chance in earlier matches, +${r.late.toFixed(1)} in later ones.${r.lost.length ? ` <button class="see" data-lost="${i}">Watch ${Math.min(12, r.lost.length)} you lost without it</button>` : ''}</p></div></article>`;
  return `<p class="note">Your last ${mine.games.length} game${mine.games.length > 1 ? 's' : ''} on this map, held against the plays that work. Where you do less than other teams comes first: that is the film to watch. Points are measured inside the same match with players alive, money and time equal; they go with winning, they do not prove the cause.</p>${l.map(row).join('')}`;
}

const ROLE: Record<Job, string> = { duelAtk: 'Player named for the first fight, attacking', duelDef: 'Player named for the first fight, defending', entry: 'Player named as first on the site', far: 'Player named as late or far away', op: 'Player named with the Operator' };
/** Why believe any of this: how often forecasts came true, whether following the plan went with winning, and every play that was tested. */
function proof(F: ForecastFile, K: Pack): string {
  const all = F.habits.all, A = F.advice, sg = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
  if (!A) return '<p class="note">Needs more matches than this quick build has.</p>';
  const rows = (l: Play[]) => l.map(p => `<tr class="${p.verdict}"><td>${esc(p.name)}<small>${esc(p.step)}</small></td><td>${sg(p.early)}</td><td>${sg(p.late)}</td></tr>`).join('');
  const T = (title: string, note: string, l: Play[]) => (l.length ? `<h3>${title}</h3><p class="note">${note}</p><table class="mini"><tr><th></th><th>Earlier</th><th>Later</th></tr>${rows(l)}</table>` : '');
  const name = { 'atk hit': 'Attacking a site', 'def hit': 'Defending a hit', 'def plant': 'Retaking', 'atk plant': 'Holding the spike' } as Record<string, string>, of = (g: Evidence['group']) => A.plays.filter(p => K.evidence.find(e => e.key === `play:${p.id}`)?.group === g);
  return `<h3>Does following it go with winning?</h3><p class="note">Rounds in the latest 30% of matches, scored by how closely they followed the plays. The plays and their weights came from the earlier matches only.</p>
    <table class="mini"><tr><th></th><th>Followed least</th><th>Followed most</th><th>Fair difference</th></tr>${A.follow.map(f => `<tr class="holds"><td>${name[`${f.side} ${f.at}`]}<small>${f.rounds.toLocaleString('en')} rounds</small></td><td>${pct(f.least)}</td><td>${pct(f.most)}</td><td>+${f.points} ±${f.se}</td></tr>`).join('')}</table>
    <p class="note">Fair difference: points of win chance, inside the same match, with players alive, money and time held equal. It goes with winning; it does not prove the cause.</p>
    <h3>Will their habits hold?</h3><p class="note">Checked on ${all.oursOver70.rounds.toLocaleString('en')} rounds played after the forecast. Where it said 70% or more it promised <b>${pct(all.oursOver70.said)}</b> and got <b>${pct(all.oursOver70.was)}</b>. Counting past rounds, as scouting reports do, promised ${pct(all.rawOver70.said)} and got ${pct(all.rawOver70.was)}.</p>
    <p class="note">Crosshairs: from a held spot, the app names the direction fights most often go. On ${F.linesCheck.fights.toLocaleString('en')} later fights it promised ${pct(F.linesCheck.said)} and got ${pct(F.linesCheck.came)}.</p>
    <h3>Do they stay different?</h3><p class="note">What the app says about how a team or a player differs from others, held against the matches that came after. It only says what came true at least half as strongly as promised.</p>
    <table class="mini"><tr><th></th><th>Said</th><th>Came</th></tr>${(Object.entries(F.roles) as [Job, ForecastFile['roles'][Job]][]).map(([j, r]) => `<tr class="holds"><td>${ROLE[j]}<small>any player: ${pct(r.any)} · ${r.rounds.toLocaleString('en')} rounds</small></td><td>${pct(r.said)}</td><td>${pct(r.was)}</td></tr>`).join('')}</table>
    ${T('Works', 'Points of win chance. Same direction, clearly, in both periods.', of('works'))}${T('Leans one way', 'Same direction twice, but not sure. For a teammate close by the points are the chance of a trade, for the ability before a fight the chance to win that fight; the rounds won with them are not proven.', of('leans'))}${T('Tested and thrown out', 'Common advice that made no reliable difference. The strategist may not recommend it.', of('out'))}`;
}
