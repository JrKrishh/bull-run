// "My reads": what this player's own answers show, next to the model's score, and how good the model really is.
import { loadModel, type DrillType } from './data.ts';
import * as srs from './srs.ts';
import { tendencies } from './tendencies.ts';
import { app, esc, h, pct, TYPE_INFO, visit } from './ui.ts';

export async function showReads() {
  const gone = visit();
  const p = srs.current(), model = await loadModel().catch(() => null), rs = p ? srs.reads(p.id) : [];
  const row = (t: DrillType) => {
    const x = rs.filter(r => r.type === t); if (!x.length) return '';
    const m = x.filter(r => r.model != null), last = x.slice(-10);
    return `<tr><td class="hab">${TYPE_INFO[t][0]}</td><td class="c">${x.filter(r => r.correct).length} / ${x.length}</td><td class="c">${pct(last.filter(r => r.correct).length / last.length)}</td><td class="c">${m.length ? `${m.filter(r => r.model).length} / ${m.length}` : '-'}</td></tr>`;
  };
  const tips = tendencies(rs);
  const el = h(`<div class="screen board"><div class="evid">MY READS${p ? ` · ${esc(p.name.toUpperCase())}` : ''}</div>
    <h2 style="margin:6px 0 16px">What your own answers say about you</h2>
    ${!p ? '<p class="note">Pick a player on the Practice screen first.</p>' : !rs.length ? '<p class="note">No reads yet. Finish a few drills and this fills in.</p>' : `
    <table><tr><th>Drill</th><th>You</th><th>Your last 10</th><th>Model, same rounds</th></tr>${(Object.keys(TYPE_INFO) as DrillType[]).map(row).join('')}</table>
    <div class="tips">${tips.length ? tips.map(t => `<div class="tip ${t.kind}">${esc(t.text)} <small>(${t.n} reads)</small></div>`).join('') : `<p class="note">${rs.length} reads so far. Patterns show up from about 8 reads of one kind.</p>`}</div>
    <p class="note">Your next session leans toward the kinds of rounds you have been getting wrong.</p>`}
    ${model ? modelTable(model) : ''}</div>`);
  if (gone()) return; app.replaceChildren(el);
}

/** Straight from local-data/model.json: every line is a test on matches the model had not seen, next to the simple guess it has to beat. */
function modelTable(m: any): string {
  const one = (x: any) => pct(x.top1), site = m.site, mv = m.move, st = m.start, a = m.aim, d = m.duel, pl = m.plan;
  const rows: [string, string, string, string][] = [
    ['Which site they hit', one(site['full model']), `${one(site['follow the utility'])} follow their utility · ${one(site['team’s usual site'])} team’s usual site`, `${site['full model'].n} rounds`],
    ['Where a defender sets up (exact callout)', `${one(st['plus earlier rounds this match'])} (top 3: ${pct(st['plus earlier rounds this match'].top3)})`, `${one(st['plus the agent'])} usual for that agent · ${one(st['plus this team’s past'])} from past matches only`, `${st['plus the agent'].n} starts`],
    ['Exact callout 10 s later', `${one(mv['plus this team’s and player’s own past'])} (top 3: ${pct(mv['plus this team’s and player’s own past'].top3)})`, `${one(mv['stays put'])} says "stays put" · ${one(mv['plus heading, agent and teammates'])} without the player’s own past`, `${mv['stays put'].n} moments`],
    ['Which way they shoot (within 30°)', pct(a['plus the player’s own past'].within30), `${pct(a['from that exact spot'].within30)} without the player’s own past`, `${a['from that exact spot'].n} fights`],
    ['Who wins a gun fight', pct(d['plus the player with that gun'].right), `${pct(d['guns only'].right)} from the guns alone`, `${d['guns only'].n} fights`],
    ['Strategy of the next attack', one(pl['with the team’s own habits']), `${one(pl['league habit'])} most common in the league`, `${pl['league habit'].n} rounds`],
  ];
  return `<h2 style="margin:28px 0 6px">How good is the model?</h2><p class="note">Tested on the latest ${m.testGames} maps (from ${m.testFrom}), predicting each one from earlier matches only.</p>
    <table><tr><th>Prediction</th><th>Right</th><th>What it has to beat</th><th>Tested on</th></tr>${rows.map(r => `<tr>${r.map((c, i) => `<td class="${i === 1 ? 'c' : 'hab'}">${c}</td>`).join('')}</tr>`).join('')}</table>
    <p class="note">Site reads are for rounds that ended in a plant, paused about 12 s before it. Earlier in the round it knows less: ${m.siteByTime.map((x: any) => `${x.t} s in, ${one(x['full model'])}`).join(' · ')}.</p>`;
}
