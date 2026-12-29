// Runs before every request to the hosted demo (Cloudflare Pages `_worker.js`). The data licence ends with the judging,
// so the demo closes itself then: no page and no file is served after that, on any of its addresses.
// It also passes questions to a model that Cloudflare runs (free share, nothing kept, nothing trained on). The page sends
// only the question; what the model is told about the two teams comes from the packed files, so this answers nothing else.
const CLOSES = Date.parse('2027-02-03T15:00:00-08:00');   // the end of the Judging Period in the hackathon's rules
const MODEL = '@cf/google/gemma-4-26b-a4b-it', NAME = 'Gemma 4 on Cloudflare', ADAY = 150, LONGEST = 4000;
const HEAD = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' };
let day = '', asked = 0;   // counted per running copy of this file; the free plan's own limit is the one that cannot be passed

const say = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...HEAD, 'content-type': 'application/json' } });
async function question(request, env) {
  const today = new Date().toISOString().slice(0, 10); if (day !== today) { day = today; asked = 0; }
  const open = !!env.AI && asked < ADAY;
  if (request.method === 'GET') return say(open ? { name: NAME } : {});
  if (request.method !== 'POST' || request.headers.get('origin') !== new URL(request.url).origin) return say({ error: 'not from here' }, 403);
  if (!open) return say({ error: 'today’s free answers are used up' }, 429);
  const body = await request.text(); if (body.length > LONGEST) return say({ error: 'too long' }, 413);
  let told, tail;
  try {
    const q = JSON.parse(body); tail = q.tail;
    if (![q.us, q.them, q.map].every(s => /^[\w-]{1,24}$/.test(s)) || typeof tail !== 'string' || !tail.startsWith('\n\nA player asks: ')) throw 0;
    told = await (await env.ASSETS.fetch(new URL(`/data/ask/${q.us}-${q.them}__${q.map}.json`, request.url))).json();
  } catch { return say({ error: 'bad request' }, 400); }
  asked++;
  try {
    const r = await env.AI.run(MODEL, { messages: [{ role: 'system', content: `${told.system}\nAnswer with JSON only, in this form: ${JSON.stringify(told.schema)}` }, { role: 'user', content: told.context + tail }],
      response_format: { type: 'json_schema', json_schema: told.schema }, max_tokens: 500, temperature: 0.2, chat_template_kwargs: { enable_thinking: false } });
    const text = r.choices?.[0]?.message?.content ?? r.response; return say(typeof text === 'string' ? JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) : text);
  } catch (e) {
    const over = /\b3036\b|\bneurons\b/i.test(String(e)); if (over) asked = ADAY; console.log(String(e));
    return say({ error: over ? 'today’s free answers are used up' : 'the model did not answer' }, over ? 429 : 503);
  }
}

export default {
  async fetch(request, env) {
    if (Date.now() >= CLOSES) return new Response('The judging of "Sky\'s The Limit" 2026 is over, and so is this demo: its match data was licensed for the hackathon only.\n\nThe code: https://github.com/JrKrishh/bull-run\n', { status: 410, headers: { ...HEAD, 'content-type': 'text/plain; charset=utf-8' } });
    if (new URL(request.url).pathname === '/ask') return question(request, env);
    const file = await env.ASSETS.fetch(request), page = new Response(file.body, file);
    page.headers.set('x-robots-tag', 'noindex, nofollow');
    return page;
  },
};
