// The judges' demo (prep/demo.ts builds it): the same app without its server, on the files of one series. This part is only
// in that build. It answers what the server would answer, and says on every screen what is different from the full version.
import type { Packed } from '../prep/demo.ts';
import { answer, ASKED } from './coach.ts';
import { loadDeck, loadForecast, loadIndex, loadMap, loadMore, loadNooks, titleCase } from './data.ts';
import { buildPack, type Plan } from './gameplan.ts';
import { app, h, sel } from './ui.ts';

app.append(h('<div class="empty">Opening the game plan…</div>'));   // over a slow line the first files take a moment
const base = import.meta.env.BASE_URL, load = window.fetch.bind(window), here = (url: string) => `${base}data/${url.slice('/local-data/'.length)}`;
window.fetch = async (url, init) => {
  if (url === '/api/strategist') {
    // The saved plan stands. A question goes to a model that Cloudflare runs (prep/gate.js); without one it is looked up in the evidence.
    if (init?.method !== 'POST') return Response.json({ writers: talker ? [{ id: 'edge', name: talker, talks: true }] : [] });
    const { us, them, map, question } = JSON.parse(String(init.body)), saved = () => load(here(`/local-data/plans/${us}-${them}__${map}.json`)); if (!question) return saved();
    try { return Response.json(await reply(us, them, map, String(question), (JSON.parse((await (await saved()).text()) || '{}') as { plan?: Plan }).plan)); } catch (e) { return Response.json({ error: (e as Error).message }); }
  }
  return load(typeof url === 'string' && url.startsWith('/local-data/') ? here(url) : url, init);
};

/** The model behind /ask, by name. There is none where the demo runs from plain files, or when the day's free share is used up. */
const talker: string | null = await load(`${base}ask`).then(r => r.json()).then(o => o.name ?? null, () => null);
/** The same question and the same fact check as in the full version. Only the question leaves this page: the rest of what the model is told is packed. */
async function reply(us: string, them: string, map: string, question: string, plan?: Plan) {
  const [index, deck, mine, places, F, nooks, more] = await Promise.all([loadIndex(), loadDeck(them, map), loadDeck(us, map), loadMap(map), loadForecast(), loadNooks(map).catch(() => null), loadMore(them, map)]);
  const K = buildPack(deck, mine, index.teams.find(t => t.id === us)!.name, places, F, nooks, more);
  return answer({ id: 'edge', name: talker ?? '', free: true, ask: async (_, user) => {
    const r = await load(`${base}ask`, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(45000), body: JSON.stringify({ us, them, map, tail: user.slice(user.indexOf(ASKED)) }) }), said = await r.json(); if (!r.ok) throw new Error(said.error); return said;
  } }, K, question, plan?.calls);
}

const info: Packed = await (await load(here('/local-data/demo.json'))).json(), n = (v: number) => v.toLocaleString('en');
const SAYS: Record<string, () => string> = {
  plan: () => (talker ? 'The plans were written beforehand by an AI. Ask the strategist anything about this match: a small model answers live, and every answer is fact-checked.' : 'The plans were written beforehand by an AI. Questions are looked up in the evidence here; in the full version the AI answers them.'),
  rounds: () => 'Every round of the packed matches.',
  match: () => 'These calls were worked out beforehand, each one only from matches played earlier and from what had been seen by that second.',
  finder: () => { const m = info.maps[sel.map]; return m ? `Here it searches the ${m.packed} matches packed for ${titleCase(sel.map)}. The full version searches ${m.all}, so its answers differ.` : ''; },
  players: () => '', characters: () => 'Counted beforehand from all their matches. The rounds to watch are the packed ones.',
  after: () => { const m = info.maps[sel.map]; return m ? `Throws at the spike are counted from all ${m.all} matches on ${titleCase(sel.map)}. Where they plant and wait, and the rounds to watch, are from the ${m.packed} packed here.` : ''; },
  utility: () => { const m = info.maps[sel.map]; return m ? `Counted beforehand from all ${m.all} matches on ${titleCase(sel.map)}. Filters for one player, the five agents and the time are in the full version.` : ''; },
  setup: () => 'Your practice stays in this browser.', reads: () => 'Your reads stay in this browser.', board: () => 'Only players from this browser are listed.',
};
const strip = h(`<div class="demo" title="Match data © GRID and Riot Games, ability data © Cloud9. Shown under the hackathon’s data licence, for judging only. Riot Games does not endorse this project."><b>Judges’ demo</b><span>Cloud9 GC against SEN Otters, ${info.packed} of ${n(info.all)} matches.</span><span data-says></span><a href="./NOTICE.txt" target="_blank" rel="noopener">Match data © GRID and Riot Games</a></div>`), says = strip.querySelector('[data-says]')!;
document.querySelector('header')!.after(strip); document.body.classList.add('indemo');
const tell = () => { says.textContent = SAYS[document.body.dataset.screen ?? 'plan']?.() ?? ''; }; tell();
for (const on of ['click', 'change']) document.addEventListener(on, () => setTimeout(tell));
new MutationObserver(tell).observe(app, { childList: true });   // a screen that has loaded has settled on its map
