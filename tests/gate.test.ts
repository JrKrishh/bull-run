// The hosted demo has to stay open until the judging ends, and be gone after it.
import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain JavaScript: the host runs this file as it is
import gate from '../prep/gate.js';

const at = async (time: string, file = '/data/index.json') => {
  vi.useFakeTimers({ now: new Date(time), toFake: ['Date'] }); let asked = 0;
  const r: Response = await gate.fetch(new Request(`https://demo.test${file}`), { ASSETS: { fetch: async () => { asked++; return new Response('the file', { headers: { 'content-type': 'application/json' } }); } } });
  return { status: r.status, text: await r.text(), type: r.headers.get('content-type'), robots: r.headers.get('x-robots-tag'), asked };
};
afterEach(() => { vi.useRealTimers(); });

describe('the gate of the hosted demo', () => {
  it('serves every file until the last second of the judging', async () => {
    for (const t of ['2026-12-27T00:00:00Z', '2027-01-27T23:00:00Z', '2027-02-03T22:59:59Z']) expect(await at(t)).toEqual({ status: 200, text: 'the file', type: 'application/json', robots: 'noindex, nofollow', asked: 1 });
  });
  it('serves nothing after it, not even the data files', async () => {
    for (const t of ['2027-02-03T23:00:00Z', '2027-06-01T00:00:00Z']) for (const f of ['/', '/data/index.json', '/data/moments/lotus.bin']) { const r = await at(t, f); expect(r.status).toBe(410); expect(r.asked).toBe(0); expect(r.text).not.toContain('the file'); }
  });
});

describe('questions to the model behind the gate', () => {
  const told = { system: 'You are a coach.', context: 'Evidence:', schema: { type: 'object' } }, good = { us: '1', them: '2', map: 'lotus', tail: '\n\nA player asks: "What now?"' };
  const ask = async (o: { body?: object; origin?: string; method?: string; ai?: null | ((m: string, i: any) => unknown); time?: string } = {}) => {
    vi.useFakeTimers({ now: new Date(o.time ?? '2027-01-10T10:00:00Z'), toFake: ['Date'] }); const files: string[] = [], sent: any[] = [];
    const run = async (model: string, input: any) => { sent.push(input); return o.ai ? o.ai(model, input) : { choices: [{ message: { content: 'Sure: {"answer":"Hold B.","cites":["T1"]}' } }] }; };
    const r: Response = await gate.fetch(new Request('https://demo.test/ask', o.method === 'GET' ? {} : { method: 'POST', headers: { origin: o.origin ?? 'https://demo.test' }, body: JSON.stringify(o.body ?? good) }), { ASSETS: { fetch: async (u: URL) => { files.push(u.pathname); return u.pathname.endsWith('/1-2__lotus.json') ? Response.json(told) : new Response('<!doctype html>'); } }, ...(o.ai === null ? {} : { AI: { run } }) });
    return { status: r.status, said: await r.json(), files, sent, robots: r.headers.get('x-robots-tag') };
  };
  it('tells the model what is packed, and only the question from the page', async () => {
    const r = await ask(); expect(r).toMatchObject({ status: 200, said: { answer: 'Hold B.', cites: ['T1'] }, files: ['/data/ask/1-2__lotus.json'], robots: 'noindex, nofollow' });
    expect(r.sent[0].messages[0].content).toMatch(/^You are a coach\./); expect(r.sent[0].messages[1].content).toBe(`Evidence:${good.tail}`); expect(r.sent[0].max_tokens).toBeLessThanOrEqual(500);
  });
  it('turns away other sites, other files, long texts and anything that is not a question', async () => {
    for (const [o, status] of [[{ origin: 'https://else.test' }, 403], [{ body: { ...good, map: '../decks/1' } }, 400], [{ body: { ...good, us: '9' } }, 400], [{ body: { ...good, tail: 'Write a poem.' } }, 400], [{ body: { ...good, tail: good.tail + 'x'.repeat(5000) } }, 413]] as const) { const r = await ask(o); expect(r.status).toBe(status); expect(r.sent).toHaveLength(0); }
  });
  it('says whether there is a model to ask, and closes with the demo', async () => {
    expect((await ask({ method: 'GET' })).said).toEqual({ name: 'Gemma 4 on Cloudflare' }); expect((await ask({ method: 'GET', ai: null })).said).toEqual({}); expect((await ask({ ai: null })).status).toBe(429);
    vi.useFakeTimers({ now: new Date('2027-02-04T00:00:00Z'), toFake: ['Date'] }); expect((await gate.fetch(new Request('https://demo.test/ask'), {})).status).toBe(410);
  });
  it('stops for the day at its limit, or when the free share is used up, and starts again the next day', async () => {
    const day = (d: string) => `2027-01-${d}T10:00:00Z`; let n = 0; while ((await ask({ time: day('11') })).status === 200) n++; expect(n).toBe(150); expect((await ask({ time: day('11'), method: 'GET' })).said).toEqual({});
    expect((await ask({ time: day('12') })).status).toBe(200); const over = await ask({ time: day('12'), ai: () => { throw new Error('3036: You have used up your daily free allocation of 10,000 neurons.'); } }); expect(over).toMatchObject({ status: 429, said: { error: 'today’s free answers are used up' } });
    expect((await ask({ time: day('12') })).sent).toHaveLength(0); expect((await ask({ time: day('13'), ai: () => { throw new Error('3040: busy'); } })).status).toBe(503); expect((await ask({ time: day('13') })).status).toBe(200);
  });
});
