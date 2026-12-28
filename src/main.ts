// Bull Run: the game plan is the home screen; practice (drills, results, coach board) sits behind it.
import { loadDeck, loadIndex, loadMap, titleCase, type Deck, type DrillType, type Index } from './data.ts';
import { modelRight, runDrill, type Result } from './drill.ts';
import { evidence, practiceDeck, type Evidence } from './habits.ts';
import { showAfter } from './afterview.ts';
import { showCharacters } from './charview.ts';
import { showFinder } from './finder.ts';
import { showMatch } from './match.ts';
import { settle } from './matchup.ts';
import { formFor, forms, gain } from './matchday.ts';
import { showNooks } from './nooksview.ts';
import { showWalk } from './walkview.ts';
import { showPlan } from './plan.ts';
import { showPlayers } from './players.ts';
import { showReads } from './reads.ts';
import { showRounds } from './rounds.ts';
import * as srs from './srs.ts';
import { app, esc, h, pct, running, saveSel, sel, shell, TYPE_INFO, visit } from './ui.ts';
import { showUtility } from './utilityview.ts';

const SCREENS = { plan: showPlan, match: showMatch, players: showPlayers, characters: showCharacters, spots: showNooks, walk: showWalk, after: showAfter, utility: showUtility, rounds: showRounds, finder: showFinder, setup: showSetup, reads: showReads, board: showBoard };
type Screen = keyof typeof SCREENS;
const GROUPS: Record<string, Screen[]> = { scout: ['players', 'characters', 'spots', 'walk', 'after', 'utility', 'rounds', 'finder'], practice: ['setup', 'reads', 'board'] };
const last: Record<string, Screen> = { scout: 'players', practice: 'setup' };   // a group opens where you left it
let now: Screen = 'plan';
function renderWho() {
  const p = srs.current();
  document.getElementById('who')!.innerHTML = p ? `Practicing as <b>${esc(p.name)}</b> · ${esc(p.role)}` : '';
}
/** back: the browser's own Back or Forward asked for it, so the address is right already. */
function nav(screen: Screen, back = false) {
  now = screen; const group = Object.keys(GROUPS).find(g => GROUPS[g].includes(screen)); if (group) last[group] = screen;
  document.body.dataset.screen = screen;
  document.querySelectorAll<HTMLElement>('header [data-nav], header [data-group]').forEach(b => b.classList.toggle('on', b.dataset.nav === screen || (!!group && b.dataset.group === group)));
  document.querySelectorAll<HTMLElement>('.sub').forEach(s => { s.hidden = s.dataset.sub !== group; });
  if (!back && location.hash !== `#${screen}`) history.pushState(null, '', `#${screen}`);
  running.stop?.(); running.stop = null; void SCREENS[screen]();
}
document.querySelectorAll<HTMLButtonElement>('header [data-nav]').forEach(b => (b.onclick = () => nav(b.dataset.nav as Screen)));
document.querySelectorAll<HTMLButtonElement>('header [data-group]').forEach(b => (b.onclick = () => nav(last[b.dataset.group!])));
shell.again = () => nav(now, true); shell.open = s => nav(s as Screen);
const asked = () => (location.hash.slice(1) in SCREENS ? location.hash.slice(1) as Screen : 'plan'); window.onpopstate = () => nav(asked(), true);

// ---------- Practice: one button, the rest is optional ----------
async function showSetup() {
  const gone = visit();
  let index: Index;
  try { index = await loadIndex(); }
  catch {
    app.replaceChildren(h(`<div class="empty">No drill data yet. Run <code>npm run prep</code> with the GRID data next to this folder (see README), then reload.</div>`));
    return;
  }
  const { them } = settle(index), m = them.maps[sel.map]; if (!srs.current()) srs.addProfile('You', 'IGL');   // nobody has to sign up to try it
  const el = h(`<div class="screen setup">
    <section class="col"><h1>Read ${esc(them.name)} on ${titleCase(sel.map)}</h1>
      <p class="lead">A real round stops just before the answer. You make the call, then see what they did.</p>
      <button class="cta" id="go">START 10 DRILLS</button>
      <h2>What to practice</h2>
      <div class="types">${(Object.keys(TYPE_INFO) as DrillType[]).map(k => `<label><input type="checkbox" data-type="${k}" ${sel.types.has(k) ? 'checked' : ''} ${m[k] ? '' : 'disabled'}><span>${TYPE_INFO[k][0]}<br><small>${TYPE_INFO[k][1]}</small></span><small>${m[k]} rounds</small></label>`).join('')}</div>
      <p class="note">From their last ${m.used} of ${m.games} games on ${titleCase(sel.map)}, latest ${new Date(m.last).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}. Change the opponent or the map at the top.</p></section>
    <section class="col"><h2>Who is practicing</h2><div class="list" id="plist"></div>
      <div class="row"><input id="pname" placeholder="Add a teammate"><select id="prole" title="Role">${srs.ROLES.map(r => `<option>${r}</option>`).join('')}</select><button class="ghost" id="padd">Add</button></div>
      <p class="note">Progress stays in this browser, per player and per opponent. The coach board puts the roster side by side.</p>
      <div id="test"></div></section>
  </div>`);
  if (gone()) return; app.replaceChildren(el);
  const plist = el.querySelector('#plist')!, test = () => void drawTest(el.querySelector('#test')!, m.held);
  const drawPlayers = () => {
    plist.replaceChildren(...srs.profiles().map(p => {
      const b = h(`<button class="item ${srs.current()?.id === p.id ? 'on' : ''}"><span>${esc(p.name)}</span><small>${esc(p.role)}</small></button>`);
      b.onclick = () => { srs.setCurrent(p.id); drawPlayers(); test(); };
      return b;
    })); renderWho();
  };
  (el.querySelector('#padd') as HTMLButtonElement).onclick = () => {
    const name = el.querySelector('#pname') as HTMLInputElement; if (!name.value.trim()) { name.focus(); return; }
    srs.addProfile(name.value, (el.querySelector('#prole') as HTMLSelectElement).value); name.value = ''; drawPlayers(); test();
  };
  el.querySelectorAll<HTMLInputElement>('[data-type]').forEach(c => (c.onchange = () => { c.checked ? sel.types.add(c.dataset.type as DrillType) : sel.types.delete(c.dataset.type as DrillType); saveSel(); }));
  (el.querySelector('#go') as HTMLButtonElement).onclick = () => startSession();
  drawPlayers(); test();
}

// ---------- Match-day test ----------
async function drawTest(box: Element, held: number) {
  const p = srs.current(); if (!p) return;
  if (!held) { box.innerHTML = '<p class="note">Match-day test: needs at least 3 games on this map.</p>'; return; }
  const deck = await loadDeck(sel.team, sel.map), ts = srs.tests(p.id, deck), since = ts[0] ? srs.reads(p.id).filter(r => r.deck === srs.deckKey(deck) && r.at > ts[0].at).length : 0;
  if (!box.isConnected || srs.current()?.id !== p.id) return;
  const score = (t: srs.TestResult) => `<b>${t.right} / ${t.of}</b>${t.modelOf ? ` <small>(model ${t.model} / ${t.modelOf})</small>` : ''}`;
  box.innerHTML = `<div class="card test"><div class="evid">MATCH-DAY TEST · THEIR LATEST ${held > 1 ? `${held} GAMES` : 'GAME'}, NEVER IN PRACTICE</div>
    ${ts.length ? `<div class="h">Before practice ${score(ts[0])}</div>` : '<div class="l">Take it before you practice, and again after. Different rounds each time, no answers shown, so the difference is what you learned.</div>'}
    ${ts[1] ? `<div class="h">After practice ${score(ts[1])}</div><div class="l">One player’s change of 3 or less can be luck. The coach board adds the roster up.</div>`
      : `<button class="ghost" id="take">${ts.length ? `Take the second test (${since} drill${since === 1 ? '' : 's'} practiced since)` : 'Take the first test'}</button>`}</div>`;
  const b = box.querySelector<HTMLButtonElement>('#take'); if (b) b.onclick = () => startTest();
}

async function startTest() {
  const p = srs.current(); if (!p) return;
  const [deck, map] = await Promise.all([loadDeck(sel.team, sel.map), loadMap(sel.map)]), sitting = srs.tests(p.id, deck).length;
  const set = forms(deck, srs.typesFor(p.role), d => modelRight(d, map))[formFor(p.id, sitting)];
  if (set.length < 5) { alert('Too few rounds in their latest games for a fair test on this map.'); return; }
  const results: Result[] = [];
  for (let i = 0; i < set.length; i++) { const r = await runDrill(deck, map, set, i, results, `MATCH-DAY TEST ${sitting + 1} OF 2`); if (!r) return; results.push(r); }
  const both = results.filter(r => r.model != null);
  srs.addTest(p.id, deck, { at: Date.now(), right: results.filter(r => r.correct).length, of: results.length, model: both.filter(r => r.model).length, modelOf: both.length });
  nav('setup');
}

// ---------- Drill session ----------
async function startSession() {
  const p = srs.current(); if (!p) return; const gone = visit();
  const [full, map] = await Promise.all([loadDeck(sel.team, sel.map), loadMap(sel.map)]), deck = practiceDeck(full); if (gone()) return;
  const types = [...sel.types].filter(t => srs.typesFor(p.role).includes(t));
  const session = srs.buildSession(deck, p.id, types.length ? types : [...sel.types]);
  if (!session.length) { alert('No drills of those kinds for this team and map.'); return; }
  const results: Result[] = [];
  for (let i = 0; i < session.length; i++) {
    const r = await runDrill(deck, map, session, i, results);
    if (!r) return; // left the screen
    results.push(r);
    srs.record(p.id, deck, r.ev.key, r.correct);
    srs.addRead(p.id, { at: Date.now(), deck: srs.deckKey(deck), type: r.drill.type, key: r.ev.key, correct: r.correct, model: r.model, secs: r.secs, guess: r.guess, truth: r.drill.answer.site, look: r.drill.look, plan: r.drill.plan, farGuess: r.farGuess, farTruth: r.farTruth });
  }
  showSummary(deck, results);
}

function showSummary(deck: Deck, results: Result[]) {
  const right = results.filter(r => r.correct).length, both = results.filter(r => r.model != null);
  const el = h(`<div class="screen summary">
    <div class="evid">YOUR READ ON ${esc(deck.team.name.toUpperCase())} · ${titleCase(deck.map).toUpperCase()}</div>
    <div class="big">${right} / ${results.length}</div>
    ${both.length ? `<p class="q">You ${both.filter(r => r.correct).length} · the model ${both.filter(r => r.model).length} <small>on the ${both.length} rounds you both read</small></p>` : ''}
    <p class="note">Missed habits come back sooner next session; habits you read right come back less often.</p>
    <table><tr><th>#</th><th>Drill</th><th>Round</th><th>You</th><th>Model</th><th>Habit</th></tr>
      ${results.map((r, i) => `<tr><td>${i + 1}</td><td>${TYPE_INFO[r.drill.type][0]}</td><td>${r.drill.n}</td>
        <td class="c" style="color:${r.correct ? 'var(--good)' : 'var(--bad)'}">${r.correct ? '✓' : '✕'} ${r.drill.type === 'site' ? '' : r.pts}</td><td class="c">${r.model == null ? '-' : r.model ? '✓' : '✕'}</td><td class="hab">${esc(r.ev.label)}</td></tr>`).join('')}
    </table>
    <div class="row" style="max-width:520px;margin-top:18px"><button class="cta" id="again">DRILL AGAIN</button><button class="ghost" id="reads">My reads</button><button class="ghost" id="board">Coach board</button></div>
  </div>`);
  app.replaceChildren(el);
  (el.querySelector('#again') as HTMLButtonElement).onclick = () => startSession();
  (el.querySelector('#board') as HTMLButtonElement).onclick = () => nav('board');
  (el.querySelector('#reads') as HTMLButtonElement).onclick = () => nav('reads');
}

// ---------- Coach board ----------
async function showBoard() {
  const gone = visit();
  const index = await loadIndex().catch(() => null); if (!index) { app.replaceChildren(h('<div class="empty">No data yet. See the README for the build.</div>')); return; } settle(index);
  const deck = await loadDeck(sel.team, sel.map);
  // The habits worth knowing: the most common pattern per drill type, with their round counts.
  const habits = new Map<string, { ev: Evidence; n: number; type: DrillType }>();
  for (const d of deck.drills) {
    const ev = evidence(deck, d);
    const cur = habits.get(ev.key);
    if (cur) cur.n++; else habits.set(ev.key, { ev, n: 1, type: d.type });
  }
  const top = [...habits.values()].sort((a, b) => b.n - a.n).slice(0, 14);
  const ps = srs.profiles(), tested = ps.map(p => ({ p, t: srs.tests(p.id, deck) })).filter(x => x.t.length), g = gain(tested.filter(x => x.t[1]).map(x => [x.t[0], x.t[1]]));
  const el = h(`<div class="screen board">
    <div class="evid">COACH BOARD · ${esc(deck.team.name.toUpperCase())} · ${titleCase(deck.map).toUpperCase()} · ${deck.games.length} GAMES, ${deck.rounds.atk + deck.rounds.def} ROUNDS</div>
    <h2 style="margin:6px 0 16px">Who has learned ${esc(deck.team.name)}'s habits</h2>
    ${ps.length ? '' : '<p class="note">No players yet.</p>'}
    <table><tr><th>Habit (with the rounds behind it)</th><th>Next match</th>${ps.map(p => `<th>${esc(p.name)}<br><small>${esc(p.role)}</small></th>`).join('')}</tr>
      ${top.map(({ ev }) => `<tr><td class="hab">${esc(ev.label)}</td><td class="hab">${ev.next && (ev.key.startsWith('site:') || ev.key.endsWith(`:${ev.next.out}`)) ? `${esc(ev.next.out)} ${pct(ev.next.p)}` : '-'}</td>${ps.map(p => {
        const s = srs.stats(p.id, deck)[ev.key];
        if (!s) return '<td class="c" style="color:var(--dim)">-</td>';
        const pc = Math.round((100 * s.right) / s.seen), col = s.box >= 3 ? 'var(--good)' : pc >= 50 ? 'var(--warn)' : 'var(--bad)';
        return `<td class="c" style="color:${col}">${s.right}/${s.seen}${s.box >= 3 ? ' ✓' : ''}</td>`;
      }).join('')}</tr>`).join('')}
    </table>
    <p class="note" style="margin-top:14px">✓ = read correctly enough times in a row to count as learned (box 3 of 5). Green: learned · yellow: getting there · red: keeps missing it. Next match: what to expect of the habit, not what was counted.</p>
    <h2 style="margin:28px 0 6px">Is the practice working?</h2>
    ${tested.length ? `<table><tr><th>Match-day test</th><th>Before</th><th>After</th><th>Model, same rounds</th></tr>${tested.map(({ p, t }) => `<tr><td class="hab">${esc(p.name)}</td><td class="c">${t[0].right} / ${t[0].of}</td><td class="c">${t[1] ? `${t[1].right} / ${t[1].of}` : '-'}</td><td class="c">${t.map(x => `${x.model} / ${x.modelOf}`).join(' then ')}</td></tr>`).join('')}</table>
      ${g ? `<p class="note">Together: ${pct(g.before)} before, ${pct(g.after)} after, on rounds nobody had seen. ${g.real ? 'That is more than luck would usually give.' : 'That could still be luck: more players or more reads would settle it.'}</p>` : ''}`
      : '<p class="note">No match-day tests yet. Each player takes one before practicing and one after, from the Drills screen.</p>'}
  </div>`);
  if (gone()) return; app.replaceChildren(el);
}

if (import.meta.env.MODE === 'demo') await import('./demo.ts');
renderWho(); void loadIndex().then(settle, () => {});   // the header, on the screens that need no matchup too
nav(asked(), true);
