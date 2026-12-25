// One drill: watch a real round, make the read at the pause, then see what happened, the habit and the model's read.
import { angDiff, fmtTime, nearest, titleCase, type Deck, type Drill, type MapData } from './data.ts';
import { abilityName, evidence, scoreAim, scoreClick, type Evidence } from './habits.ts';
import { COLORS, MapView } from './mapview.ts';
import { agentTag, playersAt, pose } from './replay.ts';
import { app, esc, h, pct, running } from './ui.ts';

export interface Result { drill: Drill; correct: boolean; pts: number; ev: Evidence; model: boolean | null; secs: number; guess?: string; farGuess?: number; farTruth?: number }

/** Was the model's own read of this drill right, by the same rule the player is scored on? Null where it makes no read. */
export function modelRight(d: Drill, map: MapData): boolean | null {
  const m = d.model; if (!m) return null;
  if (d.type === 'site' && m.p) return Object.entries(m.p).sort((a, b) => b[1] - a[1])[0][0] === d.answer.site;
  if (d.type === 'aim' && m.aim) return angDiff(m.aim.angle, d.answer.aim!) <= Math.PI / 6;
  if (d.type === 'next' && m.top?.length) { const b = m.top[0]; return b.name === d.answer.region || (map.callouts.length > 0 && Math.hypot(b.x - d.answer.x, b.y - d.answer.y) <= 700); }
  return null;
}

/** The model's strongest reasons in plain words: [when it counted for the pick, when it counted against]. */
const REASONS: Record<string, [string, string]> = {
  'league habit here': ['teams often go there on this map', 'teams rarely go there on this map'], 'team habit here': ['this team goes there more than most', 'this team goes there less than most'],
  'share of utility sent there': ['most of their utility went there', 'little of their utility went there'], 'amount of utility sent there': ['', ''],
  'latest utility went there': ['their latest utility went there', 'their latest utility went elsewhere'], 'players seen there': ['players showed up there', 'players showed up elsewhere'],
  'fights there': ['', ''], 'planted there last attack': ['', ''], 'utility there late in the round': ['', ''],
  'league habit from here': ['pros usually do this from here', 'pros rarely do this from here'], 'this agent’s habit': ['this agent does it more than most', 'this agent does it less than most'],
  'team’s habit': ['this team does it more than most', 'this team does it less than most'], 'player’s own habit': ['this player does it more than most', 'this player does it less than most'],
  'already heading there': ['they were already heading there', 'they were heading elsewhere'], 'how far away it is': ['it is close by', 'it is far away'],
  'teammates there': ['teammates are there', 'no teammates are there'], 'team utility just went there': ['their team just sent utility there', 'their team’s utility just went elsewhere'],
  'staying put': ['', ''], 'was standing still': ['they were standing still', ''],
};

function modelCard(d: Drill, right: boolean | null): string {
  const m = d.model; if (!m || right == null) return '';
  const mark = `<b style="color:${right ? 'var(--good)' : 'var(--bad)'}">${right ? '✓' : '✕'}</b>`, why = (m.why ?? []).filter(w => Math.abs(w.v) >= 0.1).map(w => ({ yes: w.v > 0, text: REASONS[w.name]?.[w.v > 0 ? 0 : 1] ?? w.name })).filter(w => w.text), pro = why.filter(w => w.yes).map(w => w.text), con = why.filter(w => !w.yes).map(w => w.text);
  const said = d.type === 'site' ? Object.entries(m.p!).sort((a, b) => b[1] - a[1]).map(([s, p]) => `${s} ${pct(p)}`).join(' · ')
    : d.type === 'next' ? m.top!.slice(0, 3).map(t => `${esc(t.name)} ${pct(t.p)}`).join(' · ') : `Blue fan on the map, ${pct(m.aim!.share)} sure`;
  return `<div class="card model"><div class="evid">THE MODEL ${mark}</div><div class="h">${said}</div>${pro.length ? `<div class="l">Why its first pick: ${esc(pro.join('; '))}.${con.length ? ` Against it: ${esc(con.join('; '))}.` : ''}</div>` : ''}<div class="l">It had only seen matches played before this one.</div></div>`;
}

/** What to expect of this habit next match, and how far the plain count overstates it. */
function nextMatch(ev: Evidence): string {
  const x = ev.next; if (!x) return '';
  const fades = x.k / x.n - x.p >= 0.1;
  return `<div class="nextline"><b>NEXT MATCH</b> ${x.p >= 0.35 ? `Expect ${esc(x.out)} about ${pct(x.p)} of the time.` : `No steady answer: even ${esc(x.out)}, the most common, only about ${pct(x.p)} of the time.`}${fades ? ` <small>The count alone says ${pct(x.k / x.n)} (${x.k} of ${x.n}), but counts like that have come out lower in the next match.</small>` : ''}</div>`;
}

/** test = the match-day test: no feedback, straight on to the next round. */
export function runDrill(deck: Deck, mapData: MapData, session: Drill[], idx: number, done: Result[], test = ''): Promise<Result | null> {
  return new Promise(resolve => {
    const d = session[idx], g = deck.games[d.game], ev = evidence(deck, d);
    const team = deck.team.name;
    const el = h(`<div class="screen drill">
      <div class="stage"><canvas></canvas>
        <div class="hud"><div class="clock" id="clock">1:40</div><span class="tag" id="phase">BUY PHASE</span>${test ? `<span class="tag">${esc(test)}</span>` : ''}</div>
        <div class="legend"><span><i style="background:${COLORS.them}"></i>${esc(team)}</span><span><i style="background:${COLORS.us}"></i>${esc(g.opp)}</span><span>✕ death</span><span>→ utility and aim</span>${d.type === 'aim' ? `<span>${esc(g.opp)} stay hidden until the reveal</span>` : d.type === 'site' ? `<span>Fog: ${esc(team)} show only when they use utility or fight, as in a real round</span>` : d.type === 'op' ? `<span>${esc(team)}'s defense stays hidden until the reveal</span>` : ''}</div>
      </div>
      <aside class="side">
        <div class="progress">${session.map((_, i) => `<span class="${i < done.length ? (test ? 'done' : done[i].correct ? 'ok' : 'no') : i === idx ? 'cur' : ''}"></span>`).join('')}</div>
        <div class="meta"><b>${esc(team)}</b> vs ${esc(g.opp)} · ${titleCase(deck.map)} · Round ${d.n}<br>
          ${d.side === 'atk' ? 'Attacking' : 'Defending'} · ${titleCase(d.econ)} buy (${esc(g.opp)}: ${d.oppEcon}) · ${esc(g.event)} · ${new Date(g.date).toLocaleDateString()}</div>
        <div id="panel"></div>
        ${!test && done.some(r => r.model != null) ? `<div class="vs">This session · you <b>${done.filter(r => r.model != null && r.correct).length}</b> · model <b>${done.filter(r => r.model).length}</b> of ${done.filter(r => r.model != null).length}</div>` : ''}
      </aside></div>`);
    app.replaceChildren(el);
    const canvas = el.querySelector('canvas')!, panel = el.querySelector('#panel') as HTMLElement;
    const clockEl = el.querySelector('#clock')!, phaseEl = el.querySelector('#phase')!;
    const view = new MapView(canvas, mapData);
    const onResize = () => { view.fit(); };
    window.addEventListener('resize', onResize);

    // Timeline: watch -> freeze (question) -> reveal (play on to the answer).
    const startT = d.type === 'trap' ? d.freeze : d.type === 'op' ? -5000 : d.type === 'site' ? Math.max(-6000, d.freeze - 24000) : Math.max(-6000, d.freeze - 9000);
    const endT = d.type === 'site' ? d.answer.t + 2500 : d.type === 'aim' ? d.answer.t + 1500 : d.type === 'next' ? d.answer.t + 200 : d.answer.t + 2000;
    const speed = d.type === 'site' ? 2.5 : 2;
    let t = startT, phase: 'watch' | 'ask' | 'reveal' | 'done' = 'watch', last = performance.now();
    let guess: { x: number; y: number } | null = null, guessSite = '', hover: { x: number; y: number } | null = null, askedAt = 0;
    let result: Result | null = null, raf = 0, alive = true;

    const holder = d.holder != null ? d.players[d.holder] : null;
    const question = d.type === 'site'
      ? `Which site do ${esc(team)} hit?<small>Paused at ${fmtTime(100000 - d.freeze)} on the round clock, before they commit. Keys 1 / 2 / 3.</small>`
      : d.type === 'next'
        ? `${esc(holder!.name)} (${titleCase(holder!.agent)}) just showed up at ${esc(d.answer.from!)}. Where will they be in 10 seconds?<small>The white ring. You see what the model sees. Click the map: within 7 m or the same callout counts.</small>`
      : d.type === 'aim'
        ? `${esc(holder!.name)} (${titleCase(holder!.agent)}) is at ${esc(d.answer.region)} and about to shoot. Which way?<small>The white ring. Point with the mouse and click: within 30° counts.</small>`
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
      const fog = d.type === 'site' && before, hideThem = d.type === 'op' && before, hideUs = d.type === 'aim' && before;
      // utility: last 3 s as aim arrows; placeables stay
      for (const c of d.casts) {
        if (c.t > showT) continue;
        const us = d.players[c.s]?.us, col = us ? COLORS.them : COLORS.us;
        if ((hideThem && us) || (hideUs && !us)) continue;
        const age = showT - c.t, keep = d.type === 'trap' && c.s === d.holder && c.ab === d.ability;
        if (age < 3000) view.arrow(c.x, c.y, c.dx, c.dy, col, 5, 1 - age / 3000);
        if (age < 3000 || (keep && phase === 'reveal')) {
          const [sx, sy] = view.toScreen(c.x, c.y);
          view.ctx.font = '600 10px Bahnschrift, sans-serif'; view.ctx.fillStyle = col; view.ctx.globalAlpha = Math.max(0.25, 1 - age / 3000);
          view.ctx.textAlign = 'left'; view.ctx.fillText(abilityName(c.ab), sx + 12, sy + 12); view.ctx.globalAlpha = 1;
        }
      }
      for (const k of d.kills) if (k.t <= showT && !(hideThem && k.t > d.freeze)) view.cross(k.vx, k.vy, d.players[k.v]?.us ? COLORS.them : COLORS.us, 6, { id: `p${k.v}`, t: showT, ago: showT - k.t });
      if (d.type === 'site' && showT >= d.answer.t) view.pin(d.answer.x, d.answer.y, COLORS.warn, 'SPIKE');
      // Before the answer nobody may start walking toward it, or turn to it.
      for (const p of playersAt(before ? { ...d, snaps: d.snaps.filter(q => (q[0] as number) <= d.freeze) } : d, showT, view.path)) {
        if (!p.alive) continue;
        const pl = d.players[p.s];
        if ((hideThem && pl.us) || (hideUs && !pl.us)) continue;
        if (fog && pl.us) {
          let seen: { t: number; x: number; y: number } | null = null;
          for (const c of d.casts) if (c.s === p.s && c.t <= showT && c.t >= 0 && (!seen || c.t > seen.t)) seen = { t: c.t, x: c.x, y: c.y };
          for (const k of d.kills) {
            if (k.t > showT || (seen && k.t <= seen.t)) continue;
            if (k.k === p.s) seen = { t: k.t, x: k.kx, y: k.ky };
          }
          for (const q of d.shots ?? []) if (q.s === p.s && q.t <= showT && (!seen || q.t > seen.t)) seen = { t: q.t, x: q.x, y: q.y };
          if (!seen || showT - seen.t > 2500) continue;
          view.dot(seen.x, seen.y, COLORS.them, agentTag(pl.agent), { id: `p${p.s}`, t: showT, alpha: 1 - (showT - seen.t) / 2500 });
          continue;
        }
        view.dot(p.x, p.y, pl.us ? COLORS.them : COLORS.us, agentTag(pl.agent), { ...(before ? { id: `p${p.s}`, t: showT } : pose(d, p.s, showT)), dim: (!pl.us && !fog && !hideThem) || (d.type === 'next' && pl.us && p.s !== d.holder), ring: p.s === d.holder ? '#fff' : undefined });
      }
      if (phase === 'reveal' || phase === 'done') {
        if (phase === 'done') view.heat(ev.points, COLORS.accent);
        if (d.type === 'aim') {
          for (const q of d.past ?? []) view.line(q[0], q[1], q[2], q[3], COLORS.accent, 1, 0.35);
          if (d.model?.aim) view.wedge(d.answer.x, d.answer.y, d.model.aim.angle, 30, 14, COLORS.accent, 0.22);
          view.line(d.answer.x, d.answer.y, d.answer.vx!, d.answer.vy!, COLORS.good, 3, 1, true);
        } else if (d.type !== 'site') {
          if (d.type === 'next') {
            for (const m of (d.model?.top ?? []).slice(0, 3)) view.chance(m.x, m.y, m.p, m.name, COLORS.accent);
            const best = d.model?.top?.[0]; if (best && d.model?.aim) view.wedge(best.x, best.y, d.model.aim.angle, 30, 9, COLORS.accent, 0.2);
            view.line(d.answer.fx!, d.answer.fy!, d.answer.x, d.answer.y, COLORS.good, 2, 0.8, true);
          }
          view.pin(d.answer.x, d.answer.y, COLORS.good, d.answer.region);
          if (guess) {
            const [a, b] = view.toScreen(guess.x, guess.y), [c2, d2] = view.toScreen(d.answer.x, d.answer.y);
            view.ctx.setLineDash([5, 5]); view.ctx.strokeStyle = COLORS.warn; view.ctx.lineWidth = 1.5;
            view.ctx.beginPath(); view.ctx.moveTo(a, b); view.ctx.lineTo(c2, d2); view.ctx.stroke(); view.ctx.setLineDash([]);
          }
        }
      }
      if (d.type === 'aim' && (guess ?? hover)) {
        const q = (guess ?? hover)!, a = Math.atan2(q.y - d.answer.y, q.x - d.answer.x), at = playersAt(d, d.freeze).find(p => p.s === d.holder) ?? d.answer;
        view.line(at.x, at.y, at.x + Math.cos(a) * 1200, at.y + Math.sin(a) * 1200, COLORS.warn, guess ? 3 : 2, guess ? 1 : 0.6, true);
      } else if (guess) view.pin(guess.x, guess.y, COLORS.warn, 'YOU');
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
      phase = 'ask'; askedAt = performance.now(); hover = null;
      panel.innerHTML = `<div class="q">${question}</div>` + (d.type === 'site'
        ? `<div class="answers">${sites.map((s, i) => `<button data-site="${s}">${s}<div class="kbd">${i + 1}</div></button>`).join('')}</div>`
        : d.type === 'aim' ? '' : `<p class="note">Your pick shows as YOU on the map.</p>`) + `<button class="ghost" id="replay">Watch again (R)</button>`;
      panel.querySelectorAll<HTMLButtonElement>('[data-site]').forEach(b => (b.onclick = () => answerSite(b.dataset.site!)));
      (panel.querySelector('#replay') as HTMLButtonElement).onclick = () => { t = startT; phase = 'watch'; panel.innerHTML = '<p class="note">Watching again…</p>'; };
      canvas.classList.toggle('picking', d.type !== 'site');
    };

    const answerSite = (s: string) => {
      if (phase !== 'ask') return;
      guessSite = s;
      const correct = s === d.answer.site;
      result = { drill: d, correct, pts: correct ? 100 : 0, ev, model: modelRight(d, mapData), secs: secs(), guess: s };
      panel.querySelectorAll<HTMLButtonElement>('[data-site]').forEach(b => { b.disabled = true; if (b.dataset.site === s) b.classList.add('pick'); });
      reveal();
    };
    /** Play on to the answer, or in a test move on without saying anything. */
    const reveal = () => { if (test) { phase = 'done'; next(); } else phase = 'reveal'; };
    const secs = () => +((performance.now() - askedAt) / 1000).toFixed(1);
    canvas.onmousemove = (e: MouseEvent) => {
      if (phase !== 'ask' || d.type !== 'aim') return;
      const r = canvas.getBoundingClientRect(), [x, y] = view.toWorld(e.clientX - r.left, e.clientY - r.top); hover = { x, y };
    };
    canvas.onclick = (e: MouseEvent) => {
      if (phase !== 'ask' || d.type === 'site') return;
      const r = canvas.getBoundingClientRect();
      const [x, y] = view.toWorld(e.clientX - r.left, e.clientY - r.top);
      guess = { x, y };
      if (d.type === 'aim') {
        const sc = scoreAim(angDiff(Math.atan2(y - d.answer.y, x - d.answer.x), d.answer.aim!));
        result = { drill: d, correct: sc.correct, pts: sc.pts, ev, model: modelRight(d, mapData), secs: secs() };
        canvas.classList.remove('picking'); reveal(); return;
      }
      const distM = Math.hypot(x - d.answer.x, y - d.answer.y) / 100;
      const same = mapData.callouts.length ? nearest(mapData.callouts, x, y).name === d.answer.region : false;
      const sc = scoreClick(distM, same);
      result = { drill: d, correct: sc.correct, pts: sc.pts, ev, model: modelRight(d, mapData), secs: secs(),
        ...(d.type === 'next' ? { farGuess: Math.hypot(x - d.answer.fx!, y - d.answer.fy!) / 100, farTruth: Math.hypot(d.answer.x - d.answer.fx!, d.answer.y - d.answer.fy!) / 100 } : {}) };
      canvas.classList.remove('picking');
      reveal();
    };

    const finish = () => {
      phase = 'done';
      const r = result!;
      let verdict: string;
      if (d.type === 'site') {
        verdict = (r.correct ? `<div class="verdict ok">Read it. ${d.answer.site} site.</div>` : `<div class="verdict no">They went ${d.answer.site}.</div>`) + (d.plan ? `<div class="meta">Their strategy: <b>${esc(d.plan)}</b></div>` : '');
        panel.querySelectorAll<HTMLButtonElement>('[data-site]').forEach(b => {
          if (b.dataset.site === d.answer.site) b.classList.add('right');
          else if (b.dataset.site === guessSite) b.classList.add('wrong');
        });
      } else if (d.type === 'aim') {
        const deg = Math.round((angDiff(Math.atan2(guess!.y - d.answer.y, guess!.x - d.answer.x), d.answer.aim!) * 180) / Math.PI);
        verdict = `<div class="verdict ${r.correct ? 'ok' : r.pts > 40 ? 'close' : 'no'}">${r.correct ? 'Read it.' : r.pts > 40 ? 'Close.' : 'Missed.'} ${deg}° off · ${r.pts} pts</div>
          <div class="meta">Shot at someone in <b>${esc(d.answer.at!)}</b> with the ${titleCase(d.answer.gun!)}.</div>`;
      } else {
        const distM = Math.round(Math.hypot(guess!.x - d.answer.x, guess!.y - d.answer.y) / 100);
        verdict = `<div class="verdict ${r.correct ? 'ok' : r.pts > 30 ? 'close' : 'no'}">${r.correct ? 'Read it.' : r.pts > 30 ? 'Close.' : 'Missed.'} ${distM} m off · ${r.pts} pts</div>
          <div class="meta">Answer: <b>${esc(d.answer.region)}</b>${d.type === 'op' ? ` · ${d.answer.how === 'held' ? 'held there at' : d.answer.how === 'kill' ? 'got a kill at' : 'died there at'} ${fmtTime(100000 - d.answer.t)}` : d.type === 'next' ? (d.answer.region === d.answer.from ? ' · stayed around the same spot' : ` · moved ${Math.round(Math.hypot(d.answer.x - d.answer.fx!, d.answer.y - d.answer.fy!) / 100)} m`) : d.answer.t < 0 ? ' · set during the buy phase' : ''}</div>`;
      }
      const max = Math.max(...ev.bars.map(b => b.n), 1);
      panel.innerHTML = (d.type === 'site' ? panel.innerHTML.replace(/<button class="ghost" id="replay">.*?<\/button>/, '') : '') + verdict + `
        <div class="card"><div class="evid">${d.type === 'next' ? `THEIR PAST · ${ev.total} MOMENT${ev.total === 1 ? '' : 'S'}` : d.type === 'aim' ? `THEIR PAST · ${ev.total} FIGHT${ev.total === 1 ? '' : 'S'}` : `THE HABIT · ${ev.total} ROUNDS`}</div><div class="h">${esc(ev.headline)}</div>${nextMatch(ev)}
          <div class="bars">${ev.bars.map(b => `<div class="bar ${b.hit ? 'hit' : ''}"><span>${esc(b.label)}</span><div class="track"><div class="fill" style="width:${(100 * b.n) / max}%"></div></div><span class="n">${b.n} / ${ev.total}</span></div>`).join('')}</div>
          ${ev.lines.map(l => `<div class="l">${esc(l)}</div>`).join('')}
          <div class="l">${d.type === 'aim' ? 'Thin lines: earlier fights from there. Blue fan: the model. Green: this shot.' : d.type === 'next' ? 'Glow: where they were 10 s after being here before. Rings: the model.' : 'Glow on the map: where it happened in each of those rounds.'}</div></div>${modelCard(d, r.model)}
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
    running.stop = () => { cleanup(); resolve(null); };
    panel.innerHTML = `<div class="q">Watch ${esc(team)} play this round.<small>${d.type === 'trap' ? 'Their setup before the barriers drop.' : d.type === 'next' || d.type === 'aim' ? `Keep your eye on ${esc(holder!.name)}, ringed in white.` : 'It pauses before the moment that gives it away.'}</small></div>`;
    if (d.type === 'trap') { t = d.freeze; ask(); }
    raf = requestAnimationFrame(tick);
    (window as any).__drill = { d, get phase() { return phase; }, get t() { return t; }, answer: () => d.answer, view, skip: () => { if (phase === 'watch') t = d.freeze - 1; else if (phase === 'reveal') t = endT - 1; } };
  });
}

