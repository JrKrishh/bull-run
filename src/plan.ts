// The game plan: the home screen. What to do against this opponent on this map, call by call, each one drawn on the map
// and one click away from the rounds behind it. The words come from the built-in plan or from the AI strategist.
import { loadDeck, loadForecast, loadIndex, loadMap, loadMore, loadNooks, titleCase, type Deck, type ForecastFile, type Index, type Job, type Play } from './data.ts';
import { buildPack, different, PHASES, plainPlan, search, type Call, type Evidence, type Pack, type Phase, type Plan } from './gameplan.ts';
import { abilityName } from './habits.ts';
import { slides } from './brief.ts';
import { briefing } from './briefing.ts';
import { aim } from './finder.ts';
import { COLORS, MapView } from './mapview.ts';
import { settle } from './matchup.ts';
import { openRounds } from './rounds.ts';
import { bindTimeout, realGame, showSheet, timeoutMap, timeoutTab } from './timeout.ts';
import { app, esc, h, pct, running, sel, shell, visit } from './ui.ts';
import { watch } from './watch.ts';

type Tab = 'glance' | Phase | 'yours' | 'today' | 'proof';
const TABS: [Tab, string][] = [['glance', 'Overview'], ['defend', 'Defend'], ['attack', 'Attack'], ['plant', 'After plant'], ['today', 'Timeout'], ['mirror', 'Them on you'], ['yours', 'Your rounds'], ['proof', 'Proof']];
const ASIDE: Tab[] = ['mirror', 'yours', 'proof'];   // opened from the overview: their tab is there only while they are
const SEEN = 'read-the-round.seen';
const post = (body: object) => fetch('/api/strategist', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
let busy: AbortController | null = null, tab: Tab = 'glance';

export async function showPlan() {
  const gone = visit();
  let index: Index; try { index = await loadIndex(); } catch { app.replaceChildren(h('<div class="empty">No data yet. Run <code>npm run prep</code> with the GRID data next to this folder (see README), then reload.</div>')); return; }
  busy?.abort(); const { us, them } = settle(index);
  const [deck, map, F, mine, nooks] = await Promise.all([loadDeck(them.id, sel.map), loadMap(sel.map), loadForecast(), us.maps[sel.map] ? loadDeck(us.id, sel.map) : null, loadNooks(sel.map).catch(() => null)]), more = await loadMore(them.id, sel.map);
  const K = buildPack(deck, mine, us.name, map, F, nooks, more), first = K.evidence.find(e => /^job:(?:duelAtk|entry):/.test(e.key))?.key.split(':')[2], tries = [first ? `How do we stop ${esc(first)}?` : 'What if they get the Operator?', K.evidence.some(e => e.key === 'opAt') ? 'Where will their Operator be?' : 'How do we take B?', ...K.evidence.filter(e => e.key.startsWith('past:')).map(e => `How do we get past their ${esc(abilityName(e.key.slice(5)))}?`), 'Which of our habits can they read?']; let plan: Plan = plainPlan(K), lit = 0, status = '', writers: { id: string; name: string; talks?: boolean }[] = [], reply: { q: string; text: string; cites: string[]; bad: string[]; ai?: boolean } | null = null;
  const ev = (id: string) => K.evidence.find(e => e.id === id), show = (l: string[]) => l.map(ev).filter(e => e != null);

  const el = h(`<div class="screen planpage">
    <div class="stage"><canvas></canvas>
      <div class="times"></div></div>
    <aside class="side"><div class="tabs">${TABS.map(([k, n]) => `<button data-tab="${k}">${n}</button>`).join('')}</div><div class="calls"></div>
      <form class="ask"><div class="tries">${tries.map(q => `<button type="button" class="see" data-try>${q}</button>`).join('')}</div><input maxlength="300" placeholder="Ask the strategist about this match"><button class="cta">ASK</button></form></aside></div>`);
  if (gone()) return; app.replaceChildren(el);
  const $ = <T extends HTMLElement>(q: string) => el.querySelector(q) as T, stage = $('.stage'), view = new MapView($<HTMLCanvasElement>('canvas'), map); let stop: (() => void) | null = null;

  // ---------- The map: what the chosen call is about ----------
  const site = (s: string) => map.callouts.find(c => c.name === `${s} Site`), spotOf = (name: string) => map.callouts.find(c => c.name === name);
  const paint = (e: Evidence) => {
    const kind = e.key.split(':')[0], what = e.key.slice(kind.length + 1), col = e.group === 'you' ? COLORS.accent : COLORS.them;
    if (e.seen) view.heat(e.seen.map(s => ({ x: s[2], y: s[3] })), col, 2.6);
    if (kind === 'ways') { for (const m of e.text.matchAll(/(?:: |, )([^:,(]+?) \(\d+%\)/g)) { const from = spotOf(m[1]), to = site(what); if (from && to) view.line(from.x, from.y, to.x, to.y, COLORS.good, 4, 0.75, true); } return; }
    if (!e.spot) return;
    if (kind === 'throw') { const l = e.line!; view.line(l.x, l.y, l.tx, l.ty, col, 3, 0.8, true); view.pin(l.x, l.y, COLORS.warn, e.spot.name); return; }
    if (e.line) { const l = e.line; view.wedge(l.x, l.y, Math.atan2(l.ty - l.y, l.tx - l.x), 12, Math.max(12, Math.hypot(l.tx - l.x, l.ty - l.y) / 100), col, 0.4); view.pin(l.x, l.y, COLORS.warn, e.spot.name); const [x, y] = view.toScreen(l.tx, l.ty); if (kind === 'aim') view.note(x + 8, y - 14, `${pct(e.p!)} of fights go this way`, '#e8eef5'); return; }
    if (kind === 'route') { const to = site(what); if (to) view.line(e.spot.x, e.spot.y, to.x, to.y, col, 5, 0.8, true); }
    if (kind === 'camp' || kind === 'swarm') { view.pin(e.spot.x, e.spot.y, COLORS.warn, e.spot.name); return; }   // its number is about matches, not rounds
    view.chance(e.spot.x, e.spot.y, e.p ?? 0.3, e.spot.name, kind === 'route' || kind === 'look' || kind === 'buy' ? col : COLORS.warn);
  };
  const calls = (t: Tab = tab) => plan.calls.filter(c => c.phase === t), odd = different(K), broke = mine ? yours(F, mine) : [];
  view.redraw = () => draw(); const draw = () => {
    times.classList.toggle('on', tab === 'defend' || tab === 'glance'); if (stop) return; view.drawBase();
    if (tab === 'today' && !reply) { timeoutMap(view, map, deck, F); return; }
    if (tab === 'yours' && !reply) { const r = broke[lit]; if (r) view.heat(r.lost.map(q => ({ x: q[2], y: q[3] })), COLORS.accent, 3.5); return; }
    const c = reply ? { cites: reply.cites } : tab === 'glance' ? { cites: odd.map(e => e.id) } : calls()[lit]; if (!c) return;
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
  const callCard = (c: Call, i: number) => `<article class="call ${i === lit && !reply ? 'on' : ''}" data-i="${i}"><b class="num">${i + 1}</b><div><h3>${esc(c.title)}${c.plain ? ` <small title="${c.added ? 'From evidence that is newer than the AI’s plan' : 'The AI’s version failed the fact check, so this is the built-in one'}">${c.added ? 'new' : 'built-in'}</small>` : ''}</h3><p>${esc(c.do)}</p>${i === lit && !reply ? `<p class="why">${esc(c.why)}</p>${facts(c.cites)}${show(c.cites).some(e => e.key.startsWith('camp:')) ? '<p><button class="see" data-open="walk">Walk in and check them</button></p>' : ''}` : `<div class="chips">${chips(c.cites.filter(id => ev(id)?.group !== 'out').slice(0, 4))}</div>`}</div></article>`;
  const small = (name: string) => / on (?:this machine|Cloudflare)$/.test(name), by = () => (writers.find(w => w.name === plan.writer) ?? writers[0])?.name ?? '';   // who answers a question: the plan's writer, else the best one here
  /** The first page: what is special about them, what to do about it, and where to go from there. */
  const glance = () => {
    const k = plan.check, ai = plan.writer !== 'Built in', sure = F.habits.all.oursOver70, first = (t: Phase) => plan.calls.find(c => c.phase === t);
    const go = (t: Tab, label: string, text: string, more = '') => `<button class="go" data-go="${t}"><small>${label}</small><b>${esc(text)}</b><i>${more}</i></button>`, call = (t: Phase) => { const c = first(t), n = calls(t).length; return c ? go(t, PHASES[t], c.title, n > 1 ? `${n} calls` : '1 call') : ''; };
    return `${localStorage.getItem(SEEN) ? '' : `<div class="hint"><b>New here?</b> Pick the two teams and the map at the top. This page is the short version. Every line is counted from real rounds, and <em>Watch</em> plays them.<button class="see" data-seen>Got it</button></div>`}
      <div class="ihead"><h2>Against ${esc(deck.team.name)} on ${titleCase(sel.map)}</h2><button class="cta" data-brief title="The plan on the whole screen, call by call, with a real round for each">Brief the team</button></div>
      <h3>What sets them apart <small>from their last ${deck.games.length} game${deck.games.length > 1 ? 's' : ''} here</small></h3>
      ${odd.length ? `<ul class="know">${odd.map(e => `<li data-odd="${e.id}"><b class="n">${esc(e.vs!.split(',')[0])}</b><div><b>${esc(e.so!)}</b><small>${esc(e.text)}</small>${see(e)}</div></li>`).join('')}</ul>` : '<p class="note">Nothing they do here stands out from other teams. Play your own game.</p>'}
      <h3>What to do</h3><p class="lead">${esc(plan.idea)}</p>
      ${call('defend')}${call('attack')}${call('plant')}
      ${first('mirror') || broke.length ? `<h3>About you</h3>${call('mirror')}${broke.length ? go('yours', 'Your own rounds here', broke[0].off < 0 ? `You do this less than others: ${broke[0].name.toLowerCase()}` : 'Held against the plays that work', `${broke.length} plays`) : ''}` : ''}
      <h3>Then</h3><div class="row"><button class="ghost" data-open="match">Call one of their matches</button><button class="ghost" data-open="setup">Practice reading them</button></div>
      <p class="note">Where the app said 70% or more, it promised ${pct(sure.said)} and got ${pct(sure.was)}, on ${sure.rounds.toLocaleString('en')} rounds played after the forecast. <button class="see" data-go="proof">See the proof</button></p>
      <div class="writer">${status ? `<span class="tag live">${esc(status)}</span>` : ai ? `<span>${plan.idea === plainPlan(K).idea ? `Calls written by ${esc(plan.writer)}, summary built-in.` : `Written by ${esc(plan.writer)}.`} ${k ? `Fact check: ${k.first} of ${k.written} calls passed at once${k.fixed ? `, ${k.fixed} rewritten` : ''}${k.dropped.length ? `, <u title="${esc(k.dropped.join('\n'))}">${k.dropped.length} thrown away</u>` : ''}.` : ''}${small(plan.writer) ? ' A small model: its facts are checked, its reasoning is not.' : ''}</span>` : '<span>Written without AI, straight from the evidence.</span>'}
      ${!status ? writers.filter(w => !w.talks && (!ai || plan.writer === w.name || !small(w.name))).map(w => `<button class="ghost" data-write="${w.id}">${ai ? (plan.writer === w.name ? 'Write it again' : `Rewrite with ${w.name}`) : `Let ${w.id === 'claude' ? 'Claude' : 'the AI'} write it`}</button>`).join('') : ''}</div>`;
  };
  const bindGlance = (box: HTMLElement) => {
    box.querySelectorAll<HTMLButtonElement>('[data-write]').forEach(b => (b.onclick = () => void write(b.dataset.write!, true)));
    box.querySelectorAll<HTMLButtonElement>('[data-go]').forEach(b => (b.onclick = () => open(b.dataset.go as Tab)));
    box.querySelector<HTMLButtonElement>('[data-seen]')?.addEventListener('click', () => { localStorage.setItem(SEEN, '1'); render(); });
    box.querySelector<HTMLButtonElement>('[data-brief]')!.onclick = () => { closeWatch(); const lost = Object.fromEntries(broke.filter(r => r.lost.length).map(r => [r.id, { text: `${us.name} lost this one, and ${r.broke}.`, seen: r.lost }])); stop = briefing(view, el, slides(plan, K.evidence, odd, lost, deck.team.name), { them: deck, us: mine }, us.name, paint, site, () => { stop = null; draw(); }); };
    box.querySelectorAll<HTMLElement>('[data-odd]').forEach(li => { li.onmouseenter = () => { if (stop) return; view.drawBase(); paint(ev(li.dataset.odd!)!); }; li.onmouseleave = draw; });
  };
  const watchable = (box: HTMLElement) => box.querySelectorAll<HTMLButtonElement>('[data-watch]').forEach(b => (b.onclick = () => { const e = ev(b.dataset.watch!)!; play(e.group === 'you' ? mine! : deck, e); }));
  const play = (of: Deck, what: Parameters<typeof watch>[3]) => { stop?.(); stage.scrollIntoView({ block: 'nearest' }); stop = watch(view, stage, of, what, () => { stop = null; draw(); }, of === deck ? { find: (gi, n, t) => aim(deck.games[gi], n, t) } : {}); };
  const render = () => {
    const has = (t: Tab) => t === 'glance' || t === 'proof' || (t === 'yours' ? broke.length > 0 : t === 'today' ? Object.keys(deck.today.plan).length > 0 : calls(t).length > 0); if (!has(tab)) tab = 'glance';
    el.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(b => { const t = b.dataset.tab as Tab; b.classList.toggle('on', t === tab); b.hidden = !has(t) || (ASIDE.includes(t) && t !== tab); });
    const box = $('.calls'); $('.tries').hidden = tab !== 'glance' || !!reply;
    box.innerHTML = (reply ? `<article class="call on reply"><div><small>${esc(reply.q)}</small>${reply.bad.length ? `<p class="flag" title="It ${esc(reply.bad.join('; it '))}">The AI’s answer failed the fact check twice, so it is not shown. This is the evidence:</p>` : `<p>${esc(reply.text)}</p>${reply.ai && small(by()) ? `<p class="note">Answered by ${esc(by())}. A small model: its facts are checked, its reasoning is not.</p>` : ''}`}${facts(reply.cites)}<button class="see" data-close>Close</button></div></article>` : '')
      + (status && tab !== 'glance' ? `<p><span class="tag live">${esc(status)}</span></p>` : '')
      + (tab === 'glance' ? glance() : tab === 'proof' ? proof(F, K) : tab === 'today' ? timeoutTab(deck, F, plan) : tab === 'yours' ? yourRounds(broke, us.name, mine!, lit) : `<p class="note">${esc(PHASES[tab as Phase])}</p>${calls().map(callCard).join('')}`);
    box.querySelectorAll<HTMLElement>('.call[data-i]').forEach(a => (a.onclick = e => { if ((e.target as HTMLElement).closest('button')) return; lit = Number(a.dataset.i); reply = null; running.stop?.(); render(); }));
    box.querySelectorAll<HTMLButtonElement>('[data-ev]').forEach(b => { b.onmouseenter = () => { if (stop) return; view.drawBase(); paint(ev(b.dataset.ev!)!); }; b.onmouseleave = draw; b.onclick = () => { lit = Number((b.closest('.call') as HTMLElement).dataset.i); reply = null; render(); }; });
    watchable(box); if (tab === 'glance') bindGlance(box); box.querySelectorAll<HTMLButtonElement>('[data-open]').forEach(b => (b.onclick = () => shell.open(b.dataset.open!)));
    box.querySelectorAll<HTMLButtonElement>('[data-lost]').forEach(b => (b.onclick = () => { lit = Number(b.dataset.lost); const r = broke[lit]; render(); play(mine!, { key: `broke:${r.id}`, group: 'you', text: `Lost, and ${r.broke}.`, seen: r.lost }); }));
    if (tab === 'today') bindTimeout(box, deck, () => { closeWatch(); render(); }, n => play(deck, { key: 'today', group: 'them', text: 'From the timeout card.', seen: [[realGame(), n, 0, 0]] }), () => { closeWatch(); showSheet(deck, F, plan, us.name, odd, () => void showPlan()); });
    const x = box.querySelector<HTMLButtonElement>('[data-close]'); if (x) x.onclick = () => { reply = null; render(); };
    draw();
  };
  el.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(b => (b.onclick = () => open(b.dataset.tab as Tab)));
  const closeWatch = () => { stop?.(); stop = null; }, open = (t: Tab) => { tab = t; lit = 0; reply = null; closeWatch(); render(); $('.side').scrollTop = 0; };
  running.stop = () => { closeWatch(); draw(); };

  // ---------- The strategist ----------
  const ids = { us: us.id, them: them.id, map: sel.map };
  async function write(writer: string, fresh = false, peek = false) {
    busy?.abort(); const ctl = (busy = new AbortController()); if (!peek) { status = writer === 'local' ? 'Reading the evidence. A model on a laptop needs several minutes…' : 'Reading the evidence…'; render(); }
    try {
      const res = await fetch('/api/strategist', { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...ids, writer, fresh, peek }) });
      if (!res.ok) throw new Error((await res.json()).error);
      const rd = res.body!.pipeThrough(new TextDecoderStream()).getReader(); let rest = '';
      for (;;) {
        const { value, done } = await rd.read(); if (done) break; const ls = (rest + value).split('\n'); rest = ls.pop()!;
        for (const l of ls) if (l) { const m = JSON.parse(l); if (m.error) throw new Error(m.error); if (m.plan) { plan = m.plan; status = ''; } else if (m.phase) { plan = { ...plan, calls: [...plan.calls.filter(c => c.phase !== m.phase), ...m.calls] }; status = m.of ? `Explained ${m.done} of ${m.of} calls…` : `Wrote: ${PHASES[m.phase as Phase].toLowerCase()}. Writing on…`; } if (el.isConnected) render(); }
      }
    } catch (e) { if (ctl.signal.aborted || !el.isConnected) return; if (!peek) { status = ''; tab = 'glance'; render(); $('.writer').append(h(`<span class="flag">The AI could not write it (${esc(String((e as Error).message))}). This is the built-in plan.</span>`)); } }
  }
  const toReply = () => $('.calls').scrollIntoView({ block: 'start' });
  el.querySelectorAll<HTMLButtonElement>('[data-try]').forEach(b => (b.onclick = () => { $<HTMLInputElement>('.ask input').value = b.textContent!; $<HTMLFormElement>('.ask').requestSubmit(); }));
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
  if (!writers.length) $('.ask .cta').textContent = 'FIND'; if (writers.length) render(); await write('', false, true);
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
