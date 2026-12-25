// Top-down map drawn only from data: the floor is everywhere pros were seen standing (no Riot artwork),
// oriented like the in-game minimap, with callout names placed from the community callout table. In 3D (src/stage.ts) the same
// calls draw on a clear layer over the scene, and players become figures: a screen does not need to know which it is.
import type { MapData } from './data.ts';
import type { Peg, Stage } from './stage.ts';
import { floorMask, walker, type Way } from './terrain.ts';

export const COLORS = {
  bg: '#0b1016', floor: '#1b2530', floorHot: '#243444', edge: '#5b7186', label: '#7f93a7', site: '#e8eef5',
  them: '#ff5a4e', us: '#5aa9ff', accent: '#00aeef', good: '#3ddc97', bad: '#ff5a4e', warn: '#ffc857',
};

// The painted floor is the slow part, and every drill in a session uses the same one: keep it per map and size.
const floors = new Map<string, HTMLCanvasElement>();
/** The one 3D scene, whose turn it is to use it, and what the user picked last. */
let stage: Stage | null = null, turn: MapView | null = null, deep = localStorage.getItem('map3d') !== 'off';

/** A player on the map. id: the same from picture to picture, so that the figure can walk; t: round clock, ms; aim: where they look, radians; shot: ms since they fired. */
export interface DotOpts { r?: number; ring?: string; dim?: boolean; alpha?: number; id?: string; t?: number; aim?: number | null; shot?: number }

export class MapView {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  m: MapData;
  private floor: HTMLCanvasElement | null = null;
  private scale = 1; private ox = 0; private oy = 0;
  private uMin = 0; private vMin = 0; private uSpan = 1; private vSpan = 1;

  /** Draws the screen again; set by screens that do not draw all the time, for when the map is turned. */
  redraw: (() => void) | null = null;
  /** In 3D: the camera stays with this player (a dot's id). Set by a click on the player too. */
  follow: string | null = null; private seen: { id: string; x: number; y: number }[] = [];
  private stage: Stage | null = null; private nth = 0; private due = false; private way: ReturnType<typeof walker> | null = null; private buttons: HTMLElement;

  constructor(canvas: HTMLCanvasElement, m: MapData) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d')!; this.m = m;
    const box = canvas.parentElement!; box.querySelector('.dims')?.remove(); this.buttons = document.createElement('div'); this.buttons.className = 'dims'; this.buttons.innerHTML = '<button data-d="2">2D</button><button data-d="3" title="Drag to turn the map, scroll to zoom. Where a click means something else, turn it with the right button.">3D</button><button data-d="home" title="Show the whole map again">Reset view</button><small>Click a player to follow them</small>'; box.append(this.buttons);
    this.buttons.onclick = e => { const d = (e.target as HTMLElement).dataset.d; if (!d) return; if (d === 'home') { this.follow = null; this.stage?.home(); this.redraw?.(); return; } deep = d === '3'; localStorage.setItem('map3d', deep ? 'on' : 'off'); void this.lift(); };
    let down = [0, 0]; canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
    canvas.addEventListener('click', e => {
      if (!this.stage || canvas.classList.contains('picking') || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return; const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      const [near] = this.seen.map(s => ({ id: s.id, d: Math.hypot(s.x - x, s.y - y) })).sort((a, b) => a.d - b.d); if (near?.d < 30) this.follow = near.id === this.follow ? null : near.id;
    });
    this.fit(); void this.lift();
  }

  /** Into 3D or back to flat, as picked. Without WebGL it stays flat. */
  private async lift() {
    if (deep) try {
      const { Stage } = await import('./stage.ts'); if (!this.canvas.isConnected || !deep) return; stage ??= new Stage(() => turn?.redraw?.()); turn = this; this.stage = stage; stage.mount(this.canvas, this.m, (x, y) => this.uv(x, y));
    } catch (e) { console.warn('No 3D here:', e); deep = false; }
    if (!deep && this.stage) { this.stage.canvas.remove(); this.stage.controls?.dispose(); this.stage = null; turn = null; }
    this.buttons.dataset.on = deep ? '3' : '2'; this.fit(); this.redraw?.();
  }
  get in3d() { return !!this.stage; }
  /** In 3D: fly to where these spots can be seen, or back to the whole map. The flat map always shows all of it. */
  fly(spots: [number, number][], room: number, ms: number) { this.follow = null; this.stage?.fly(spots, room, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms); }
  /** How somebody walks between two places on this map, around its walls. */
  path = (ax: number, ay: number, bx: number, by: number): Way => (this.way ??= walker(this.m))(ax, ay, bx, by);

  // World (cm) -> minimap uv. Falls back to plain x/y if the map has no orientation entry.
  uv(x: number, y: number): [number, number] {
    const v = this.m.view;
    if (!v) { const b = this.m.bounds; return [(x - b.min.x) / 10000, (b.max.y - y) / 10000]; }
    return [y * v.xMul + v.xAdd, x * v.yMul + v.yAdd];
  }
  toScreen(x: number, y: number): [number, number] {
    if (this.stage) return this.stage.screen(x, y);
    const [u, v] = this.uv(x, y);
    return [this.ox + (u - this.uMin) * this.scale, this.oy + (v - this.vMin) * this.scale];
  }
  toWorld(sx: number, sy: number): [number, number] { return this.stage ? this.stage.under(sx, sy, (u, v) => this.back(u, v)) : this.back((sx - this.ox) / this.scale + this.uMin, (sy - this.oy) / this.scale + this.vMin); }
  private back(u: number, v: number): [number, number] {
    const mv = this.m.view;
    if (!mv) { const b = this.m.bounds; return [u * 10000 + b.min.x, b.max.y - v * 10000]; }
    return [(v - mv.yAdd) / mv.yMul, (u - mv.xAdd) / mv.xMul];
  }
  /** How flat a circle on the ground looks. */
  private get flat() { return this.stage?.squash ?? 1; }
  /** screen pixels per metre */
  get pxPerM() { if (this.stage) return this.stage.scale; const [a] = this.toScreen(0, 0), [b] = this.toScreen(0, 100); return Math.abs(b - a) || Math.abs(this.toScreen(100, 0)[1] - this.toScreen(0, 0)[1]); }

  fit() {
    const dpr = window.devicePixelRatio || 1;
    const r = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(1, Math.round(r.width * dpr)); this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0); this.stage?.fit(); this.buttons.style.top = `${this.canvas.offsetTop + this.canvas.offsetHeight - 40}px`;
    // Extent of the walkable cells and the named places in uv.
    const { w, h, cell, bounds } = this.m, d = this.densityBytes();
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (d[j * w + i]) {
      const [u, v] = this.uv(bounds.min.x + (i + 0.5) * cell, bounds.min.y + (j + 0.5) * cell);
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    for (const c of this.m.callouts) { const [u, v] = this.uv(c.x, c.y); u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }   // a map with few matches has little floor
    const pad = 0.04 * Math.max(u1 - u0, v1 - v0);
    this.uMin = u0 - pad; this.vMin = v0 - pad; this.uSpan = u1 - u0 + 2 * pad; this.vSpan = v1 - v0 + 2 * pad;
    this.scale = Math.min(r.width / this.uSpan, r.height / this.vSpan);
    this.ox = (r.width - this.uSpan * this.scale) / 2; this.oy = (r.height - this.vSpan * this.scale) / 2;
    this.floor = null;
  }

  private bytes: Uint8Array | null = null;
  densityBytes(): Uint8Array {
    if (!this.bytes) { const s = atob(this.m.density); this.bytes = Uint8Array.from(s, c => c.charCodeAt(0)); }
    return this.bytes;
  }

  /** Paint the floor once into an offscreen canvas at display resolution. */
  private buildFloor() {
    const { w, h, cell, bounds } = this.m, d = this.densityBytes();
    const key = `${this.m.map} ${this.canvas.width}x${this.canvas.height}`, ready = floors.get(key);
    if (ready) { this.floor = ready; return; }
    // 1. Mask with a 1-cell closing so thin gaps between samples fill in.
    const mask = floorMask(d, w, h);
    // 2. Draw cells in screen space onto a canvas, blur, then threshold into floor + edge.
    const dpr = window.devicePixelRatio || 1, W = this.canvas.width, H = this.canvas.height;
    const raw = document.createElement('canvas'); raw.width = W; raw.height = H;
    const rc = raw.getContext('2d')!;
    rc.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cs = cell * this.pxPerM / 100 + 0.8;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      if (!mask[j * w + i]) continue;
      const [sx, sy] = this.toScreen(bounds.min.x + (i + 0.5) * cell, bounds.min.y + (j + 0.5) * cell);
      const heat = d[j * w + i] / 255;
      rc.fillStyle = `rgb(${Math.round(255 * heat)},0,0)`;
      rc.fillRect(sx - cs / 2, sy - cs / 2, cs, cs);
    }
    const blurred = document.createElement('canvas'); blurred.width = W; blurred.height = H;
    const bc = blurred.getContext('2d')!;
    bc.filter = `blur(${Math.max(1, cs * 0.35 * dpr)}px)`; bc.drawImage(raw, 0, 0);
    const src = bc.getImageData(0, 0, W, H), out = new ImageData(W, H);
    const A = src.data, O = out.data;
    const hex = (c: string) => [1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16));
    const [fr, fg, fb] = hex(COLORS.floor), [hr, hg, hb] = hex(COLORS.floorHot), [er, eg, eb] = hex(COLORS.edge);
    const inside = (k: number) => A[k * 4 + 3] > 110;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const k = y * W + x; if (!inside(k)) continue;
      const edge = !inside(k - 1) || !inside(k + 1) || !inside(k - W) || !inside(k + W);
      const o = k * 4, heat = Math.min(1, A[o] / Math.max(1, A[o + 3]) * 1.2);
      if (edge) { O[o] = er; O[o + 1] = eg; O[o + 2] = eb; }
      else { O[o] = fr + (hr - fr) * heat; O[o + 1] = fg + (hg - fg) * heat; O[o + 2] = fb + (hb - fb) * heat; }
      O[o + 3] = 255;
    }
    const fc = document.createElement('canvas'); fc.width = W; fc.height = H;
    fc.getContext('2d')!.putImageData(out, 0, 0);
    this.floor = fc;
    if (floors.size > 8) floors.clear();   // window resizes would pile them up
    floors.set(key, fc);
  }

  drawBase(opts: { labels?: boolean } = {}) {
    const c = this.ctx, r = this.canvas.getBoundingClientRect();
    if (this.stage) {   // the figures of this picture come from the calls that follow; the scene is drawn once they are done
      const s = this.stage; c.clearRect(0, 0, r.width, r.height); this.nth = 0; this.seen = []; s.follow(this.follow); s.begin(); if (!this.due) { this.due = true; queueMicrotask(() => { this.due = false; this.buttons.classList.toggle('play', this.seen.length > 0 && !this.canvas.classList.contains('picking')); if (this.stage) s.render(); }); }
    } else { c.fillStyle = COLORS.bg; c.fillRect(0, 0, r.width, r.height); if (!this.floor) this.buildFloor(); c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(this.floor!, 0, 0); c.restore(); }
    if (opts.labels === false) return;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const co of this.m.callouts) {
      const [sx, sy] = this.toScreen(co.x, co.y);
      if (/ Site$/.test(co.name)) {
        c.font = '700 26px Bahnschrift, "Segoe UI", sans-serif'; c.fillStyle = 'rgba(232,238,245,0.20)';
        c.fillText(co.sup, sx, sy);
      } else {
        c.font = '500 10px Bahnschrift, "Segoe UI", sans-serif'; c.fillStyle = this.stage ? 'rgba(200,214,228,0.75)' : 'rgba(127,147,167,0.55)';
        c.fillText(co.name.replace(/^(Attacker|Defender) Side /, ''), sx, sy);
      }
    }
  }

  dot(x: number, y: number, color: string, label: string, opts: DotOpts = {}) {
    const c = this.ctx, [sx, sy] = this.toScreen(x, y), r = opts.r ?? 9; c.globalAlpha = opts.alpha ?? (opts.dim ? 0.35 : 1);
    if (this.stage) {
      const alpha = opts.alpha ?? (opts.dim ? 0.6 : 1), tall = this.stage.figure(opts.id ?? `n${this.nth++}`, x, y, { color, alpha, t: opts.t ?? 0, aim: opts.aim, shot: opts.shot, ring: !!opts.ring });
      if (this.stage.ready) {
        if (opts.id && label) { const [mx, my] = this.stage.screen(x, y, tall / 2); this.seen.push({ id: opts.id, x: mx, y: my }); }
        if (!label) { c.globalAlpha = 1; return; } const [tx, ty] = this.stage.screen(x, y, tall), y0 = ty - 9; c.globalAlpha = alpha; c.font = '700 10px Bahnschrift, "Segoe UI", sans-serif'; const wide = c.measureText(label).width + 9;
        c.fillStyle = color; c.beginPath(); c.roundRect(tx - wide / 2, y0 - 7, wide, 14, 4); c.fill(); if (opts.ring) { c.lineWidth = 2; c.strokeStyle = opts.ring; c.stroke(); } c.fillStyle = '#0b1016'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(label, tx, y0 + 0.5); c.globalAlpha = 1; return;
      }
    }
    c.beginPath(); c.arc(sx, sy, r, 0, Math.PI * 2); c.fillStyle = color; c.fill();
    c.lineWidth = 2; c.strokeStyle = opts.ring ?? 'rgba(0,0,0,0.6)'; c.stroke();
    c.fillStyle = '#0b1016'; c.font = '700 9px Bahnschrift, "Segoe UI", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(label, sx, sy + 0.5);
    c.globalAlpha = 1;
  }

  arrow(x: number, y: number, dx: number, dy: number, color: string, lenM = 6, alpha = 1) {
    const c = this.ctx, [sx, sy] = this.toScreen(x, y), [ex, ey] = this.toScreen(x + dx * lenM * 100, y + dy * lenM * 100);
    c.globalAlpha = alpha; c.strokeStyle = color; c.fillStyle = color; c.lineWidth = 2;
    c.beginPath(); c.moveTo(sx, sy); c.lineTo(ex, ey); c.stroke();
    const a = Math.atan2(ey - sy, ex - sx);
    c.beginPath(); c.moveTo(ex, ey); c.lineTo(ex - 8 * Math.cos(a - 0.45), ey - 8 * Math.sin(a - 0.45)); c.lineTo(ex - 8 * Math.cos(a + 0.45), ey - 8 * Math.sin(a + 0.45)); c.closePath(); c.fill();
    c.globalAlpha = 1;
  }

  /** A fan of view: from a spot, along a direction, this many degrees to each side. */
  wedge(x: number, y: number, angle: number, halfDeg: number, lenM: number, color: string, alpha = 0.3) {
    const c = this.ctx, h = (halfDeg * Math.PI) / 180;
    c.globalAlpha = alpha; c.fillStyle = color; c.beginPath(); c.moveTo(...this.toScreen(x, y));
    for (let k = -6; k <= 6; k++) c.lineTo(...this.toScreen(x + Math.cos(angle + (h * k) / 6) * lenM * 100, y + Math.sin(angle + (h * k) / 6) * lenM * 100));
    c.closePath(); c.fill(); c.globalAlpha = 1;
  }

  line(x: number, y: number, x2: number, y2: number, color: string, width = 1.5, alpha = 1, head = false) {
    const c = this.ctx, [a, b] = this.toScreen(x, y), [d, e] = this.toScreen(x2, y2);
    c.globalAlpha = alpha; c.strokeStyle = color; c.fillStyle = color; c.lineWidth = width; c.beginPath(); c.moveTo(a, b); c.lineTo(d, e); c.stroke();
    if (head) { const g = Math.atan2(e - b, d - a), s = 5 + width * 1.5; c.beginPath(); c.moveTo(d, e); c.lineTo(d - s * Math.cos(g - 0.45), e - s * Math.sin(g - 0.45)); c.lineTo(d - s * Math.cos(g + 0.45), e - s * Math.sin(g + 0.45)); c.closePath(); c.fill(); }
    c.globalAlpha = 1;
  }

  /** A predicted place: the ring grows with the chance. */
  chance(x: number, y: number, p: number, name: string, color: string) {
    const c = this.ctx, [sx, sy] = this.toScreen(x, y), r = 8 + 26 * Math.sqrt(p);
    c.globalAlpha = 0.18 + 0.4 * p; c.fillStyle = color; c.beginPath(); c.ellipse(sx, sy, r, r * this.flat, 0, 0, Math.PI * 2); c.fill();
    c.globalAlpha = 1; c.strokeStyle = color; c.lineWidth = 1.5; c.setLineDash([4, 3]); c.stroke(); c.setLineDash([]);
    c.font = '700 11px Bahnschrift, "Segoe UI", sans-serif'; c.fillStyle = color; c.textAlign = 'center'; c.fillText(`${name} ${Math.round(p * 100)}%`, sx, sy - r * this.flat - 7);
  }

  /** An empty ring: somebody was put or seen here, but is not a player on the map now. */
  ghost(x: number, y: number, color = '#ffffff') {
    const c = this.ctx, [sx, sy] = this.toScreen(x, y); c.globalAlpha = 0.8; c.strokeStyle = color; c.lineWidth = 2; c.setLineDash([4, 4]); c.beginPath(); c.ellipse(sx, sy, 15, 15 * this.flat, 0, 0, Math.PI * 2); c.stroke(); c.setLineDash([]); c.globalAlpha = 1;
  }

  /** Small text at a screen position. */
  note(sx: number, sy: number, text: string, color: string, alpha = 1) {
    const c = this.ctx; c.globalAlpha = alpha; c.font = '600 10px Bahnschrift, "Segoe UI", sans-serif'; c.fillStyle = color; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(text, sx, sy); c.globalAlpha = 1;
  }

  /** A way across the map with an arrow at its end. */
  route(way: Way, color: string, width: number, alpha: number) { way.slice(1).forEach((p, i) => this.line(...way[i], ...p, color, width, alpha, i === way.length - 2)); }

  /** Where somebody came from: a line that gets fainter into the past. */
  trail(way: Way, color: string, alpha = 0.55) { way.slice(1).forEach((p, i) => { if (Math.hypot(p[0] - way[i][0], p[1] - way[i][1]) > 10) this.line(...way[i], ...p, color, 2, (alpha * (i + 1)) / way.length); }); }

  private pegs: Peg[] = [];
  /** Players from many rounds at once: small pegs, or dots on the flat map, those not looked at underneath. */
  crowd(l: Peg[]) {
    this.pegs = l; if (this.stage) { this.stage.crowd(l); return; }
    const c = this.ctx; for (const dim of [true, false]) for (const p of l) if (!!p.dim === dim) { const [x, y] = this.toScreen(p.x, p.y); c.globalAlpha = dim ? 0.25 : 0.95; c.beginPath(); c.arc(x, y, dim ? 3 : 4.5, 0, Math.PI * 2); c.fillStyle = p.color; c.fill(); if (!dim) { c.lineWidth = 1; c.strokeStyle = '#0b1016'; c.stroke(); } } c.globalAlpha = 1;
  }
  /** Which of the pegs drawn last is at this place on the screen. */
  peg(sx: number, sy: number): number | null {
    const up = this.stage ? 0.9 * this.stage.pegSize : 0; let best: number | null = null, off = 13; this.pegs.forEach((p, k) => { const [x, y] = this.stage?.screen(p.x, p.y, up) ?? this.toScreen(p.x, p.y), d = Math.hypot(x - sx, y - sy) + (p.dim ? 5 : 0); if (d < off) { off = d; best = k; } }); return best;
  }
  /** A share, printed under the name of a place. */
  share(x: number, y: number, text: string) {
    const c = this.ctx, [sx, sy] = this.toScreen(x, y); c.font = '700 13px Bahnschrift, "Segoe UI", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = 4; c.strokeStyle = 'rgba(11,16,22,0.85)'; c.lineJoin = 'round'; c.strokeText(text, sx, sy + 13); c.fillStyle = '#fff'; c.fillText(text, sx, sy + 13);
  }

  /** A gun hit: a line from the shooter to the one hit, at chest height in 3D. */
  shot(x: number, y: number, x2: number, y2: number, color: string, alpha = 1) {
    const c = this.ctx, up = this.stage ? 1.35 * this.stage.size : 0, [a, b] = this.stage?.screen(x, y, up) ?? this.toScreen(x, y), [d, e] = this.stage?.screen(x2, y2, up) ?? this.toScreen(x2, y2);
    c.globalAlpha = alpha; c.strokeStyle = color; c.lineWidth = 1.6; c.beginPath(); c.moveTo(a, b); c.lineTo(d, e); c.stroke(); c.strokeStyle = '#fff6d8'; c.lineWidth = 0.7; c.stroke(); c.globalAlpha = 1;
  }

  /** Somebody died here. fell: whose figure it was and how long ago (ms), so that in 3D they go down. */
  cross(x: number, y: number, color: string, size = 6, fell?: { id: string; t: number; ago: number }) {
    if (this.stage?.ready && fell) { this.stage.figure(fell.id, x, y, { color, alpha: 0.7, t: fell.t, fell: fell.ago }); return; }
    const c = this.ctx, [sx, sy] = this.toScreen(x, y);
    c.strokeStyle = color; c.lineWidth = 2.5;
    c.beginPath(); c.moveTo(sx - size, sy - size); c.lineTo(sx + size, sy + size); c.moveTo(sx + size, sy - size); c.lineTo(sx - size, sy + size); c.stroke();
  }

  /** A numbered marker; `stack` moves it aside when others share the spot. */
  badge(x: number, y: number, text: string, color: string, lit: boolean, stack = 0) {
    const c = this.ctx, [sx0, sy] = this.toScreen(x, y), sx = sx0 + stack * 24, r = lit ? 15 : 11;
    c.beginPath(); c.arc(sx, sy, r, 0, Math.PI * 2); c.fillStyle = color; c.fill(); c.lineWidth = lit ? 3 : 2; c.strokeStyle = lit ? '#fff' : 'rgba(0,0,0,0.6)'; c.stroke();
    c.fillStyle = '#0b1016'; c.font = `700 ${lit ? 15 : 12}px Bahnschrift, "Segoe UI", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, sx, sy + 1);
  }

  pin(x: number, y: number, color: string, text?: string) {
    const c = this.ctx, [sx, sy] = this.toScreen(x, y);
    c.strokeStyle = color; c.lineWidth = 3; c.beginPath(); c.ellipse(sx, sy, 13, 13 * this.flat, 0, 0, Math.PI * 2); c.stroke();
    c.beginPath(); c.arc(sx, sy, 3, 0, Math.PI * 2); c.fillStyle = color; c.fill();
    if (text) { c.font = '700 12px Bahnschrift, "Segoe UI", sans-serif'; c.fillStyle = color; c.textAlign = 'left'; c.fillText(text, sx + 17, sy - 12); }
  }

  /** Soft heat blobs for a set of points (the evidence behind a habit). a: how strong, up to 1. */
  heat(points: { x: number; y: number; a?: number }[], color: string, radiusM = 3.5) {
    const c = this.ctx, r = radiusM * this.pxPerM;
    c.save(); c.globalCompositeOperation = 'lighter';
    for (const p of points) {
      const [sx, sy] = this.toScreen(p.x, p.y);
      c.save(); c.translate(sx, sy); c.scale(1, this.flat); const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, color + Math.round(102 * (p.a ?? 1)).toString(16).padStart(2, '0')); g.addColorStop(1, color + '00');
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill(); c.restore();
    }
    c.restore();
  }
}
