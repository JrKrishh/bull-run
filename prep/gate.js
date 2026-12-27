// Runs before every request to the hosted demo (Cloudflare Pages `_worker.js`). The data licence ends with the judging,
// so the demo closes itself then: no page and no file is served after that, on any of its addresses.
const CLOSES = Date.parse('2027-02-03T15:00:00-08:00');   // the end of the Judging Period in the hackathon's rules

export default {
  async fetch(request, env) {
    if (Date.now() >= CLOSES) return new Response('The judging of "Sky\'s The Limit" 2026 is over, and so is this demo: its match data was licensed for the hackathon only.\n\nThe code: https://github.com/JrKrishh/bull-run\n', { status: 410, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' } });
    const file = await env.ASSETS.fetch(request), page = new Response(file.body, file);
    page.headers.set('x-robots-tag', 'noindex, nofollow');
    return page;
  },
};
