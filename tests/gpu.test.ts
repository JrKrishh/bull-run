// A rented GPU must be handed back whatever happens. The network is faked: nothing here starts a job.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { withGpu } from '../server/gpu.ts';

let calls: string[], stage: string, refuse: number;
beforeEach(() => {
  calls = []; stage = 'RUNNING'; refuse = 0; vi.useFakeTimers(); vi.stubEnv('HF_TOKEN', 'test');
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const u = String(url), json = (o: unknown, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => o, text: async () => 'no' });
    calls.push(`${init?.method ?? 'GET'} ${u.replace('https://huggingface.co/api', '')}`);
    if (u.endsWith('/hardware')) return json([{ name: 'a100-large', unitCostUSD: 0.04 }]);
    if (u.endsWith('/whoami-v2')) return json({ name: 'me' });
    if (u.endsWith('/cancel')) return json({}, refuse-- <= 0);
    if (u.endsWith('/health')) return json({});
    return json({ id: 'j1', status: { stage } });
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

async function run(use: () => Promise<unknown>) {
  const said: string[] = [], p = withGpu(s => said.push(s), use).then(v => ({ v, e: '' }), e => ({ v: null, e: String(e.message) }));
  await vi.runAllTimersAsync();
  return { ...await p, said: said.join('\n'), stops: calls.filter(c => c === 'POST /jobs/me/j1/cancel').length };
}

it('stops the job after the work and says what it cost', async () => {
  const r = await run(async () => 'done');
  expect(r.v).toBe('done'); expect(r.stops).toBe(1); expect(r.said).toMatch(/about \$0\.04/);
});
it('stops the job when the work fails', async () => {
  const r = await run(async () => { throw new Error('boom'); });
  expect(r.e).toBe('boom'); expect(r.stops).toBe(1);
});
it('stops the job when the model does not start', async () => {
  stage = 'ERROR'; const r = await run(async () => 'never');
  expect(r.e).toMatch(/the job ended: ERROR/); expect(r.stops).toBe(1);
});
it('tries again when stopping fails, and says so if it cannot', async () => {
  refuse = 2; let r = await run(async () => 1);
  expect(r.stops).toBe(3); expect(r.said).toMatch(/GPU stopped/);
  calls = []; refuse = 99; r = await run(async () => 1);
  expect(r.said).toMatch(/COULD NOT STOP JOB j1/); expect(r.said).not.toMatch(/GPU stopped/);
});
