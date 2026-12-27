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
