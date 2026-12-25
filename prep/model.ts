// Small, explainable online models. Each one is used the same way: predict first, then learn from what happened,
// walking through the matches in date order, so no prediction ever sees its own round or anything later.

export type Dist = Map<string, number>;
export const top = (d: Dist, k = 1) => [...d].sort((a, b) => b[1] - a[1]).slice(0, k);

/**
 * Counts with back-off: league habits first, then the team's, then the player's own. Each level only moves the
 * prediction as far as its evidence allows: `strength` rounds of evidence weigh as much as the level above.
 */
export class Backoff {
  private tables = new Map<string, { n: number; c: Map<string, number> }>();
  private readonly strength: number[];
  constructor(strength: number[]) { this.strength = strength; }

  /** Distribution after each level; the last one uses everything. keys go from general to specific. */
  levels(keys: string[]): Dist[] {
    const out: Dist[] = [];
    let prev: Dist = new Map();
    keys.forEach((key, i) => {
      const t = this.tables.get(`${i}|${key}`);
      if (!t) { out.push(prev); return; }
      const a = prev.size ? this.strength[i] : 0, cur: Dist = new Map();
      for (const [o, p] of prev) cur.set(o, (a * p) / (t.n + a));
      for (const [o, n] of t.c) cur.set(o, (cur.get(o) ?? 0) + n / (t.n + a));
      out.push(cur); prev = cur;
    });
    return out;
  }
  learn(keys: string[], outcome: string) { keys.forEach((key, i) => this.learnAt(i, key, outcome)); }
  learnAt(level: number, key: string, outcome: string) {
    const k = `${level}|${key}`;
    let t = this.tables.get(k); if (!t) this.tables.set(k, (t = { n: 0, c: new Map() }));
    t.n++; t.c.set(outcome, (t.c.get(outcome) ?? 0) + 1);
  }
  seen(level: number, key: string) { return this.tables.get(`${level}|${key}`)?.n ?? 0; }
  counts(level: number, key: string, k = 5) { return [...(this.tables.get(`${level}|${key}`)?.c ?? [])].sort((a, b) => b[1] - a[1]).slice(0, k); }
}

/** Pick one of several options (sites) from features of each option: one set of weights shared by every map and team. */
export class Choice {
  w: number[]; readonly names: string[];
  private readonly g: number[];
  constructor(names: string[]) { this.names = names; this.w = names.map(() => 0); this.g = names.map(() => 1e-6); }
  probs(x: number[][]): number[] {
    const s = x.map(f => f.reduce((a, v, i) => a + v * this.w[i], 0)), m = Math.max(...s);
    const e = s.map(v => Math.exp(v - m)), z = e.reduce((a, b) => a + b, 0);
    return e.map(v => v / z);
  }
  learn(x: number[][], picked: number, rate = 0.08) {
    const p = this.probs(x);
    for (let i = 0; i < this.w.length; i++) {
      let d = 0;
      for (let o = 0; o < x.length; o++) d += ((o === picked ? 1 : 0) - p[o]) * x[o][i];
      this.g[i] += d * d;
      this.w[i] += (rate * d) / Math.sqrt(this.g[i]);
    }
  }
  /** What pushed option o up or down compared with the average option, strongest first. */
  why(x: number[][], o: number): { name: string; v: number }[] {
    return this.names.map((name, i) => ({ name, v: this.w[i] * (x[o][i] - x.reduce((a, f) => a + f[i], 0) / x.length) }))
      .sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
  }
}

const BINS = 36;
export const angDiff = (a: number, b: number) => { const d = Math.abs(a - b) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; };

/** Which way someone shoots from a place: a 36-way direction histogram, general habits first, then finer spot, then the player. */
export class Aim {
  private h = new Map<string, Float64Array>();
  private readonly strength: number[];
  constructor(strength: number[]) { this.strength = strength; }
  /** Direction and share of fights within 30 degrees after each level; null until something is known. */
  levels(keys: string[]): ({ angle: number; share: number } | null)[] {
    let p: Float64Array | null = null;
    return keys.map((key, lv) => {
      const t = this.h.get(key);
      if (t) {
        const own = new Float64Array(BINS); let n = 0;
        for (let i = 0; i < BINS; i++) { n += t[i]; if (t[i]) for (let d = -3; d <= 3; d++) own[(i + d + BINS) % BINS] += (t[i] * Math.exp(-(d * d) / 4)) / 3.42; }
        const a = p ? this.strength[lv] : 0, q = new Float64Array(BINS);
        for (let i = 0; i < BINS; i++) q[i] = (own[i] + a * (p ? p[i] : 0)) / (n + a);
        p = q;
      }
      if (!p) return null;
      let b = 0; for (let i = 1; i < BINS; i++) if (p[i] > p[b]) b = i;
      let share = 0; for (let d = -3; d <= 3; d++) share += p[(b + d + BINS) % BINS];
      return { angle: ((b + 0.5) / BINS) * 2 * Math.PI - Math.PI, share };
    });
  }
  seen(key: string) { return this.h.get(key)?.reduce((a, v) => a + v, 0) ?? 0; }
  learn(keys: string[], angle: number) {
    const i = Math.min(BINS - 1, Math.floor(((angle + Math.PI) / (2 * Math.PI)) * BINS));
    for (const key of keys) { let t = this.h.get(key); if (!t) this.h.set(key, (t = new Float64Array(BINS))); t[i]++; }
  }
}

/** Who wins a gun fight: gun against gun, then player skill, then each player's skill with that particular gun. */
export class Duel {
  private gun = new Map<string, number>(); private who = new Map<string, number>(); private both = new Map<string, number>();
  private readonly rate: [number, number, number];
  constructor(rate: [number, number, number] = [0.02, 0.05, 0.03]) { this.rate = rate; }
  /** P(first player wins), using the first `level` parts: 1 guns, 2 + player, 3 + player with this gun. */
  p(a: string, ga: string, b: string, gb: string, level: 1 | 2 | 3 = 3) {
    let s = (this.gun.get(ga) ?? 0) - (this.gun.get(gb) ?? 0);
    if (level >= 2) s += (this.who.get(a) ?? 0) - (this.who.get(b) ?? 0);
    if (level >= 3) s += (this.both.get(`${a}|${ga}`) ?? 0) - (this.both.get(`${b}|${gb}`) ?? 0);
    return 1 / (1 + Math.exp(-s));
  }
  learn(win: string, gw: string, lose: string, gl: string) {
    const e = 1 - this.p(win, gw, lose, gl), up = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) * 0.9995 + v);
    up(this.gun, gw, this.rate[0] * e); up(this.gun, gl, -this.rate[0] * e);
    up(this.who, win, this.rate[1] * e); up(this.who, lose, -this.rate[1] * e);
    up(this.both, `${win}|${gw}`, this.rate[2] * e); up(this.both, `${lose}|${gl}`, -this.rate[2] * e);
  }
}

/** Win rate pulled toward the usual rate when there are few fights, with its standard error. */
export function shrunk(w: number, l: number, prior: number, strength = 40) {
  const n = w + l + strength, p = (w + strength * prior) / n;
  return { p, se: Math.sqrt((p * (1 - p)) / n) };
}
/** Chance that rate a is really higher than rate b. */
export function chanceHigher(a: { p: number; se: number }, b: { p: number; se: number }) {
  const z = (a.p - b.p) / Math.hypot(a.se, b.se), t = 1 / (1 + 0.2316419 * Math.abs(z));
  const q = Math.exp((-z * z) / 2) * 0.3989423 * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z >= 0 ? 1 - q : q;
}
