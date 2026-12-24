// The match card: one page for the pre-match talk. The few habits worth planning around, each with what to expect next
// match instead of what was counted, the ones that only look strong, and what really went with stopping hits.
import { loadDeck, loadForecast, loadMap, titleCase, type Habit } from './data.ts';
import { habitText, sortHabits } from './habits.ts';
import { COLORS, MapView } from './mapview.ts';
import { app, esc, h, pct, sel } from './ui.ts';

const signed = (x: number) => `${x > 0 ? '+' : ''}${Math.abs(x) >= 5 ? Math.round(x) : x.toFixed(1)}`;

export async function showCard() {
  if (!sel.team || !sel.map) { app.replaceChildren(h('<div class="empty">Pick an opponent and map on the Drill screen first.</div>')); return; }
  const [deck, map, F] = await Promise.all([loadDeck(sel.team, sel.map), loadMap(sel.map), loadForecast()]);
  const { bank, own, fades } = sortHabits(deck.habits), pinned = [...bank, ...own.slice(0, 6)], team = esc(deck.team.name), all = F.habits.all, C = F.counters;
  const row = (x: Habit, i?: number) => {
    const raw = x.k / x.n, lift = x.p - x.usual;
    return `<div class="hrow" data-i="${i ?? ''}"><b class="num">${i == null ? '' : i + 1}</b><div>
      <div class="t">${esc(habitText(x))}</div>
      <div class="meter"><i style="width:${100 * x.p}%"></i><s style="left:${100 * raw}%"></s></div>
      <small>Did it ${x.k} of ${x.n} (${pct(raw)}) · ${lift >= 0.12 ? `<em>theirs</em>: other teams ${pct(x.usual)}` : `most teams do this here (${pct(x.usual)})`}${x.before && x.then && x.before.out === x.out ? ` · last ${deck.held} map${deck.held > 1 ? 's' : ''}: ${x.then.hit} of ${x.then.of}` : ''}</small></div>
      <strong>${pct(x.p)}</strong></div>`;
  };
  const section = (title: string, note: string, hs: Habit[], from: number | null, none: string) => `<section><h3>${title}</h3><p class="note">${note}</p>${hs.length ? hs.map((x, i) => row(x, from == null ? undefined : from + i)).join('') : `<p class="note"><b>${none}</b></p>`}</section>`;
  const el = h(`<div class="screen cardpage">
    <div class="stage"><canvas></canvas><div class="legend"><span>Numbers: where each habit on the right happens</span></div></div>
    <aside class="side">
      <div><div class="evid">MATCH CARD · ${titleCase(deck.map).toUpperCase()} · LAST ${deck.games.length} GAME${deck.games.length > 1 ? 'S' : ''}</div><h2>${team}</h2>
        <p class="note">Big number: how often to expect it <b>next match</b>. White tick: how often they did it so far.</p></div>
      ${section('Plan around these', 'Expected in 6 of 10 rounds or more.', bank, 0, 'Nothing this team does here is that steady. Prepare reads, not fixed setups.')}
      ${own.length ? section('More theirs than anyone’s', 'Not every round, but clearly more than other teams.', own.slice(0, 6), bank.length, '') : ''}
      ${section('Looks strong, will probably fade', 'A plain count would put these on the whiteboard.', fades.slice(0, 5), null, 'None on this map.')}
      <section><h3>What went with stopping hits</h3>${C ? `<p class="note">${C.hits.toLocaleString('en')} full-buy hits from every team; the defence won ${pct(C.base)}. Change in that chance, with numbers, money and timing held equal, in the early and the later matches.</p>
        <table class="mini"><tr><th></th><th>Early</th><th>Later</th><th></th></tr>${C.factors.map(f => `<tr class="${f.verdict}"><td>${esc(f.name)}</td><td>${signed(f.early)}</td><td>${signed(f.late)}</td><td>${{ holds: 'holds', unproven: 'not proven', nothing: 'no effect' }[f.verdict]}</td></tr>`).join('')}</table>
        <p class="note">First kill of the round: the defence wins ${pct(C.firstKill.def)} when it gets it, ${pct(C.firstKill.atk)} when it doesn’t. These go together with winning; they don’t prove the cause.</p>` : '<p class="note">Needs more matches than this quick build has.</p>'}</section>
      <section><h3>Can you trust the big number?</h3><p class="note">Checked on ${all.oursOver70.rounds.toLocaleString('en')} rounds in matches played after the forecast. Where it said 70% or more, it promised <b>${pct(all.oursOver70.said)}</b> and they did it <b>${pct(all.oursOver70.was)}</b> of the time. A plain count promised ${pct(all.rawOver70.said)} and got ${pct(all.rawOver70.was)}.</p></section>
    </aside></div>`);
  app.replaceChildren(el);
  const view = new MapView(el.querySelector('canvas')!, map); let lit = -1;
  const draw = () => {
    view.drawBase();
    pinned.forEach((x, i) => view.badge(x.x, x.y, String(i + 1), i < bank.length ? COLORS.accent : COLORS.warn, i === lit, pinned.slice(0, i).filter(q => Math.hypot(q.x - x.x, q.y - x.y) < 450).length));
  };
  draw();
  el.querySelectorAll<HTMLElement>('.hrow').forEach(r => { if (r.dataset.i) { r.onmouseenter = () => { lit = Number(r.dataset.i); draw(); }; r.onmouseleave = () => { lit = -1; draw(); }; } });
  const resize = () => { if (!el.isConnected) { window.removeEventListener('resize', resize); return; } view.fit(); draw(); };
  window.addEventListener('resize', resize);
}
