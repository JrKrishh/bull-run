// The strategist: a language model that turns the evidence list into a game plan and explains it. It runs inside the dev
// server, on the machine that holds the data. Writers, best first: the Claude command line if it is signed in, else a
// local model through Ollama (free, nothing leaves the laptop). With neither, the app uses the built-in plan.
// Claude composes the calls itself. A small local model gets the built-in calls one by one, hands out the jobs and explains
// them. Every call goes through the checker in src/gameplan.ts: one chance to repair, then it is thrown away.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import type { Plugin } from 'vite';
import type { Deck, ForecastFile, Index, MapData, NookFile } from '../src/data.ts';
import { buildPack, complete, ideaFor, PHASES, plainPlan, problems, search, sortOf, type Call, type Evidence, type Pack, type Phase, type Plan } from '../src/gameplan.ts';

const OUT = path.resolve('local-data'), OLLAMA = process.env.OLLAMA_HOST?.replace(/^(?!http)/, 'http://') ?? 'http://127.0.0.1:11434';
const read = <T,>(f: string): T => JSON.parse(readFileSync(path.join(OUT, f), 'utf8')) as T;
/** free: good enough to compose calls. A small model only explains the built-in ones and hands out the jobs. */
export interface Writer { id: string; name: string; free: boolean; ask: (system: string, user: string, schema: object) => Promise<any> }

// ---------- Writers ----------
async function ollama(): Promise<Writer | null> {
  try {
    const { models } = await (await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(1500) })).json() as { models: { name: string }[] };
    const model = process.env.STRATEGIST_MODEL ?? models.map(m => m.name).find(n => /^(qwen|llama|gemma|mistral|phi)/i.test(n) && !/embed|coder|vl/i.test(n));
    if (!model) return null;
    return { id: 'local', name: `${model.split(/[-:](?=instruct|latest)/)[0]} on this machine`, free: false, ask: async (system, user, format) => {
      const res = await fetch(`${OLLAMA}/api/chat`, { method: 'POST', body: JSON.stringify({ model, format, stream: true, options: { temperature: 0.2, num_ctx: 4096, num_predict: 700 }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }) });
      if (!res.ok) throw new Error(`Ollama: ${res.status}`);
      let text = '', rest = ''; const dec = new TextDecoder();
      for await (const b of res.body as any) { const lines = (rest + dec.decode(b, { stream: true })).split('\n'); rest = lines.pop()!; for (const l of lines) if (l) text += JSON.parse(l).message?.content ?? ''; }
      return JSON.parse(text);
    } };
  } catch { return null; }
}

/** One answer from the Claude command line: no tools, no project files, nothing saved. */
function claude(system: string, user: string, schema: object): Promise<any> {
  const win = process.platform === 'win32', q = (s: string) => (win ? `"${s.replace(/"/g, '\\"')}"` : s);
  const args = ['-p', '--safe-mode', '--tools', q(''), '--no-session-persistence', '--model', process.env.STRATEGIST_CLAUDE ?? 'sonnet', '--output-format', 'json', '--json-schema', q(JSON.stringify(schema))];
  return new Promise((resolve, reject) => {
    const p = spawn('claude', args, { shell: win, cwd: OUT, timeout: 180000 }); let out = '';
    p.stdout.on('data', d => (out += d)); p.on('error', reject);
    p.on('close', () => { try { const r = JSON.parse(out); if (r.is_error) reject(new Error(r.result)); else resolve(r.structured_output ?? JSON.parse(r.result)); } catch { reject(new Error('Claude gave no answer')); } });
    p.stdin.end(`${system}\n\n${user}`);
  });
}
/** Is the command line there and signed in? Asked again after two minutes, so signing in does not need a restart. */
let signedIn: { at: number; ok: Promise<boolean> } | null = null;
function claudeReady(): Promise<boolean> {
  if (process.env.STRATEGIST_CLAUDE === 'off') return Promise.resolve(false);
  if (!signedIn || Date.now() - signedIn.at > 120000) signedIn = { at: Date.now(), ok: new Promise(resolve => {
    const p = spawn('claude auth status', { shell: true, timeout: 20000 }); let out = '';
    p.stdout.on('data', d => (out += d)); p.on('error', () => resolve(false)); p.on('close', () => { try { resolve(JSON.parse(out).loggedIn === true); } catch { resolve(false); } });
  }) };
  return signedIn.ok;
}
export async function writers(): Promise<Writer[]> {
  const [c, o] = await Promise.all([claudeReady(), ollama()]);
  return [...(c ? [{ id: 'claude', name: 'Claude', free: true, ask: claude }] : []), ...(o ? [o] : [])];
}

// ---------- Writing ----------
export const rules = (K: Pack) => `You are the strategy coach of ${K.us}, a professional VALORANT team. The next match is against ${K.them} on ${K.map}. You write calls for your players: short, plain, direct sentences ("you").
You get a list of evidence. Ids starting with T are habits of ${K.them}. Y is your own team. W is advice that was measured and works. L is advice that pointed the right way both times it was measured, but that is not proven to win rounds. X is advice that was tested and made no reliable difference.
Rules:
1. Build each call by joining what they will do (T) with what works (W): when it happens, what to do, and which of your players does it.
2. "cites" lists the ids the call is built on, usually two to four. Put ids only in "cites", never in the sentences.
3. Name a player, an agent or a place only if it is in the evidence you cite.
4. Write no numbers at all. The app shows them next to your sentence.
5. Never recommend X advice. You may say it is not worth the time, and cite it. L advice is a sensible default: recommend it, say it is not proven, and never tell them not to do it. At most one call may be about what not to do.
6. Do not promise a result. Do not invent habits.
7. "Stand at one place and watch another" is a crosshair: an ability against it goes to the place where they stand, and showing yourself in the place they watch puts you in their sight. A place where their defenders set up is held: go in somewhere else, or say how you clear it first.
8. Players are "they", never "he" or "she". Do not mix advice for a retake with advice for your own plant.
"title": at most six words, an instruction. "do": one or two sentences with the instruction. "why": one sentence that explains it from the evidence.`;
const CALL = { type: 'object', properties: { title: { type: 'string' }, do: { type: 'string' }, why: { type: 'string' }, cites: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 6 } }, required: ['title', 'do', 'why', 'cites'], additionalProperties: false };
const JOB: Record<Phase, string> = {
  defend: 'Write 4 calls for the rounds where they attack and you defend. One of them uses where their first smoke comes from or where they stand in a hit, if the evidence has it, and one says how to take the first fight.',
  attack: 'Write 4 calls for the rounds where you attack and they defend. One of them uses where fights from their spots go, which is where their crosshair most likely points, or where their first smoke comes from, if the evidence has it.',
  plant: 'Write 2 calls for after the plant: one for when you must retake, one for when you planted.', mirror: 'Write 2 or 3 calls about what they could read in your own habits, and how to break each one. Each call cites the Y habit it is about. You do not know that they have noticed.',
};
const lines = (K: Pack, ids: (e: Pack['evidence'][number]) => boolean) => K.evidence.filter(ids).map(e => `${e.id}: ${e.brief}`).join('\n');
/** Clean ids out of the sentences and fill in citations it forgot where only one line can be meant. */
export function tidy(K: Pack, c: any, phase: Phase, whole = false): Call {
  const names = (t: string) => K.names.reduce((q, n) => (n.length < 3 ? q : q.replace(new RegExp(`(?<!\\w)${n.replace(/\W/g, '\\$&')}(?!\\w)`, 'gi'), m => (m === m.toLowerCase() ? m : n))), t);   // "Oxy" -> "OXY"
  const clean = (s: unknown) => names(String(s ?? '')).replace(/\s*[[(](?:[TYWLX]\d+(?:,\s*)?)+[\])]/g, '').replace(/\s*\b(?:cit(?:e|es|ed|ing)|evidence|sources?):?\s*(?:[TYWLX]\d+(?:,| and)?\s*)+\.?/gi, '').trim();
  const call: Call = { phase, title: clean(c.title).replace(/\.$/, ''), do: clean(c.do), why: clean(c.why), cites: (Array.isArray(c.cites) ? c.cites : []).map((s: unknown) => String(s).replace(/[^A-Z0-9]/g, '')) };
  return { ...call, cites: complete(K, call, whole ? null : phase) };
}

export async function writePhase(w: Writer, K: Pack, phase: Phase, count: NonNullable<Plan['check']>): Promise<Call[]> {
  const list = lines(K, e => e.phase === phase || e.phase == null), out: Call[] = [], draft = plainPlan(K).calls.filter(c => c.phase === phase).map(({ title, do: act, cites }) => JSON.stringify({ title, do: act, cites })).join('\n');
  const got = await w.ask(rules(K), `Evidence:\n${list}\n\nPlain draft from the analyst:\n${draft}\n\n${JOB[phase]} Make them better than the draft: join pieces that belong together, give jobs to your players that fit their agents, and explain why it works against ${K.them}. Each call must be about something different.`, { type: 'object', properties: { calls: { type: 'array', items: CALL, minItems: 2, maxItems: 4 } }, required: ['calls'], additionalProperties: false });
  for (const raw of got.calls ?? []) {
    let c = tidy(K, raw, phase); let bad = problems(K, c); count.written++;
    if (!bad.length) { count.first++; out.push(c); continue; }
    try { c = tidy(K, await w.ask(rules(K), `Evidence:\n${list}\n\nThis call was refused by the fact checker:\n${JSON.stringify({ title: c.title, do: c.do, why: c.why, cites: c.cites })}\nProblems: it ${bad.join('; it ')}.\nWrite the call again without these problems.`, CALL), phase); bad = problems(K, c); } catch { /* keep the first reasons */ }
    if (bad.length) count.dropped.push(`${c.title}: ${bad.join('; ')}`); else { count.fixed++; out.push(c); }
  }
  return out;
}

const COACH = (K: Pack) => `You are the strategy coach of ${K.us}, a professional VALORANT team. The next match is against ${K.them} on ${K.map}. A call has been worked out from the evidence, and it is right. Say it to your players so that each of them knows their job and understands the reason. Plain, direct sentences.
"do": two short sentences. Keep every instruction and every name of the call. Give a job to one or two of your players, not more, and only where their agent fits it (smokes, entry, info, flank).
"why": one or two short sentences: what ${K.them} do, word for word from the T evidence, then why this answers it. W is about you, not about them.
Use only the players, agents and places in the evidence. Say nothing the evidence does not say. No numbers. Players are "they", never "he" or "she". No promises.`;
const WORDS = { type: 'object', properties: { do: { type: 'string' }, why: { type: 'string' } }, required: ['do', 'why'], additionalProperties: false };

/** A built-in call in the coach's words. The title and the evidence stay; nothing the call names may go missing. */
export async function explain(w: Writer, K: Pack, c: Call, count: NonNullable<Plan['check']>): Promise<Call> {
  const own = K.evidence.find(e => e.key === 'roster' && e.group === 'you')?.id, list = lines(K, e => c.cites.includes(e.id) || e.id === own);
  const keep = [...K.places, ...K.names].filter(n => new RegExp(`(?<!\\w)${n.replace(/[^\w ]/g, '\\$&')}(?!\\w)`).test(c.do));
  const ask = async (more: string) => {
    const r = await w.ask(COACH(K), `Evidence:\n${list}\n\nThe call:\n${JSON.stringify({ title: c.title, do: c.do, why: c.why })}${more}`, WORDS), full = tidy(K, { ...r, title: c.title, cites: c.cites }, c.phase);
    const n = { ...full, cites: full.cites.filter(id => c.cites.includes(id) || id === own) }, lost = keep.filter(k => !n.do.includes(k));
    return { n, bad: [...problems(K, n), ...(lost.length ? [`leaves out ${lost.join(', ')}`] : [])] };
  };
  count.written++;
  let r = await ask(''); if (!r.bad.length) { count.first++; return r.n; }
  const said = r.n; r = await ask(`\n\nYour last version was refused by the fact checker:\n${JSON.stringify({ do: said.do, why: said.why })}\nProblems: it ${r.bad.join('; it ')}.\nWrite it again without these problems.`);
  if (!r.bad.length) { count.fixed++; return r.n; }
  count.dropped.push(`${c.title}: ${r.bad.join('; ')}`); return { ...c, plain: true };
}

export async function writePlan(w: Writer, K: Pack, tell: (e: object) => void = () => {}): Promise<Plan> {
  const count = { written: 0, first: 0, fixed: 0, dropped: [] as string[] }, plain = plainPlan(K), calls: Call[] = []; let failed = '', idea = plain.idea;
  // "You are hard to read here" needs no coach.
  const settled = (c: Call) => c.phase === 'mirror' && !c.cites.some(id => /more than other teams/.test(K.evidence.find(e => e.id === id)!.brief));
  if (w.free) {
    const phases = (Object.keys(PHASES) as Phase[]).filter(p => plain.calls.some(c => c.phase === p)), parts: Partial<Record<Phase, Call[]>> = {};
    await Promise.all(phases.map(async p => {
      const own = plain.calls.filter(c => c.phase === p); let l = own.every(settled) ? own : await writePhase(w, K, p, count).catch(e => { failed = String(e?.message ?? e); return [] as Call[]; });
      if (!l.length) l = own.map(c => ({ ...c, plain: true })); parts[p] = l; tell({ phase: p, calls: l });
    }));
    for (const p of phases) calls.push(...parts[p]!);
  } else for (const [i, c] of plain.calls.entries()) {
    calls.push(settled(c) ? c : await explain(w, K, c, count).catch(e => { failed = String(e?.message ?? e); return { ...c, plain: true }; }));
    tell({ phase: c.phase, calls: [...calls, ...plain.calls.slice(i + 1)].filter(x => x.phase === c.phase), done: i + 1, of: plain.calls.length });
    if (i > 1 && failed && !(count.first + count.fixed)) break;   // the model is not answering
  }
  if (!(count.first + count.fixed)) throw new Error(failed || `none of its ${count.written} calls passed the fact check`);
  // The idea of the match in three sentences, held to the evidence of the calls it sums up.
  if (w.free) try {
    for (let go = 0; go < 2 && idea === plain.idea; go++) idea = ideaFor(K, String((await w.ask(rules(K), `These are your calls for the match:\n${calls.filter(c => c.phase !== 'mirror').map(c => `- ${PHASES[c.phase]}: ${c.title}. ${c.do}`).join('\n')}\n\nSum the plan up for the team in three short sentences: how you defend, how you attack, what matters most. Say what to do, not what to avoid. No numbers.${go ? '\nYour last answer was not a summary. Write only the three sentences you say to your players, starting with "On defence".' : ''}`, { type: 'object', properties: { idea: { type: 'string' } }, required: ['idea'], additionalProperties: false })).idea).trim(), calls);
  } catch { /* the plain idea stands */ }
  return { writer: w.name, idea, calls, check: count };
}

const TALK = (K: Pack) => `You are a coach of ${K.us}, a VALORANT team that plays ${K.them} next, on ${K.map}. A player asks you something. Under the question is everything you know about it.
Answer in two short sentences: what we know, then what that means for your players. Say only what is written there. If it says something made no difference, say it is not worth doing. No numbers. Players are "they", never "he" or "she".`;
/** A question, answered from the evidence. A small model gets only the lines that match it: among forty it overlooked the right one and said there was none. */
export async function answer(w: Writer, K: Pack, question: string): Promise<{ answer: string; cites: string[]; problems: string[] }> {
  const best = search(K, question, 6), few = !w.free && best.length > 0, q = JSON.stringify(question.slice(0, 300)), ids = best.map(e => e.id), text = CALL.properties.do;
  const ask = async (more = '') => {
    const r = few ? { ...await w.ask(TALK(K), `The player asks: ${q}\n\n${best.map(e => `- ${e.brief}${e.so ? ` For your players: ${e.so}` : ''}`).join('\n')}${more}`, { type: 'object', properties: { answer: text }, required: ['answer'], additionalProperties: false }), cites: ids }
      : await w.ask(rules(K), `Evidence:\n${lines(K, () => true)}\n\nA player asks: ${q}${ids.length ? `\nThese lines match the question best: ${ids.join(', ')}.` : ''}\nAnswer in two to four sentences from the evidence. If the evidence does not cover it, say so.${more}`, { type: 'object', properties: { answer: text, cites: { ...CALL.properties.cites, minItems: 1 } }, required: ['answer', 'cites'], additionalProperties: false });
    const c = tidy(K, { do: r.answer, cites: r.cites }, 'defend', true), none = /\bevidence\b[^.]{0,20}\b(?:not|no|nothing)\b/i.test(c.do);
    return { c, none, bad: c.do.split(/\s+/).length < (few ? 4 : 8) ? ['does not answer the question'] : ids.length && none ? [`says the evidence does not cover it, but ${ids[0]} does`]
      : problems(K, c).filter(b => !new RegExp(`\\b${b.match(/^talks about ([A-C]),/)?.[1] ?? '-'}\\b`).test(question)) };   // it may repeat a site the question named
  };
  let r = await ask(); if (r.bad.length) r = await ask(`\nYour last answer was refused by the fact checker because it ${r.bad.join('; it ')}. Avoid that.`);
  return { answer: r.c.do, cites: r.none ? [] : r.c.cites.filter(id => K.evidence.some(e => e.id === id)), problems: r.bad };
}

// ---------- The endpoint ----------
export function packFor(us: string, them: string, map: string): Pack {
  if (![us, them, map].every(s => /^[\w-]+$/.test(s))) throw new Error('bad request');
  const maybe = <T>(f: string) => (existsSync(path.join(OUT, f)) ? read<T>(f) : null), mine = maybe<Deck>(`decks/${us}__${map}.json`);
  return buildPack(read<Deck>(`decks/${them}__${map}.json`), mine, read<Index>('index.json').teams.find(t => t.id === us)?.name ?? 'Your team', read<MapData>(`maps/${map}.json`), read<ForecastFile>('forecast.json'), maybe<NookFile>(`nooks/${map}.json`), { people: maybe(`agents/${them}.json`), used: maybe(`agents/${them}__${map}.json`), check: maybe('agents/check.json'), after: maybe(`after/${map}.json`) });
}
// Plans are kept until the opponent plays another match on the map. They cite evidence by a name that survives a rebuild ("them/route:B", "play:near"), not by its place in the list.
export const nameOf = (e: Evidence) => (e.group === 'them' || e.group === 'you' ? `${e.group}/${e.key}` : e.key), dataOf = (them: string, map: string) => { const { games } = read<Deck>(`decks/${them}__${map}.json`); return `${games[0].date} ${games.length}`; };
const planFile = (us: string, them: string, map: string, writer: string) => path.join(OUT, 'plans', `${us}-${them}__${map}.${writer}.json`);
export function savePlan(us: string, them: string, map: string, writer: string, plan: Plan) {
  const file = planFile(us, them, map, writer), K = packFor(us, them, map), calls = plan.calls.map(c => ({ ...c, cites: c.cites.map(id => nameOf(K.evidence.find(e => e.id === id)!)) }));
  mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify({ data: dataOf(them, map), sorts: [...new Set(K.evidence.map(sortOf))], plan: { ...plan, calls } }));
}
/** Evidence that was added after the first plans were saved: those files do not say what their writer had seen. */
const PLACES = new Set(['aim', 'smokeAtk', 'smokeDef', 'stand', 'play:usedDef', 'play:stillDef']);
const LATER = new Set(['picks', 'open', 'use', 'throw', 'swarm', 'land', 'camp', 'aim', 'way', 'smokeAtk', 'smokeDef', 'stand', 'play:usedAtk', 'play:usedDef', 'play:stillAtk', 'play:stillDef', 'play:backDef']);
export function planFor(us: string, them: string, map: string, writer: string, known?: Pack): Plan | null {
  const file = planFile(us, them, map, writer); if (!existsSync(file)) return null;
  const K = known ?? packFor(us, them, map);
  const { data, plan, sorts } = JSON.parse(readFileSync(file, 'utf8')) as { data: string; plan: Plan; sorts?: string[] };
  if (data !== dataOf(them, map)) return null;
  const ids = new Map(K.evidence.map(e => [nameOf(e), e.id])); plan.calls = plan.calls.map(c => ({ ...c, cites: c.cites.map(n => ids.get(n) ?? n) }));   // evidence that is gone keeps its name, and the checker drops the call
  // Checked again on every read: the rules may be stricter than when it was written. A phase left empty gets its built-in calls,
  // and so does evidence its writer had never seen, or crosshairs, smokes and places in a hit that it left out.
  const plain = plainPlan(K).calls.map(c => ({ ...c, plain: true })), calls: Call[] = [];
  const kind = (id: string) => sortOf(K.evidence.find(e => e.id === id)!), unseen = (id: string) => (sorts ? !sorts.includes(kind(id)) : LATER.has(kind(id)));
  const spare = (c: Call, kept: Call[]) => { const l = c.cites.filter(id => PLACES.has(kind(id))); return l.length > 0 && !l.some(id => kept.some(k => k.cites.includes(id))); };
  for (const p of Object.keys(PHASES) as Phase[]) { const kept = plan.calls.filter(c => c.phase === p && !problems(K, c).length); calls.push(...(kept.length ? [...kept, ...plain.filter(c => c.phase === p && (c.cites.some(unseen) || spare(c, kept))).map(c => (c.cites.some(unseen) ? { ...c, added: true } : c))] : plain.filter(c => c.phase === p))); }
  return calls.some(c => !c.plain) ? { ...plan, calls, idea: ideaFor(K, plan.idea, calls.filter(c => !c.added)) } : null;
}
async function handle(req: IncomingMessage, res: ServerResponse) {
  const json = (o: unknown, code = 200) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
  if (req.method === 'GET') return json({ writers: (await writers()).map(({ id, name }) => ({ id, name })) });
  if (req.method !== 'POST' || !/^application\/json/.test(req.headers['content-type'] ?? '')) return json({ error: 'POST json' }, 415);   // a page on another site cannot send this without asking
  let body = ''; for await (const b of req) { body += b; if (body.length > 5000) return json({ error: 'too long' }, 413); }
  const { us, them, map, writer, question, fresh, peek } = JSON.parse(body), K = packFor(us, them, map);
  const ws = peek ? [] : await writers(), w = ws.find(x => x.id === writer) ?? ws[0]; if (!w && !peek) return json({ error: 'No writer: start Ollama with a model, or sign in to Claude.' }, 503);
  if (question) return json(await answer(w!, K, String(question)));
  const kept = fresh ? null : peek ? ['claude', 'gpu', 'local'].map(id => planFor(us, them, map, id, K)).find(p => p) ?? null : planFor(us, them, map, w!.id, K);
  res.setHeader('content-type', 'application/x-ndjson'); const tell = (e: object) => res.write(`${JSON.stringify(e)}\n`);
  if (kept) tell({ plan: kept });
  if (kept || peek) return res.end();
  try { const plan = await writePlan(w!, K, tell); savePlan(us, them, map, w!.id, plan); tell({ plan }); } catch (e) { tell({ error: (e as Error).message }); }
  res.end();
}
export const strategist = (): Plugin => {
  const use = (s: { middlewares: { use: (p: string, f: (req: IncomingMessage, res: ServerResponse) => void) => void } }) => { void claudeReady(); s.middlewares.use('/api/strategist', (req, res) => { handle(req, res).catch(e => { res.statusCode = 500; res.end(JSON.stringify({ error: String(e) })); }); }); };
  return { name: 'strategist', configureServer: use, configurePreviewServer: use };
};
