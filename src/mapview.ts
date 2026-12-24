// Top-down map drawn only from data: the floor is everywhere pros were seen standing (no Riot artwork),
// oriented like the in-game minimap, with callout names placed from the community callout table.
import type { MapData } from './data.ts';

export const COLORS = {
  bg: '#0b1016', floor: '#1b2530', floorHot: '#243444', edge: '#5b7186', label: '#7f93a7', site: '#e8eef5',
  them: '#ff5a4e', us: '#5aa9ff', accent: '#00aeef', good: '#3ddc97', bad: '#ff5a4e', warn: '#ffc857',
};

// The painted floor is the slow part, and every drill in a session uses the same one: keep it per map and size.
const floors = new Map<string, HTMLCanvasElement>();

export class MapView {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  m: MapData;
  private floor: HTMLCanvasElement | null = null;
  private scale = 1; private ox = 0; private oy = 0;
  private uMin = 0; private vMin = 0; private uSpan = 1; private vSpan = 1;

  constructor(canvas: HTMLCanvasElement, m: MapData) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d')!; this.m = m;
    this.fit();
  }

  // World (cm) -> minimap uv. Falls back to plain x/y if the map has no orientation entry.
  uv(x: number, y: number): [number, number] {
    const v = this.m.view;
    if (!v) { const b = this.m.bounds; return [(x - b.min.x) / 10000, (b.max.y - y) / 10000]; }
    return [y * v.xMul + v.xAdd, x * v.yMul + v.yAdd];
  }
  toScreen(x: number, y: number): [number, number] {
    const [u, v] = this.uv(x, y);
    return [this.ox + (u - this.uMin) * this.scale, this.oy + (v - this.vMin) * this.scale];
  }
  toWorld(sx: number, sy: number): [number, number] {
    const u = (sx - this.ox) / this.scale + this.uMin, v = (sy - this.oy) / this.scale + this.vMin;
    const mv = this.m.view;
    if (!mv) { const b = this.m.bounds; return [u * 10000 + b.min.x, b.max.y - v * 10000]; }
    return [(v - mv.yAdd) / mv.yMul, (u - mv.xAdd) / mv.xMul];
  }
  /** screen pixels per metre */
  get pxPerM() { const [a] = this.toScreen(0, 0), [b] = this.toScreen(0, 100); return Math.abs(b - a) || Math.abs(this.toScreen(100, 0)[1] - this.toScreen(0, 0)[1]); }

  fit() {
    const dpr = window.devicePixelRatio || 1;
    const r = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(1, Math.round(r.width * dpr)); this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Extent of the walkable cells in uv.
    const { w, h, cell, bounds } = this.m, d = this.densityBytes();
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (d[j * w + i]) {
      const [u, v] = this.uv(bounds.min.x + (i + 0.5) * cell, bounds.min.y + (j + 0.5) * cell);
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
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
    const mask = new Uint8Array(w * h), grown = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let on = 0;
      for (let dj = -1; dj <= 1 && !on; dj++) for (let di = -1; di <= 1; di++) { const ii = i + di, jj = j + dj; if (ii >= 0 && jj >= 0 && ii < w && jj < h && d[jj * w + ii]) { on = 1; break; } }
      grown[j * w + i] = on;
    }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let all = 1;
      for (let dj = -1; dj <= 1 && all; dj++) for (let di = -1; di <= 1; di++) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= w || jj >= h || !grown[jj * w + ii]) { all = 0; break; } }
      mask[j * w + i] = all || d[j * w + i] ? 1 : 0;
    }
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
    c.fillStyle = COLORS.bg; c.fillRect(0, 0, r.width, r.height);
    if (!this.floor) this.buildFloor();
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(this.floor!, 0, 0); c.restore();
    if (opts.labels === false) return;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const co of this.m.callouts) {
      const [sx, sy] = this.toScreen(co.x, co.y);
      if (/ Site$/.test(co.name)) {
        c.font = '700 26px Bahnschrift, "Segoe UI", sans-serif'; c.fillStyle = 'rgba(232,238,245,0.20)';
        c.fillText(co.sup, sx, sy);
      } else {
        c.font = '500 10px Bahnschrift, "Segoe UI", sans-serif'; c.fillStyle = 'rgba(127,147,167,0.55)';
        c.fillText(co.name.replace(/^(Attacker|Defender) Side /, ''), sx, sy);
      }
    }
  }

  dot(x: number, y: number, color: string, label: string, opts: { r?: number; ring?: string; dim?: boolean; alpha?: number } = {}) {
    const c = this.ctx, [sx, sy] = this.toScreen(x, y), r = opts.r ?? 9;
    c.globalAlpha = opts.alpha ?? (opts.dim ? 0.35 : 1);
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
    c.globalAlpha = 0.18 + 0.4 * p; c.fillStyle = color; c.beginPath(); c.arc(sx, sy, r, 0, Math.PI * 2); c.fill();
    c.globalAlpha = 1; c.strokeStyle = color; c.lineWidth = 1.5; c.setLineDash([4, 3]); c.stroke(); c.setLineDash([]);
    c.font = '700 11px Bahnschrift, "Segoe UI", sans-serif'; c.fillStyle = color; c.textAlign = 'center'; c.fillText(`${name} ${Math.round(p * 100)}%`, sx, sy - r - 7);
  }

  /** An empty ring: somebody was put or seen here, but is not a player on the map now. */
  ghost(x: number, y: number, color = '#ffffff') {
    const c = this.ctx, [sx, sy] = this.toScreen(x, y); c.globalAlpha = 0.8; c.strokeStyle = color; c.lineWidth = 2; c.setLineDash([4, 4]); c.beginPath(); c.arc(sx, sy, 15, 0, Math.PI * 2); c.stroke(); c.setLineDash([]); c.globalAlpha = 1;
  }

  /** Small text at a screen position. */
  note(sx: number, sy: number, text: string, color: string, alpha = 1) {
    const c = this.ctx; c.globalAlpha = alpha; c.font = '600 10px Bahnschrift, "Segoe UI", sans-serif'; c.fillStyle = color; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(text, sx, sy); c.globalAlpha = 1;
  }

  cross(x: number, y: number, color: string, size = 6) {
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
    c.strokeStyle = color; c.lineWidth = 3; c.beginPath(); c.arc(sx, sy, 13, 0, Math.PI * 2); c.stroke();
    c.beginPath(); c.arc(sx, sy, 3, 0, Math.PI * 2); c.fillStyle = color; c.fill();
    if (text) { c.font = '700 12px Bahnschrift, "Segoe UI", sans-serif'; c.fillStyle = color; c.textAlign = 'left'; c.fillText(text, sx + 17, sy - 12); }
  }

  /** Soft heat blobs for a set of points (the evidence behind a habit). a: how strong, up to 1. */
  heat(points: { x: number; y: number; a?: number }[], color: string, radiusM = 3.5) {
    const c = this.ctx, r = radiusM * this.pxPerM;
    c.save(); c.globalCompositeOperation = 'lighter';
    for (const p of points) {
      const [sx, sy] = this.toScreen(p.x, p.y);
      const g = c.createRadialGradient(sx, sy, 0, sx, sy, r);
      g.addColorStop(0, color + Math.round(102 * (p.a ?? 1)).toString(16).padStart(2, '0')); g.addColorStop(1, color + '00');
      c.fillStyle = g; c.beginPath(); c.arc(sx, sy, r, 0, Math.PI * 2); c.fill();
    }
    c.restore();
  }
}
