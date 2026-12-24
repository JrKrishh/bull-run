// Read the Round: screens (setup, drill, summary, coach board) and the drill loop.
import { fmtTime, loadDeck, loadIndex, loadMap, nearest, titleCase, type Deck, type Drill, type DrillType, type Index } from './data.ts';
import { abilityName, evidence, scoreClick, type Evidence } from './habits.ts';
import { COLORS, MapView } from './mapview.ts';
import { agentTag, playersAt } from './replay.ts';
import * as srs from './srs.ts';

const app = document.getElementById('app')!;
const h = (html: string) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild as HTMLElement; };
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
let stopLoop: (() => void) | null = null;

const sel = { team: '' as string, map: '' as string, types: new Set<DrillType>(['site', 'op', 'trap']) };
const TYPE_INFO: Record<DrillType, [string, string]> = {
  site: ['Which site?', 'Their attack, frozen before they commit'],
  op: ['Where is their Operator?', 'Their defense: where the Op takes its first fight'],
  trap: ['Where is the trap?', 'Their sentinel utility, set before the round'],
};

function renderWho() {
  const p = srs.current();
  document.getElementById('who')!.innerHTML = p ? `Drilling as <b>${esc(p.name)}</b> · ${esc(p.role)}` : 'No player picked';
}
function nav(screen: 'setup' | 'board') {
  document.querySelectorAll<HTMLButtonElement>('.navbtn').forEach(b => b.classList.toggle('on', b.dataset.nav === screen));
  stopLoop?.(); stopLoop = null;
  screen === 'setup' ? showSetup() : showBoard();
}
document.querySelectorAll<HTMLButtonElement>('.navbtn').forEach(b => (b.onclick = () => nav(b.dataset.nav as 'setup' | 'board')));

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
    <section class="col"><h2>2 · Opponent to scout</h2><input id="tsearch" placeholder="Search a team (try Sentinels, G2, Cloud9 for self-scouting)">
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
      b.onclick = () => { sel.team = t.id; sel.map = ''; drawTeams(q); drawSide(); };
      return b;
    }));
  };
  (el.querySelector('#tsearch') as HTMLInputElement).oninput = e => drawTeams((e.target as HTMLInputElement).value);

  const drawSide = () => {
    const t = index.teams.find(x => x.id === sel.team);
    if (!t) return;
    const maps = Object.entries(t.maps).sort((a, b) => b[1].games - a[1].games);
    if (!sel.map) sel.map = maps[0]?.[0] ?? '';
    const m = t.maps[sel.map];
    side.className = '';
    side.innerHTML = `<div class="mappick">${maps.map(([k, v]) => `<button class="item ${k === sel.map ? 'on' : ''}" data-map="${k}"><span>${titleCase(k)}</span><small>${v.games}</small></button>`).join('')}</div>
      <div class="types">${(Object.keys(TYPE_INFO) as DrillType[]).map(k => `<label><input type="checkbox" data-type="${k}" ${sel.types.has(k) ? 'checked' : ''} ${m?.[k] ? '' : 'disabled'}>
        <span>${TYPE_INFO[k][0]}<br><small style="margin:0">${TYPE_INFO[k][1]}</small></span><small>${m?.[k] ?? 0}</small></label>`).join('')}</div>
      <p class="note">Built from the last ${m?.used ?? 0} games on ${titleCase(sel.map)} (of ${m?.games ?? 0}), latest ${m ? new Date(m.last).toLocaleDateString() : '-'}. Every answer is a real round.</p>
      <button class="cta" id="go" ${srs.current() ? '' : 'disabled'}>START 10 DRILLS</button>
      ${srs.current() ? '' : '<p class="note">Pick or add a player first.</p>'}`;
    side.querySelectorAll<HTMLButtonElement>('[data-map]').forEach(b => (b.onclick = () => { sel.map = b.dataset.map!; drawSide(); }));
    side.querySelectorAll<HTMLInputElement>('[data-type]').forEach(c => (c.onchange = () => { c.checked ? sel.types.add(c.dataset.type as DrillType) : sel.types.delete(c.dataset.type as DrillType); }));
    (side.querySelector('#go') as HTMLButtonElement).onclick = () => startSession();
  };
  drawPlayers(); drawTeams(); drawSide();
}

// ---------- Drill session ----------
interface Result { drill: Drill; correct: boolean; pts: number; ev: Evidence }

async function startSession() {
  const p = srs.current(); if (!p) return;
  const [deck, map] = await Promise.all([loadDeck(sel.team, sel.map), loadMap(sel.map)]);
  const types = [...sel.types].filter(t => srs.typesFor(p.role).includes(t) || p.role === 'Coach' || p.role === 'IGL');
  const session = srs.buildSession(deck, p.id, types.length ? types : [...sel.types]);
  if (!session.length) { alert('No drills of those kinds for this team and map.'); return; }
  const results: Result[] = [];
  for (let i = 0; i < session.length; i++) {
    const r = await runDrill(deck, map, session, i, results);
    if (!r) return; // left the screen
    results.push(r);
    srs.record(p.id, deck, r.ev.key, r.correct);
  }
  showSummary(deck, results);
}

function runDrill(deck: Deck, mapData: Awaited<ReturnType<typeof loadMap>>, session: Drill[], idx: number, done: Result[]): Promise<Result | null> {
  return new Promise(resolve => {
    const d = session[idx], g = deck.games[d.game], ev = evidence(deck, d);
    const team = deck.team.name;
    const el = h(`<div class="screen drill">
      <div class="stage"><canvas></canvas>
        <div class="hud"><div class="clock" id="clock">1:40</div><span class="tag" id="phase">BUY PHASE</span></div>
        <div class="legend"><span><i style="background:${COLORS.them}"></i>${esc(team)}</span><span><i style="background:${COLORS.us}"></i>${esc(g.opp)}</span><span>✕ death</span><span>→ utility and aim</span>${d.type === 'site' ? `<span>Fog: ${esc(team)} show only when they use utility or fight, as in a real round</span>` : d.type === 'op' ? `<span>${esc(team)}'s defense stays hidden until the reveal</span>` : ''}</div>
      </div>
      <aside class="side">
        <div class="progress">${session.map((_, i) => `<span class="${i < done.length ? (done[i].correct ? 'ok' : 'no') : i === idx ? 'cur' : ''}"></span>`).join('')}</div>
        <div class="meta"><b>${esc(team)}</b> vs ${esc(g.opp)} · ${titleCase(deck.map)} · Round ${d.n}<br>
          ${d.side === 'atk' ? 'Attacking' : 'Defending'} · ${titleCase(d.econ)} buy (${esc(g.opp)}: ${d.oppEcon}) · ${esc(g.event)} · ${new Date(g.date).toLocaleDateString()}</div>
        <div id="panel"></div>
      </aside></div>`);
    app.replaceChildren(el);
    const canvas = el.querySelector('canvas')!, panel = el.querySelector('#panel') as HTMLElement;
    const clockEl = el.querySelector('#clock')!, phaseEl = el.querySelector('#phase')!;
    const view = new MapView(canvas, mapData);
    const onResize = () => { view.fit(); };
    window.addEventListener('resize', onResize);

    // Timeline: watch -> freeze (question) -> reveal (play on to the answer).
    const startT = d.type === 'trap' ? d.freeze : d.type === 'op' ? -5000 : Math.max(-6000, d.freeze - 24000);
    const endT = d.type === 'site' ? d.answer.t + 2500 : d.answer.t + 2000;
    const speed = d.type === 'site' ? 2.5 : 2;
    let t = startT, phase: 'watch' | 'ask' | 'reveal' | 'done' = 'watch', last = performance.now();
    let guess: { x: number; y: number } | null = null, guessSite = '';
    let result: Result | null = null, raf = 0, alive = true;

    const holder = d.holder != null ? d.players[d.holder] : null;
    const question = d.type === 'site'
      ? `Which site do ${esc(team)} hit?<small>Paused at ${fmtTime(100000 - d.freeze)} on the round clock, before they commit. Keys 1 / 2 / 3.</small>`
      : d.type === 'op'
        ? `${esc(team)} have the Operator on ${esc(holder!.name)} (${titleCase(holder!.agent)}). Where does it take its first fight?<small>Their setup is hidden, as it would be for you. Click the map: within 7 m or the same callout counts.</small>`
        : `Before the round: where does ${esc(holder!.name)} (${titleCase(holder!.agent)}) set the ${abilityName(d.ability)}?<small>Click the map. Within 7 m or the same callout counts.</small>`;
    const sites = [...new Set(mapData.callouts.filter(c => / Site$/.test(c.name)).map(c => c.sup))].sort();

    const draw = () => {
      view.drawBase();
      const showT = phase === 'ask' ? d.freeze : t;
      // Fog of war before the reveal, like a real round: on attack reads you see their players only when they use
      // utility or fight; on Operator reads their defense is hidden completely (attackers don't see the setup).
      const before = phase === 'watch' || phase === 'ask';
      const fog = d.type === 'site' && before, hideThem = d.type === 'op' && before;
      // utility: last 3 s as aim arrows; placeables stay
      for (const c of d.casts) {
        if (c.t > showT) continue;
        const us = d.players[c.s]?.us, col = us ? COLORS.them : COLORS.us;
        if (hideThem && us) continue;
        const age = showT - c.t, keep = d.type === 'trap' && c.s === d.holder && c.ab === d.ability;
        if (age < 3000) view.arrow(c.x, c.y, c.dx, c.dy, col, 5, 1 - age / 3000);
        if (age < 3000 || (keep && phase === 'reveal')) {
          const [sx, sy] = view.toScreen(c.x, c.y);
          view.ctx.font = '600 10px Bahnschrift, sans-serif'; view.ctx.fillStyle = col; view.ctx.globalAlpha = Math.max(0.25, 1 - age / 3000);
          view.ctx.textAlign = 'left'; view.ctx.fillText(abilityName(c.ab), sx + 12, sy + 12); view.ctx.globalAlpha = 1;
        }
      }
      for (const k of d.kills) if (k.t <= showT && !(hideThem && k.t > d.freeze)) view.cross(k.vx, k.vy, d.players[k.v]?.us ? COLORS.them : COLORS.us);
      if (d.type === 'site' && showT >= d.answer.t) view.pin(d.answer.x, d.answer.y, COLORS.warn, 'SPIKE');
      for (const p of playersAt(d, showT)) {
        if (!p.alive) continue;
        const pl = d.players[p.s];
        if (hideThem && pl.us) continue;
        if (fog && pl.us) {
          let seen: { t: number; x: number; y: number } | null = null;
          for (const c of d.casts) if (c.s === p.s && c.t <= showT && c.t >= 0 && (!seen || c.t > seen.t)) seen = { t: c.t, x: c.x, y: c.y };
          for (const k of d.kills) {
            if (k.t > showT || (seen && k.t <= seen.t)) continue;
            if (k.k === p.s) seen = { t: k.t, x: k.kx, y: k.ky };
          }
          if (!seen || showT - seen.t > 2500) continue;
          view.dot(seen.x, seen.y, COLORS.them, agentTag(pl.agent), { alpha: 1 - (showT - seen.t) / 2500 });
          continue;
        }
        view.dot(p.x, p.y, pl.us ? COLORS.them : COLORS.us, agentTag(pl.agent), { dim: !pl.us && !fog && !hideThem, ring: p.s === d.holder ? '#fff' : undefined });
      }
      if (phase === 'reveal' || phase === 'done') {
        if (phase === 'done') view.heat(ev.points, COLORS.accent);
        if (d.type !== 'site') {
          view.pin(d.answer.x, d.answer.y, COLORS.good, d.answer.region);
          if (guess) {
            const [a, b] = view.toScreen(guess.x, guess.y), [c2, d2] = view.toScreen(d.answer.x, d.answer.y);
            view.ctx.setLineDash([5, 5]); view.ctx.strokeStyle = COLORS.warn; view.ctx.lineWidth = 1.5;
            view.ctx.beginPath(); view.ctx.moveTo(a, b); view.ctx.lineTo(c2, d2); view.ctx.stroke(); view.ctx.setLineDash([]);
          }
        }
      }
      if (guess) view.pin(guess.x, guess.y, COLORS.warn, 'YOU');
      clockEl.textContent = showT < 0 ? fmtTime(-showT) : fmtTime(100000 - showT);
      phaseEl.textContent = phase === 'ask' ? 'PAUSED · YOUR READ' : showT < 0 ? 'BUY PHASE' : phase === 'watch' ? 'LIVE' : 'REVEAL';
      phaseEl.className = `tag ${phase === 'ask' ? 'freeze' : showT >= 0 ? 'live' : ''}`;
    };

    const tick = (now: number) => {
      if (!alive) return;
      const dt = Math.min(250, now - last); last = now;
      if (phase === 'watch') { t += dt * speed; if (t >= d.freeze) { t = d.freeze; ask(); } }
      else if (phase === 'reveal') { t += dt * speed * 1.4; if (t >= endT) { t = endT; finish(); } }
      draw();
      raf = requestAnimationFrame(tick);
    };

    const ask = () => {
      phase = 'ask';
      panel.innerHTML = `<div class="q">${question}</div>` + (d.type === 'site'
        ? `<div class="answers">${sites.map((s, i) => `<button data-site="${s}">${s}<div class="kbd">${i + 1}</div></button>`).join('')}</div>`
        : `<p class="note">Your pick shows as YOU on the map.</p>`) + `<button class="ghost" id="replay">Watch again (R)</button>`;
      panel.querySelectorAll<HTMLButtonElement>('[data-site]').forEach(b => (b.onclick = () => answerSite(b.dataset.site!)));
      (panel.querySelector('#replay') as HTMLButtonElement).onclick = () => { t = startT; phase = 'watch'; panel.innerHTML = '<p class="note">Watching again…</p>'; };
      canvas.classList.toggle('picking', d.type !== 'site');
    };

    const answerSite = (s: string) => {
      if (phase !== 'ask') return;
      guessSite = s;
      const correct = s === d.answer.site;
      result = { drill: d, correct, pts: correct ? 100 : 0, ev };
      panel.querySelectorAll<HTMLButtonElement>('[data-site]').forEach(b => { b.disabled = true; if (b.dataset.site === s) b.classList.add('pick'); });
      phase = 'reveal';
    };
    canvas.onclick = (e: MouseEvent) => {
      if (phase !== 'ask' || d.type === 'site') return;
      const r = canvas.getBoundingClientRect();
      const [x, y] = view.toWorld(e.clientX - r.left, e.clientY - r.top);
      guess = { x, y };
      const distM = Math.hypot(x - d.answer.x, y - d.answer.y) / 100;
      const same = mapData.callouts.length ? nearest(mapData.callouts, x, y).name === d.answer.region : false;
      const sc = scoreClick(distM, same);
      result = { drill: d, correct: sc.correct, pts: sc.pts, ev };
      canvas.classList.remove('picking');
      phase = 'reveal';
    };

    const finish = () => {
      phase = 'done';
      const r = result!;
      let verdict: string;
      if (d.type === 'site') {
        verdict = r.correct ? `<div class="verdict ok">Read it. ${d.answer.site} site.</div>` : `<div class="verdict no">They went ${d.answer.site}.</div>`;
        panel.querySelectorAll<HTMLButtonElement>('[data-site]').forEach(b => {
          if (b.dataset.site === d.answer.site) b.classList.add('right');
          else if (b.dataset.site === guessSite) b.classList.add('wrong');
        });
      } else {
        const distM = Math.round(Math.hypot(guess!.x - d.answer.x, guess!.y - d.answer.y) / 100);
        verdict = `<div class="verdict ${r.correct ? 'ok' : r.pts > 30 ? 'close' : 'no'}">${r.correct ? 'Read it.' : r.pts > 30 ? 'Close.' : 'Missed.'} ${distM} m off · ${r.pts} pts</div>
          <div class="meta">Answer: <b>${esc(d.answer.region)}</b>${d.type === 'op' ? ` · ${d.answer.how === 'held' ? 'held there at' : d.answer.how === 'kill' ? 'got a kill at' : 'died there at'} ${fmtTime(100000 - d.answer.t)}` : d.answer.t < 0 ? ' · set during the buy phase' : ''}</div>`;
      }
      const max = Math.max(...ev.bars.map(b => b.n), 1);
      panel.innerHTML = (d.type === 'site' ? panel.innerHTML.replace(/<button class="ghost" id="replay">.*?<\/button>/, '') : '') + verdict + `
        <div class="card"><div class="evid">THE HABIT · ${ev.total} ROUNDS</div><div class="h">${esc(ev.headline)}</div>
          <div class="bars">${ev.bars.map(b => `<div class="bar ${b.hit ? 'hit' : ''}"><span>${esc(b.label)}</span><div class="track"><div class="fill" style="width:${(100 * b.n) / max}%"></div></div><span class="n">${b.n} / ${ev.total}</span></div>`).join('')}</div>
          ${ev.lines.map(l => `<div class="l">${esc(l)}</div>`).join('')}
          <div class="l">Glow on the map: where it happened in each of those rounds.</div></div>
        <button class="cta" id="next">${idx + 1 < session.length ? 'NEXT DRILL' : 'SEE RESULTS'} (Enter)</button>`;
      (panel.querySelector('#next') as HTMLButtonElement).onclick = next;
    };
    const next = () => { if (phase !== 'done') return; cleanup(); resolve(result); };

    const onKey = (e: KeyboardEvent) => {
      if (phase === 'ask' && d.type === 'site' && /^[1-3]$/.test(e.key)) { const s = sites[Number(e.key) - 1]; if (s) answerSite(s); }
      if (phase === 'ask' && e.key.toLowerCase() === 'r') (panel.querySelector('#replay') as HTMLButtonElement)?.click();
      if (phase === 'done' && (e.key === 'Enter' || e.key === ' ')) next();
    };
    window.addEventListener('keydown', onKey);
    const cleanup = () => { alive = false; cancelAnimationFrame(raf); window.removeEventListener('keydown', onKey); window.removeEventListener('resize', onResize); };
    stopLoop = () => { cleanup(); resolve(null); };
    panel.innerHTML = `<div class="q">Watch ${esc(team)} play this round.<small>${d.type === 'trap' ? 'Their setup before the barriers drop.' : 'It pauses before the moment that gives it away.'}</small></div>`;
    if (d.type === 'trap') { t = d.freeze; ask(); }
    raf = requestAnimationFrame(tick);
    (window as any).__drill = { d, get phase() { return phase; }, get t() { return t; }, answer: () => d.answer, view, skip: () => { if (phase === 'watch') t = d.freeze - 1; else if (phase === 'reveal') t = endT - 1; } };
  });
}

function showSummary(deck: Deck, results: Result[]) {
  const right = results.filter(r => r.correct).length;
  const el = h(`<div class="screen summary">
    <div class="evid">YOUR READ ON ${esc(deck.team.name.toUpperCase())} · ${titleCase(deck.map).toUpperCase()}</div>
    <div class="big">${right} / ${results.length}</div>
    <p class="note">Missed habits come back sooner next session; habits you read right come back less often.</p>
    <table><tr><th>#</th><th>Drill</th><th>Round</th><th>Result</th><th>Habit</th></tr>
      ${results.map((r, i) => `<tr><td>${i + 1}</td><td>${TYPE_INFO[r.drill.type][0]}</td><td>${r.drill.n}</td>
        <td class="c" style="color:${r.correct ? 'var(--good)' : 'var(--bad)'}">${r.correct ? '✓' : '✕'} ${r.drill.type === 'site' ? '' : r.pts}</td><td class="hab">${esc(r.ev.label)}</td></tr>`).join('')}
    </table>
    <div class="row" style="max-width:520px;margin-top:18px"><button class="cta" id="again">DRILL AGAIN</button><button class="ghost" id="board">Coach board</button></div>
  </div>`);
  app.replaceChildren(el);
  (el.querySelector('#again') as HTMLButtonElement).onclick = () => startSession();
  (el.querySelector('#board') as HTMLButtonElement).onclick = () => nav('board');
}

// ---------- Coach board ----------
async function showBoard() {
  if (!sel.team || !sel.map) { app.replaceChildren(h(`<div class="empty">Pick an opponent and map on the Drill screen first.</div>`)); return; }
  const deck = await loadDeck(sel.team, sel.map);
  // The habits worth knowing: the most common pattern per drill type, with their round counts.
  const habits = new Map<string, { ev: Evidence; n: number; type: DrillType }>();
  for (const d of deck.drills) {
    const ev = evidence(deck, d);
    const cur = habits.get(ev.key);
    if (cur) cur.n++; else habits.set(ev.key, { ev, n: 1, type: d.type });
  }
  const top = [...habits.values()].sort((a, b) => b.n - a.n).slice(0, 14);
  const ps = srs.profiles();
  const el = h(`<div class="screen board">
    <div class="evid">COACH BOARD · ${esc(deck.team.name.toUpperCase())} · ${titleCase(deck.map).toUpperCase()} · ${deck.games.length} GAMES, ${deck.rounds.atk + deck.rounds.def} ROUNDS</div>
    <h2 style="margin:6px 0 16px">Who has learned ${esc(deck.team.name)}'s habits</h2>
    ${ps.length ? '' : '<p class="note">No players yet.</p>'}
    <table><tr><th>Habit (with the rounds behind it)</th>${ps.map(p => `<th>${esc(p.name)}<br><small>${esc(p.role)}</small></th>`).join('')}</tr>
      ${top.map(({ ev }) => `<tr><td class="hab">${esc(ev.label)}</td>${ps.map(p => {
        const s = srs.stats(p.id, deck)[ev.key];
        if (!s) return '<td class="c" style="color:var(--dim)">-</td>';
        const pc = Math.round((100 * s.right) / s.seen), col = s.box >= 3 ? 'var(--good)' : pc >= 50 ? 'var(--warn)' : 'var(--bad)';
        return `<td class="c" style="color:${col}">${s.right}/${s.seen}${s.box >= 3 ? ' ✓' : ''}</td>`;
      }).join('')}</tr>`).join('')}
    </table>
    <p class="note" style="margin-top:14px">✓ = read correctly enough times in a row to count as learned (box 3 of 5). Green: learned · yellow: getting there · red: keeps missing it.</p>
  </div>`);
  app.replaceChildren(el);
}

renderWho();
nav('setup');
