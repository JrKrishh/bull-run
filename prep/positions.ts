// Where each player stands, aims, peeks, smokes and goes in, for both teams of a match. GRID has no crosshair track: the
// line and distance of every gun fight (both players' positions at the first hit) say where a crosshair was and how far it
// reached. Smokes: where the thrower stood, which way they looked and when; where a smoke lands is not recorded.
// What was learned on later matches: set-up spots, smoke spots and places at the hit are a player's own; peeks, aim lines,
// entries and after-plant spots follow the map, so there the best guess is what everyone does from that spot.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Round } from './extract.ts';
import { heldGun, openers, type GameRef } from './predict.ts';
import { deathTime, nearest, posNear, rounds, sitesOf, type Callout } from './round.ts';
import { attackPlan } from './strategy.ts';
import { held, lean, type Held, type Seen } from './style.ts';

type P = [number, number];
const m = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]) / 100;
const SMOKES = new Set(['dark-cover', 'sky-smoke', 'poison-cloud', 'toxic-screen', 'nebula-dissipate', 'cloudburst', 'ruse', 'cove', 'high-tide']);   // Astra's stars are only placed, so they do not count
/** A player's first smoke of the round, thrown before any plant. */
export const firstSmoke = (r: Round, s: number) => r.casts.find(c => c.s === s && SMOKES.has(c.ab) && c.sl !== 'PASSIVE' && c.t >= -3000 && (!r.plant || c.t < r.plant.t));

/** One side of a gun fight. move: walking into it (a peek), standing still, or not clear; mate: metres to the closest teammate; used: a teammate's or their own ability went toward the enemy just before; back: standing where they already fought this half. */
export interface Side { s: number; at: P; move: 'peek' | 'hold' | null; mate: number | null; used: boolean; back: boolean | null; sniper: boolean; rifle: boolean }
export interface Duel { t: number; d: number; a: Side; b: Side; won: 'a' | 'b' | null; first: boolean }
const SNIPER = new Set(['operator', 'outlaw', 'marshal']), RIFLE = new Set(['vandal', 'phantom']);
/** Every gun fight before the plant, `a` the attacker. `fought` remembers spots from round to round of one match. */
export function duels(r: Round, A: number[], D: number[], fought: Map<number, [number, number, number][]>): Duel[] {
  const out: Duel[] = [], open = openers(r).filter(h => h.t >= 0 && A.includes(h.a) !== A.includes(h.v));
  for (const h of open) {
    if (r.plant && h.t >= r.plant.t) break;
    const side = (s: number, at: P, to: P, mates: number[]): Side => {
      let v: number | null = null;   // speed from the latest known position 0.7 to 3.2 s before
      for (const q of r.snaps) { const dt = h.t - (q[0] as number); if (dt < 700) break; const x = q[1 + s * 2], y = q[2 + s * 2]; if (dt <= 3200 && x != null && y != null) { v = m(at, [x, y]) / (dt / 1000); break; } }
      const near = mates.filter(q => q !== s && deathTime(r, q) > h.t).map(q => posNear(r, q, h.t, 2500)).filter(p => p != null), was = (fought.get(s) ?? []).filter(q => (q[2] <= 12) === (r.n <= 12)).map(q => m(at, [q[0], q[1]])), gun = heldGun(r, s, h.t);
      const used = r.casts.some(c => { if (!mates.includes(c.s) || c.sl === 'PASSIVE' || c.t < h.t - 3500 || c.t > h.t) return false; const x = to[0] - c.x, y = to[1] - c.y, l = Math.hypot(x, y) || 1, q = Math.hypot(c.dx, c.dy) || 1; return l < 4500 && (x * c.dx + y * c.dy) / (l * q) > 0.9; });
      const by = was.length ? Math.min(...was) : null;
      return { s, at, move: v == null ? null : v >= 1.5 ? 'peek' : v < 0.7 ? 'hold' : null, mate: near.length ? Math.min(...near.map(p => m(at, p))) : null, used, back: by == null ? null : by < 3 ? true : by >= 8 ? false : null, sniper: SNIPER.has(gun), rifle: RIFLE.has(gun) };
    };
    const pa: P = [h.ax, h.ay], pv: P = [h.vx, h.vy], att = A.includes(h.a), [a, b] = att ? [h.a, h.v] : [h.v, h.a], end = r.kills.find(k => k.t >= h.t - 50 && k.t < h.t + 6000 && (k.v === h.a || k.v === h.v));
    out.push({ t: h.t, d: m(pa, pv), a: side(a, att ? pa : pv, att ? pv : pa, A), b: side(b, att ? pv : pa, att ? pa : pv, D), won: end ? (end.v === b ? 'a' : 'b') : null, first: !r.kills.some(k => k.t < h.t - 50) });
  }
  const seen = new Set<number>();
  for (const h of open) for (const [s, x, y] of [[h.a, h.ax, h.ay], [h.v, h.vx, h.vy]]) if (!seen.has(s)) { seen.add(s); const l = fought.get(s); if (l) l.push([x, y, r.n]); else fought.set(s, [[x, y, r.n]]); }
  return out;
}

export const STEPS = ['start', 'smoke', 'aim', 'peek', 'enter', 'hit', 'post'] as const;
export type Step = typeof STEPS[number];
/** One thing seen: what: the site or the ability; out: the callout they stood at; to: the callout they aimed at, or came from; tx, ty: that place. */
interface One { gi: number; n: number; who: string; step: Step; side: 'atk' | 'def'; what: string; out: string; to: string; t: number; x: number; y: number; tx: number; ty: number }
/** Rounds they did it in: [index into the deck's games, round, x, y, ms]. */
export type Mark = [number, number, number, number, number];
export interface Row { out: string; to?: string; k: number; usual: number; x: number; y: number; tx?: number; ty?: number; m?: [number, number, number]; spread?: number; t?: number; seen: Mark[] }
export interface Group { step: Step; what: string; n: number; rows: Row[]; areas?: [string, number][] }   // areas: where their fights went, from anywhere
/** How a player fights and smokes against how others do here; stands: far enough from them, in a direction that came true in later matches. */
export const WAYS = { peekAtk: ['atk', 120, 0.99, 0.04], peekDef: ['def', 120, 0.99, 0.04], rangeAtk: ['atk', 60, 0.97, 1.5], rangeDef: ['def', 120, 0.99, 1], aloneAtk: ['atk', 30, 0.94, 0.08], aloneDef: ['def', 60, 0.94, 0.05], usedAtk: ['atk', 30, 0.94, 0.07], usedDef: ['def', 120, 0.94, 0.03], smokeAtk: ['atk', 60, 0.9, 2], smokeDef: ['def', 30, 0.9, 1.5] } as const satisfies Record<string, readonly ['atk' | 'def', number, number, number]>;   // side, pull, fade, step: as in style.ts
export type WayId = keyof typeof WAYS;
const IDS = Object.keys(WAYS) as WayId[];
export interface Way { id: WayId; value: number; usual: number; rounds: number; stands: 'high' | 'low' | null }
export interface PlayerSpots { name: string; agent: string; atk: Group[]; def: Group[]; ways: Way[] }
/** From a spot, where fights usually go, any player: the best guess for where a crosshair will be. */
export interface Line { to: string; p: number; n: number; m: [number, number, number]; x: number; y: number; tx: number; ty: number }

const KEEP = 16, mid = (l: number[], q = 0.5) => { const s = [...l].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; }, avg = (l: number[]) => l.reduce((s, v) => s + v, 0) / l.length;
const three = (l: number[]): [number, number, number] => [Math.round(mid(l, 0.2)), Math.round(mid(l)), Math.round(mid(l, 0.8))];
const by = <T,>(l: T[], f: (x: T) => string) => { const o = new Map<string, T[]>(); for (const x of l) { const k = f(x), q = o.get(k); if (q) q.push(x); else o.set(k, [x]); } return o; };
const aimed = (s: Step) => s === 'aim' || s === 'peek';

export function positions(games: GameRef[], callouts: Map<string, Callout[]>) {
  const last = new Map<string, One[][]>(), usual = new Map<string, Map<string, number>>(), seen = Object.fromEntries(IDS.map(k => [k, [] as Seen[]])) as Record<WayId, Seen[]>;
  const lines = new Map<string, Map<string, { n: number; m: number[]; x: number; y: number; tx: number; ty: number }>>(), said = { fights: 0, said: 0, came: 0 };
  const sit = (map: string, e: Pick<One, 'side' | 'step' | 'what'>, agent = '') => `${map}|${e.side}|${e.step}|${e.step === 'start' ? agent : e.what}`, place = (e: Pick<One, 'step' | 'out' | 'to'>) => (e.step === 'peek' ? `${e.out}>${e.to}` : e.out);
  games.forEach((ref, gi) => {
    const g = ref.load(), cs = callouts.get(g.map); if (!cs?.length) return;
    const sites = sitesOf(cs), at = (p: P) => nearest(cs, p[0], p[1]).name, fought = new Map<number, [number, number, number][]>(), now: One[] = [];
    const put = (step: Step, s: number, side: 'atk' | 'def', what: string, n: number, t: number, p: P, q: P = p) => now.push({ gi, n, who: g.players[s].id, step, side, what, out: at(p), to: at(q), t: Math.round(t), x: Math.round(p[0]), y: Math.round(p[1]), tx: Math.round(q[0]), ty: Math.round(q[1]) });
    const way = (id: WayId, s: number, base: string, v: number) => seen[id].push({ gi, who: g.players[s].id, base: `${g.map}${base}`, v });
    for (const { r, A, D } of rounds(g)) {
      const hit = attackPlan(r, A, cs, sites), st = sites.find(q => q.sup === hit.site), t = hit.t;
      for (const s of D) { const p = deathTime(r, s) > 3000 ? posNear(r, s, 3000, 3000) : null; if (p) put('start', s, 'def', '', r.n, 3000, p); }
      for (const [side, ss] of [['atk', A], ['def', D]] as const) for (const s of ss) {
        const c = firstSmoke(r, s); if (!c) continue; const l = Math.hypot(c.dx, c.dy) || 1;
        put('smoke', s, side, c.ab, r.n, c.t, [c.x, c.y], [c.x + (c.dx / l) * 1500, c.y + (c.dy / l) * 1500]); way(side === 'atk' ? 'smokeAtk' : 'smokeDef', s, c.ab, Math.min(60, c.t / 1000));
      }
      if (st && t != null && t >= 8000) for (const s of [...A, ...D]) {
        if (deathTime(r, s) <= t) continue; const p = posNear(r, s, t, 3000), atk = A.includes(s), was = atk ? posNear(r, s, t - 6000, 3000) : null; if (!p) continue;
        put('hit', s, atk ? 'atk' : 'def', st.sup, r.n, t, p);
        if (was && m(p, [st.x, st.y]) <= 25 && at(was) !== st.name) put('enter', s, 'atk', st.sup, r.n, t, was, p);
      }
      if (r.plant && sites.length) for (const s of A) { const q = r.plant.t + 8000, p = deathTime(r, s) > q && q <= r.len ? posNear(r, s, q, 4000) : null; if (p) put('post', s, 'atk', nearest(sites, r.plant.x, r.plant.y).sup, r.n, q, p); }
      const once = new Set<number>();
      for (const d of duels(r, A, D, fought)) for (const [me, him, side, S] of [[d.a, d.b, 'atk', 'Atk'], [d.b, d.a, 'def', 'Def']] as const) {
        if (me.move) put(me.move === 'peek' ? 'peek' : 'aim', me.s, side, '', r.n, d.t, me.at, him.at);
        if (once.has(me.s)) continue; once.add(me.s); const base = me.sniper ? ' sniper' : '';   // their first fight of the round
        if (me.move) way(`peek${S}`, me.s, base, me.move === 'peek' ? 1 : 0); way(`range${S}`, me.s, base, Math.min(50, d.d)); way(`used${S}`, me.s, base, me.used ? 1 : 0); if (me.mate != null) way(`alone${S}`, me.s, base, me.mate >= 12 ? 1 : 0);
      }
    }
    // First say what the usual line from each spot would be, then look, then learn.
    const aims = now.filter(e => e.step === 'aim'), lk = (e: One) => `${g.map}|${e.side}|${e.out}`;
    if (gi / games.length >= 0.7) for (const e of aims) { const L = lines.get(lk(e)); if (!L) continue; const all = [...L.values()].reduce((s, q) => s + q.n, 0), [to, q] = [...L].sort((a, b) => b[1].n - a[1].n)[0]; if (all >= 40) { said.fights++; said.said += q.n / all; said.came += e.to === to ? 1 : 0; } }
    for (const e of aims) { let L = lines.get(lk(e)); if (!L) lines.set(lk(e), (L = new Map())); const q = L.get(e.to) ?? { n: 0, m: [], x: 0, y: 0, tx: 0, ty: 0 }; q.n++; q.m.push(m([e.x, e.y], [e.tx, e.ty])); q.x += e.x; q.y += e.y; q.tx += e.tx; q.ty += e.ty; L.set(e.to, q); }
    for (const e of now) { const k = sit(g.map, e, g.players.find(p => p.id === e.who)!.agent), c = usual.get(k) ?? new Map<string, number>(); c.set(place(e), (c.get(place(e)) ?? 0) + 1); usual.set(k, c); }
    for (const T of g.teams) { const k = `${T.id}__${g.map}`, ids = new Set(g.players.filter(p => p.team === T.id).map(p => p.id)), l = last.get(k) ?? []; l.push(now.filter(e => ids.has(e.who))); if (l.length > KEEP) l.shift(); last.set(k, l); }
  });

  const L = Object.fromEntries(IDS.map(k => [k, lean(seen[k], games.length, WAYS[k][1], WAYS[k][2])])) as Record<WayId, ReturnType<typeof lean>>;
  const came = Object.fromEntries(IDS.map(k => [k, { high: held(L[k].test, WAYS[k][3], true), low: held(L[k].test, WAYS[k][3], false) }])) as Record<WayId, Record<'high' | 'low', Held>>;
  const r2 = (v: number) => +v.toFixed(2);
  /** Everything about one player on one map. `at`: match in date order -> its place in the deck, newest first. */
  const of = (id: string, name: string, agent: string, key: string, at: Map<number, number>): PlayerSpots => {
    const map = key.split('__')[1], mine = (last.get(key) ?? []).flat().filter(e => e.who === id && at.has(e.gi));
    const side = (s: 'atk' | 'def') => STEPS.flatMap(step => [...by(mine.filter(e => e.side === s && e.step === step), e => e.what)].map(([what, l]): Group => {
      const U = usual.get(sit(map, l[0], agent)), all = U ? [...U.values()].reduce((q, v) => q + v, 0) : 0;
      const rows = [...by(l, place)].sort((a, b) => b[1].length - a[1].length).slice(0, 6).map(([k, q]): Row => {
        const main = aimed(step) ? [...by(q, e => e.to).values()].sort((a, b) => b.length - a.length)[0] : q, ang = q.map(e => Math.atan2(e.ty - e.y, e.tx - e.x)), c = avg(ang.map(Math.cos)), n = avg(ang.map(Math.sin)), far = q.map(e => m([e.x, e.y], [e.tx, e.ty]));
        return { out: q[0].out, k: q.length, usual: r2(all ? (U!.get(k) ?? 0) / all : 0), x: Math.round(avg(q.map(e => e.x))), y: Math.round(avg(q.map(e => e.y))),
          ...(aimed(step) || step === 'smoke' || step === 'enter' ? { to: [...by(q, e => e.to).entries()].sort((a, b) => b[1].length - a[1].length)[0][0], tx: Math.round(avg(main.map(e => e.tx))), ty: Math.round(avg(main.map(e => e.ty))) } : {}),
          ...(aimed(step) ? { m: three(far), spread: r2(Math.hypot(c, n)) } : {}), ...(step === 'smoke' ? { t: Math.round(mid(q.map(e => e.t)) / 1000) } : {}),
          seen: q.map(e => [at.get(e.gi)!, e.n, e.x, e.y, e.t] as Mark).sort((a, b) => a[0] - b[0] || b[1] - a[1]).slice(0, 12) };
      });
      return { step, what, n: l.length, rows, ...(aimed(step) ? { areas: [...by(l, e => e.to)].map(([k, q]): [string, number] => [k, q.length]).sort((a, b) => b[1] - a[1]).slice(0, 4) } : {}) };
    }).sort((a, b) => a.what.localeCompare(b.what)));
    const ways = IDS.flatMap((k): Way[] => {
      const smoke = k.startsWith('smoke'), ab = smoke ? mine.filter(e => e.step === 'smoke' && e.side === WAYS[k][0]).at(-1)?.what : '', u = ab == null ? null : L[k].usual(map + ab), q = L[k].of(id); if (u == null || !q) return [];
      const dir = q.off >= WAYS[k][3] ? 'high' : q.off <= -WAYS[k][3] ? 'low' : null; return [{ id: k, value: r2(u + q.off), usual: r2(u), rounds: q.rounds, stands: dir && came[k][dir].holds ? dir : null }];
    });
    return { name, agent, atk: side('atk'), def: side('def'), ways };
  };
  const out: Record<string, Record<'atk' | 'def', Record<string, Line>>> = {};
  for (const [k, l] of lines) {
    const [map, side, from] = k.split('|') as [string, 'atk' | 'def', string], n = [...l.values()].reduce((s, q) => s + q.n, 0); if (n < 40) continue; const [to, q] = [...l].sort((a, b) => b[1].n - a[1].n)[0];
    ((out[map] ??= { atk: {}, def: {} })[side])[from] = { to, p: r2(q.n / n), n, m: three([...l.values()].flatMap(v => v.m)), x: Math.round(q.x / q.n), y: Math.round(q.y / q.n), tx: Math.round(q.tx / q.n), ty: Math.round(q.ty / q.n) };
  }
  return { of, held: came, lines: out, check: { fights: said.fights, said: r2(said.said / Math.max(1, said.fights)), came: r2(said.came / Math.max(1, said.fights)) } };
}

export function writeSpots(out: string, key: string, players: PlayerSpots[]) { const dir = path.join(out, 'spots'); mkdirSync(dir, { recursive: true }); writeFileSync(path.join(dir, `${key}.json`), JSON.stringify({ players })); }
