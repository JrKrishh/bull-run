// What the strategist is told, and how its words are read: shared by the server, which writes plans and answers questions,
// and the judges' demo, where the page itself asks a model that Cloudflare runs. Nothing in here touches a file.
import { complete, plainPlan, problems, search, type Call, type Pack, type Phase } from './gameplan.ts';

/** free: good enough to compose calls. A small model only explains the built-in ones and hands out the jobs. */
export interface Writer { id: string; name: string; free: boolean; ask: (system: string, user: string, schema: object) => Promise<any> }

/** The start of the question in what a model is sent. In the demo everything before it comes from a packed file. */
export const ASKED = '\n\nA player asks: ';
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
9. When one of your players uses an ability, name both: "gia's Paranoia", not "utility" or "a flash". The Y line of your players lists what each of them carries. Nobody carries anything else. Spread the jobs over your five.
10. Do not say what a wall, a corner or a smoke does on the map, or who sees whom, unless the evidence says it.
"title": at most six words, what a player would shout in the round: "Flash B Site, then enter", never "Hit the B Garage crosshair". "do": one or two sentences with the instruction. "why": one sentence that explains it from the evidence.`;
export const CALL = { type: 'object', properties: { title: { type: 'string' }, do: { type: 'string' }, why: { type: 'string' }, cites: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 6 } }, required: ['title', 'do', 'why', 'cites'], additionalProperties: false };
export const lines = (K: Pack, ids: (e: Pack['evidence'][number]) => boolean) => K.evidence.filter(ids).map(e => `${e.id}: ${e.brief}`).join('\n');
/** Clean ids out of the sentences and fill in citations it forgot where only one line can be meant. */
export function tidy(K: Pack, c: any, phase: Phase, whole = false): Call {
  const names = (t: string) => K.names.reduce((q, n) => (n.length < 3 ? q : q.replace(new RegExp(`(?<!\\w)${n.replace(/\W/g, '\\$&')}(?!\\w)`, 'gi'), m => (m === m.toLowerCase() ? m : n))), t);   // "Oxy" -> "OXY"
  const clean = (s: unknown) => names(String(s ?? '')).replace(/\s*[[(](?:[TYWLX]\d+(?:,\s*)?)+[\])]/g, '').replace(/\s*\b(?:cit(?:e|es|ed|ing)|evidence|sources?):?\s*(?:[TYWLX]\d+(?:,| and)?\s*)+\.?/gi, '').trim();
  const call: Call = { phase, title: clean(c.title).replace(/\.$/, ''), do: clean(c.do), why: clean(c.why), cites: (Array.isArray(c.cites) ? c.cites : []).map((s: unknown) => String(s).replace(/[^A-Z0-9]/g, '')) };
  return { ...call, cites: complete(K, call, whole ? null : phase) };
}

const TALK = (K: Pack) => `You are a coach of ${K.us}, a VALORANT team that plays ${K.them} next, on ${K.map}. A player asks you something. Under the question is everything you know about it.
Answer in two short sentences: what we know, then what that means for your players. Say only what is written there. If it says something made no difference, say it is not worth doing. No numbers. Players are "they", never "he" or "she".`;
/** The form of an answer. */
export const SAID = { type: 'object', properties: { answer: CALL.properties.do, cites: { ...CALL.properties.cites, minItems: 1 } }, required: ['answer', 'cites'], additionalProperties: false };
const named = (s: string, n: string) => new RegExp(`(?<!\\w)${n.replace(/[^\w ]/g, '\\$&')}(?!\\w)`, 'i').test(s);
/** After the plant the spike is theirs or yours: advice for holding it and the calls built on that are for your own. */
const ours = (e: Pack['evidence'][number]) => e.key.startsWith('play:') && e.side === 'atk', holds = (K: Pack, c: Call) => c.cites.some(id => { const e = K.evidence.find(x => x.id === id); return !!e && ours(e); });
/** What a question is answered from: the evidence and the calls the team already has, sorted by whose attack it is. In one long list, models took "on attack" for either side. */
export function context(K: Pack, calls: Call[]): string {
  const held = (c: Call) => holds(K, c);
  const parts: [string, (e: Pack['evidence'][number]) => boolean, (c: Call) => boolean][] = [
    ['WHEN THEY ATTACK AND YOU DEFEND', e => e.phase === 'defend', c => c.phase === 'defend'], ['WHEN YOU ATTACK AND THEY DEFEND', e => e.phase === 'attack', c => c.phase === 'attack'],
    ['AFTER THEY PLANTED: YOU RETAKE', e => e.phase === 'plant' && !ours(e), c => c.phase === 'plant' && !held(c)], ['AFTER YOU PLANTED: YOU HOLD THE SPIKE', e => e.phase === 'plant' && ours(e), c => c.phase === 'plant' && held(c)],
    ['WHAT THEY COULD READ IN YOU', e => e.phase === 'mirror', c => c.phase === 'mirror'], ['AT ANY TIME', e => e.phase == null, () => false]];
  return parts.map(([title, of, mine]) => { const own = calls.filter(mine), l = lines(K, of); return l || own.length ? `${title}\n${l}${own.length ? `\nYour calls for it, checked against the evidence:\n${own.map(c => `- ${c.title}. ${c.do} (${c.cites.join(', ')})`).join('\n')}` : ''}` : ''; }).filter(Boolean).join('\n\n');
}
/** A question, answered from the evidence and the plan. A small model gets only the lines that match it: among forty it overlooked the right one and said there was none. */
export async function answer(w: Writer, K: Pack, question: string, calls: Call[] = plainPlan(K).calls): Promise<{ answer: string; cites: string[]; problems: string[] }> {
  const best = search(K, question, 6), few = !w.free && best.length > 0, q = JSON.stringify(question.slice(0, 300)), ids = best.map(e => e.id), text = CALL.properties.do;
  const spike = calls.filter(c => c.phase === 'plant' && (holds(K, c) ? /\bwe(?:'ve| have)? plant|\bour plant|hold the spike/i : /\bretake|\bthey(?:'ve| have)? plant|\btheir plant/i).test(question));   // whose plant it is, the search below does not know
  const who = K.names.filter(n => named(question, n)), side: Phase | null = /\bthey (?:attack|hit|push|rush|come)|\bwe (?:defend|hold)|\b(?:on|our) defen[cs]e/i.test(question) ? 'defend' : /\bwe (?:attack|hit|push|rush)|\bthey (?:defend|hold)|\b(?:on|our) attack/i.test(question) ? 'attack' : null;
  const speak = calls.filter(c => [...K.names, ...K.places].some(n => named(question, n) && named(`${c.title}. ${c.do}`, n))), same = speak.filter(c => c.phase === side), top = best.find(e => e.key !== 'roster' && calls.some(c => c.cites.includes(e.id)));
  const about = [...new Set([...spike, ...(same.length ? same : speak.length || !top ? speak : calls.filter(c => c.cites.includes(top.id)))])], hint = spike.length ? [...new Set(spike.flatMap(c => c.cites))] : ids;
  // Whose attack it is about, if the question names neither a side nor a player but all their habits found for it are from one: a small model otherwise adds advice for the other.
  const found = [...new Set(best.filter(e => e.group === 'them' && e.key !== 'roster').map(e => e.phase))], half = side ?? (!who.length && found.length === 1 && (found[0] === 'attack' || found[0] === 'defend') ? found[0] : null), when = half === 'attack' ? 'when we attack and they defend' : 'when they attack and we defend';
  const ask = async (more = '') => {
    const r = few ? { ...await w.ask(TALK(K), `The player asks: ${q}\n\n${best.map(e => `- ${e.brief}${e.so ? ` For your players: ${e.so}` : ''}`).join('\n')}${more}`, { type: 'object', properties: { answer: text }, required: ['answer'], additionalProperties: false }), cites: ids }
      : await w.ask(rules(K), `${context(K, calls)}${ASKED}${q}${hint.length ? `\nThese lines match the question best: ${hint.join(', ')}.` : ''}${who.length ? `\n${who.map(n => { const p = K.five.find(p => p.name === n); return p ? `${n} is one of your own players (${p.agent})` : `${n} plays for ${K.them}`; }).join('. ')}.` : ''}${half ? `\nThis is about ${when}: take advice (W and L lines, calls) only from that part.` : ''}${about.length ? `\nThese of your calls speak of it: ${about.map(c => `"${c.title}"`).join(', ')}.` : ''}\nAnswer in two to four sentences: what we know about it, then what your players do. If calls of the plan answer it, use them, with the names and abilities in them, and cite the ids behind them. T lines are what ${K.them} do, not what you should do. Never write "on attack" or "on defence": write "when they attack" or "when we attack". If no call of the plan covers it, do not say so: say what we know, then what works in that situation (W lines), with a player for it. Only if nothing above says anything about it, say so in one sentence.${more}`, SAID);
    const c = tidy(K, { do: r.answer, cites: r.cites }, 'defend', true), none = /\bevidence\b[^.]{0,20}\b(?:not|no|nothing)\b|\b(?:no|not have|not have any) (?:specific )?evidence\b/i.test(c.do), both = /\bwhen (?:they|we|you) (?:attack|hit|come|go|plant)/i.test(c.do);
    if (none && !ids.some(id => c.cites.includes(id))) return { c: { ...c, cites: [] }, bad: ids.length ? [`says the evidence does not cover it, but ${ids[0]} does`] : [] };
    // Their player "when we attack", said from a line about their own attack: a small model swaps the sides.
    const swapped = c.do.split(/[.!?;](?:\s|$)/).flatMap(s => { const us = /\bwhen we (?:attack|hit)/i.test(s), them = /\bwhen (?:they (?:attack|hit)|we defend)/i.test(s); return us === them ? [] : K.names.filter(n => !K.five.some(p => p.name === n) && named(s, n)).filter(n => { const l = K.evidence.filter(e => c.cites.includes(e.id) && e.group === 'them' && e.side && named(e.text, n)); return l.length > 0 && l.every(e => e.side === (us ? 'atk' : 'def')); }).map(n => `says what ${n} does when ${us ? 'we' : 'they'} attack, but ${n} plays for ${K.them} and does that when ${us ? 'they' : 'we'} attack`); });
    // Advice for our own defence given for their defence, or the other way round.
    const plays = K.evidence.filter(e => c.cites.includes(e.id) && e.key.startsWith('play:') && (e.phase === 'attack' || e.phase === 'defend'));
    const mixed = c.do.split(/[.!?;](?:\s|$)/).some(s => /\bwhen (?:we (?:attack|hit)|they defend)/i.test(s) && /\b(?:one more defender|(?:when|moment) they (?:arrive|come|hit)|let them walk)/i.test(s)), other = !about.length && half && plays.length > 0 && plays.every(e => e.phase !== half);
    if (mixed || other) swapped.push(`gives advice for ${half === 'defend' && !mixed ? 'our attack' : 'our defence'}, but the question is about ${mixed ? 'when we attack and they defend' : when}`);
    return { c, bad: swapped.length ? swapped : c.do.split(/\s+/).length < (few ? 4 : 8) ? ['does not answer the question']
      : problems(K, c).filter(b => !new RegExp(`\\b${b.match(/^talks about ([A-C]),/)?.[1] ?? '-'}\\b`).test(question) && !(both && /^mixes advice/.test(b))) };   // it may repeat a site the question named, and speak of both sides if it says which is which
  };
  let r = await ask(); if (r.bad.length) r = await ask(`\nYour last answer was refused by the fact checker because it ${r.bad.join('; it ')}. Avoid that.`);
  return { answer: r.c.do, cites: r.c.cites.filter(id => K.evidence.some(e => e.id === id)), problems: r.bad };
}
