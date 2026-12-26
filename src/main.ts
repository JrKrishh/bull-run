// Read the Round: the game plan is the home screen; practice (drills, results, coach board) sits behind it.
import { loadDeck, loadIndex, loadMap, titleCase, type Deck, type DrillType, type Index } from './data.ts';
import { modelRight, runDrill, type Result } from './drill.ts';
import { evidence, practiceDeck, type Evidence } from './habits.ts';
import { showFinder } from './finder.ts';
import { showMatch } from './match.ts';
import { formFor, forms, gain } from './matchday.ts';
import { showPlan } from './plan.ts';
import { showPlayers } from './players.ts';
import { showReads } from './reads.ts';
import { showRounds } from './rounds.ts';
import * as srs from './srs.ts';
import { app, esc, h, pct, running, saveSel, sel, TYPE_INFO } from './ui.ts';
import { showUtility } from './utilityview.ts';

type Screen = 'plan' | 'rounds' | 'match' | 'finder' | 'setup' | 'players' | 'utility' | 'reads' | 'board';
function renderWho() {
  const p = srs.current();
  document.getElementById('who')!.innerHTML = p ? `Drilling as <b>${esc(p.name)}</b> · ${esc(p.role)}` : 'No player picked';
}
function nav(screen: Screen) {
  document.querySelectorAll<HTMLButtonElement>('.navbtn').forEach(b => b.classList.toggle('on', b.dataset.nav === screen));
  running.stop?.(); running.stop = null;
  ({ plan: showPlan, rounds: showRounds, match: showMatch, finder: showFinder, setup: showSetup, players: showPlayers, utility: showUtility, reads: showReads, board: showBoard })[screen]();
}
document.querySelectorAll<HTMLButtonElement>('.navbtn').forEach(b => (b.onclick = () => nav(b.dataset.nav as Screen)));

// ---------- Setup ----------
async function showSetup() {
  let index: Index;
  try { index = await loadIndex(); }
  catch {
    app.replaceChildren(h(`<div class="empty">No drill data yet. Run <code>npm run prep</code> with the GRID data next to this folder (see README), then reload.</div>`));
    return;
  }
  const el = h(`<div class="screen setup">
    <section class="col"><h2>1 · Who is drilling</h2><div class="list" id="plist"></div>
      <div class="row"><input id="pname" placeholder="Player name"><select id="prole">${srs.ROLES.map(r => `<option>${r}</option>`).join('')}</select></div>
      <div class="row"><button class="ghost" id="padd">Add player</button></div>
      <p class="note">Progress is kept in this browser, per player and per opponent.</p></section>
    <section class="col"><h2>2 · Opponent</h2><input id="tsearch" placeholder="Search a team (try Sentinels, G2, Cloud9 for self-scouting)">
      <div class="list" id="tlist" style="margin-top:10px"></div></section>
    <section class="col"><h2>3 · Map and drills</h2><div id="mapside" class="note">Pick an opponent.</div></section>
  </div>`);
  app.replaceChildren(el);
  const plist = el.querySelector('#plist')!, tlist = el.querySelector('#tlist')!, side = el.querySelector('#mapside') as HTMLElement;

  const drawPlayers = () => {
    plist.replaceChildren(...srs.profiles().map(p => {
      const b = h(`<button class="item ${srs.current()?.id === p.id ? 'on' : ''}"><span>${esc(p.name)}</span><small>${esc(p.role)}</small></button>`);
      b.onclick = () => { srs.setCurrent(p.id); drawPlayers(); renderWho(); drawSide(); };
      return b;
    }));
    if (!srs.profiles().length) plist.append(h(`<p class="note">Add each player who will drill (and one for the coach).</p>`));
  };
  (el.querySelector('#padd') as HTMLButtonElement).onclick = () => {
    const name = (el.querySelector('#pname') as HTMLInputElement).value, role = (el.querySelector('#prole') as HTMLSelectElement).value;
    srs.addProfile(name, role); (el.querySelector('#pname') as HTMLInputElement).value = ''; drawPlayers(); renderWho(); drawSide();
  };

  const drawTeams = (q = '') => {
    const ql = q.toLowerCase();
    const teams = index.teams.filter(t => !ql || t.name.toLowerCase().includes(ql)).slice(0, 80);
    tlist.replaceChildren(...teams.map(t => {
      const b = h(`<button class="item ${sel.team === t.id ? 'on' : ''}"><span>${esc(t.name)}</span><small>${t.games} maps · ${esc(t.events.at(-1) ?? '')}</small></button>`);
      b.onclick = () => { sel.team = t.id; sel.map = ''; drawTeams(q); drawSide(); saveSel(); };
      return b;
    }));
  };
  (el.querySelector('#tsearch') as HTMLInputElement).oninput = e => drawTeams((e.target as HTMLInputElement).value);

  const drawSide = () => {
    const t = index.teams.find(x => x.id === sel.team);
    if (!t) return;
    const maps = Object.entries(t.maps).sort((a, b) => b[1].games - a[1].games);
    if (!t.maps[sel.map]) sel.map = maps[0]?.[0] ?? '';
    const m = t.maps[sel.map];
    side.className = '';
    side.innerHTML = `<div class="mappick">${maps.map(([k, v]) => `<button class="item ${k === sel.map ? 'on' : ''}" data-map="${k}"><span>${titleCase(k)}</span><small>${v.games}</small></button>`).join('')}</div>
      <div class="types">${(Object.keys(TYPE_INFO) as DrillType[]).map(k => `<label><input type="checkbox" data-type="${k}" ${sel.types.has(k) ? 'checked' : ''} ${m?.[k] ? '' : 'disabled'}>
        <span>${TYPE_INFO[k][0]}<br><small style="margin:0">${TYPE_INFO[k][1]}</small></span><small>${m?.[k] ?? 0}</small></label>`).join('')}</div>
      <p class="note">Built from the last ${m?.used ?? 0} games on ${titleCase(sel.map)} (of ${m?.games ?? 0}), latest ${m ? new Date(m.last).toLocaleDateString() : '-'}. Every answer is a real round.</p>
      <button class="cta" id="go" ${srs.current() ? '' : 'disabled'}>START 10 DRILLS</button>
      <div id="test"></div>
      ${srs.current() ? '' : '<p class="note">Pick or add a player first.</p>'}`;
    side.querySelectorAll<HTMLButtonElement>('[data-map]').forEach(b => (b.onclick = () => { sel.map = b.dataset.map!; drawSide(); saveSel(); }));
    side.querySelectorAll<HTMLInputElement>('[data-type]').forEach(c => (c.onchange = () => { c.checked ? sel.types.add(c.dataset.type as DrillType) : sel.types.delete(c.dataset.type as DrillType); saveSel(); }));
    (side.querySelector('#go') as HTMLButtonElement).onclick = () => startSession();
    drawTest(side.querySelector('#test')!, m?.held ?? 0);
  };
  drawPlayers(); drawTeams(); drawSide();
}

// ---------- Match-day test ----------
async function drawTest(box: Element, held: number) {
  const p = srs.current(); if (!p) return;
  if (!held) { box.innerHTML = '<p class="note">Match-day test: needs at least 3 games on this map.</p>'; return; }
  const deck = await loadDeck(sel.team, sel.map), ts = srs.tests(p.id, deck), since = ts[0] ? srs.reads(p.id).filter(r => r.deck === srs.deckKey(deck) && r.at > ts[0].at).length : 0;
  if (!box.isConnected || srs.current()?.id !== p.id) return;
  const score = (t: srs.TestResult) => `<b>${t.right} / ${t.of}</b>${t.modelOf ? ` <small>(model ${t.model} / ${t.modelOf})</small>` : ''}`;
  box.innerHTML = `<div class="card test"><div class="evid">MATCH-DAY TEST · THEIR LATEST ${held > 1 ? `${held} GAMES` : 'GAME'}, NEVER IN PRACTICE</div>
    ${ts.length ? `<div class="h">Before practice ${score(ts[0])}</div>` : '<div class="l">Take it before you practise, and again after. Different rounds each time, no answers shown, so the difference is what you learned.</div>'}
    ${ts[1] ? `<div class="h">After practice ${score(ts[1])}</div><div class="l">One player’s change of 3 or less can be luck. The coach board adds the roster up.</div>`
      : `<button class="ghost" id="take">${ts.length ? `Take the second test (${since} drill${since === 1 ? '' : 's'} practised since)` : 'Take the first test'}</button>`}</div>`;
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
  const p = srs.current(); if (!p) return;
  const [full, map] = await Promise.all([loadDeck(sel.team, sel.map), loadMap(sel.map)]), deck = practiceDeck(full);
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
  if (!sel.team || !sel.map) { app.replaceChildren(h(`<div class="empty">Pick an opponent and map on the Game plan screen first.</div>`)); return; }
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
      : '<p class="note">No match-day tests yet. Each player takes one before practising and one after, from the Practice screen.</p>'}
  </div>`);
  app.replaceChildren(el);
}

if (import.meta.env.MODE === 'demo') await import('./demo.ts');
renderWho();
nav('plan');
