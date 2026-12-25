// The "Set plays" page of the Playbook: what a team throws together in the opening, step by step on the map, with where its
// five stood in the rounds it was run. The counting is in src/playbook.ts; the page around it in src/utilityview.ts.
import { fmtTime, titleCase, type MapData } from './data.ts';
import { abilityName } from './habits.ts';
import type { MapView } from './mapview.ts';
import { cell, toWorld, UNSEEN, type MomentRound, type Moments } from './moments.ts';
import { playbook, RULES, type Piece, type PlayAsk, type Playbook, type PlaybookCheck, type SetPlay } from './playbook.ts';
import { esc, pct } from './ui.ts';
import type { Utility } from './utility.ts';

/** The clock runs from before the barriers drop to well after the opening, so that you see where it went. */
const FROM = -3, TO = 40, SPEED = 4;
/** Expected less often than this, a play is old or rare: left out, and counted. */
const WORTH = 0.04;
const at = (t: number) => (t <= -2 ? 'before the round' : t < 1 ? 'as the round starts' : `${Math.round(t)} s in`), list = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);

export function playsView(o: { U: Utility; M: Moments | null; map: MapData; view: MapView; stage: HTMLElement; color: string; team: string; own: boolean; roster: string[]; place: (x: number, y: number) => string; check: PlaybookCheck | null }) {
  const { U, view, place } = o, bar = o.stage.querySelector<HTMLElement>('.bar')!, range = bar.querySelector<HTMLInputElement>('input')!, play = bar.querySelector<HTMLButtonElement>('[data-go=play]')!, tl = bar.querySelector<HTMLElement>('.tl')!;
  const rounds = new Map<string, MomentRound>(); if (o.M) for (const r of o.M.rounds) rounds.set(`${o.M.games[r.g][0]}:${o.M.games[r.g][1]}:${r.n}`, r);
  let book: Playbook = { rounds: 0, games: [], always: [], plays: [] }, plays: SetPlay[] = [], side: PlayAsk['side'] = 'atk', five: string[] = [], on = 0, t = TO, raf = 0, stamp = 0, redraw = () => {};
  const picked = () => plays[on] as SetPlay | undefined;

  /** Where the five were at t, in every round this play was run. Seen every two seconds, so the way between is a straight line. */
  const stood = (p: SetPlay) => p.seen.flatMap(i => {
    const u = U.rounds[i], g = U.games[u.g], r = rounds.get(`${g.id}:${g.n}:${u.n}`); if (!o.M || !r) return []; const s = Math.max(0, t) / 2, a = Math.floor(s), b = a + 1; if (a >= r.k) return [];
    return [0, 1, 2, 3, 4].flatMap(k => { const j = k + (side === 'atk' ? 0 : 5), p1 = cell(o.M!, r, a, j); if (p1[0] >= UNSEEN) return []; const p2 = b < r.k ? cell(o.M!, r, b, j) : p1, q = p2[0] >= UNSEEN ? p1 : p2, f = s - a; return [toWorld(o.M!, [p1[0] + (q[0] - p1[0]) * f, p1[1] + (q[1] - p1[1]) * f])]; });
  });
  const draw = (stack: (x: number, y: number) => number) => {
    const p = picked(); bar.style.visibility = p ? '' : 'hidden'; if (!p) return; view.crowd(stood(p).map(q => ({ ...q, color: o.color })));
    p.pieces.forEach((q, i) => { const now = t >= q.t; if (!q.placed) view.arrow(q.x, q.y, Math.cos(q.a), Math.sin(q.a), now ? '#ffffff' : o.color, 9, now ? 0.95 : 0.35); view.badge(q.x, q.y, String(i + 1), o.color, now, stack(q.x, q.y)); });
    bar.querySelector('.clock')!.textContent = t <= -1 ? 'Before' : fmtTime(100000 - Math.max(0, t) * 1000); range.value = String(t); tl.querySelector<HTMLElement>('b')!.style.left = `${(100 * (t - FROM)) / (TO - FROM)}%`; play.textContent = raf ? 'Pause' : t >= TO ? 'Run it' : 'Go on';
    document.querySelectorAll<HTMLElement>('.steps li').forEach((l, i) => l.classList.toggle('on', t >= p.pieces[i]?.t));
  };
  const halt = () => { cancelAnimationFrame(raf); raf = 0; }, tick = (now: number) => { const dt = Math.min(250, now - stamp) / 1000; stamp = now; t = Math.min(TO, t + dt * SPEED); if (t >= TO) raf = 0; else raf = requestAnimationFrame(tick); redraw(); };
  play.onclick = () => { play.blur(); if (raf) { halt(); redraw(); return; } if (t >= TO) t = FROM; raf = requestAnimationFrame(x => { stamp = x; tick(x); }); }; range.oninput = () => { halt(); t = Number(range.value); redraw(); };
  const choose = (i: number) => { halt(); on = i; t = TO; const p = picked(); tl.innerHTML = `${(p?.pieces ?? []).map(q => `<i style="left:${(100 * (q.t - FROM)) / (TO - FROM)}%;background:${o.color}"></i>`).join('')}<b></b>`; };

  // ---------- The words ----------
  const toward = (q: Piece) => { if (q.placed) return ''; const a = place(q.x, q.y), b = place(q.x + 1500 * Math.cos(q.a), q.y + 1500 * Math.sin(q.a)); return a === b ? '' : ` toward ${b}`; };
  /** Two of the same ability are one word: "2 × Dark Cover". */
  const named = (l: Piece[]) => { const n = new Map<string, number>(); for (const q of l) n.set(q.ability, (n.get(q.ability) ?? 0) + 1); return [...n].map(([a, k]) => `${k > 1 ? `${k} × ` : ''}${abilityName(a)}`); };
  const where = (l: Piece[]) => { const n = new Map<string, number>(); for (const q of l) { const c = place(q.x, q.y); n.set(c, (n.get(c) ?? 0) + 1); } return [...n].sort((a, b) => b[1] - a[1]).slice(0, 2).map(x => x[0]); };
  /** Who throws it: the agent, if that player is no longer in the team. */
  const by = (q: Piece) => (five.includes(q.who) ? q.who : `${titleCase(q.agent)} (was ${q.who})`), day = (p: SetPlay) => new Date(U.games[U.rounds[p.seen[0]].g].date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const others = (u: number | null) => (u == null ? 'other teams: too few rounds with these agents' : `others ${u > 0 && u < 0.01 ? 'under 1%' : pct(u)}`);
  const card = (p: SetPlay, i: number) => {
    const lit = i === on, went = Object.entries(p.sites).filter(x => x[0] !== '-').sort((a, b) => b[1] - a[1]), none = p.sites['-'] ?? 0;
    return `<div class="card spot ${lit ? 'on' : ''}" data-spot="${i}" tabindex="0"><b class="num">${i + 1}</b><span><b>${esc(where(p.pieces).join(', '))}</b>: ${esc(list(named(p.pieces)))}</span><small>${p.k} of ${p.n} gun rounds, in ${p.games} game${p.games === 1 ? '' : 's'} · <b>expect ${pct(p.p)}</b> · ${others(p.usual)}</small>
      ${lit ? `<ol class="steps">${p.pieces.map(q => `<li><b>${at(q.t)}</b> ${esc(by(q))}: ${esc(abilityName(q.ability))} ${q.placed ? 'at' : 'from'} ${esc(place(q.x, q.y))}${esc(toward(q))}</li>`).join('')}</ol>
        ${p.pieces.length > 2 && p.rest.n > 2 ? `<small><b>The tell:</b> with the first two out, more of it followed in ${p.rest.k} of ${p.rest.n} rounds.</small>` : ''}<small>${went.length ? `<b>${side === 'atk' ? 'Where it went' : `Where ${o.own ? 'you' : 'they'} were hit`}:</b> ${went.map(([s, k]) => `${esc(s)} ${k}`).join(', ')}${none ? `, no site ${none}` : ''}.` : 'No site was hit in these rounds.'}${p.games < 2 ? ' Seen in one match only: it may have been made for that opponent.' : p.k < 5 ? ` Only ${p.k} rounds: look at them before you call it a play.` : ''}</small><small><b>Only with</b> ${esc(list([...new Set(p.pieces.map(q => titleCase(q.agent)))]))}. Last seen ${day(p)}.</small>
        <button class="see" data-watch="${i}">Watch ${p.seen.length > 12 ? 'the latest 12' : `the ${p.seen.length}`} rounds</button>` : ''}</div>`;
  };
  const words = () => {
    const p = plays[0], C = o.check, rare = book.plays.length - plays.length, who = o.own ? 'You' : o.team;
    return `<h2>Set plays</h2>${p ? `<p class="lead"><b>${esc(who)}</b> open with the same ${p.pieces.length} abilities around <b>${esc(where(p.pieces)[0])}</b> in <b>${p.k} of ${p.n}</b> gun rounds${p.usual == null ? '' : `. Other teams: ${p.usual > 0 && p.usual < 0.01 ? 'under 1%' : pct(p.usual)}`}.</p>` : `<p class="lead">${book.rounds < 12 ? `Only ${book.rounds} gun rounds: too few to find a play.` : `No set play in these ${book.rounds} gun rounds: ${o.own ? 'you mix your openings' : 'they mix their openings'}.`}</p>`}
      ${plays.map(card).join('')}
      ${book.always.length ? `<div class="card"><div class="evid">IN NEARLY EVERY ROUND, WHATEVER THE PLAY</div>${book.always.map(q => `<div class="l">${esc(by(q))}: ${esc(abilityName(q.ability))} ${q.placed ? 'at' : 'from'} ${esc(place(q.x, q.y))}, ${at(q.t)}</div>`).join('')}</div>` : ''}
      ${rare ? `<p class="note">${rare} more ${rare === 1 ? 'is' : 'are'} too old or too rare to expect.</p>` : ''}
      ${C && p ? `<div class="card"><div class="evid">ON MATCH DAY</div><div class="l"><b>${o.own ? 'Your second ability gives it away' : side === 'atk' ? 'Call it at the second ability' : 'Run into two of them? Expect the rest'}.</b> In later matches, with the first two out, more of the play followed ${pct(C.rest.was)} of the time (${pct(C.rest.usual)} without them).</div><div class="l"><b>${o.own ? 'Shown once, they will look for it' : 'Once they have shown it, expect it again'}.</b> A play that was shown in a match came back in ${pct(C.shown.was)} of the gun rounds after that; before it was shown, in ${pct(C.shown.before)}.</div>${side === 'atk' ? `<div class="l"><b>It hints at the site, no more.</b> The site a play went to most was right ${pct(C.site.play)} of the time, the team’s usual site ${pct(C.site.team)}.</div>` : ''}</div>` : ''}
      <p class="note">A set play: two or more abilities from the same spots (7 m) at the same time (7 s) in the first ${RULES.open} seconds, in at least three gun rounds; two abilities need six. Pistol and eco rounds are left out. ${o.M ? 'Dots on the map: where the five were in those rounds.' : ''}${C ? ` Checked on ${C.plays.toLocaleString('en-US')} plays in later matches: expected in ${pct(C.said)} of rounds, came in ${pct(C.was)}; other teams ${pct(C.usual)}.` : ''}</p>`;
  };
  return {
    count(q: PlayAsk) { halt(); side = q.side; book = playbook(U, q); const last = U.games[book.games.at(-1)!]; five = o.roster.length ? o.roster : last ? last.names.slice(last.teams.indexOf(q.team) * 5).slice(0, 5) : []; plays = book.plays.filter(p => p.p >= WORTH); choose(0); return book; },
    words, draw, choose, halt, picked, onDraw(f: () => void) { redraw = f; }, get on() { return on; }, get spots() { return picked()?.pieces ?? []; },
    title: (p: SetPlay) => `${where(p.pieces).join(', ')}: ${list(named(p.pieces))}`,
  };
}
