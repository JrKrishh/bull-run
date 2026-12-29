// Write the AI game plans ahead of time, so the app opens on them: `npm run plans` uses the best writer on this machine,
// `npm run plans -- --gpu` rents a Hugging Face GPU for it (about a dollar or two, it says how much).
// By default: both Cloud9 teams against everyone they share an event with, on every map. Or name them: 79 1079 lotus
import { readFileSync } from 'node:fs';
import { packFor, planFor, savePlan, writePlan, writers } from '../server/strategist.ts';
import type { Writer } from '../src/coach.ts';
import { withGpu } from '../server/gpu.ts';
import type { Index } from '../src/data.ts';

const LONGEST = 30 * 60000;   // writing on a rented GPU stops here; a plan it did not get to keeps its last version
const args = process.argv.slice(2), only = args.filter(a => !a.startsWith('--')), fresh = args.includes('--fresh');
const { teams } = JSON.parse(readFileSync('local-data/index.json', 'utf8')) as Index, list: [string, string, string][] = [];
if (only.length === 3) list.push(only as [string, string, string]);
else for (const us of teams.filter(t => (only.length ? only : ['79', '3429']).includes(t.id))) for (const t of teams) if (t.id !== us.id && t.events.some(e => us.events.includes(e))) for (const m of Object.keys(t.maps)) list.push([us.id, t.id, m]);

async function run(w: Writer) {
  const todo = list.filter(m => fresh || !planFor(...m, w.id)), sum = { plans: 0, written: 0, first: 0, fixed: 0, dropped: 0, failed: 0 }; let next = 0; const from = Date.now();
  console.log(`${w.name}: ${todo.length} plans to write.`);
  await Promise.all(Array.from({ length: w.id === 'local' ? 1 : 24 }, async () => { for (let i; (i = next++) < todo.length && (w.id !== 'gpu' || Date.now() - from < LONGEST); ) try {
    const plan = await writePlan(w, packFor(...todo[i]), () => {}), c = plan.check!; savePlan(...todo[i], w.id, plan);
    sum.plans++; sum.written += c.written; sum.first += c.first; sum.fixed += c.fixed; sum.dropped += c.dropped.length;
    if (sum.plans % 20 === 0) console.log(`  ${sum.plans} plans, ${Math.round((Date.now() - from) / 1000)} s`);
  } catch (e) { sum.failed++; console.log(`  ${todo[i].join(' ')}: ${(e as Error).message}`); } }));
  console.log(JSON.stringify(sum), `${Math.round((Date.now() - from) / 1000)} s`);
}
if (args.includes('--gpu')) await withGpu(console.log, run);
else { const [w] = await writers(); if (!w) throw new Error('No writer: sign in to Claude, start Ollama with a model, or use --gpu.'); await run(w); }
