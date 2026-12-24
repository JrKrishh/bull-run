// Name what a team did in a round, from positions and utility only. Plain rules, so a coach can check any label.
import type { Round } from './extract.ts';
import { deathTime, nearest, posNear, utilityToward, type Callout } from './round.ts';

export const ATTACKS = ['Fast hit', 'Execute', 'Late execute', 'Split', 'Fake or rotate', 'No site hit'] as const;
export type Attack = (typeof ATTACKS)[number];
export const ATTACK_MEANING: Record<Attack, string> = {
  'Fast hit': 'three on a site before 0:30 gone',
  Execute: 'three on a site between 0:30 and 1:00 gone',
  'Late execute': 'three on a site after 1:00 gone',
  Split: 'came into the site from two different areas at once',
  'Fake or rotate': 'showed another site first, with players or most of their utility, then hit this one',
  'No site hit': 'never got three onto a site and never planted',
};

export function attackPlan(r: Round, atk: number[], cs: Callout[], sites: Callout[]): { plan: Attack; site: string | null; t: number | null } {
  // Where every living attacker is at each snapshot.
  const at = (sn: (number | null)[]) => atk.flatMap(s => {
    const x = sn[1 + s * 2], y = sn[2 + s * 2];
    return x == null || y == null || deathTime(r, s) <= (sn[0] as number) ? [] : [{ s, x, y }];
  });
  const snaps = r.snaps.filter(s => (s[0] as number) >= 3000);
  let site: Callout | null = null, t = Infinity;
  for (const sn of snaps) {
    const ps = at(sn);
    for (const st of sites) if (ps.filter(p => Math.hypot(p.x - st.x, p.y - st.y) < 1800).length >= 3) { site = st; break; }
    if (site) { t = sn[0] as number; break; }
  }
  // A plant with fewer than three on site still counts as hitting it.
  if (r.plant && r.plant.t < t) { site = nearest(sites, r.plant.x, r.plant.y); t = r.plant.t; }
  if (!site) return { plan: 'No site hit', site: null, t: null };

  // Did they really show another site first? Utility there clearly outweighing the site they hit, or (from 0:10 on,
  // so spawn positions do not count) four players there, or three backed by at least as much utility.
  const before = snaps.filter(s => (s[0] as number) <= t - 8000), others = sites.map(s => s.sup).filter(s => s !== site!.sup);
  const util = new Map<string, number>();
  for (const u of utilityToward(r, atk, cs, t - 8000)) util.set(u.sup, (util.get(u.sup) ?? 0) + 1);
  const here = util.get(site.sup) ?? 0;
  const showed = others.some(o => {
    const u = util.get(o) ?? 0;
    if (u >= 3 && u > 2 * here) return true;
    return before.some(sn => {
      if ((sn[0] as number) < 10000) return false;
      const k = at(sn).filter(p => nearest(cs, p.x, p.y).sup === o).length;
      return k >= 4 || (k === 3 && u >= 1 && u >= here);
    });
  });
  if (showed) return { plan: 'Fake or rotate', site: site.sup, t };

  // Split: the attackers near the site when it is hit came from two or more different areas eight seconds earlier.
  const near = [...new Set(snaps.filter(s => Math.abs((s[0] as number) - t) <= 5000).flatMap(at).filter(p => Math.hypot(p.x - site!.x, p.y - site!.y) < 2500).map(p => p.s))];
  const earlier = before[before.length - 1];
  if (earlier && t - (earlier[0] as number) < 16000) {
    const from = new Map<string, Set<number>>();
    for (const p of at(earlier)) if (near.includes(p.s)) { const sup = nearest(cs, p.x, p.y).sup; if (sup !== 'Attacker Side') from.set(sup, (from.get(sup) ?? new Set()).add(p.s)); }
    if (from.size >= 2 && near.length >= 3) return { plan: 'Split', site: site.sup, t };
  }
  return { plan: t < 30000 ? 'Fast hit' : t < 60000 ? 'Execute' : 'Late execute', site: site.sup, t };
}

/** Where a hit came from: the callout most of the attackers at the site had been at six seconds before (never the site itself). */
export function entryOf(r: Round, atk: number[], cs: Callout[], site: Callout, t: number): { name: string; x: number; y: number } | null {
  const n = new Map<string, [number, number][]>();
  for (const s of atk) {
    const now = posNear(r, s, t, 3000), then = posNear(r, s, t - 6000, 3000);
    if (!now || !then || deathTime(r, s) <= t || Math.hypot(now[0] - site.x, now[1] - site.y) > 2500) continue;
    const c = nearest(cs, then[0], then[1]).name; if (c !== site.name) n.set(c, [...(n.get(c) ?? []), then]);
  }
  const top = [...n].sort((a, b) => b[1].length - a[1].length)[0]; if (!top) return null;
  return { name: top[0], x: top[1].reduce((q, p) => q + p[0], 0) / top[1].length, y: top[1].reduce((q, p) => q + p[1], 0) / top[1].length };
}

/** How the defenders were spread when the barriers dropped, e.g. "2 A · 1 B · 2 Mid". */
export function setup(r: Round, def: number[], cs: Callout[]): string | null {
  const sn = r.snaps.filter(s => Math.abs((s[0] as number) - 3000) <= 3500).sort((a, b) => Math.abs((a[0] as number) - 3000) - Math.abs((b[0] as number) - 3000))[0];
  if (!sn) return null;
  const n = new Map<string, number>();
  for (const s of def) { const x = sn[1 + s * 2], y = sn[2 + s * 2]; if (x == null || y == null) return null; const sup = nearest(cs, x, y).sup; n.set(sup, (n.get(sup) ?? 0) + 1); }
  const name = (s: string) => (s === 'Defender Side' ? 'back' : s === 'Attacker Side' ? 'pushed' : s);
  return [...n].sort((a, b) => a[0].localeCompare(b[0])).map(([s, k]) => `${k} ${name(s)}`).join(' · ');
}
