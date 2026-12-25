import { describe, expect, it } from 'vitest';
import { moment, reading, slides } from '../src/brief.ts';
import type { Evidence, Plan } from '../src/gameplan.ts';
import { over, whoIn } from '../src/replay.ts';

const E = (id: string, key: string, more: Partial<Evidence> = {}): Evidence => ({ id, key, group: 'them', text: `${key}.`, chip: '', brief: '', phase: null, ...more });
const evidence = [
  E('a', 'look:utility toward C', { seen: [[0, 7, 1, 2], [0, 3, 1, 2]], spot: { x: 1, y: 2, name: 'C' } }),
  E('b', 'stand:bang:A', { seen: [[0, 7, 5, 6, 60000], [1, 4, 5, 6, 50000]], spot: { x: 5, y: 6, name: 'A Tree' } }),
  E('c', 'play:empty', { group: 'works' }), E('d', 'play:fake', { group: 'out', spot: { x: 0, y: 0, name: 'x' } }),
];
const call = (phase: 'defend' | 'attack' | 'plant', title: string, cites: string[]) => ({ phase, title, do: 'Do it.', why: 'Because.', cites });
const plan: Plan = { writer: 'Built in', idea: 'The idea.', calls: [call('attack', 'Two', ['c', 'd']), call('defend', 'One', ['a', 'b']), call('plant', 'Three', ['d'])] };
const list = slides(plan, evidence, [E('o', 'trait:lurk', { so: 'Watch behind you.' })], { empty: { text: 'Lost without it.', seen: [[2, 9, 7, 8, 30000]] } }, 'Sentinels');

describe('the team briefing', () => {
  it('opens on the idea and then goes phase by phase, whatever order the calls came in', () => {
    expect(list.map(s => s.title)).toEqual(['Against Sentinels', 'One', 'Two', 'Three']); expect(list[0]).toMatchObject({ do: 'The idea.', extra: ['Watch behind you.'], clip: null });
  });
  it('shows the evidence that film shows best, else a round of their own lost without the play, else none', () => {
    expect(list[1].clip).toMatchObject({ of: 'them', key: 'stand:bang:A', seen: [0, 7, 5, 6, 60000] }); expect(list[2].clip).toMatchObject({ of: 'us', key: 'broke:empty', text: 'Lost without it.' }); expect(list[3].clip).toBeNull();
  });
  it('shows a crosshair by the same player set up in the same spot, and only then', () => {
    const more = [...evidence, E('g', 'aim:Zellsis', { spot: { x: 3, y: 4, name: 'C Main' } }), E('h', 'start:Zellsis:vyse', { seen: [[0, 5, 3, 4]], spot: { x: 3, y: 4, name: 'C Main' } }), E('i', 'start:bang:omen', { seen: [[0, 6, 3, 4]], spot: { x: 3, y: 4, name: 'C Main' } })], one = (l: Evidence[]) => slides({ ...plan, calls: [call('attack', 'x', ['g'])] }, l, [], {}, 'S')[1].clip;
    expect(one(more)).toMatchObject({ key: 'start:Zellsis:vyse', seen: [0, 5, 3, 4] }); expect(one(more.filter(e => e.id !== 'h'))).toBeNull();
  });
  it('never marks advice that was thrown out, and does not show the same round twice while there is another', () => {
    expect(list[2].marks).toEqual([]); const two = slides({ ...plan, calls: [call('defend', 'x', ['b']), call('defend', 'y', ['b'])] }, evidence, [], {}, 'S'); expect(two[1].clip!.seen).not.toEqual(two[2].clip!.seen);
  });
  const r = { plant: { t: 52000 }, len: 80000, kills: [{ t: 21000, k: 3, v: 8 }, { t: 47000, k: 8, v: 1 }] };
  it('plays the seconds the sentence is about, at a speed that keeps every clip short', () => {
    const at = (key: string, ms?: number, who?: number) => moment({ key, seen: [0, 1, 0, 0, ms] }, r, who);
    expect(at('job:duelAtk:zekken')).toMatchObject({ from: 13000, to: 23500 }); expect(at('job:op:x', undefined, 1)).toMatchObject({ from: 39000 }); expect(at('route:A').to).toBeGreaterThan(52000); expect(at('stand:x:A', 40000)).toMatchObject({ from: 34000, to: 45000 });
    const snaps = [[40000, 1, 1, 5, 5], [44000, 2, 2, 7, 8]]; expect(moment({ key: 'job:entry:x', seen: [0, 1, 7, 8] }, { ...r, snaps }, 1)).toMatchObject({ from: 36000, to: 48000 });
    for (const k of ['look:utility toward A', 'hold:A', 'buy:full', 'start:x:y', 'trap:x', 'broke:soon']) { const m = at(k); expect(m.to).toBeGreaterThan(m.from); expect((m.to - m.from) / m.speed).toBeLessThan(13000); }
  });
  it('does not stop at the last kill when the plant came after it', () => {
    expect(over(r)).toBe(55000); expect(moment({ key: 'look:utility toward A', seen: [0, 1, 0, 0] }, r).to).toBeGreaterThan(52000); expect(over({ ...r, plant: null })).toBe(47000); expect(over({ plant: null, len: 90000, kills: [] })).toBe(90000);
  });
  it('knows who a sentence is about, and gives long calls more time', () => {
    expect([whoIn('job:far:johnqt'), whoIn('stand:bang:A'), whoIn('route:A'), whoIn('hold:C')]).toEqual(['johnqt', 'bang', '', '']); const s = { title: 'a', do: 'b '.repeat(40), why: '', extra: [], clip: null }; expect(reading(s)).toBeGreaterThan(reading({ ...s, do: 'b' })); expect(reading({ ...s, clip: list[1].clip })).toBeLessThan(reading(s));
  });
});
