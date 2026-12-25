// "Brief the team": the plan on the whole screen, call by call. The map flies to the place, the call is written large, then
// a real round behind it plays. It runs by itself or by the arrow keys. What is shown and why: src/brief.ts.
import { moment, reading, type Slide } from './brief.ts';
import { loadGame, titleCase, type Deck, type GameFile } from './data.ts';
import { PHASES, type Evidence, type Phase } from './gameplan.ts';
import { COLORS, type MapView } from './mapview.ts';
import { whoIn } from './replay.ts';
import { esc, h } from './ui.ts';
import { clockAt, drawRound } from './watch.ts';

interface Film { players: { name: string; agent: string; us: boolean }[]; r: GameFile['rounds'][number]; from: number; to: number; speed: number; head: string }
/** decks: whose rounds a clip is from. paint: draws one piece of evidence on the map. site: where a site is, by its letter. Returns the function that ends it. */
export function briefing(view: MapView, screen: HTMLElement, list: Slide[], decks: { them: Deck; us: Deck | null }, us: string, paint: (e: Evidence) => void, site: (letter: string) => { x: number; y: number } | undefined, close: () => void): () => void {
  const FLY = 1500, REST = 1200, phases = [...new Set(list.flatMap(s => s.phase ?? []))], short: Record<Phase, string> = { defend: 'Defend', attack: 'Attack', plant: 'After plant', mirror: 'Them on you' };
  const el = h(`<div class="brief"><div class="btop"><b>${esc(us)} against ${esc(decks.them.team.name)} on ${titleCase(decks.them.map)}</b><div class="chips">${phases.map(p => `<button class="chip" data-phase="${p}">${short[p]}</button>`).join('')}</div><span class="gap"></span>
      <button class="ghost" data-go="-1" title="Previous call (left arrow)">◀</button><button class="cta" data-go="0" title="Space">Pause</button><button class="ghost" data-go="1" title="Next call (right arrow)">▶</button><button class="ghost" data-go="x" title="Esc">Close</button></div>
    <b class="clock"></b><div class="bsay"><div class="bcall" aria-live="polite"></div><div class="breal"></div></div><div class="bline">${list.map((s, i) => `<button data-slide="${i}" title="${esc(s.title)}"><i></i></button>`).join('')}</div></div>`);
  screen.querySelector('.stage')!.append(el); screen.classList.add('briefing'); view.fit();
  const say = el.querySelector('.bcall')!, real = el.querySelector<HTMLElement>('.breal')!, clock = el.querySelector<HTMLElement>('.clock')!, pause = el.querySelector('[data-go="0"]')!, line = [...el.querySelectorAll<HTMLElement>('[data-slide]')];
  let i = 0, film: Film | null = null, wait = false, showing = false, age = 0, t = 0, rest = 0, paused = false, alive = true, raf = 0, last = 0;

  /** Every spot the marks of a slide need on the screen. */
  const places = (s: Slide) => s.marks.flatMap(e => [e.spot!, e.line ? { x: e.line.tx, y: e.line.ty } : null, /^(?:route|ways):/.test(e.key) ? site(e.key.split(':')[1]) : null]).flatMap(p => (p ? [[p.x, p.y] as [number, number]] : []));
  const load = async (s: Slide): Promise<Film | null> => {
    const c = s.clip, deck = c && decks[c.of], G = deck?.games[c!.seen[0]]; if (!c || !deck || !G) return null;
    const g = await loadGame(G.seriesId, G.gameNumber).catch(() => null), r = g?.rounds.find(x => x.n === c.seen[1]); if (!g || !r) return null;
    const mine = c.of === 'us', players = g.players.map(p => ({ name: p.name, agent: p.agent, us: p.team === deck.team.id })), who = players.findIndex(p => p.us && p.name === whoIn(c.key));
    return { players, r, ...moment(c, r, who), head: `<b style="color:${mine ? COLORS.accent : COLORS.them}">${esc(deck.team.name)}</b> ${r.atk === deck.team.id ? 'attacking' : 'defending'} against <b style="color:${mine ? COLORS.them : COLORS.us}">${esc(G.opp)}</b>, round ${r.n}, ${new Date(G.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}${who >= 0 ? `. White ring: ${esc(players[who].name)}` : ''}` };
  };
  const go = (to: number) => {
    i = Math.max(0, Math.min(list.length - 1, to)); film = null; showing = false; age = rest = 0; real.hidden = clock.hidden = true; const s = list[i], want = i, at = places(s); view.fly(at, at.length > 2 ? 10 : 16, FLY);
    say.innerHTML = `<small>${s.phase ? `${esc(PHASES[s.phase])} · ${s.no} of ${list.filter(q => q.phase === s.phase).length}` : 'The plan'}</small><h2>${esc(s.title)}</h2><p>${esc(s.do)}</p>${s.why ? `<p class="why">${esc(s.why)}</p>` : ''}${s.extra.length ? `<ul>${s.extra.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`;
    el.querySelectorAll<HTMLElement>('[data-phase]').forEach(b => b.classList.toggle('on', b.dataset.phase === s.phase)); line.forEach((b, k) => { b.classList.toggle('on', k === i); (b.firstElementChild as HTMLElement).style.width = k < i ? '100%' : '0'; });
    wait = !!s.clip; void load(s).then(f => { if (alive && want === i) { film = f; wait = false; } }); const n = list[i + 1]; if (n) void load(n);   // the next one is then there in time
  };
  const words = () => reading(list[i]), full = () => words() + (film ? FLY + (film.to - film.from) / film.speed + REST : 0), ended = () => i === list.length - 1 && !wait && age >= full();
  const draw = () => {
    view.drawBase(); const s = list[i];
    if (showing && film) { const c = s.clip!; if (c.spot) view.pin(c.spot.x, c.spot.y, COLORS.warn, c.spot.name); drawRound(view, film, t, c.of === 'us' ? COLORS.accent : COLORS.them, whoIn(c.key)); clock.textContent = clockAt(film.r, t); }
    else { const done = new Set<string>(); for (const e of s.marks) { const k = `${e.key.split(':')[0]}${e.spot!.name}`; if (!done.has(k)) { done.add(k); paint(e); } } }
    (line[i].firstElementChild as HTMLElement).style.width = `${Math.min(100, (100 * age) / full())}%`; pause.textContent = ended() ? 'Again' : paused ? 'Play' : 'Pause';
  };
  const step = (dt: number) => {
    if (paused || ended() || (wait && age >= words())) return; age += dt; if (age < words()) return;
    if (film && !showing) { showing = true; t = film.from; const { key, seen: [, , x, y] } = list[i].clip!; view.fly(key.startsWith('job:far') ? [] : [[x, y]], 21, FLY); real.hidden = clock.hidden = false; real.innerHTML = `<p><span class="tag live">A REAL ROUND</span> ${film.head}</p><p>${esc(list[i].clip!.text)}</p>`; }
    else if (film && t < film.to) { if (age > words() + 0.6 * FLY) t = Math.min(film.to, t + dt * film.speed); } else if ((rest += dt) > (film ? REST : 600) && i < list.length - 1) go(i + 1);
  };
  const tick = (at: number) => { if (!alive) return; step(Math.min(250, at - last)); last = at; draw(); raf = requestAnimationFrame(tick); };
  const stop = () => { if (!alive) return; alive = false; cancelAnimationFrame(raf); el.remove(); screen.classList.remove('briefing'); window.removeEventListener('keydown', key, true); view.fit(); view.fly([], 0, 0); };
  const act = (what: string) => { if (what === 'x') { stop(); close(); } else if (what === '0') { if (ended()) { paused = false; go(0); } else paused = !paused; } else go(i + Number(what)); };
  const key = (e: KeyboardEvent) => { const what = ({ Escape: 'x', ' ': '0', ArrowRight: '1', ArrowLeft: '-1', PageDown: '1', PageUp: '-1' } as Record<string, string>)[e.key]; if (what) { e.preventDefault(); e.stopPropagation(); act(what); } };
  el.addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b) return; b.blur(); if (b.dataset.go) act(b.dataset.go); else if (b.dataset.slide) go(Number(b.dataset.slide)); else go(list.findIndex(s => s.phase === b.dataset.phase)); });
  window.addEventListener('keydown', key, true); go(0); raf = requestAnimationFrame(at => { last = at; tick(at); });
  return stop;
}
