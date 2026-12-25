// "Call the match", on invented rounds only: what it says, and that it never looks ahead.
import { describe, expect, it } from 'vitest';
import type { Callout, Deck, ForecastFile } from '../src/data.ts';
import { AHEAD, callTimes, came, hit, known, moves, zoneOf } from '../src/ahead.ts';
import { zones, type MomentRound, type Moments } from '../src/moments.ts';
import { read } from '../src/today.ts';

const spot = (name: string, x: number, y: number): Callout => ({ name, sup: name[0], x: x * 100, y: y * 100 });
const cs = [spot('A Lobby', 20, 60), spot('A Main', 60, 60), spot('A Site', 100, 60), spot('B Lobby', 20, 160), spot('B Main', 60, 160), spot('B Site', 100, 160)], sites = [cs[2], cs[5]];
/** Everybody walks 2 m a second along their lane; the defenders stand still. to: the lane, A (y 60) or B (y 160). */
const lane = (to: 'A' | 'B') => (to === 'A' ? 60 : 160), walk = (to: 'A' | 'B', i: number, t: number): [number, number] => [20 + 2 * t, lane(to) + i];
const DEF: [number, number][] = [[120, 40], [120, 60], [120, 80], [120, 160], [120, 180]];
function make(kinds: ('A' | 'B')[]): Moments {
  const at: number[] = [], rounds: MomentRound[] = [], k = 21;
  kinds.forEach((to, i) => { const from = at.length / 21; for (let s = 0; s < k; s++) at.push(s, ...[0, 1, 2, 3, 4].flatMap(j => walk(to, j, s * 2)), ...DEF.flat()); rounds.push({ g: Math.floor(i / 10), n: (i % 10) + 1, atk: 't', def: 'd', win: 1, site: to, hit: 36, from, k }); });
  return { min: { x: 0, y: 0 }, games: [...new Set(rounds.map(r => r.g))].map(g => [`s${g}`, 1, '2026-01-01']), teams: {}, rounds, at: Uint8Array.from(at) };
}
/** The round being called, as the feed gives it: a row every two seconds, in centimetres. */
const live = (to: 'A' | 'B', turn = 99) => ({ len: 60000, kills: [] as { t: number; v: number }[], snaps: Array.from({ length: 30 }, (_, i) => { const t = i * 2; return [t * 1000, ...[0, 1, 2, 3, 4].flatMap(j => (t > turn ? [500, 500] : walk(to, j, t).map(v => v * 100 + 50))), ...DEF.flat().map(v => v * 100 + 50)]; }) });
const M = make(Array.from({ length: 60 }, (_, i) => (i % 2 ? 'B' : 'A'))), zone = zones(M, cs), slots = Array.from({ length: 10 }, (_, i) => i), name = (z: number) => cs[z].name;

describe('call the match', () => {
  it('says where each player will be in ten seconds', () => {
    const l = moves(M, known(M, live('A'), slots, 10000), 'atk', 6, zone); expect(l).toHaveLength(5);
    for (const m of l) { expect(m.to[0].p).toBeGreaterThan(0.7); expect(Math.abs(m.x - 60)).toBeLessThan(3); expect(name(m.to[0].z)).toBe('A Main'); expect(m.to.reduce((a, q) => a + q.p, 0)).toBeLessThanOrEqual(1); }
    for (const m of moves(M, known(M, live('A'), slots, 10000), 'def', 6, zone)) expect(m.to[0].z).toBe(m.from);   // they always stood still
  });
  it('says which site, and the chances add up to one', () => {
    for (const to of ['A', 'B'] as const) { const h = hit(make(Array.from({ length: 300 }, (_, i) => (i % 2 ? 'B' : 'A'))), known(M, live(to), slots, 20000), sites, 't', 30, zone)!; expect(h.sites[0].site).toBe(to); expect(h.sites.reduce((a, s) => a + s.p, 0)).toBeCloseTo(1); expect(h.soon).toBeGreaterThan(0); expect(h.soon).toBeLessThan(1); }
  });
  it('never sees what comes after the moment', () => {
    const calm = live('A'), other = live('A', 10); other.kills.push({ t: 12000, v: 2 }); expect(other.snaps[8]).not.toEqual(calm.snaps[8]);
    const a = known(M, calm, slots, 10000), b = known(M, other, slots, 10000); expect(b).toEqual(a); expect(moves(M, b, 'atk', 6, zone)).toEqual(moves(M, a, 'atk', 6, zone));
    expect(known(M, calm, slots, 11900).at).toEqual(a.at);   // between two rows: the last one, never on the way to the next
  });
  it('never learns from the match itself or from later ones', () => {
    const now = known(M, live('A'), slots, 10000), bent = { ...M, at: M.at.slice() }; for (const r of M.rounds) if (r.g >= 4) for (let k = 8; k < r.k; k++) for (let j = 0; j < 5; j++) bent.at[(r.from + k) * 21 + 2 + j * 2] = 220;   // from match 4 on they turn off after 16 s
    expect(moves(bent, now, 'atk', 4, zone)).toEqual(moves(M, now, 'atk', 4, zone)); expect(moves(bent, now, 'atk', 6, zone)).not.toEqual(moves(M, now, 'atk', 6, zone));
    expect(moves(M, now, 'atk', 0, zone)).toEqual([]);   // no earlier match, no call
  });
  it('drops the dead and anybody not seen for six seconds', () => {
    const r = live('A'); r.kills.push({ t: 9000, v: 1 }); r.snaps = r.snaps.map(q => ((q[0] as number) > 2000 ? q.map((v, i) => (i === 1 || i === 2 ? null : v)) as number[] : q));
    const now = known(M, r, slots, 10000); expect(now.at[0]).toBeNull(); expect(now.alive[0]).toBe(true); expect(now.at[1]).toBeNull(); expect(now.alive[1]).toBe(false); expect(moves(M, now, 'atk', 6, zone).map(m => m.slot)).toEqual([2, 3, 4]);
  });
  it('waits for a sighting when the feed has a gap', () => {
    const at = (l: number[]) => ({ snaps: l.map(t => [t * 1000]) });
    expect(callTimes(at([0, 5, 9, 14, 19, 24]), 60000)).toEqual([0, 10000, 20000]);
    expect(callTimes(at([0, 5, 17, 20, 27]), 60000)).toEqual([0, 17000, 27000]); expect(callTimes(at([0, 10, 20]), 15000)).toEqual([0, 10000]);
  });
  it('holds a call against what was really seen, or against nothing', () => {
    const r = live('A'); r.kills.push({ t: 15000, v: 3 }); expect(zoneOf(zone, came(M, r, 0, 20000)!)).toBe(1);
    expect(came(M, r, 3, 20000)).toBeNull(); expect(came(M, r, 0, r.len)).toBeNull(); expect(came(M, { ...r, snaps: r.snaps.slice(0, 5) }, 0, (8 + AHEAD) * 1000)).toBeNull();
  });
});

describe('a plan for a past match', () => {
  it('is never filled in from today', () => {
    const deck = { today: { plan: { op: 0.7, 'trap:A': 0.4 }, games: [] } } as unknown as Deck, q = { rule: null, up: { holds: false }, down: { holds: false } }, F = { today: { kinds: { op: q, trap: q } } } as unknown as ForecastFile;
    expect(read(deck, F, 'def', []).map(l => l.key)).toEqual(['op', 'trap:A']); expect(read(deck, F, 'def', [], { op: 0.2 })).toMatchObject([{ key: 'op', plan: 0.2 }]);
  });
});
