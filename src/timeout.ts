// The timeout card on screen and on paper: tick what they did in each full-buy round, or replay a real match, and read
// off what today changes in the plan and what it does not.
import { COLORS, type MapView } from './mapview.ts';
import { titleCase, type Deck, type ForecastFile, type MapData, type TodaySpot } from './data.ts';
import type { Evidence, Plan } from './gameplan.ts';
import { keysOf, kindOf, lines, read, siteOf, stopped, turns, type Kind, type Line, type Side } from './today.ts';
import { app, esc, h, pct } from './ui.ts';

const state = { key: '', side: 'atk' as Side, ticks: { atk: [] as string[][], def: [] as string[][] }, real: -1, shown: 0 };
const NAME: Record<Kind, (s: string) => string> = {
  op: () => 'Operator, defending', opAtk: () => 'Operator, attacking', trap: s => `Trap on ${s}`, site: s => `Hit ${s}`,
  fake: () => 'A fake', split: () => 'A split', lurk: () => 'Somebody staying far away', first: () => 'The same player in the first fight', opSpot: () => 'The Operator in the same area',
};
const label = (key: string) => NAME[kindOf(key)](siteOf(key)), full = (d: Deck, s: Side) => d.today.games[state.real]?.tape.filter(r => r[1] === s) ?? [];

const spotName = (s: TodaySpot) => (s.kind === 'start' ? `${s.who} sets up at ${s.out}` : `First smoke of ${s.who} from ${s.out}`);

/** Rounds on the card: the ticked ones, or as much of a real match as has been shown. */
const seenOf = (d: Deck, s: Side) => (state.real < 0 ? state.ticks[s] : full(d, s).slice(0, state.shown).map(r => r[2]));
const planOf = (d: Deck) => (state.real < 0 ? d.today.plan : d.today.games[state.real].before);

export function timeoutTab(deck: Deck, F: ForecastFile, plan: Plan): string {
  const key = `${deck.team.id}${deck.map}`; if (state.key !== key) Object.assign(state, { key, ticks: { atk: [], def: [] }, real: -1, shown: 0 });
  const { side } = state, seen = seenOf(deck, side), p = planOf(deck), L = read(deck, F, side, seen, p), real = state.real >= 0, tape = full(deck, side), spots = (real ? deck.today.games[state.real].spots : deck.today.spots) ?? [], S = stopped(spots, F, side, seen), say = lines(deck, F, side, seen, p, spots), next = plan.calls.find(c => c.phase === (side === 'atk' ? 'defend' : 'attack'));
  const head = seen.map((_, i) => `<th>${real ? `<button data-round="${tape[i][0]}" title="Watch round ${tape[i][0]}">${tape[i][0]}</button>` : i + 1}</th>`).join('');
  const row = (l: Line) => `<tr class="${l.turn ?? ''}"><td>${label(l.key)}</td>${seen.map((r, i) => `<td><button class="tick ${r.includes(l.key) ? 'on' : ''}" data-tick="${i}|${l.key}" ${real ? 'disabled' : ''} aria-label="${label(l.key)}, round ${i + 1}" aria-pressed="${r.includes(l.key)}"></button></td>`).join('')}<td class="sum">${pct(l.plan)}</td><td class="sum"><b>${pct(l.now)}</b></td></tr>`;
  const spotRow = ({ spot, yes, n, stopped }: (typeof S)[number]) => { const name = esc(spotName(spot)); return `<tr class="${stopped ? 'down' : ''}"><td>${name}</td>${seen.map((r, i) => { const at = r.includes(spot.key), no = r.includes(`!${spot.key}`); return `<td><button class="tick ${at ? 'on' : no ? 'no' : ''}" data-tick="${i}|${esc(spot.key)}" data-spot ${real ? 'disabled' : ''} aria-label="${name}, round ${i + 1}, ${at ? 'there' : no ? 'not there' : 'unseen'}"></button></td>`; }).join('')}<td class="sum">${pct(spot.p)}</td><td class="sum"><b>${stopped ? 'stopped' : n ? `${yes} of ${n}` : ''}</b></td></tr>`; };
  return `<div class="tcard"><div class="tbar"><button class="chip ${side === 'atk' ? 'on' : ''}" data-side="atk">They attack</button><button class="chip ${side === 'def' ? 'on' : ''}" data-side="def">They defend</button>
      <select data-real title="Tick it yourself, or replay a real match"><option value="-1">Tick it yourself</option>${deck.today.games.map((g, i) => (g.tape.length ? `<option value="${i}" ${i === state.real ? 'selected' : ''}>Replay: vs ${esc(deck.games[i].opp)}, ${new Date(deck.games[i].date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' })}</option>` : '')).join('')}</select>
      <button class="ghost" data-print>Print the card</button></div>
    <p class="note">${real && !L.length && !S.length ? 'The app had seen too little of them on this map to have a plan before this match.' : real ? 'The plan column is what the app expected before this match; what it could not say yet is left out. Click a round number to watch it.' : 'Count only rounds where both teams have a full buy. Add a round, then tick what they did in it.'}${!S.length ? '' : real ? ' × means the player had the chance but was somewhere else.' : ' For a player’s place, a second click means they had the chance but were somewhere else.'}</p>
    <div class="grid"><table class="mini"><tr><th></th>${head}<th class="sum">Plan</th><th class="sum">Now</th></tr>${L.map(row).join('')}${S.map(spotRow).join('')}</table></div>
    <div class="tbar"><button class="cta" data-add ${real && state.shown >= tape.length ? 'disabled' : ''}>${real ? 'Next round' : 'Add a round'}</button>${seen.length ? '<button class="ghost" data-undo>Take one back</button>' : ''}</div>
    <h3>Say in the timeout</h3>
    ${say.map(l => `<div class="say ${l.kind}"><b>${esc(l.text)}</b><small>${esc(l.why)}</small></div>`).join('') || `<div class="say"><b>${seen.length ? 'Nothing today beats the plan. Repeat it.' : 'Nothing seen yet: the plan stands.'}</b>${next ? `<small>${esc(next.title)}: ${esc(next.do)}</small>` : ''}</div>`}
    ${trustTable(F)}</div>`;
}

const USE: Kind[] = ['trap', 'op', 'opAtk'], LEAVE: Kind[] = ['site', 'first', 'fake', 'split', 'lurk', 'opSpot'];
export function trustTable(F: ForecastFile): string {
  const T = F.today, sg = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`, name = (k: Kind) => ({ trap: 'A trap on the same site', op: 'An Operator on defence', opAtk: 'An Operator on attack', site: 'A hit on the same site' } as Partial<Record<Kind, string>>)[k] ?? NAME[k]('');
  const row = (k: Kind) => { const a = T.kinds[k].again.late; return a.rounds >= 50 ? `<tr class="${T.kinds[k].rule ? 'holds' : ''}"><td>${name(k)}<small>${a.rounds.toLocaleString('en')} rounds</small></td><td>${pct(a.plan)}</td><td>${pct(a.came)}</td></tr>` : ''; };
  return `<h3>What today can tell you</h3><p class="note">Seen in two rounds running: does it come again in the next one? From the latest 30% of matches.</p>
    <table class="mini"><tr><th>Trust it</th><th>Plan alone</th><th>Came again</th></tr>${USE.filter(k => T.kinds[k].rule).map(row).join('')}<tr><th>Leave it</th><th></th><th></th></tr>${LEAVE.filter(k => !T.kinds[k].rule).map(row).join('')}</table>
    <p class="note">The pause itself wins nothing: the team that lost the last round wins the next one no more often after a timeout (${sg(T.pause.early.points)} ±${T.pause.early.se} points in earlier matches, ${sg(T.pause.late.points)} ±${T.pause.late.se} in later ones, ${T.pause.n.toLocaleString('en')} timeouts). What you say in it has to be worth it.</p>`;
}

/** What to expect now, drawn on the map. */
export function timeoutMap(view: MapView, map: MapData, deck: Deck, F: ForecastFile): void {
  for (const l of read(deck, F, state.side, seenOf(deck, state.side), planOf(deck))) { const c = map.callouts.find(q => q.name === `${siteOf(l.key)} Site`); if (c) view.chance(c.x, c.y, l.now, `${label(l.key)}`, l.turn ? COLORS.warn : COLORS.them); }
}

export function bindTimeout(box: HTMLElement, deck: Deck, redraw: () => void, watchRound: (n: number) => void, print: () => void): void {
  const all = (q: string, f: (b: HTMLElement) => void) => box.querySelectorAll<HTMLElement>(q).forEach(b => (b.onclick = () => { f(b); }));
  all('[data-side]', b => { state.side = b.dataset.side as Side; state.shown = Math.min(state.shown, full(deck, state.side).length); redraw(); });
  all('[data-add]', () => { if (state.real < 0) state.ticks[state.side].push([]); else state.shown++; redraw(); });
  all('[data-undo]', () => { if (state.real < 0) state.ticks[state.side].pop(); else state.shown--; redraw(); });
  all('[data-tick]', b => {
    const tick = b.dataset.tick!, cut = tick.indexOf('|'), i = tick.slice(0, cut), key = tick.slice(cut + 1), r = state.ticks[state.side][Number(i)], on = r.includes(key);
    if ('spot' in b.dataset) { const no = `!${key}`, wasNo = r.includes(no); state.ticks[state.side][Number(i)] = [...r.filter(k => k !== key && k !== no), ...(on ? [no] : wasNo ? [] : [key])]; redraw(); return; }
    state.ticks[state.side][Number(i)] = on ? r.filter(k => k !== key) : [...r.filter(k => !(key.startsWith('site:') && k.startsWith('site:'))), key]; redraw();   // one site a round
  });
  all('[data-round]', b => watchRound(Number(b.dataset.round))); all('[data-print]', print);
  const s = box.querySelector<HTMLSelectElement>('[data-real]')!; s.onchange = () => { state.real = Number(s.value); state.shown = 0; redraw(); };
}
export const realGame = () => state.real;

/** One page for the coach: the calls, what sets them apart, and the tally with the counts that overrule the plan. */
export function showSheet(deck: Deck, F: ForecastFile, plan: Plan, us: string, odd: Evidence[], back: () => void): void {
  const calls = (p: string, n: number) => plan.calls.filter(c => c.phase === p).slice(0, n).map(c => `<li><b>${esc(c.title)}.</b> ${esc(c.do)}</li>`).join('');
  const when = (key: string) => {
    const q = F.today.kinds[kindOf(key)], p = deck.today.plan[key], t = (p < 0.5 ? q.up : q.down).holds ? turns(p, q.rule) : ''; return (q.up.came < 0.55 ? t.replace('expect it', 'be ready for it') : t) || (q.rule ? 'Keep the plan' : 'Do not change the plan');
  };
  const own = F.today.spots, places = (side: Side) => (own ? stopped(deck.today.spots ?? [], F, side, []) : []).map(({ spot }) => `<tr><td>${esc(spotName(spot))}</td><td>${pct(spot.p)}</td><td class="boxes">${'<i></i>'.repeat(9)}</td><td>Elsewhere ${own!.after} times running: ${own!.kinds[spot.kind === 'start' ? 'start' : 'smoke'].holds ? 'drop it' : 'do not count on it'}</td></tr>`).join('');
  const tally = (side: Side) => `<table><tr><th>${side === 'atk' ? 'They attack' : 'They defend'}</th><th>Plan</th><th>Full-buy rounds</th><th>Change when</th></tr>${keysOf(deck, side).map(k => `<tr><td>${label(k)}</td><td>${pct(deck.today.plan[k])}</td><td class="boxes">${'<i></i>'.repeat(9)}</td><td>${when(k)}</td></tr>`).join('')}${places(side)}</table>`;
  const again = F.today.kinds.site.again.late;
  const el = h(`<div class="paper"><div class="pbar"><button class="cta" data-go>Print</button><button class="ghost" data-back>Back to the plan</button><span>One page. Paper is what coaches may read from on stage.</span></div><article class="sheet">
    <header><h1>${esc(us)} vs ${esc(deck.team.name)}</h1><span>${titleCase(deck.map)} · timeout card</span></header>
    ${odd.length ? `<section><h2>What sets them apart</h2><ul>${odd.map(e => `<li>${esc(e.so!)} <em>${esc(e.vs!)}</em></li>`).join('')}</ul></section>` : ''}
    <div class="two"><section><h2>When they attack</h2><ol>${calls('defend', 3)}</ol></section><section><h2>When we attack</h2><ol>${calls('attack', 3)}</ol></section></div>
    <section><h2>After the plant</h2><ol>${calls('plant', 2)}</ol></section>
    <section><h2>Today: tick what you see</h2>${tally('atk')}${tally('def')}
      <p><b>Leave alone:</b> two hits on one site running (they go back ${pct(again.came)}, the plan says ${pct(again.plan)}), who takes their first fight, fakes, splits, lurks and where their Operator last stood. None of these told what came next.</p></section></article></div>`);
  app.replaceChildren(el); el.querySelector<HTMLElement>('[data-go]')!.onclick = () => window.print(); el.querySelector<HTMLElement>('[data-back]')!.onclick = back;
}
