import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { zstdCompressSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';

// A made-up feed of two games. Between them team B swaps b5 for b6, and the state goes on listing b5 as inactive.
const dir = mkdtempSync(path.join(tmpdir(), 'rtr-')); process.env.STL_DATA_DIR = dir; afterAll(() => rmSync(dir, { recursive: true, force: true }));
const player = (id: string, x: number, on = true) => ({ id, name: id, participationStatus: on ? 'active' : 'inactive', character: { id: on ? 'omen' : '' }, position: on ? { x, y: 0 } : undefined, loadoutValue: 4000, inventory: { items: [{ id: 'vandal' }] } });
const game = (n: number, x: number) => ({ id: `g${n}`, sequenceNumber: n, map: { name: n === 1 ? 'sunset' : 'lotus', bounds: null }, teams: [
  { id: 'A', name: 'A', side: 'attacker', players: ['a1', 'a2', 'a3', 'a4', 'a5'].map(p => player(p, x)) },
  { id: 'B', name: 'B', side: 'defender', players: ['b1', 'b2', 'b3', 'b4'].map(p => player(p, x)).concat(player('b5', x, n === 1), n === 2 ? [player('b6', x)] : []) }] });
let at = Date.parse('2026-01-01T00:00:00Z'); const lines: string[] = [], games: ReturnType<typeof game>[] = [], put = (type: string, more = {}) => lines.push(JSON.stringify({ occurredAt: new Date(at += 5000).toISOString(), events: [{ type, seriesState: { games: [...games] }, ...more }] }));
put('grid-started-feed');
for (const n of [1, 2]) { games.push(game(n, 100 * n)); put('series-started-game'); for (let r = 1; r <= (n === 1 ? 12 : 11); r++) { put('game-started-round', { target: { type: 'round', id: `round-${r}` } }); put('round-ended-freezetime'); put('team-won-round', { actor: { id: 'A' } }); put('game-ended-round'); } }

describe('reading a feed', () => {
  it('leaves out rounds that were played on another map, but not for one stray cast', async () => {
    const { played } = await import('../prep/extract.ts'), b = { min: { x: 0, y: 0 }, max: { x: 1000, y: 1000 } }, game = (...xs: number[]) => xs.map((x, n) => ({ n, casts: [{ x: 10, y: 500 }, { x, y: 500 }] })) as any[], left = (...xs: number[]) => played(game(...xs), b).map(r => r.n);
    expect(left(1, 2, 9000, 4)).toEqual([0, 1, 2, 3]); expect(left(1, 2, 9000, 4, 9000, 9000)).toEqual([0, 1]); expect(left(9000, 9000, 9000, 4)).toEqual([3]); expect(left(1, 2900, 2900, 2900)).toEqual([0, 1, 2, 3]); expect(played(game(9000, 9000, 9000), null)).toHaveLength(3);
  });
  it('keeps two games apart when a player was swapped between them', async () => {
    mkdirSync(path.join(dir, 'val')); writeFileSync(path.join(dir, 'val', 'events_1_grid.jsonl.zst'), zstdCompressSync(Buffer.from(lines.join('\n'))));
    const { extract } = await import('../prep/extract.ts'), [one, two] = (await extract('1', path.join(dir, 'out'))).map(f => JSON.parse(readFileSync(f, 'utf8')));
    expect([one.map, one.rounds.length, one.players[9].id]).toEqual(['sunset', 12, 'b5']); expect([two.map, two.rounds.length, two.players[9].id, two.players.length]).toEqual(['lotus', 11, 'b6', 10]);
    expect(one.rounds.flatMap((r: any) => r.snaps.map((s: number[]) => s[1]))).not.toContain(200); expect(two.rounds[0].snaps[0][1]).toBe(200);
  });
});
