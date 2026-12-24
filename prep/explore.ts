// One-off: summarise the shape of one VALORANT series feed and its ability supplement.
// Usage: node prep/explore.ts <seriesId>
import path from 'node:path';
import { DATA_DIR, readJsonlZst } from './grid.ts';

const sid = process.argv[2] ?? '2748743';
const feed = path.join(DATA_DIR, 'val', `events_${sid}_grid.jsonl.zst`);
const counts = new Map<string, number>();
let firstFull: any = null, nEnv = 0, posEvents = 0;
const samples = new Map<string, any>();
for await (const env of readJsonlZst(feed)) {
  nEnv++;
  for (const e of env.events) {
    counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
    if (!samples.has(e.type)) samples.set(e.type, { occurredAt: env.occurredAt, actor: e.actor, target: e.target, delta: e.seriesStateDelta });
    if (e.includesFullState && !firstFull && e.seriesState?.games?.length) firstFull = e.seriesState;
    if (JSON.stringify(e.seriesStateDelta ?? {}).includes('"position"')) posEvents++;
  }
}
console.log('envelopes', nEnv, 'events with position deltas', posEvents);
console.log([...counts].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v}\t${k}`).join('\n'));
const trim = (o: any, d = 0): any => {
  if (d > 5) return '…';
  if (Array.isArray(o)) return o.length ? [trim(o[0], d + 1), `(${o.length})`] : [];
  if (o && typeof o === 'object') return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, trim(v, d + 1)]));
  return o;
};
console.log('FIRST FULL STATE (trimmed):', JSON.stringify(trim(firstFull), null, 1).slice(0, 6000));
for (const t of ['player-used-ability', 'player-killed-player', 'player-completed-plantBomb', 'player-purchased-item', 'game-started-round', 'round-ended-freezetime']) {
  if (samples.has(t)) console.log('SAMPLE', t, JSON.stringify(trim(samples.get(t)), null, 0).slice(0, 1500));
}
