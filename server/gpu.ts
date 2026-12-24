// A rented GPU for the writer: one private Hugging Face job that serves an open model, used from this machine and then
// cancelled, whatever happens. Only evidence sentences are sent to it; the fact checker stays here.
// Needs a Hugging Face login (`hf auth login` or HF_TOKEN) with credit. The job stops by itself after an hour.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import type { Writer } from './strategist.ts';

const HUB = 'https://huggingface.co/api', MODEL = process.env.STRATEGIST_GPU_MODEL ?? 'Qwen/Qwen3.6-27B', FLAVOR = process.env.STRATEGIST_GPU ?? 'a100-large', LIMIT = 3600;
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
function token(): string {
  const file = path.join(process.env.HF_HOME ?? path.join(homedir(), '.cache', 'huggingface'), 'token'), t = process.env.HF_TOKEN ?? (existsSync(file) ? readFileSync(file, 'utf8').trim() : '');
  if (!t) throw new Error('No Hugging Face login: run `hf auth login` first.');
  return t;
}

/** Any server that speaks the OpenAI chat format. */
export const endpoint = (id: string, name: string, url: string, key: string, model: string): Writer => ({ id, name, free: true, ask: async (system, user, schema) => {
  for (let go = 1; ; go++) try {
    const res = await fetch(`${url}/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify({ model, temperature: 0.4, max_tokens: 1500, chat_template_kwargs: { enable_thinking: false }, response_format: { type: 'json_schema', json_schema: { name: 'answer', schema, strict: true } }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }) });
    if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`);
    return JSON.parse((await res.json() as any).choices[0].message.content);
  } catch (e) { if (go === 3) throw e; await wait(2000 * go); }
} });

export async function withGpu<T>(say: (s: string) => void, use: (w: Writer) => Promise<T>): Promise<T> {
  const key = token(), hub = async (p: string, body?: object) => { const r = await fetch(`${HUB}${p}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); if (!r.ok) throw new Error(`Hugging Face: ${r.status} ${(await r.text()).slice(0, 300)}`); return r.json() as Promise<any>; };
  const price = (await hub('/jobs/hardware') as { name: string; unitCostUSD?: number }[]).find(h => h.name === FLAVOR)?.unitCostUSD, me = (await hub('/whoami-v2')).name, from = Date.now();
  const job = await hub(`/jobs/${me}`, { dockerImage: 'vllm/vllm-openai:latest', command: ['vllm', 'serve', MODEL, '--host', '0.0.0.0', '--port', '8000', '--max-model-len', '16384', '--language-model-only'], environment: { HF_XET_HIGH_PERFORMANCE: '1' }, flavor: FLAVOR, timeoutSeconds: LIMIT, schedulingTimeoutSeconds: 900, expose: { ports: [8000] }, labels: { name: 'read-the-round' } });
  const url = `https://${job.id}--8000.hf.jobs`, stop = async () => {
    for (let go = 1; ; go++) try { await hub(`/jobs/${me}/${job.id}/cancel`, {}); break; } catch (e) {
      if (go === 5) return say(`COULD NOT STOP JOB ${job.id} (${(e as Error).message}). Stop it at https://huggingface.co/jobs/${me}/${job.id}, or it can run for up to an hour.`);
      await wait(2000 * go);
    }
    const min = Math.ceil((Date.now() - from) / 60000); say(`GPU stopped after ${min} min${price ? `, about $${(min * price).toFixed(2)}` : ''}.`);
  };
  const quit = () => void stop().finally(() => process.exit(1)); process.once('SIGINT', quit); process.once('SIGTERM', quit);
  say(`Job ${job.id} on ${FLAVOR}: loading ${MODEL}, usually a few minutes.`);
  try {
    for (let up = false; !up; ) {
      await wait(10000); const { stage, message } = (await hub(`/jobs/${me}/${job.id}`)).status;
      if (!/^(RUNNING|SCHEDULING|STARTING|UPDATING|PENDING)$/.test(stage)) throw new Error(`the job ended: ${stage} ${message ?? ''}`);
      up = await fetch(`${url}/health`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8000) }).then(r => r.ok, () => false);
    }
    say(`Model ready after ${Math.round((Date.now() - from) / 1000)} s.`);
    return await use(endpoint('gpu', `${MODEL.split('/').pop()} on a Hugging Face GPU`, url, key, MODEL));
  } finally { process.off('SIGINT', quit); process.off('SIGTERM', quit); await stop(); }
}
