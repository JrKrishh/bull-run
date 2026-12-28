// The 3D picture under the map's drawing layer (src/mapview.ts): the terrain, a camera to turn, and a figure per player.
// One graphics context for the whole app; the open screen's map takes it over. The figure and its moves are from
// Quaternius' Universal Animation Library (CC0).
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { MapData } from './data.ts';
import { coat, type Coat } from './paint.ts';
import { relief, shade } from './relief.ts';
import { terrain, type Terrain } from './terrain.ts';

/** What a figure is doing. t: round clock (ms), so that a paused round stands still; aim: where they look (radians on the map); fell: ms since they died; shot: ms since they fired. */
export interface Pose { color: string; alpha: number; t: number; aim?: number | null; fell?: number; shot?: number; ring?: boolean }
/** One player in one of many rounds. dim: not what is being looked at. */
export interface Peg { x: number; y: number; color: string; dim?: boolean }
/** Legs and upper body move apart, so that a player who runs still holds the gun up. */
type Clip = 'stand' | 'walk' | 'jog' | 'sprint' | 'hold' | 'fire' | 'fall';
const CLIPS: Record<Clip, [string, 'legs' | 'arms' | 'all']> = { stand: ['Pistol_Idle_Loop', 'legs'], walk: ['Walk_Loop', 'legs'], jog: ['Jog_Fwd_Loop', 'legs'], sprint: ['Sprint_Loop', 'legs'], hold: ['Pistol_Idle_Loop', 'arms'], fire: ['Pistol_Shoot', 'arms'], fall: ['Death01', 'all'] }, LEG = /^(root|pelvis|thigh|calf|foot|ball)/i;
interface Figure { root: THREE.Object3D; body: THREE.Object3D; mixer: THREE.AnimationMixer; act: Record<Clip, THREE.AnimationAction>; ring: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; look: string; x: number; y: number; t: number; yaw: number; pace: number; used: boolean }
/** Metres a second at which each clip's feet hold the ground. */
const PACE = { walk: 1.5, jog: 3.6, sprint: 6 }, FIGURE = 46;   // px: a figure is never drawn smaller (less on a phone)

const hex = (c: string) => new THREE.Color(c), PALE = hex('#48607a');

const TILT = 0.93;
/** Put the camera as close as it can be with all these points of a map in the picture, and say where it looks. */
export function whole(camera: THREE.PerspectiveCamera, points: THREE.Vector3[]): THREE.Vector3 {
  const p = new THREE.Vector3(), mid = (k: 'x' | 'z') => (Math.min(...points.map(q => q[k])) + Math.max(...points.map(q => q[k]))) / 2, at = new THREE.Vector3(mid('x'), points.reduce((s, q) => s + q.y, 0) / points.length, 0), stand = (far: number, z: number) => { at.z = z; camera.position.set(at.x, at.y + far * Math.sin(TILT), z + far * Math.cos(TILT)); camera.lookAt(at); camera.updateMatrixWorld(); };
  // From far out, where nothing can be behind the camera, moving in while every point stays inside.
  let z = mid('z'), best = [900, z]; for (let far = 900; far > 10; far *= 0.98) { stand(far, z); let top = -9, foot = 9, side = 0; for (const q of points) { p.copy(q).project(camera); top = Math.max(top, p.y); foot = Math.min(foot, p.y); side = Math.max(side, Math.abs(p.x)); } if (side > 0.95 || top > 0.92 || foot < -0.92) break; best = [far, z]; z -= ((top + foot) / 2) * far * 0.2; }
  stand(best[0], best[1]); return at;
}

export class Stage {
  readonly canvas = document.createElement('canvas'); readonly camera = new THREE.PerspectiveCamera(32, 1, 1, 1400); map: Terrain; controls: OrbitControls | null = null;
  private gl = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' }); private scene = new THREE.Scene(); private land = new THREE.Group(); private sun = new THREE.DirectionalLight('#fff1dc', 2.8);
  private lands = new Map<string, { t: Terrain; g: THREE.Group; c: Coat }>(); private model: GLTF | null = null; private clips = new Map<Clip, THREE.AnimationClip>(); private crew = new Map<string, Figure>(); private paint = new Map<string, THREE.MeshLambertMaterial>(); private m!: MapData; private over: HTMLCanvasElement | null = null; private wide = 1; private high = 1; private ray = new THREE.Raycaster(); private v = new THREE.Vector3();
  private u0 = 0; private v0 = 0; private per = 100; private uv: (x: number, y: number) => [number, number] = () => [0, 0]; private points: THREE.Vector3[] = []; private near: string | null = null; private hands = false;

  private readonly redraw: () => void;

  constructor(redraw: () => void) {
    this.redraw = redraw; this.map = null!; this.gl.setClearColor('#0b1016'); this.gl.shadowMap.enabled = true; this.gl.shadowMap.type = THREE.PCFShadowMap; this.gl.shadowMap.autoUpdate = false;
    this.sun.position.set(-60, 110, -45); this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0008; this.sun.shadow.normalBias = 0.25; Object.assign(this.sun.shadow.camera, { left: -110, right: 110, top: 110, bottom: -110, near: 1, far: 320 });
    this.scene.add(this.land, this.sun, this.sun.target, new THREE.HemisphereLight('#d3e2f2', '#4a5563', 2));
    new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}figure.glb`).then(g => {
      for (const [k, [name, part]] of Object.entries(CLIPS) as [Clip, (typeof CLIPS)[Clip]][]) { const c = g.animations.find(a => a.name === name)!; this.clips.set(k, new THREE.AnimationClip(k, c.duration, c.tracks.filter(t => part === 'all' || LEG.test(t.name) === (part === 'legs')))); }
      this.model = g; this.redraw();
    }, () => {});
  }

  /** Take over the screen of `over` (the layer everything else is drawn on). uv: map centimetres to the minimap's turn. */
  mount(over: HTMLCanvasElement, m: MapData, uv: (x: number, y: number) => [number, number]) {
    this.over = over; this.uv = uv; this.per = m.view ? 1 / (Math.abs(m.view.xMul) * 100) : 100; over.before(this.canvas); for (const k of this.crew.keys()) this.drop(k); this.near = null;
    this.controls?.dispose(); const c = (this.controls = new OrbitControls(this.camera, over)); c.enableDamping = false; c.maxPolarAngle = 1.35; c.minDistance = 8; c.maxDistance = 900; c.zoomToCursor = true; c.addEventListener('change', () => { this.camera.updateMatrixWorld(); this.redraw(); });   // the layer above is drawn first and needs the new view
    c.addEventListener('start', () => { this.hands = true; }); over.style.touchAction = over.classList.contains('picking') ? 'none' : 'pan-y';   // a finger moving up or down still scrolls the page
    over.addEventListener('pointerdown', this.grab, { capture: true }); for (const k of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const) over.addEventListener(k, this.turnHead); this.me = null; this.gl.setClearColor('#0b1016'); this.camera.fov = 32; this.camera.near = 1; for (const l of this.lands.values()) { l.c.tall.value = 0; l.c.mark(null, '#000'); } this.m = m; this.build(); this.fit(); this.home();
  }
  /** On a screen where a click means something else, the right button (or two fingers) turns the map. */
  private grab = () => { const c = this.controls, busy = this.over?.classList.contains('picking'); if (!c) return; c.mouseButtons.LEFT = busy ? null : THREE.MOUSE.ROTATE; c.mouseButtons.RIGHT = busy ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN; c.touches.ONE = busy ? null : THREE.TOUCH.ROTATE; c.touches.TWO = busy ? THREE.TOUCH.DOLLY_ROTATE : THREE.TOUCH.DOLLY_PAN; };

  /** Map centimetres to the scene's metres: x to the right and z down the minimap, y up. */
  private put(x: number, y: number, up: number, out = this.v) { const [u, v] = this.uv(x, y); return out.set((u - this.u0) * this.per, up / 100, (v - this.v0) * this.per); }

  private build() {
    const { m } = this, has = this.lands.get(m.map), t = has?.t ?? terrain(m); let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity; const rim = t.shape.hull.flat();
    for (const [x, y] of [...rim, ...m.callouts.map(c => [c.x, c.y])]) { const [u, v] = this.uv(x, y); u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    this.u0 = (u0 + u1) / 2; this.v0 = (v0 + v1) / 2; this.map = t; const at = (x: number, y: number, z: number) => this.put(x, y, z, new THREE.Vector3());
    this.points = [...m.callouts.map(c => at(c.x, c.y, t.height(c.x, c.y))), ...rim.map(([x, y]) => at(x, y, t.roof(x, y)))];
    let g = has?.g, c = has?.c; if (!g || !c) {
      const r = relief(t.shape, t.height, t.roof), b = new THREE.BufferGeometry(), set = (k: string, l: number[], n: number) => b.setAttribute(k, new THREE.BufferAttribute(new Float32Array(l), n)); set('position', r.at, 3); set('kind', r.kind, 1); set('side', r.side, 3); b.computeVertexNormals();
      c = coat(m.map, shade(t.shape), t.shape, t.low, t.high); g = new THREE.Group(); const o = new THREE.Mesh(b, c.material), lines = new THREE.BufferGeometry(); o.castShadow = o.receiveShadow = true; lines.setAttribute('position', new THREE.BufferAttribute(new Float32Array(r.edges), 3)); g.add(o, new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: '#dfe9f2', transparent: true, opacity: 0.34 })));
      for (const [x, y, from, to] of t.shape.ropes ?? []) { const q = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, to - from, 8).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#d9c48a' })); q.position.set(x, y, (from + to) / 2); q.castShadow = true; g.add(q); }
      this.lands.set(m.map, { t, g, c });
    }
    // The geometry stays in map centimetres; this turns it like the minimap.
    const zero = at(0, 0, 0), side = [at(100, 0, 0), at(0, 100, 0), at(0, 0, 100)].map(v => v.sub(zero).multiplyScalar(0.01)); g.matrixAutoUpdate = false; g.matrix.makeBasis(side[0], side[1], side[2]).setPosition(zero); g.matrixWorldNeedsUpdate = true;
    this.land.clear(); this.land.add(g); this.gl.shadowMap.needsUpdate = true;
  }

  fit() { if (!this.over) return; const r = this.over.getBoundingClientRect(); this.wide = Math.max(1, r.width); this.high = Math.max(1, r.height); this.gl.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1)); this.gl.setSize(this.wide, this.high, false); this.camera.aspect = this.wide / this.high; this.camera.updateProjectionMatrix(); }
  /** The whole map, tilted. */
  home() {
    this.near = this.trip = null; this.controls!.target.copy(whole(this.camera, this.points)); this.controls!.update(); this.camera.updateMatrixWorld();
  }
  private trip: { from: THREE.Vector3; to: THREE.Vector3; see: THREE.Vector3; then: THREE.Vector3; at: number; ms: number } | null = null;
  /** Fly to where all these spots can be seen with this many metres around them, or, without any, back to the whole map. A hand on the map ends it. */
  fly(spots: [number, number][], room: number, ms: number) {
    const c = this.camera.clone(), then = whole(c, spots.length ? spots.flatMap(([x, y]) => { const p = this.put(x, y, this.map.height(x, y), new THREE.Vector3()); return [-room, room].flatMap(a => [-room, room].flatMap(b => [0, 2].map(up => new THREE.Vector3(p.x + a, p.y + up, p.z + b)))); }) : this.points);
    this.near = null; this.hands = false; this.trip = { from: this.camera.position.clone(), to: c.position.clone(), see: this.controls!.target.clone(), then, at: performance.now(), ms: Math.max(1, ms) };
  }
  private glide() {
    const q = this.trip; if (!q) return; if (this.hands) { this.trip = null; return; } const k = Math.min(1, (performance.now() - q.at) / q.ms), e = k * k * (3 - 2 * k), see = this.controls!.target;
    this.camera.position.lerpVectors(q.from, q.to, e); see.lerpVectors(q.see, q.then, e); this.camera.lookAt(see); this.camera.updateMatrixWorld(); if (k === 1) this.trip = null;
  }

  /** Colour the floor, square by square of the measured shape. */
  mark(l: Uint8Array | null, color: string) { this.lands.get(this.m.map)?.c.mark(l, color); }
  private me: { x: number; y: number; yaw: number; pitch: number; up: number; pos: THREE.Vector3; see: THREE.Vector3; from: [number, number] | null } | null = null;
  /** Stand on a spot, eyes 1.5 m up, walls as high as they would be, and look that way (radians on the map; tilt: up from level); a drag turns the head. Null: back to the view from above. */
  eye(at: { x: number; y: number; aim: number; tilt?: number } | null) {
    const c = this.controls!, coat = this.lands.get(this.m.map)!.c, was = this.me; if (!at && !was) return; this.trip = null; this.near = null;
    if (at) { const a = this.put(at.x, at.y, 0, new THREE.Vector3()), b = this.put(at.x + Math.cos(at.aim) * 100, at.y + Math.sin(at.aim) * 100, 0, new THREE.Vector3()); this.me = { x: at.x, y: at.y, yaw: Math.atan2(b.x - a.x, b.z - a.z), pitch: at.tilt ?? -0.04, up: was && Math.hypot(was.x - at.x, was.y - at.y) < 100 ? was.up + (this.map.height(at.x, at.y) - was.up) * 0.25 : this.map.height(at.x, at.y), pos: was?.pos ?? this.camera.position.clone(), see: was?.see ?? c.target.clone(), from: null }; this.gaze(); }
    else { this.me = null; this.camera.position.copy(was!.pos); c.target.copy(was!.see); this.camera.lookAt(c.target); this.camera.updateMatrixWorld(); }
    c.enabled = !at; coat.tall.value = at ? 330 : 0; this.gl.setClearColor(at ? '#6f8296' : '#0b1016'); this.camera.fov = at ? 74 : 32; this.camera.near = at ? 0.08 : 1; this.camera.updateProjectionMatrix();
  }
  private gaze() { const q = this.me!, p = this.put(q.x, q.y, q.up + 150, this.camera.position); this.controls!.target.set(p.x + Math.sin(q.yaw) * Math.cos(q.pitch) * 8, p.y + Math.sin(q.pitch) * 8, p.z + Math.cos(q.yaw) * Math.cos(q.pitch) * 8); this.camera.lookAt(this.controls!.target); this.camera.updateMatrixWorld(); }
  private turnHead = (e: PointerEvent) => { const q = this.me; if (!q) return; if (e.type === 'pointerdown') { q.from = [e.clientX, e.clientY]; this.over!.setPointerCapture(e.pointerId); } else if (e.type !== 'pointermove') q.from = null; else if (q.from) { q.yaw += (e.clientX - q.from[0]) * 0.004; q.pitch = Math.max(-1.2, Math.min(1.2, q.pitch + (e.clientY - q.from[1]) * 0.004)); q.from = [e.clientX, e.clientY]; this.gaze(); this.redraw(); } };

  /** Where a spot on the ground (`up` metres above it) is on the screen, in CSS pixels. */
  screen(x: number, y: number, up = 0): [number, number] { const p = this.put(x, y, this.map.height(x, y) + up * 100).project(this.camera); return p.z > 1 ? [-1e4, -1e4] : [((p.x + 1) / 2) * this.wide, ((1 - p.y) / 2) * this.high]; }
  /** The same for a height above the map's zero, cm: something in the air. */
  air(x: number, y: number, z: number): [number, number] { const p = this.put(x, y, z).project(this.camera); return p.z > 1 ? [-1e4, -1e4] : [((p.x + 1) / 2) * this.wide, ((1 - p.y) / 2) * this.high]; }
  /** The spot on the ground under a screen position, in the minimap's turn. */
  under(sx: number, sy: number, back: (u: number, v: number) => [number, number]): [number, number] {
    this.ray.setFromCamera(new THREE.Vector2((sx / this.wide) * 2 - 1, 1 - (sy / this.high) * 2), this.camera); const { origin: o, direction: d } = this.ray.ray; let up = (this.map.low + this.map.high) / 200, p: [number, number] = [0, 0];
    for (let k = 0; k < 8; k++) { const s = (up - o.y) / Math.min(-1e-3, d.y); p = back((o.x + d.x * s) / this.per + this.u0, (o.z + d.z * s) / this.per + this.v0); up = this.map.height(...p) / 100; } return p;
  }
  /** Pixels a metre takes up in the middle of the view, and how flat a circle on the ground looks. */
  get scale() { return this.high / (2 * Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.position.distanceTo(this.controls!.target)); }
  get squash() { const d = this.camera.position.clone().sub(this.controls!.target); return Math.max(0.25, d.y / d.length()); }

  /** Has the figure been loaded? */
  get ready() { return !!this.model; }
  /** How much larger than life figures are drawn, so that they can be seen from far away. */
  get size() { return Math.max(1, Math.min(FIGURE, this.high * 0.09) / (1.8 * this.scale)); }
  begin() { this.glide(); for (const f of this.crew.values()) f.used = false; if (this.pegs) this.pegs.count = 0; }
  private pegs: THREE.InstancedMesh | null = null;
  /** How much larger than life a peg is drawn. */
  get pegSize() { return Math.max(1, 17 / (1.8 * this.scale)); }
  /** Many players at once, from many rounds: a plain peg each, drawn in one go. */
  crowd(l: Peg[]) {
    if (!this.pegs || this.pegs.instanceMatrix.count < l.length) {
      if (this.pegs) { this.scene.remove(this.pegs); this.pegs.dispose(); }
      const shape = new THREE.LatheGeometry([[0, 0], [0.42, 0], [0.42, 0.12], [0.2, 0.34], [0.15, 1.08], [0.3, 1.2], [0.35, 1.45], [0.25, 1.7], [0, 1.8]].map(p => new THREE.Vector2(...p as [number, number])), 10), up = shape.getAttribute('position'), shade = new Float32Array(up.count * 3); for (let k = 0; k < up.count; k++) shade.fill(0.45 + 0.55 * Math.min(1, up.getY(k) / 1.4), k * 3, k * 3 + 3); shape.setAttribute('color', new THREE.BufferAttribute(shade, 3));
      this.pegs = new THREE.InstancedMesh(shape, new THREE.MeshBasicMaterial({ vertexColors: true }), Math.max(512, Math.ceil(l.length * 1.5))); this.pegs.frustumCulled = false; this.scene.add(this.pegs);
    }
    const size = this.pegSize, m = new THREE.Matrix4(), c = new THREE.Color(); l.forEach((p, k) => { const s = p.dim ? size * 0.6 : size; this.put(p.x, p.y, this.map.height(p.x, p.y)); m.makeScale(s, s, s).setPosition(this.v); this.pegs!.setMatrixAt(k, m); c.set(p.color); if (p.dim) c.lerp(PALE, 0.72); this.pegs!.setColorAt(k, c); });
    this.pegs.count = l.length; this.pegs.instanceMatrix.needsUpdate = true; if (this.pegs.instanceColor) this.pegs.instanceColor.needsUpdate = true;
  }
  /** Put a player on the map. `id` keeps the same figure from one picture to the next, so that it can walk; returns how tall it stands (m). */
  figure(id: string, x: number, y: number, p: Pose): number {
    const size = this.size; if (!this.model) return 1.9 * size; let f = this.crew.get(id); const fresh = !f;
    if (!f) {
      const root = new THREE.Group(), body = clone(this.model.scene), mixer = new THREE.AnimationMixer(body), act = Object.fromEntries([...this.clips].map(([k, c]) => [k, mixer.clipAction(c)])) as Figure['act'];
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.68, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false })); ring.position.y = 0.06;
      const gun = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.66, 0.1).translate(0, 0.2, 0.05), new THREE.MeshLambertMaterial({ color: '#11161c' })); body.getObjectByName('hand_r')?.add(gun); body.traverse(o => { o.frustumCulled = false; });
      for (const k of ['fire', 'fall'] as const) { act[k].setLoop(THREE.LoopOnce, 1); act[k].clampWhenFinished = true; } for (const a of Object.values(act)) { a.play(); a.setEffectiveWeight(0); }
      // What a wall hides of a player still shows, faintly: this is a map to read, not a game to be surprised in.
      const skins: THREE.SkinnedMesh[] = []; body.traverse(o => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) skins.push(o as THREE.SkinnedMesh); }); for (const s of skins) { const g = new THREE.SkinnedMesh(s.geometry, s.material); g.bind(s.skeleton, s.bindMatrix); g.userData.part = 'hidden'; g.frustumCulled = false; g.renderOrder = 2; g.position.copy(s.position); g.quaternion.copy(s.quaternion); g.scale.copy(s.scale); s.parent!.add(g); }
      root.add(body, ring); this.scene.add(root); f = { root, body, mixer, act, ring, look: '', x, y, t: p.t, yaw: 0, pace: 0, used: true }; this.crew.set(id, f);
    }
    // Colour: one paint per team and strength, shared by all figures.
    const look = `${p.color}${p.alpha.toFixed(2)}`; if (f.look !== look) { f.look = look; f.body.traverse(o => { const m = o as THREE.SkinnedMesh; if (!m.isSkinnedMesh) return; m.userData.part ??= (m.material as THREE.Material).name; const k = `${look}${m.userData.part}`; if (!this.paint.has(k)) { const c = hex(p.color); if (m.userData.part === 'M_Joints') c.multiplyScalar(0.28); const hidden = m.userData.part === 'hidden', q = new THREE.MeshLambertMaterial({ color: c, emissive: c, emissiveIntensity: hidden ? 0.6 : 0.22, transparent: hidden || p.alpha < 1, opacity: hidden ? p.alpha * 0.4 : p.alpha, depthFunc: hidden ? THREE.GreaterDepth : THREE.LessEqualDepth, depthWrite: !hidden }); this.paint.set(k, q); } m.material = this.paint.get(k)!; }); }
    // How fast, and which way: from where they were a moment ago on the round clock.
    const dt = (p.t - f.t) / 1000, jump = fresh || dt < 0 || dt > 1.2, d = Math.hypot(x - f.x, y - f.y) / 100, a = this.put(f.x, f.y, 0, new THREE.Vector3()), b = this.put(x, y, 0, new THREE.Vector3()), turn = (to: number, k: number) => { let e = (to - f!.yaw) % (2 * Math.PI); if (e > Math.PI) e -= 2 * Math.PI; if (e < -Math.PI) e += 2 * Math.PI; f!.yaw += e * k; };
    if (dt > 0 && !jump) f.pace += (Math.min(8, d / dt) - f.pace) * Math.min(1, dt * 8); else if (jump) f.pace = 0;
    const ease = jump ? 1 : 1 - Math.exp(-Math.abs(dt) * 12); if (p.aim != null) { const c = this.put(x + Math.cos(p.aim) * 100, y + Math.sin(p.aim) * 100, 0, new THREE.Vector3()); turn(Math.atan2(c.x - b.x, c.z - b.z), f.used && !dt ? 1 : ease); } else if (d > 0.02 && !jump) turn(Math.atan2(b.x - a.x, b.z - a.z), ease);
    f.x = x; f.y = y; f.t = p.t; f.used = true; const v = p.fell != null ? 0 : f.pace, mix = (k: Clip, w: number) => { const A = f!.act[k], now = A.getEffectiveWeight(); A.setEffectiveWeight(now + (w - now) * (jump || !now && !w ? 1 : Math.max(0.02, 1 - Math.exp(-Math.abs(dt) * 10)))); }, live = p.fell == null ? 1 : 0, fire = live && p.shot != null && p.shot < 450 ? 1 : 0;
    const walk = Math.max(0, Math.min(1, v)) * (1 - Math.max(0, Math.min(1, v - 2.2))), run = Math.max(0, Math.min(1, v - 2.2)) * (1 - Math.max(0, Math.min(1, v - 5))), dash = Math.max(0, Math.min(1, v - 5));
    mix('walk', live * walk); mix('jog', live * run); mix('sprint', live * dash); mix('stand', live * Math.max(0, 1 - walk - run - dash)); mix('fire', fire); mix('hold', live - fire); f.act.fall.setEffectiveWeight(1 - live);
    for (const k of ['walk', 'jog', 'sprint'] as const) f.act[k].setEffectiveTimeScale(Math.max(0.6, Math.min(1.6, v / PACE[k]))); if (p.fell != null) { f.act.fall.paused = false; f.act.fall.time = Math.min(this.clips.get('fall')!.duration - 0.02, p.fell / 1000); } if (fire) { f.act.fire.paused = false; f.act.fire.time = p.shot! / 1000; }
    f.mixer.update(jump ? 0 : Math.max(0, dt)); f.root.position.copy(this.put(x, y, this.map.height(x, y))); f.root.scale.setScalar(size); f.body.rotation.y = f.yaw; f.ring.visible = live === 1; f.ring.material.color.set(p.ring ? '#ffffff' : p.color); f.ring.material.opacity = p.alpha * 0.9; return 1.9 * size;
  }

  /** Stay with one figure: the camera goes along and swings in behind them, until somebody turns it by hand. */
  follow(id: string | null) {
    const f = id ? this.crew.get(id) : null, c = this.controls!; if (!f || !f.used) { if (this.near && !id) this.home(); return; } const to = this.v.copy(f.root.position); to.y += 1.2;
    if (this.near !== id) { this.near = id; this.hands = false; const s = 26; c.target.copy(to); this.camera.position.set(to.x - Math.sin(f.yaw) * s * 0.62, to.y + s * 0.8, to.z - Math.cos(f.yaw) * s * 0.62); } else { const by = to.clone().sub(c.target).multiplyScalar(0.25); c.target.add(by); this.camera.position.add(by); if (!this.hands && f.pace > 1) { const o = this.camera.position.clone().sub(c.target), now = Math.atan2(o.x, o.z); let e = (f.yaw + Math.PI - now) % (2 * Math.PI); if (e > Math.PI) e -= 2 * Math.PI; if (e < -Math.PI) e += 2 * Math.PI; this.camera.position.copy(c.target).add(o.applyAxisAngle(THREE.Object3D.DEFAULT_UP, e * 0.025)); } } this.camera.lookAt(c.target); this.camera.updateMatrixWorld();
  }
  render() { for (const [k, f] of this.crew) if (!f.used) this.drop(k); this.gl.render(this.scene, this.camera); }
  private drop(id: string) { const f = this.crew.get(id)!; this.scene.remove(f.root); f.mixer.stopAllAction(); f.body.traverse(o => (o as THREE.SkinnedMesh).skeleton?.dispose()); f.ring.geometry.dispose(); f.ring.material.dispose(); this.crew.delete(id); }
}
