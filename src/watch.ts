// Watch the rounds behind a piece of evidence: the real rounds, seen from above, one after another, everything visible.
import { fmtTime, loadGame, nearest, titleCase, type Deck, type GameFile } from './data.ts';
import type { Evidence } from './gameplan.ts';
type Shown = Pick<Evidence, 'key' | 'group' | 'text' | 'spot'> & { seen?: (readonly [number, number, number, number, number?])[]; marks?: { x: number; y: number }[] };
/** Whose rounds: one team's, or a different team's in each game. */
type From = { team: Deck['team']; games: (Pick<Deck['games'][number], 'seriesId' | 'gameNumber' | 'date' | 'opp'> & { team?: Deck['team'] })[] };
import { abilityName } from './habits.ts';
import { COLORS, type MapView } from './mapview.ts';
import { agentTag, over, part, playersAt, pose, trails, whoIn } from './replay.ts';
import { esc, h } from './ui.ts';

/** One moment of a real round, both teams: abilities, shots, deaths, the spike, everybody and their trails. color: the team it is about; who: a player to ring. */
export function drawRound(view: MapView, now: { players: { name: string; agent: string; us: boolean }[]; r: GameFile['rounds'][number] }, t: number, color: string, who = '') {
  const { r, players } = now, other = color === COLORS.accent ? COLORS.them : COLORS.us;
  for (const c of r.casts) { const age = t - c.t; if (age < 0 || age > 3000 || c.sl === 'PASSIVE') continue; const col = players[c.s]?.us ? color : other; view.arrow(c.x, c.y, c.dx, c.dy, col, 5, 1 - age / 3000); if (players[c.s]?.us) { const [x, y] = view.toScreen(c.x, c.y); view.note(x + 12, y + 12, abilityName(c.ab), col, Math.max(0.25, 1 - age / 3000)); } }
  for (const k of r.kills) if (k.t <= t) view.cross(k.vx, k.vy, players[k.v]?.us ? color : other, 5, { id: `p${k.v}`, t, ago: t - k.t });
  for (const x of r.hits) { const a = t - x.t; if (a >= 0 && a < 220) view.shot(x.ax, x.ay, x.vx, x.vy, players[x.a]?.us ? color : other, 1 - a / 220); }
  if (r.plant && t >= r.plant.t) view.pin(r.plant.x, r.plant.y, COLORS.good, `SPIKE ${nearest(view.m.callouts.filter(c => / Site$/.test(c.name)), r.plant.x, r.plant.y)?.sup ?? ''}`);
  const D = { players, snaps: r.snaps, kills: r.kills }; for (const x of trails(D, t, view.path)) view.trail(x.way, players[x.s].us ? color : other, players[x.s].us ? 0.7 : 0.35);
  for (const p of playersAt(D, t, view.path)) if (p.alive) { const q = players[p.s]; view.dot(p.x, p.y, q.us ? color : other, agentTag(q.agent), { ...pose(r, p.s, t), ring: who && q.us && q.name === who ? '#fff' : undefined, dim: !q.us }); }
}
/** Before the barriers drop the clock counts up to it; after the plant it is the spike's. */
export const clockAt = (r: { plant: { t: number } | null }, t: number) => (t < 0 ? `-${fmtTime(-t)}` : fmtTime(r.plant && t >= r.plant.t ? r.plant.t + 45000 - t : 100000 - t));

/** Plays into `stage` over the plan's map until it is closed. Returns the function that stops it. */
export function watch(view: MapView, stage: HTMLElement, deck: From, ev: Shown, close: () => void, more: { back?: string; find?: (game: number, round: number, t: number) => void; over?: (game: number, round: number, t: number) => void } = {}): () => void {
  const list = [...new Map((ev.seen ?? []).map(s => [`${s[0]}:${s[1]}`, s])).values()].filter(s => deck.games[s[0]]).slice(0, 12), kind = ev.key.split(':')[0], mine = ev.group === 'you';
  const color = mine ? COLORS.accent : COLORS.them;
  const bar = h(`<div class="watch"><div class="wtop"><b class="clock"></b><span class="tag live">ROUND <i></i> OF ${list.length}</span><button class="ghost" data-go="-1" title="Previous round">◀</button><button class="ghost" data-go="0">Pause</button><button class="ghost" data-go="1" title="Next round">▶</button>${more.find ? '<button class="ghost" data-go="find" title="Stop here and find earlier rounds that look like this">Where are the others?</button>' : ''}<button class="ghost" data-go="x">${more.back ?? 'Back to the plan'}</button></div><div class="wcap"></div></div>`);
  stage.append(bar); stage.classList.add('watching');
  let i = 0, alive = true, raf = 0, paused = false, t = 0, last = 0, hold = 0, now: { players: { name: string; agent: string; us: boolean }[]; r: GameFile['rounds'][number]; from: number; to: number } | null = null;
  const clock = bar.querySelector('.clock')!, cap = bar.querySelector('.wcap')!, no = bar.querySelector('.tag i')!, pause = bar.querySelector('[data-go="0"]')!;

  const open = async (k: number) => {
    i = (k + list.length) % list.length; now = null; const [gi, n] = list[i], G = deck.games[gi], want = i, g = await loadGame(G.seriesId, G.gameNumber).catch(() => null), r = g?.rounds.find(x => x.n === n);
    if (!alive || want !== i) return;
    no.textContent = String(i + 1); const team = G.team ?? deck.team;
    if (!g || !r) { cap.textContent = 'This round is not in the built files.'; return; }
    const [from, to] = part(kind, r, over(r), list[i][4]); now = { players: g.players.map(p => ({ name: p.name, agent: p.agent, us: p.team === team.id })), r, from, to: Math.max(to, from + 4000) }; t = from; hold = 0;
    cap.innerHTML = `<b>${esc(team.name)}</b> vs ${esc(G.opp)} · round ${n} · ${titleCase(r.atk === team.id ? 'attacking' : 'defending')} · ${new Date(G.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}<br>${esc(ev.text)}`;
  };
  const draw = () => {
    view.drawBase(); if (!now) return; const { r } = now;
    if (ev.spot) view.pin(ev.spot.x, ev.spot.y, COLORS.warn, ev.spot.name);
    for (const m of ev.marks ?? []) view.ghost(m.x, m.y);
    drawRound(view, now, t, color, whoIn(ev.key)); more.over?.(list[i][0], list[i][1], t);
    clock.textContent = clockAt(r, t);
  };
  const tick = (at: number) => {
    if (!alive) return; const dt = Math.min(250, at - last); last = at;
    if (now && !paused) { if (t < now.to) t = Math.min(now.to, t + dt * (kind === 'hold' ? 2 : 3)); else if ((hold += dt) > 1200) void open(i + 1); }
    draw(); raf = requestAnimationFrame(tick);
  };
  const stop = () => { if (!alive) return; alive = false; cancelAnimationFrame(raf); bar.remove(); stage.classList.remove('watching'); window.removeEventListener('keydown', key); };
  const act = (go: string) => { if (go === 'x') { stop(); close(); } else if (go === 'find') { const [gi, n] = list[i]; stop(); more.find!(gi, n, t); } else if (go === '0') { paused = !paused; pause.textContent = paused ? 'Play' : 'Pause'; } else void open(i + Number(go)); };
  const key = (e: KeyboardEvent) => { if (e.target instanceof HTMLInputElement) return; const go = ({ Escape: 'x', ' ': '0', ArrowRight: '1', ArrowLeft: '-1' } as Record<string, string>)[e.key]; if (go) { e.preventDefault(); act(go); } };
  bar.querySelectorAll<HTMLButtonElement>('[data-go]').forEach(b => (b.onclick = () => { b.blur(); act(b.dataset.go!); }));
  window.addEventListener('keydown', key);
  void open(0); raf = requestAnimationFrame(q => { last = q; tick(q); });
  return stop;
}
