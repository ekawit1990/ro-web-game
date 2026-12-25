import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { THEMES, type GameMap, type Theme } from '../game/maps';
import type { Mood } from './look';
import { PHONE } from './device';

/**
 * Sky, scenery outside the map, day and night, and weather (2026-12-05).
 *
 * Everything here is drawn on the player's own machine: nothing is sent by the server and the map's tile grid is
 * unchanged. The sky dome and the backdrop ring (mountains, pyramids, the sea's islands, a cave's rock walls ...)
 * travel with the camera, like a skybox, at about 80% of the camera's far plane, so they need no extra view distance.
 *
 * Day and night follow the clock, the same for every player: one game day = 60 minutes (about 35 min of day,
 * 16 min of night, 5 min each of dusk and dawn). The cave, the abyss and the inferno have their own fixed sky.
 */

const DAY_MS = 60 * 60 * 1000;
const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** 0 = sunrise, 0.33 = noon, 0.66 = sunset, 0.83 = midnight. */
export function dayPhase(now = Date.now()) {
  return (now % DAY_MS) / DAY_MS;
}

/** 1 in full day, 0 at night, in between at dusk and dawn. */
export function daylight(p: number) {
  if (p >= 0.96) return smooth((p - 0.96) / 0.08);
  if (p < 0.04) return smooth((p + 0.04) / 0.08);
  if (p < 0.62) return 1;
  if (p < 0.7) return 1 - smooth((p - 0.62) / 0.08);
  return 0;
}

/** How dark it is right now on this map: 0 in full day, 1 at night (always 0 under a fixed sky). Lights read it. */
export const nightLevel = { value: 0 };

/** Maps with their own sky: no day and night there. */
const FIXED: Partial<Record<Theme, true>> = { cave: true, abyss: true, inferno: true };
/**
 * The rain falls on these now and then (8-minute slots, the same for everyone): chance per slot. Turned off for every
 * map (2026-12-06, the player didn't want rain); e.g. { town: 0.25, forest: 0.4, marsh: 0.5 } brings it back.
 */
const RAINY: Partial<Record<Theme, number>> = {};

interface SkyLook {
  zen: number; // zenith colour by day
  hor?: number; // horizon colour by day (default: the theme's sky)
  nZen: number; // by night
  nHor: number;
  cloud: number; // cloud cover 0..1
  cloudCol: number;
}
const SKY: Record<Theme, SkyLook> = {
  town: { zen: 0x4f9ee8, nZen: 0x070c26, nHor: 0x1e2a52, cloud: 0.42, cloudCol: 0xffffff },
  meadow: { zen: 0x3f8fe6, nZen: 0x070c26, nHor: 0x1e2a52, cloud: 0.45, cloudCol: 0xffffff },
  forest: { zen: 0x4a96d8, nZen: 0x06101e, nHor: 0x1a2e3e, cloud: 0.4, cloudCol: 0xf4fbf6 },
  marsh: { zen: 0x7d9ab0, nZen: 0x081014, nHor: 0x22302e, cloud: 0.6, cloudCol: 0xdfe6dc },
  canyon: { zen: 0x4a8ce0, nZen: 0x0a0a24, nHor: 0x30264a, cloud: 0.25, cloudCol: 0xfff3e2 },
  snow: { zen: 0x7aaee8, nZen: 0x060c22, nHor: 0x26365e, cloud: 0.55, cloudCol: 0xf6f9ff },
  volcano: { zen: 0x4a2a3a, nZen: 0x120608, nHor: 0x3a1410, cloud: 0.6, cloudCol: 0x6a5a58 },
  desert: { zen: 0x3a86e0, nZen: 0x0a0c2a, nHor: 0x30305a, cloud: 0.18, cloudCol: 0xfff6ea },
  beach: { zen: 0x2f8fe8, nZen: 0x050c26, nHor: 0x16305a, cloud: 0.35, cloudCol: 0xffffff },
  deadwood: { zen: 0x4e4868, nZen: 0x0a0814, nHor: 0x24203a, cloud: 0.65, cloudCol: 0x9890a8 },
  ruins: { zen: 0x4c5278, nZen: 0x0a0a18, nHor: 0x262840, cloud: 0.6, cloudCol: 0xa8a8bc },
  magic: { zen: 0x7a6ee0, nZen: 0x0e0828, nHor: 0x30245a, cloud: 0.4, cloudCol: 0xfff0ff },
  // fixed skies
  cave: { zen: 0x07050e, hor: 0x1a1430, nZen: 0x07050e, nHor: 0x1a1430, cloud: 0, cloudCol: 0 },
  abyss: { zen: 0x0e0208, hor: 0x5a0a20, nZen: 0x0e0208, nHor: 0x5a0a20, cloud: 0.55, cloudCol: 0x4a0a18 },
  inferno: { zen: 0x1e0806, hor: 0x9a3414, nZen: 0x1e0806, nHor: 0x9a3414, cloud: 0.62, cloudCol: 0x3a2a28 },
};

// ------------------------------------------------------------------ sky dome

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;
const SKY_FRAG = /* glsl */ `
uniform vec3 uZen, uHor, uSunDir, uSunCol, uMoonDir, uMoonCol, uCloudCol, uStarCol;
uniform float uNight, uCloud, uTime, uSunVis, uMoonVis, uMoonSize, uDusk;
varying vec3 vDir;
float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float nz(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + 1.0), f.x), f.y); }
float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * nz(p); p *= 2.03; a *= 0.5; } return v; }
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHor, uZen, pow(clamp(h, 0.0, 1.0), 0.5));
  // dusk / dawn: a warm band low in the sky on the sun's side
  float side = 0.5 + 0.5 * dot(normalize(vec3(d.x, 0.0, d.z) + 1e-4), normalize(vec3(uSunDir.x, 0.0, uSunDir.z) + 1e-4));
  col = mix(col, vec3(1.0, 0.52, 0.3), uDusk * side * (1.0 - smoothstep(0.0, 0.35, abs(h))) * 0.75);
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunCol * (smoothstep(0.9988, 0.9993, sd) * 2.2 + pow(sd, 14.0) * 0.28) * uSunVis;
  float md = max(dot(d, uMoonDir), 0.0);
  col = mix(col, uMoonCol, smoothstep(1.0 - uMoonSize, 1.0 - uMoonSize * 0.6, md) * uMoonVis);
  col += uMoonCol * pow(md, 30.0) * 0.18 * uMoonVis;
  if (uNight > 0.01 && h > 0.0) {
    vec3 sc = d * 420.0;
    float s = h3(floor(sc));
    float dot1 = 1.0 - smoothstep(0.08, 0.32, length(fract(sc) - 0.5));
    float tw = 0.6 + 0.4 * sin(uTime * 2.3 + s * 60.0);
    col += uStarCol * step(0.985, s) * dot1 * tw * uNight * smoothstep(0.02, 0.22, h) * (0.6 + 2.0 * (s - 0.985) / 0.015);
  }
  if (uCloud > 0.01 && h > 0.0) {
    vec2 uv = d.xz / (h + 0.14) * 1.25 + vec2(uTime * 0.01, uTime * 0.0035);
    float n = fbm(uv);
    float cov = smoothstep(1.0 - uCloud, 1.0 - uCloud + 0.32, n) * smoothstep(0.0, 0.16, h);
    vec3 cc = uCloudCol * (0.78 + 0.38 * fbm(uv * 2.1 + 3.7));
    col = mix(col, cc, cov * 0.88);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// ------------------------------------------------------------------ backdrop scenery

type Part = { geo: THREE.BufferGeometry; col: number; glow?: number };

/** Lambert, flat shaded, faded into the horizon colour: the further down (and the further away), the hazier. */
function backdropMaterial(col: number, glow: number | undefined, haze: { value: THREE.Color }, hazeK: { value: number }) {
  const m = new THREE.MeshLambertMaterial({ color: col, flatShading: true, fog: false, emissive: glow ?? 0x000000 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uHaze = haze;
    sh.uniforms.uHazeK = hazeK;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vBh;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvBh = (modelMatrix * vec4(transformed, 1.0)).y;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uHaze; uniform float uHazeK; varying float vBh;')
      .replace('#include <tonemapping_fragment>', `gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze, clamp(uHazeK + (1.0 - smoothstep(0.0, 30.0, vBh)) * 0.42, 0.0, ${glow ? '0.55' : '0.94'}));\n#include <tonemapping_fragment>`);
  };
  return m;
}

function rng(seed: number) {
  let s = seed % 2147483647 || 1;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

/** Bumpy the sides of a cone / cylinder so it reads as rock, not as a primitive. */
function jitter(g: THREE.BufferGeometry, r: () => number, amt: number) {
  const p = g.attributes.position;
  const seen = new Map<string, [number, number]>();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let o = seen.get(key);
    if (!o) seen.set(key, (o = [1 + (r() - 0.5) * amt, 1 + (r() - 0.5) * amt]));
    p.setX(i, p.getX(i) * o[0]);
    p.setZ(i, p.getZ(i) * o[1]);
  }
  g.computeVertexNormals();
  return g;
}

/** Puts a geometry at angle `a` (0 = north, -z; clockwise) and distance `d` from the camera. */
function at(g: THREE.BufferGeometry, a: number, d: number, y = 0, rotY = 0) {
  g.rotateY(rotY);
  g.translate(Math.sin(a) * d, y, -Math.cos(a) * d);
  return g;
}

function buildBackdrop(theme: Theme, R: number): Part[] {
  const r = rng(theme.length * 7919 + theme.charCodeAt(0) * 131);
  const out: Part[] = [];
  const k = R / 94; // sizes are tuned for a ring 94 tiles away
  const add = (geo: THREE.BufferGeometry, col: number, glow?: number) => out.push({ geo, col, glow });

  const mountain = (a: number, d: number, h: number, w: number, col: number, cap?: number, seg = 6) => {
    const rot = r() * 6;
    const g = jitter(new THREE.ConeGeometry(w * k, h * k, seg, 3), r, 0.3);
    g.translate(0, (h * k) / 2, 0);
    add(at(g, a, d * k, 0, rot), col);
    if (cap !== undefined) {
      // snow on the top third, a little wider than the rock under it so the bumps don't poke through
      const c = new THREE.ConeGeometry(w * k * 0.4, h * k * 0.36, seg, 1);
      c.translate(0, h * k * (1 - 0.18) + 0.05, 0);
      add(at(c, a, d * k, 0, rot), cap);
    }
  };
  const ring = (n: number, d0: number, d1: number, h0: number, h1: number, col: number, cap?: number, wMul = 1.1, skip?: (a: number) => boolean) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + (r() - 0.5) * 0.25;
      if (skip?.(a)) continue;
      const h = h0 + r() * (h1 - h0);
      mountain(a, d0 + r() * (d1 - d0), h, h * wMul * (0.55 + r() * 0.35), col, cap);
    }
  };
  const hills = (n: number, d: number, h: number, col: number) => {
    for (let i = 0; i < n; i++) {
      const g = new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
      const w = (14 + r() * 16) * k;
      g.scale(w, (h * (0.6 + r() * 0.6)) * k, w * (0.7 + r() * 0.5));
      add(at(g, (i / n) * Math.PI * 2 + r() * 0.3, (d + r() * 6) * k, -0.5, r() * 6), col);
    }
  };
  const treeLine = (n: number, d: number, col: number, h = 7) => {
    for (let i = 0; i < n; i++) {
      const hh = (h * (0.7 + r() * 0.7)) * k;
      const g = new THREE.ConeGeometry(hh * 0.3, hh, 5);
      g.translate(0, hh / 2, 0);
      add(at(g, (i / n) * Math.PI * 2 + r() * 0.05, (d + r() * 8) * k, 0, r()), col);
    }
  };
  const mesa = (a: number, d: number, w: number, h: number, col: number) => {
    const g = jitter(new THREE.CylinderGeometry(w * 0.82 * k, w * k, h * k, 7, 3), r, 0.3);
    g.translate(0, (h * k) / 2, 0);
    add(at(g, a, d * k, 0, r() * 6), col);
  };
  const pyramid = (a: number, d: number, base: number, h: number, col: number) => {
    const g = new THREE.ConeGeometry((base / Math.SQRT2) * k, h * k, 4, 1);
    g.rotateY(Math.PI / 4);
    g.translate(0, (h * k) / 2, 0);
    add(at(g, a, d * k, 0, a), col);
    const cap = new THREE.ConeGeometry((base * 0.06 / Math.SQRT2) * k, h * 0.12 * k, 4);
    cap.rotateY(Math.PI / 4);
    cap.translate(0, h * k * 0.94, 0);
    add(at(cap, a, d * k, 0, a), 0xffd36a, 0x6a4a00);
  };
  const spike = (a: number, d: number, h: number, col: number, glow?: number) => {
    const g = new THREE.ConeGeometry(h * 0.13 * k, h * k, 4, 1);
    g.translate(0, (h * k) / 2, 0);
    g.rotateZ((r() - 0.5) * 0.35);
    add(at(g, a, d * k, 0, r() * 6), col, glow);
  };
  const tower = (a: number, d: number, h: number, w: number, col: number, broken: boolean) => {
    const g = new THREE.CylinderGeometry(w * k, w * 1.1 * k, h * k, 8, 1);
    g.translate(0, (h * k) / 2, 0);
    add(at(g, a, d * k, 0), col);
    if (!broken) {
      const roof = new THREE.ConeGeometry(w * 1.3 * k, w * 2.2 * k, 8);
      roof.translate(0, h * k + w * 1.1 * k, 0);
      add(at(roof, a, d * k, 0), 0x3a3450);
    } else {
      for (let j = 0; j < 4; j++) {
        const b = new THREE.BoxGeometry(w * 0.5 * k, (1 + r() * 2.5) * k, w * 0.5 * k);
        const ang = (j / 4) * Math.PI * 2;
        b.translate(Math.cos(ang) * w * 0.75 * k, h * k + 0.8 * k, Math.sin(ang) * w * 0.75 * k);
        add(at(b, a, d * k, 0), col);
      }
    }
  };
  const volcano = (a: number, d: number, h: number, w: number, col: number) => {
    const g = jitter(new THREE.CylinderGeometry(w * 0.16 * k, w * k, h * k, 9, 4), r, 0.25);
    g.translate(0, (h * k) / 2, 0);
    add(at(g, a, d * k, 0), col);
    const lava = new THREE.CylinderGeometry(w * 0.15 * k, w * 0.15 * k, 0.6 * k, 9);
    lava.translate(0, h * k, 0);
    add(at(lava, a, d * k, 0), 0xff7a20, 0xff5a10);
    for (let j = 0; j < 3; j++) {
      // glowing lava streaks down the side
      const s = new THREE.BoxGeometry(0.9 * k, h * 0.62 * k, 0.5 * k);
      s.translate(0, h * 0.62 * k * 0.5, w * 0.52 * k);
      s.rotateX(-0.62);
      s.translate(0, h * 0.28 * k, 0);
      add(at(s, a, d * k, 0, j * 2.1 + r()), 0xff6a18, 0xff4a08);
    }
  };
  const island = (a: number, d: number, w: number, col: number) => {
    const g = new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2);
    g.scale(w * k, w * 0.35 * k, w * 0.7 * k);
    add(at(g, a, d * k, -0.3), col);
    for (let j = 0; j < 3; j++) {
      const t = new THREE.CylinderGeometry(0.15 * k, 0.22 * k, 4.5 * k, 5);
      t.translate((j - 1) * w * 0.35 * k, w * 0.3 * k + 2.2 * k, 0);
      add(at(t, a, d * k, 0), 0x6a4a30);
      const leaf = new THREE.ConeGeometry(1.8 * k, 1.2 * k, 6);
      leaf.translate((j - 1) * w * 0.35 * k, w * 0.3 * k + 4.6 * k, 0);
      add(at(leaf, a, d * k, 0), 0x2f8a3a);
    }
  };
  const floater = (a: number, d: number, y: number, w: number, top: number, rock: number) => {
    const under = jitter(new THREE.ConeGeometry(w * k, w * 1.6 * k, 7, 2), r, 0.3);
    under.rotateX(Math.PI);
    under.translate(0, y * k - w * 0.8 * k, 0);
    add(at(under, a, d * k, 0), rock);
    const cap = new THREE.CylinderGeometry(w * k, w * 0.95 * k, w * 0.3 * k, 7);
    cap.translate(0, y * k + w * 0.15 * k, 0);
    add(at(cap, a, d * k, 0), top);
  };
  const crystal = (a: number, d: number, y: number, s: number, col: number) => {
    const g = new THREE.OctahedronGeometry(s * k, 0);
    g.scale(0.5, 1.6, 0.5);
    g.rotateZ((r() - 0.5) * 0.8);
    g.translate(0, y * k, 0);
    add(at(g, a, d * k, 0, r() * 6), col, col);
  };
  const deadTree = (a: number, d: number, h: number, col: number) => {
    const t = new THREE.CylinderGeometry(0.12 * k, 0.3 * k, h * k, 4);
    t.translate(0, (h * k) / 2, 0);
    add(at(t, a, d * k, 0), col);
    for (let j = 0; j < 3; j++) {
      const b = new THREE.CylinderGeometry(0.05 * k, 0.12 * k, h * 0.45 * k, 3);
      b.translate(0, h * 0.22 * k, 0);
      b.rotateZ(j % 2 ? 0.8 : -0.8);
      b.translate(0, h * (0.45 + j * 0.15) * k, 0);
      add(at(b, a, d * k, 0, j * 2), col);
    }
  };

  const N = PHONE ? 0.6 : 1;
  const n = (x: number) => Math.max(3, Math.round(x * N));
  switch (theme) {
    case 'town':
    case 'meadow':
      ring(n(16), 100, 112, 18, 32, 0x7a92b8, 0xf2f6ff);
      hills(n(18), 86, 9, 0x5a8f48);
      treeLine(n(60), 80, 0x3f7a3a);
      break;
    case 'forest':
      ring(n(14), 100, 112, 18, 30, 0x6a88a0, 0xeef4ff);
      hills(n(16), 88, 12, 0x3e6e3a);
      treeLine(n(110), 78, 0x2a5a2e, 10);
      break;
    case 'marsh':
      hills(n(16), 88, 7, 0x4e5e42);
      ring(n(10), 102, 112, 16, 26, 0x5a6870);
      for (let i = 0; i < n(26); i++) deadTree(r() * Math.PI * 2, 78 + r() * 14, 6 + r() * 6, 0x2e3228);
      break;
    case 'canyon':
      for (let i = 0; i < n(14); i++) mesa((i / n(14)) * Math.PI * 2 + r() * 0.3, 88 + r() * 18, 8 + r() * 10, 14 + r() * 22, i % 2 ? 0xb06a3a : 0xc27a44);
      ring(n(10), 104, 114, 18, 30, 0x9a6a50);
      break;
    case 'desert':
      pyramid(0, 100, 74, 52, 0xe8c48a);
      pyramid(-0.42, 92, 38, 26, 0xdcb47a);
      pyramid(0.48, 96, 30, 21, 0xdcb47a);
      for (let i = 0; i < n(10); i++) mesa(Math.PI * 0.35 + (i / n(10)) * Math.PI * 1.3 + r() * 0.2, 88 + r() * 16, 8 + r() * 8, 12 + r() * 18, 0xb0703c);
      hills(n(14), 84, 6, 0xe0b878);
      break;
    case 'snow':
      ring(n(18), 96, 112, 24, 40, 0x8a9ab8, 0xffffff, 0.8);
      hills(n(16), 84, 8, 0xe8eef6);
      treeLine(n(50), 80, 0x2e4a3e, 8);
      break;
    case 'volcano':
      volcano(Math.PI * 0.85, 104, 48, 36, 0x3a2a26);
      ring(n(14), 92, 112, 18, 34, 0x2e2220, undefined, 1.2, (a) => Math.abs(a - Math.PI * 0.85) < 0.35);
      break;
    case 'inferno':
      volcano(0.2, 104, 52, 34, 0x2a1c1a);
      volcano(Math.PI * 1.3, 108, 40, 30, 0x2a1c1a);
      ring(n(14), 92, 112, 18, 36, 0x241816, undefined, 1.1, (a) => Math.abs(a - 0.2) < 0.3 || Math.abs(a - Math.PI * 1.3) < 0.3);
      for (let i = 0; i < n(14); i++) spike(r() * Math.PI * 2, 84 + r() * 10, 8 + r() * 10, 0x1e1412);
      break;
    case 'beach':
      island(-0.5, 100, 14, 0xd8c08a);
      island(0.35, 106, 9, 0xd8c08a);
      island(2.4, 102, 11, 0xd8c08a);
      ring(n(6), 110, 114, 14, 22, 0x6a90b0, undefined, 1.4, (a) => a < 3.4 || a > 5.6);
      break;
    case 'deadwood':
      hills(n(16), 88, 10, 0x3e3a34);
      ring(n(12), 100, 112, 20, 32, 0x4a4458);
      for (let i = 0; i < n(36); i++) deadTree(r() * Math.PI * 2, 76 + r() * 16, 7 + r() * 8, 0x221e1c);
      break;
    case 'ruins':
      ring(n(12), 100, 112, 18, 30, 0x4a4a5a);
      hills(n(14), 86, 9, 0x3e4436);
      for (let i = 0; i < n(9); i++) tower((i / n(9)) * Math.PI * 2 + r() * 0.4, 82 + r() * 12, 12 + r() * 14, 2 + r() * 1.6, 0x6a6672, r() < 0.65);
      break;
    case 'magic':
      ring(n(12), 100, 112, 18, 30, 0x7a74b0, 0xf6eeff);
      hills(n(14), 86, 9, 0x5a8a50);
      for (let i = 0; i < n(7); i++) floater((i / n(7)) * Math.PI * 2 + r() * 0.5, 84 + r() * 16, 22 + r() * 18, 4 + r() * 5, 0x6aa85a, 0x6a6080);
      for (let i = 0; i < n(10); i++) crystal(r() * Math.PI * 2, 84 + r() * 12, 4 + r() * 3, 2 + r() * 2, 0xb48cff);
      break;
    case 'abyss':
      for (let i = 0; i < n(30); i++) spike(r() * Math.PI * 2, 80 + r() * 26, 14 + r() * 30, 0x1a0c18);
      for (let i = 0; i < n(6); i++) floater(r() * Math.PI * 2, 90 + r() * 16, 26 + r() * 20, 3 + r() * 4, 0x3a0a1a, 0x1e0c1a);
      for (let i = 0; i < n(10); i++) crystal(r() * Math.PI * 2, 84 + r() * 16, 3 + r() * 3, 1.6 + r() * 2, 0xff2a5a);
      break;
    case 'cave':
      // a ring of rock pillars for walls, stalactites hanging from the dark, glowing crystals on the walls
      for (let i = 0; i < n(28); i++) {
        const a = (i / n(28)) * Math.PI * 2;
        const g = jitter(new THREE.CylinderGeometry(7 * k, 10 * k, 70 * k, 6, 4), r, 0.5);
        g.translate(0, 30 * k, 0);
        add(at(g, a, (82 + r() * 8) * k, 0, r() * 6), i % 2 ? 0x3a3450 : 0x443c5c);
      }
      for (let i = 0; i < n(40); i++) {
        const h = 6 + r() * 14;
        const g = new THREE.ConeGeometry(h * 0.18 * k, h * k, 5);
        g.rotateX(Math.PI);
        g.translate(0, (34 - h / 2) * k, 0);
        add(at(g, r() * Math.PI * 2, (66 + r() * 14) * k, 0, r() * 6), 0x2e2a40);
      }
      for (let i = 0; i < n(18); i++) crystal(r() * Math.PI * 2, 74 + r() * 6, 1 + r() * 10, 1.4 + r() * 2.4, i % 3 ? 0x3fd0e0 : 0x9a7aff);
      break;
  }
  return out;
}

// ------------------------------------------------------------------ weather

const WX_VERT = /* glsl */ `
attribute float aRand;
uniform float uTime, uSize, uSway;
uniform vec3 uCenter, uBox, uVel;
varying float vR;
void main() {
  vR = aRand;
  vec3 p = position * uBox + uVel * uTime * (0.75 + 0.5 * aRand);
  p.x += sin(uTime * 1.3 + aRand * 40.0) * uSway;
  p.z += cos(uTime * 1.1 + aRand * 33.0) * uSway;
  vec3 o = uCenter - 0.5 * uBox;
  p = o + mod(p - o, uBox);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = uSize * (0.6 + 0.8 * aRand) * (300.0 / max(1.0, -mv.z));
  gl_Position = projectionMatrix * mv;
}`;
const WX_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity, uKind;
varying float vR;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float a;
  if (uKind < 0.5) a = 1.0 - smoothstep(0.25, 0.5, length(c));                                  // flake / mote
  else if (uKind < 1.5) a = (1.0 - smoothstep(0.03, 0.08, abs(c.x))) * (1.0 - smoothstep(0.3, 0.5, abs(c.y))); // rain streak
  else a = pow(1.0 - smoothstep(0.0, 0.5, length(c)), 2.0);                                     // ember glow
  if (a < 0.02) discard;
  gl_FragColor = vec4(uColor, a * uOpacity);
  #include <colorspace_fragment>
}`;

type Wx = { kind: 0 | 1 | 2; count: number; vel: [number, number, number]; size: number; sway: number; col: number; add?: boolean; box?: [number, number, number] };

function weatherFor(theme: Theme): { rain?: Wx; always?: Wx } {
  const rain: Wx = { kind: 1, count: 3000, vel: [-1.5, -26, -0.8], size: 1.6, sway: 0, col: 0xb8c8e0 };
  switch (theme) {
    case 'snow': return { always: { kind: 0, count: 2200, vel: [0.6, -2.2, 0.3], size: 0.35, sway: 0.9, col: 0xffffff } };
    case 'volcano':
    case 'inferno': return { always: { kind: 2, count: 700, vel: [0.4, 1.6, 0.2], size: 0.3, sway: 1.2, col: 0xff7a2a, add: true } };
    case 'abyss': return { always: { kind: 2, count: 600, vel: [0, 1.1, 0], size: 0.32, sway: 1.4, col: 0xff2a5a, add: true } };
    case 'cave': return { always: { kind: 2, count: 360, vel: [0.1, 0.25, 0.05], size: 0.22, sway: 1.6, col: 0x7ae8ff, add: true } };
    case 'desert':
    case 'canyon': return { always: { kind: 0, count: 500, vel: [3.5, -0.2, 1.2], size: 0.14, sway: 0.6, col: 0xf0d8a8, box: [50, 8, 50] } };
    default: return RAINY[theme] ? { rain } : {};
  }
}

function weatherPoints(w: Wx) {
  const count = Math.round(w.count * (PHONE ? 0.5 : 1));
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const rnd = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = Math.random();
    pos[i * 3 + 1] = Math.random();
    pos[i * 3 + 2] = Math.random();
    rnd[i] = Math.random();
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aRand', new THREE.BufferAttribute(rnd, 1));
  const box = w.box ?? [46, 24, 46];
  const mat = new THREE.ShaderMaterial({
    vertexShader: WX_VERT,
    fragmentShader: WX_FRAG,
    transparent: true,
    depthWrite: false,
    blending: w.add ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 }, uSize: { value: w.size }, uSway: { value: w.sway },
      uCenter: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(...box) }, uVel: { value: new THREE.Vector3(...w.vel) },
      uColor: { value: new THREE.Color(w.col) }, uOpacity: { value: 0 }, uKind: { value: w.kind },
    },
  });
  const p = new THREE.Points(g, mat);
  p.frustumCulled = false;
  p.renderOrder = 5;
  return p;
}

const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
/** 0..1 rain strength now: 8-minute slots, each one raining or not (the same for everyone), easing in and out. */
function rainNow(theme: Theme, now: number) {
  const chance = RAINY[theme];
  if (!chance) return 0;
  const SLOT = 8 * 60 * 1000;
  const slot = Math.floor(now / SLOT);
  if (hash(slot * 7 + theme.length * 13) >= chance) return 0;
  const f = (now % SLOT) / SLOT;
  return smooth(f / 0.12) * (1 - smooth((f - 0.88) / 0.12));
}

// ------------------------------------------------------------------ the whole thing

const c = () => new THREE.Color();
const tmpA = c();
const tmpB = c();

export class Atmosphere {
  /** Set from the console / screenshot scripts to pin the time of day (0..1, see dayPhase). */
  phaseOverride: number | null = null;
  rainOverride: number | null = null;
  readonly fixed: boolean;
  private dome: THREE.Mesh;
  private skyU: Record<string, THREE.IUniform>;
  private backdrop = new THREE.Group();
  /** The horizon colour right now; the giants outside the map fade into it too. */
  readonly haze = { value: new THREE.Color() };
  private hazeK = { value: 0.3 };
  private rain?: THREE.Points;
  private always?: THREE.Points;
  private lampGlow?: THREE.Points;
  /** The horizon is on screen (the camera isn't looking down at the ground). */
  skyInView = false;
  private look: SkyLook;
  private dayHor: THREE.Color;
  private t = 0;
  private dir = new THREE.Vector3();
  /** Behind everything when the dome is skipped: the horizon colour. */
  private bgCol = new THREE.Color();

  constructor(
    private scene: THREE.Scene,
    private map: GameMap,
    private sun: THREE.DirectionalLight,
    private hemi: THREE.HemisphereLight,
    private mood: Mood,
    far: number,
    private setExposure: (e: number) => void,
  ) {
    const theme = map.theme;
    this.fixed = !!FIXED[theme];
    this.look = SKY[theme];
    this.dayHor = new THREE.Color(this.look.hor ?? THEMES[theme].sky);

    // sky dome, drawn first and behind everything
    this.skyU = {
      uZen: { value: new THREE.Color(this.look.zen) }, uHor: { value: this.dayHor.clone() },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(0xfff2d0) },
      uMoonDir: { value: new THREE.Vector3(0, -1, 0) }, uMoonCol: { value: new THREE.Color(0xf4f0dc) },
      uCloudCol: { value: new THREE.Color(this.look.cloudCol) }, uStarCol: { value: new THREE.Color(theme === 'cave' ? 0x7ae8ff : 0xffffff) },
      uNight: { value: 0 }, uCloud: { value: this.look.cloud }, uTime: { value: 0 }, uSunVis: { value: 1 }, uMoonVis: { value: 0 },
      uMoonSize: { value: 0.0006 }, uDusk: { value: 0 },
    };
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(far * 0.9, 32, 16),
      new THREE.ShaderMaterial({ vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms: this.skyU, side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false }),
    );
    dome.renderOrder = -100;
    dome.frustumCulled = false;
    dome.name = 'skyDome';
    this.dome = dome;
    scene.add(dome);
    scene.background = this.bgCol;

    // fixed skies
    if (theme === 'cave') {
      this.skyU.uNight.value = 0.7; // crystal glints in the dark above
      this.skyU.uSunVis.value = 0;
    } else if (theme === 'abyss') {
      this.skyU.uSunVis.value = 0;
      this.skyU.uMoonVis.value = 1;
      this.skyU.uMoonCol.value.set(0xff3040);
      this.skyU.uMoonSize.value = 0.004;
      this.skyU.uMoonDir.value.set(-0.45, 0.42, -0.78).normalize();
      this.skyU.uNight.value = 0.35;
      this.skyU.uStarCol.value.set(0xff8090);
    } else if (theme === 'inferno') {
      this.skyU.uSunCol.value.set(0xff6a20);
      this.skyU.uSunDir.value.set(0.4, 0.2, -0.9).normalize();
      this.skyU.uSunVis.value = 0.5;
    }

    // scenery outside the map, merged into one mesh per colour
    const R = far * 0.8;
    const parts = buildBackdrop(theme, R);
    const groups = new Map<string, Part[]>();
    for (const p of parts) {
      const key = `${p.col}:${p.glow ?? ''}`;
      (groups.get(key) ?? groups.set(key, []).get(key)!).push(p);
    }
    for (const list of groups.values()) {
      const geo = mergeGeometries(list.map((p) => (p.geo.index ? p.geo.toNonIndexed() : p.geo)).map((g) => {
        if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
        return g;
      }));
      for (const p of list) p.geo.dispose();
      if (!geo) continue;
      const m = new THREE.Mesh(geo, backdropMaterial(list[0].col, list[0].glow, this.haze, this.hazeK));
      m.renderOrder = -50;
      this.backdrop.add(m);
    }
    this.backdrop.name = 'backdrop';
    scene.add(this.backdrop);

    // weather
    const wx = weatherFor(theme);
    if (wx.rain) scene.add((this.rain = weatherPoints(wx.rain)));
    if (wx.always) {
      scene.add((this.always = weatherPoints(wx.always)));
      (this.always.material as THREE.ShaderMaterial).uniforms.uOpacity.value = wx.always.kind === 2 ? 0.9 : 0.75;
    }

    // street lamps glow at night
    const lamps = map.objects.filter((o) => o.kind === 'lamp');
    if (lamps.length && !this.fixed) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(lamps.flatMap((o) => [o.x + 0.5, 2.0, o.y + 0.5])), 3));
      const mat = new THREE.PointsMaterial({ color: 0xffc860, size: 3.2, map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
      this.lampGlow = new THREE.Points(g, mat);
      this.lampGlow.renderOrder = 4;
      scene.add(this.lampGlow);
    }
    this.apply(0);
  }

  /** Called every frame before the scene is drawn. */
  update(dt: number, camera: THREE.Camera, focus: THREE.Vector3) {
    this.t += dt;
    // looking down from above, no sky is in view: skip the dome and the scenery (most of the time in the usual view)
    const cam = camera as THREE.PerspectiveCamera;
    camera.getWorldDirection(this.dir);
    const topDeg = THREE.MathUtils.radToDeg(Math.asin(this.dir.y)) + (cam.fov ?? 40) / 2;
    const sky = topDeg > -3;
    this.skyInView = sky;
    this.dome.visible = sky;
    this.backdrop.visible = sky;
    this.dome.position.copy(camera.position);
    this.backdrop.position.set(camera.position.x, 0, camera.position.z);
    this.skyU.uTime.value = this.t;
    for (const p of [this.rain, this.always]) {
      if (!p) continue;
      const u = (p.material as THREE.ShaderMaterial).uniforms;
      u.uTime.value = this.t;
      u.uCenter.value.set(focus.x, focus.y + 8, focus.z);
    }
    this.apply(dt);
  }

  private apply(_dt: number) {
    const now = Date.now();
    const U = this.skyU;
    const fog = this.scene.fog as THREE.Fog | null;
    if (this.fixed) {
      nightLevel.value = 0;
      this.haze.value.copy(this.dayHor);
      fog?.color.copy(this.dayHor);
      this.bgCol.copy(this.dayHor);
      U.uHor.value.copy(this.dayHor);
      return;
    }
    const p = this.phaseOverride ?? dayPhase(now);
    const day = daylight(p);
    nightLevel.value = 1 - day;
    const dusk = 1 - Math.abs(2 * day - 1);
    const rain = this.rainOverride ?? rainNow(this.map.theme, now);
    const L = this.look;

    // the sun and moon cross the sky (the shadow direction stays the map's own, for steady shadows)
    const a = ((p + 0.04) / 0.7) * Math.PI; // 0 at sunrise .. PI at sunset
    const az = THREE.MathUtils.degToRad(this.mood.az);
    const ex = Math.cos(az), ez = -Math.sin(az); // east-west line across the map's sun side
    U.uSunDir.value.set(Math.cos(a) * ex, Math.sin(a) * 0.8, Math.cos(a) * ez + 0.35).normalize();
    const ma = ((p - 0.66 + 1) % 1) / 0.38 * Math.PI;
    U.uMoonDir.value.set(Math.cos(ma) * ex, Math.sin(ma) * 0.7, Math.cos(ma) * ez - 0.3).normalize();
    U.uSunVis.value = smooth(day * 1.4) * (1 - rain);
    U.uMoonVis.value = (1 - smooth(day * 2)) * (1 - rain * 0.9);
    U.uNight.value = (1 - smooth(day * 1.6)) * (1 - rain);
    U.uDusk.value = dusk * (1 - rain);

    const grey = tmpB.set(0x8a929c);
    U.uZen.value.set(L.nZen).lerp(tmpA.set(L.zen), day);
    U.uHor.value.set(L.nHor).lerp(this.dayHor, day);
    if (rain > 0) {
      U.uZen.value.lerp(grey, rain * 0.75 * day + rain * 0.2);
      U.uHor.value.lerp(tmpA.copy(grey).lerp(this.dayHor, 0.4), rain * 0.6 * day);
    }
    U.uCloud.value = Math.min(0.95, L.cloud + rain * 0.6);
    U.uCloudCol.value.set(L.cloudCol).multiplyScalar(0.3 + 0.7 * day).lerp(tmpA.set(0x6a7078), rain * 0.7);
    // the horizon a touch warmer at dusk, so the fog matches the warm band
    const hor = tmpA.copy(U.uHor.value).lerp(tmpB.set(0xd88a6a), dusk * 0.35);
    fog?.color.copy(hor);
    this.bgCol.copy(hor);
    this.haze.value.copy(hor);
    this.hazeK.value = 0.3 + rain * 0.25;

    // lights: a dim, blue moonlight at night (still bright enough to play), warm at dusk
    const m = this.mood;
    this.sun.intensity = m.sunI * (0.3 + 0.7 * day) * (1 - rain * 0.4);
    this.sun.color.set(0x9db4ff).lerp(tmpA.set(m.sun), day).lerp(tmpB.set(0xffa070), dusk * 0.55);
    this.hemi.intensity = m.skyI * (0.62 + 0.38 * day);
    this.hemi.color.set(0x5a6aa8).lerp(tmpA.set(m.sky), day);
    this.hemi.groundColor.set(m.ground).multiplyScalar(0.55 + 0.45 * day);
    this.setExposure(m.exposure * (0.94 + 0.06 * day));

    if (this.rain) (this.rain.material as THREE.ShaderMaterial).uniforms.uOpacity.value = rain * 0.8;
    if (this.rain) this.rain.visible = rain > 0.01;
    if (this.lampGlow) (this.lampGlow.material as THREE.PointsMaterial).opacity = (1 - day) * 0.9;
  }
}

let glowTex: THREE.Texture | null = null;
function glowTexture() {
  if (glowTex) return glowTex.clone();
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,240,200,1)');
  gr.addColorStop(0.3, 'rgba(255,200,110,0.5)');
  gr.addColorStop(1, 'rgba(255,170,60,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(cv);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex.clone();
}
