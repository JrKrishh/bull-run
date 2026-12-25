// The check of "Set plays" (src/playbook.ts): plays found in a team's earlier matches against its next match on that map.
// `node prep/playbook.ts` runs it on the last 30% of the matches and writes local-data/utility/plays.json;
// `node prep/playbook.ts 0.4 0.7 near=500 least=4` tries other rules on another stretch and writes nothing.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { hits, openingOf, playbook, ran, RULES, type PlaybookCheck, type PlayRules } from '../src/playbook.ts';
import { roundsOf, type Utility } from '../src/utility.ts';

export function readUtility(out: string): Map<string, Utility> {
  const dir = path.join(out, 'utility'); return new Map(readdirSync(dir).filter(f => f.endsWith('.bin')).map(f => { const m = f.slice(0, -4), b = readFileSync(path.join(dir, f)); return [m, { ...JSON.parse(readFileSync(path.join(dir, `${m}.json`), 'utf8')), casts: new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) }]; }));
}

export function checkPlaybook(all: Map<string, Utility>, from: number, to: number, R: PlayRules = RULES, every = 1): PlaybookCheck & { gain: number; perTeam: number; sure: unknown; unknown: unknown } {
  const T = { teams: 0, plays: 0, rounds: 0, said: 0, was: 0, usual: 0, gain: 0, again: 0, others: 0, known: 0 }, rest = { n: 0, was: 0, usual: 0 }, shown = { n: 0, was: 0, said: 0, before: 0, beforeSaid: 0, b: 0 }, sure = { n: 0, play: 0, team: 0, said: 0 }, unknown = { n: 0, said: 0, was: 0 }, site = { n: 0, play: 0, team: 0 }, won = { n: 0, was: 0, o: 0, other: 0 }; let nth = 0;
  for (const U of all.values()) for (let g = Math.floor(from * U.games.length); g < Math.floor(to * U.games.length); g++) for (const team of U.games[g].teams) for (const side of ['atk', 'def'] as const) {
    if (nth++ % every) continue; const B = playbook(U, { team, side, last: 16, upto: g }, R); if (B.games.length < 3 || B.rounds < 20) continue; T.teams++;
    const now = roundsOf(U, { team, side, buy: 'all', who: null, from: -99, to: 999, last: 1, upto: g + 1 }).mine.filter(r => ['full', 'force'].includes(U.rounds[r].buy[side === 'atk' ? 0 : 1])), casts = openingOf(U, side, R.open), five = U.games[g].agents.slice(U.games[g].teams.indexOf(team) * 5).slice(0, 5);
    const past = roundsOf(U, { team, side, buy: 'all', who: null, from: -99, to: 999, last: 16, upto: g }).mine, count = new Map<string, number>(); for (const r of past) { const s = U.rounds[r].site; if (s) count.set(s, (count.get(s) ?? 0) + 1); } const top = (m: Iterable<[string, number]>) => [...m].filter(x => x[0] !== '-').sort((a, b) => b[1] - a[1])[0]?.[0], usually = top(count);
    for (const p of B.plays) {
      if (!p.pieces.every(x => five.includes(x.agent)) || !now.length) continue; const n = now.length, came = now.map(r => ran(hits(p.pieces, casts[r], R), p.pieces.length)), k = came.filter(Boolean).length; if (p.usual == null) { unknown.n += n; unknown.said += p.p * n; unknown.was += k; continue; }
      T.plays++; T.rounds += n; T.said += p.p * n; T.was += k; T.usual += p.usual * n; T.gain += k * ((1 - p.usual) ** 2 - (1 - p.p) ** 2) + (n - k) * (p.usual ** 2 - p.p ** 2); T.again += k ? 1 : 0; T.others += 1 - (1 - p.usual) ** n;
      const late = p.pieces.slice(2); for (const [i, r] of now.entries()) { const l = hits(late, casts[r], R) > 0; if (!late.length) { /* two abilities: nothing follows */ } else if (hits(p.pieces.slice(0, 2), casts[r], R) === 2) { rest.n++; rest.was += l ? 1 : 0; } else { rest.usual += l ? 1 : 0; T.known++; } const before = came.slice(0, i).some(Boolean); if (before) { shown.n++; shown.said += p.p; shown.was += came[i] ? 1 : 0; } else { shown.b++; shown.beforeSaid += p.p; shown.before += came[i] ? 1 : 0; } }
      const guess = top(Object.entries(p.sites)), went = Object.entries(p.sites).filter(x => x[0] !== '-').reduce((a, x) => a + x[1], 0), share = guess ? p.sites[guess] / went : 0; for (const [i, r] of now.entries()) { const w = (U.rounds[r].won === 1) === (side === 'atk') ? 1 : 0; if (came[i]) { won.n++; won.was += w; const s = U.rounds[r].site; if (side === 'atk' && s && guess && usually) { site.n++; site.play += s === guess ? 1 : 0; site.team += s === usually ? 1 : 0; if (share >= 0.7 && went >= 4) { sure.n++; sure.said += share; sure.play += s === guess ? 1 : 0; sure.team += s === usually ? 1 : 0; } } } else { won.o++; won.other += w; } }
    }
  }
  const f = (a: number, b: number) => +(a / Math.max(1, b)).toFixed(3);
  return { teams: T.teams, plays: T.plays, rounds: T.rounds, said: f(T.said, T.rounds), was: f(T.was, T.rounds), usual: f(T.usual, T.rounds), again: f(T.again, T.plays), others: f(T.others, T.plays), rest: { n: rest.n, was: f(rest.was, rest.n), usual: f(rest.usual, T.known) }, shown: { n: shown.n, said: f(shown.said, shown.n), was: f(shown.was, shown.n), before: f(shown.before, shown.b), beforeSaid: f(shown.beforeSaid, shown.b) }, site: { n: site.n, play: f(site.play, site.n), team: f(site.team, site.n) }, sure: { n: sure.n, said: f(sure.said, sure.n), play: f(sure.play, sure.n), team: f(sure.team, sure.n) }, unknown: { n: unknown.n, said: f(unknown.said, unknown.n), was: f(unknown.was, unknown.n) }, won: { n: won.n, was: f(won.was, won.n), other: f(won.other, won.o) }, gain: +T.gain.toFixed(1), perTeam: f(T.plays, T.teams) };
}

export function writePlaybookCheck(out: string, all: Map<string, Utility>) { const { gain: _, perTeam: _p, sure: _s, unknown: _u, ...check } = checkPlaybook(all, 0.7, 1); writeFileSync(path.join(out, 'utility', 'plays.json'), JSON.stringify(check)); return check; }

if (import.meta.main) {
  const [a, b, ...more] = process.argv.slice(2), out = path.resolve('local-data'), all = readUtility(out);
  if (!a) console.log(JSON.stringify(writePlaybookCheck(out, all)));
  else { const R = { ...RULES, set: { ...RULES.set } }; let every = 1; for (const [k, v] of more.map(x => x.split('='))) if (k === 'every') every = Number(v); else if (k in R.set) (R.set as unknown as Record<string, number>)[k] = Number(v); else (R as unknown as Record<string, number>)[k] = Number(v); console.log(more.join(' ').padEnd(44), JSON.stringify(checkPlaybook(all, Number(a), Number(b), R, every))); }
}
