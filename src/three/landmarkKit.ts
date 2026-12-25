import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fadeable } from './houseFade';
import { nightLevel } from './sky';

/**
 * A small modelling kit for the landmarks (landmarks.ts, 2026-12-25). Shapes are merged with vertex colours into
 * at most three meshes per landmark: `solid` (lit by the sun), `night` (windows and lamps that come on at dusk) and
 * `lit` (always glowing: crystals, lava, eyes), plus one Points for the halos. A whole landmark is 2-4 draw calls.
 *
 * Two ways to build one:
 * - near: stands on the map, casts shadows, and opens the see-through hole round the player (houseFade.ts)
 * - far: a giant outside the map. It is drawn before the map into its own depth range (see `farMaterial` and
 *   landmarks.ts), so it can stand hundreds of tiles away without moving the fog or the camera's far plane.
 */

type Col = THREE.ColorRepresentation;
type Layer = 'solid' | 'night' | 'lit';
export type Tick = (t: number, night: number) => void;

let glowTex: THREE.Texture | null = null;
export function glowDot(): THREE.Texture {
  if (glowTex) return glowTex;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const c = cv.getContext('2d')!;
  const gr = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = gr;
  c.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(cv);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

/** The horizon colour the giants fade into; landmarks.ts points it at the sky's own (sky.ts). */
export const farHaze = { value: new THREE.Color(0xb9e2ff) };

const FAR_VERT = `#include <project_vertex>
vFarH = (modelMatrix * vec4(transformed, 1.0)).y;
gl_Position.z = gl_Position.w * clamp(-mvPosition.z / 600.0, 0.0, 0.98);`;

/** Makes a material draw as a giant: its own depth range, no fog, misty at the foot. Changes `m` itself. */
export function farMaterial<T extends THREE.Material>(m: T, haze: number, foot: number): T {
  (m as unknown as { fog: boolean }).fog = false;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFarHaze = farHaze;
    sh.uniforms.uFarK = { value: new THREE.Vector2(haze, foot) };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vFarH;').replace('#include <project_vertex>', FAR_VERT);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFarH; uniform vec3 uFarHaze; uniform vec2 uFarK;')
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = mix(gl_FragColor.rgb, uFarHaze, clamp(uFarK.x + (1.0 - smoothstep(0.0, 20.0, vFarH)) * uFarK.y, 0.0, 0.9));\n#include <tonemapping_fragment>');
  };
  m.customProgramCacheKey = () => 'farLandmark';
  return m;
}

const BOX = new THREE.BoxGeometry(1, 1, 1);
const PLANE = new THREE.PlaneGeometry(1, 1);
const PRISM = (() => {
  // a gable roof: unit base centred on the origin, ridge along x at y = 1
  const s = new THREE.Shape();
  s.moveTo(-0.5, 0);
  s.lineTo(0.5, 0);
  s.lineTo(0, 1);
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5).rotateY(Math.PI / 2);
})();
const Y = new THREE.Vector3(0, 1, 0);

export class Kit {
  private parts: Record<Layer, THREE.BufferGeometry[]> = { solid: [], night: [], lit: [] };
  private halos: { always: boolean; pos: number[]; col: number[]; size: number }[] = [];
  private movers: { x: number; y: number; z: number; kit: Kit; tick: (g: THREE.Group, t: number, night: number) => void }[] = [];
  private m = new THREE.Matrix4();
  private layer: Layer = 'solid';
  private seed: number;
  private c = new THREE.Color();

  constructor(seed = 1) {
    this.seed = seed;
  }

  /** Deterministic random in [0, 1). */
  rnd() {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed - 1) / 2147483646;
  }

  /** Everything added in `fn` is moved, turned and scaled together. */
  in(x: number, y: number, z: number, fn: () => void, o: { ry?: number; rx?: number; rz?: number; s?: number } = {}) {
    const keep = this.m.clone();
    this.m.multiply(new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, 'YXZ')), new THREE.Vector3().setScalar(o.s ?? 1)));
    fn();
    this.m.copy(keep);
  }

  /** Shapes added in `fn` go to the night (lamps, windows) or always-lit layer. */
  as(layer: Layer, fn: () => void) {
    const keep = this.layer;
    this.layer = layer;
    fn();
    this.layer = keep;
  }

  put(geo: THREE.BufferGeometry, col: Col, pos: [number, number, number], rot: [number, number, number] = [0, 0, 0], scale: [number, number, number] = [1, 1, 1], flat = false) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.deleteAttribute('uv');
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2], 'YXZ')), new THREE.Vector3(...scale)));
    g.computeBoundingBox();
    const y0 = g.boundingBox!.min.y, dy = Math.max(0.01, g.boundingBox!.max.y - y0);
    const p = g.attributes.position;
    const n = p.count;
    const out = new Float32Array(n * 3);
    this.c.set(col);
    const solid = this.layer === 'solid';
    const tone = solid ? 0.95 + this.rnd() * 0.1 : 1;
    for (let i = 0; i < n; i++) {
      const k = solid ? tone * (0.84 + 0.18 * ((p.getY(i) - y0) / dy)) : 1; // a little darker at the foot of every shape
      out[i * 3] = this.c.r * k;
      out[i * 3 + 1] = this.c.g * k;
      out[i * 3 + 2] = this.c.b * k;
    }
    g.setAttribute('color', new THREE.BufferAttribute(out, 3));
    g.applyMatrix4(this.m);
    if (flat) g.computeVertexNormals();
    this.parts[this.layer].push(g);
  }

  /** `y` is the bottom of every shape. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, col: Col, ry = 0, rz = 0, rx = 0) {
    this.put(BOX, col, [x, y + h / 2, z], [rx, ry, rz], [w, h, d]);
  }
  cyl(x: number, y: number, z: number, r0: number, r1: number, h: number, col: Col, seg = 14, rot: [number, number, number] = [0, 0, 0]) {
    this.put(new THREE.CylinderGeometry(r1, r0, h, seg), col, [x, y + h / 2, z], rot);
  }
  cone(x: number, y: number, z: number, r: number, h: number, col: Col, seg = 14) {
    this.put(new THREE.ConeGeometry(r, h, seg), col, [x, y + h / 2, z]);
  }
  ball(x: number, y: number, z: number, r: number, col: Col, sy = 1, sx = 1, sz = 1) {
    this.put(new THREE.SphereGeometry(r, 16, 12), col, [x, y, z], [0, 0, 0], [sx, sy, sz]);
  }
  dome(x: number, y: number, z: number, r: number, col: Col, sy = 1) {
    this.put(new THREE.SphereGeometry(r, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), col, [x, y, z], [0, 0, 0], [1, sy, 1]);
  }
  ring(x: number, y: number, z: number, R: number, r: number, col: Col, rot: [number, number, number] = [Math.PI / 2, 0, 0], arc = Math.PI * 2) {
    this.put(new THREE.TorusGeometry(R, r, 7, Math.max(8, Math.round(28 * (arc / (Math.PI * 2)))), arc), col, [x, y, z], rot);
  }
  /** Gable roof with its ridge along x. */
  roof(x: number, y: number, z: number, w: number, h: number, d: number, col: Col, ry = 0) {
    this.put(PRISM, col, [x, y, z], [0, ry, 0], [w, h, d], true);
  }
  /** A faceted boulder / crag. */
  rock(x: number, y: number, z: number, rx: number, ry: number, rz: number, col: Col) {
    const g = new THREE.IcosahedronGeometry(1, 1);
    const p = g.attributes.position;
    const seen = new Map<string, number>();
    for (let i = 0; i < p.count; i++) {
      const key = `${p.getX(i).toFixed(2)},${p.getY(i).toFixed(2)},${p.getZ(i).toFixed(2)}`;
      let k = seen.get(key);
      if (k === undefined) seen.set(key, (k = 0.8 + this.rnd() * 0.36));
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
    }
    this.put(g, col, [x, y, z], [0, this.rnd() * 6, 0], [rx, ry, rz], true);
  }
  /** A tapered bar from a to b (branches, bones, tentacles, masts, chains). */
  bar(a: [number, number, number], b: [number, number, number], r0: number, r1: number, col: Col, seg = 8) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const d = B.clone().sub(A);
    const q = new THREE.Quaternion().setFromUnitVectors(Y, d.clone().normalize());
    const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
    const mid = A.add(B).multiplyScalar(0.5);
    this.put(new THREE.CylinderGeometry(r1, r0, d.length(), seg), col, [mid.x, mid.y, mid.z], [e.x, e.y, e.z]);
  }
  /** Bars through a list of points, thinning from r0 to r1, with round joints. */
  limb(pts: [number, number, number][], r0: number, r1: number, col: Col, seg = 8) {
    const n = pts.length - 1;
    for (let i = 0; i < n; i++) {
      const a = r0 + ((r1 - r0) * i) / n, b = r0 + ((r1 - r0) * (i + 1)) / n;
      this.bar(pts[i], pts[i + 1], a, b, col, seg);
      if (i) this.put(new THREE.SphereGeometry(a * 1.01, seg, 6), col, pts[i]);
    }
  }
  /** A crystal: a six-sided prism with a point. */
  crystal(x: number, y: number, z: number, r: number, h: number, col: Col, rx = 0, rz = 0) {
    this.in(x, y, z, () => {
      this.put(new THREE.CylinderGeometry(r, r * 0.72, h * 0.72, 6), col, [0, h * 0.36, 0], [0, 0, 0], [1, 1, 1], true);
      this.put(new THREE.ConeGeometry(r, h * 0.28, 6), col, [0, h * 0.86, 0], [0, 0, 0], [1, 1, 1], true);
    }, { rx, rz });
  }
  /** A window (night light by default), facing +z turned by `ry`; `y` is its bottom. */
  win(x: number, y: number, z: number, w: number, h: number, ry = 0, col: Col = 0xffc45e) {
    this.as('night', () => this.put(PLANE, col, [x, y + h / 2, z], [0, ry, 0], [w, h, 1]));
  }
  halo(x: number, y: number, z: number, size: number, col: Col, always = false) {
    let b = this.halos.find((q) => q.always === always && q.size === size);
    if (!b) this.halos.push((b = { always, pos: [], col: [], size }));
    const v = new THREE.Vector3(x, y, z).applyMatrix4(this.m);
    b.pos.push(v.x, v.y, v.z);
    b.col.push(...this.c.set(col).toArray());
  }
  /** A part that moves: built round its own origin at (x, y, z) and animated by `tick`. */
  moving(x: number, y: number, z: number, build: (k: Kit) => void, tick: (g: THREE.Group, t: number, night: number) => void) {
    const kit = new Kit(Math.floor(this.rnd() * 1e6) + 1);
    build(kit);
    this.movers.push({ x, y, z, kit, tick });
  }

  build(far: { haze: number; foot: number } | null): THREE.Group {
    const g = new THREE.Group();
    const ticks: Tick[] = [];
    const mesh = (layer: Layer, mat: THREE.Material) => {
      const list = this.parts[layer];
      if (!list.length) return null;
      const geo = mergeGeometries(list)!;
      for (const p of list) p.dispose();
      const m = new THREE.Mesh(geo, far ? farMaterial(mat, layer === 'solid' ? far.haze : far.haze * 0.4, layer === 'solid' ? far.foot : far.foot * 0.3) : mat);
      m.castShadow = !far && layer === 'solid';
      m.receiveShadow = !far && layer === 'solid';
      g.add(m);
      return m;
    };
    mesh('solid', new THREE.MeshToonMaterial({ vertexColors: true }));
    mesh('lit', new THREE.MeshBasicMaterial({ vertexColors: true }));
    const night = mesh('night', new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    if (night) ticks.push((_, n) => (night.material as THREE.MeshBasicMaterial).color.setScalar(0.17 + 0.95 * n));
    if (!far) fadeable(g);
    for (const h of this.halos) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(h.pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(h.col, 3));
      const mat = new THREE.PointsMaterial({ size: h.size, map: glowDot(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, fog: !far });
      if (far) {
        // drawn after the map: just inside the far plane, so anything on the map hides it
        mat.onBeforeCompile = (sh) => {
          sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\ngl_Position.z = gl_Position.w * 0.99999;');
        };
        mat.customProgramCacheKey = () => 'farHalo';
      }
      const p = new THREE.Points(geo, mat);
      p.renderOrder = 4;
      g.add(p);
      ticks.push((t, n) => (mat.opacity = h.always ? 0.55 + 0.35 * n + Math.sin(t * 2) * 0.06 : 0.85 * n));
    }
    for (const mv of this.movers) {
      const c = mv.kit.build(far);
      c.position.set(mv.x, mv.y, mv.z);
      const inner = c.userData.tick as (t: number) => void;
      g.add(c);
      ticks.push((t, n) => {
        inner(t);
        mv.tick(c, t, n);
      });
    }
    g.userData.tick = (t: number) => {
      for (const f of ticks) f(t, nightLevel.value);
    };
    return g;
  }
}
