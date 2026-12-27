// How the measured map is painted: stone slabs, steps on ramps, courses on walls, frames on boxes, all worked out in the
// shader from the place in map centimetres. No pictures, no Riot artwork: colours are ours, one set per map.
import * as THREE from 'three';

export interface Paint { floor: string; box: string; wall: string }
const PAINTS: Record<string, Paint> = {
  ascent: { floor: '#6b665c', box: '#8d7448', wall: '#a48763' }, bind: { floor: '#77684e', box: '#5f7570', wall: '#a88659' }, haven: { floor: '#646961', box: '#86734c', wall: '#956c50' }, split: { floor: '#59636e', box: '#94803f', wall: '#73818e' },
  lotus: { floor: '#6c6355', box: '#5a8478', wall: '#9a7a55' }, icebox: { floor: '#727e89', box: '#96683f', wall: '#8a9ba8' }, breeze: { floor: '#74705a', box: '#667d72', wall: '#a19776' }, fracture: { floor: '#766152', box: '#5e7c75', wall: '#93725d' },
  pearl: { floor: '#5b6d75', box: '#938662', wall: '#6d929c' }, sunset: { floor: '#6c625e', box: '#767b5a', wall: '#a97b69' }, abyss: { floor: '#5b5d6b', box: '#877650', wall: '#717289' }, corrode: { floor: '#66675e', box: '#876544', wall: '#84816c' },
};
export const paintOf = (map: string): Paint => PAINTS[map] ?? { floor: '#646e77', box: '#857550', wall: '#7c8a95' };

/** mark: colour the floor, square by square of the shape (0 to 255). tall: how much higher than the cut the walls go on, for somebody standing among them (cm). */
export interface Coat { material: THREE.MeshLambertMaterial; tall: { value: number }; mark(l: Uint8Array | null, color: string): void }
export function coat(map: string, shade: Uint8Array, s: { x: number; y: number; w: number; h: number; cell: number }, low: number, high: number): Coat {
  const p = paintOf(map), ao = new THREE.DataTexture(shade, s.w, s.h, THREE.RedFormat); ao.minFilter = ao.magFilter = THREE.LinearFilter; ao.unpackAlignment = 1; ao.needsUpdate = true; const c = (v: string) => ({ value: new THREE.Color(v) }), tall = { value: 0 }, spots = new THREE.DataTexture(new Uint8Array(s.w * s.h), s.w, s.h, THREE.RedFormat), cMark = { value: new THREE.Color() }; spots.minFilter = spots.magFilter = THREE.LinearFilter; spots.unpackAlignment = 1; spots.needsUpdate = true;
  const material = new THREE.MeshLambertMaterial(); material.onBeforeCompile = q => {
    Object.assign(q.uniforms, { ao: { value: ao }, spots: { value: spots }, cMark, box4: { value: new THREE.Vector4(s.x, s.y, 1 / (s.w * s.cell), 1 / (s.h * s.cell)) }, cFloor: c(p.floor), cBox: c(p.box), cWall: c(p.wall), tall, rise: { value: new THREE.Vector2(low, Math.max(100, high - low)) } });
    q.vertexShader = q.vertexShader.replace('#include <common>', '#include <common>\nattribute float kind; attribute vec3 side; varying vec3 vAt; varying vec3 vUp; varying float vKind; varying vec3 vSide; uniform float tall;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position; vUp = normal; vKind = kind; vSide = side; if (kind > 2.5 && kind < 4.5 && side.z > 100.) { transformed.z += tall; vAt.z += tall; vSide.z += tall; }');
    q.fragmentShader = q.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vAt; varying vec3 vUp; varying float vKind; varying vec3 vSide; uniform sampler2D ao, spots; uniform vec3 cMark; uniform vec4 box4; uniform vec3 cFloor, cBox, cWall; uniform float tall; uniform vec2 rise;
float dice(vec2 p) { return fract(sin(dot(floor(p), vec2(127.1, 311.7))) * 43758.5453); }
float mist(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(dice(i), dice(i + vec2(1, 0)), f.x), mix(dice(i + vec2(0, 1)), dice(i + vec2(1, 1)), f.x), f.y); }
/** 1 on lines every \`by\` cm, half as wide as \`w\`; fades out where they would flicker. */
float rule(float v, float by, float w) { float d = abs(fract(v / by + .5) - .5) * by, e = fwidth(v); return (1. - smoothstep(w, w + e * 1.2, d)) * clamp(1.6 - e * 5. / by, 0., 1.); }`).replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 c; float worn = mist(vAt.xy / 170.) * .6 + mist(vAt.xy / 41. + vAt.z / 60.) * .4, light = 1.; bool flat_ = vUp.z > .5;
  if (vKind > 4.5) c = vec3(.93, .83, .52) * .8;
  else if (vKind > 3.5) { c = cWall * .05 + vec3(.009, .012, .017); }
  else if (flat_) {
    vec2 slab = vAt.xy / 200.; slab.x += .5 * mod(floor(slab.y), 2.); light = texture2D(ao, (vAt.xy - box4.xy) * box4.zw).r; light = mix(.42, 1.06, light);
    c = vKind > 1.5 ? cBox : cFloor; float seam = vKind > 1.5 ? rule(vAt.x, 33.3, 1.) : max(rule(vAt.y, 200., 1.6), rule(vAt.x + 100. * mod(floor(vAt.y / 200.), 2.), 200., 1.6));
    c *= 1. + (dice(slab) - .5) * .12 * (1. - step(1.5, vKind)) + (worn - .5) * .22; c *= 1. - seam * .3;
    if (vKind > .5 && vKind < 1.5) { c *= 1.04; c *= 1. - rule(vAt.z, 20., 1.4) * .42; }
  } else {
    float run = vSide.x, up = vSide.z, end = min(vSide.x, vSide.y); c = vKind > 2.5 ? cWall : vKind > 1.5 ? cBox : cFloor * .8; vec2 q = vec2(run + vAt.x + vAt.y, vAt.z);
    c *= 1. + (mist(q / vec2(120., 70.)) - .5) * .2 + (mist(q / vec2(9., 60.)) - .5) * .07;
    if (vKind > 2.5) { float course = rule(vAt.z, 100., 1.2); c *= 1. - course * .2; c = mix(c, c * .55, 1. - smoothstep(16., 18., up)); c *= mix(.5, 1.05, smoothstep(-10., 230., up)); c *= 1. - .25 * (1. - smoothstep(0., 60., end)); }
    else if (vKind > 1.5) { float rim = 1. - smoothstep(7., 8.5, min(end, up)); c *= 1. - rule(vAt.z, 25., 1.) * .3; c *= mix(1., 1.28, rim); c *= mix(.55, 1.05, smoothstep(-5., 90., up)); }
    else c *= mix(.8, 1.1, smoothstep(0., 120., up));
  }
  if (vKind < 3.5) c *= mix(.8, 1.3, clamp((vAt.z - rise.x) / rise.y, 0., 1.));
  if (flat_ && vKind < 2.5) c = mix(c, cMark, texture2D(spots, (vAt.xy - box4.xy) * box4.zw).r * .62);
  diffuseColor.rgb = c * light;
}`).replace('#include <opaque_fragment>', 'if (vKind > 3.5) outgoingLight = diffuseColor.rgb;\n#include <opaque_fragment>');
  };
  return { material, tall, mark(l, color) { (spots.image.data as Uint8Array).set(l ?? new Uint8Array(s.w * s.h)); spots.needsUpdate = true; cMark.value.set(color); } };
}
