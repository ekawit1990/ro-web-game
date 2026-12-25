import * as THREE from 'three';
import { PHONE } from './device';
import { canvasTexture } from './toon';

/**
 * The "grand" layer on top of every class's own skill effects (2026-11-15): flashes of real light on the
 * ground and the characters, lens flares with a wide streak, shock rings, light shafts out of the sky, a dark
 * blast mark that makes the glow stand out on bright ground, and showers of the class's own motif (gold stars
 * for the singer, embers for the guitarist, purple lightning shards for the drummer, emerald hexagons for the
 * bassist, ice-blue crystals for the keyboardist, neon squares for the DJ). The desktop also
 * blooms the bright parts of the picture while a skill is going off (World3D, `glow`).
 *
 * Particles of one burst are a single THREE.Points (one draw call); phones get fewer of them, no lights and
 * no bloom.
 */

type Effect = (dt: number) => boolean;
export type Motif = 'star' | 'ember' | 'shard' | 'hex' | 'crystal' | 'neon' | 'blade';

export interface Palette {
  /** White-hot centre. */
  core: number;
  /** The class colour. */
  glow: number;
  /** A second colour mixed into the particles. */
  accent: number;
  motif: Motif;
}

export const EPIC: Record<string, Palette> = {
  singer: { core: 0xfff6d0, glow: 0xffc22e, accent: 0xff7ac0, motif: 'star' },
  guitarist: { core: 0xffe0b0, glow: 0xff2a10, accent: 0xff9a1a, motif: 'ember' },
  drummer: { core: 0xf3e0ff, glow: 0xa23cff, accent: 0xff4fd8, motif: 'shard' },
  bassist: { core: 0xe0fff0, glow: 0x16e07a, accent: 0xa8ff3a, motif: 'hex' },
  keyboardist: { core: 0xe8f8ff, glow: 0x34cfff, accent: 0x8f86ff, motif: 'crystal' },
  dj: { core: 0xffffff, glow: 0x9a6dff, accent: 0x29f0ff, motif: 'neon' },
  // the starting class: steel sparkles with a warm amber glow
  teen: { core: 0xffffff, glow: 0xffa53a, accent: 0xcfeeff, motif: 'blade' },
};

/** The DJ's club colours: each laser and neon square takes one. */
const NEON = [0xff2bd6, 0x29f0ff, 0x9dff2a, 0xffe02a, 0x9a6dff];

export interface EpicCtx {
  scene: THREE.Scene;
  add: (e: Effect) => void;
  /** Ask for a light at a point for a moment (desktop pool of point lights). */
  light?: (at: THREE.Vector3, color: number, power: number, ms: number) => void;
  /** Bloom the picture for a moment (desktop). */
  glow?: (amount: number) => void;
  /** A coloured flash over the whole screen (your own big skills only). */
  flash?: (color: number, amount: number) => void;
  shake?: (amp: number) => void;
  /** Darken the edges of the screen for a moment so a big blast reads like a film shot (your own skills). */
  vignette?: (amount: number) => void;
  /** Kick the camera in towards the target for a moment (your own big hits). */
  punch?: (amount: number) => void;
  /** Whether it is your own skill: other players' skills skip the heaviest extras on phones. */
  mine?: boolean;
}

const Q = PHONE ? 0.45 : 1;
const tex: Record<string, THREE.Texture> = {};

function T(key: string, size: number, draw: (c: CanvasRenderingContext2D, s: number) => void) {
  return (tex[key] ??= canvasTexture(size, size, (c) => draw(c, size)));
}

/** A star-shaped lens flare: soft glow, four long spikes and four short ones. */
function flareTex() {
  return T('flare', 256, (c, s) => {
    const h = s / 2;
    const g = c.createRadialGradient(h, h, 0, h, h, h);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.12, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, s, s);
    c.translate(h, h);
    for (let i = 0; i < 8; i++) {
      const long = i % 2 === 0;
      const L = long ? h : h * 0.55;
      const W = long ? 7 : 4;
      const sg = c.createLinearGradient(0, 0, 0, -L);
      sg.addColorStop(0, 'rgba(255,255,255,1)');
      sg.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = sg;
      c.beginPath();
      c.moveTo(-W, 0);
      c.lineTo(0, -L);
      c.lineTo(W, 0);
      c.closePath();
      c.fill();
      c.rotate(Math.PI / 4);
    }
  });
}

/** A wide anamorphic streak: bright in the middle, fading out to both sides. */
function streakTex() {
  return T('streak', 256, (c, s) => {
    const g = c.createLinearGradient(0, 0, s, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.5, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    for (let y = 0; y < s; y++) {
      const k = Math.exp(-(((y - s / 2) / (s * 0.07)) ** 2));
      c.globalAlpha = k;
      c.fillRect(0, y, s, 1);
    }
  });
}

/** A soft ring with a bright inner edge (shock waves). */
function ringTex() {
  return T('ring', 256, (c, s) => {
    const h = s / 2;
    const g = c.createRadialGradient(h, h, h * 0.55, h, h, h);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.15)');
    g.addColorStop(0.82, 'rgba(255,255,255,1)');
    g.addColorStop(0.9, 'rgba(255,255,255,0.5)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, s, s);
  });
}

/** A round glow (ground light pool). */
function glowTex() {
  return T('glow', 128, (c, s) => {
    const h = s / 2;
    const g = c.createRadialGradient(h, h, 0, h, h, h);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.3, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, s, s);
  });
}

/** A dark blast mark: soft, with ragged rays (drawn with normal blending so the glow stands out on light ground). */
function scorchTex() {
  return T('scorch', 256, (c, s) => {
    const h = s / 2;
    const g = c.createRadialGradient(h, h, 0, h, h, h);
    g.addColorStop(0, 'rgba(0,0,0,0.85)');
    g.addColorStop(0.45, 'rgba(0,0,0,0.5)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, s, s);
    c.translate(h, h);
    c.fillStyle = 'rgba(0,0,0,0.35)';
    for (let i = 0; i < 14; i++) {
      c.rotate((Math.PI * 2) / 14 + Math.sin(i * 7.1) * 0.2);
      const L = h * (0.6 + ((i * 37) % 10) / 25);
      c.beginPath();
      c.moveTo(-6, 0);
      c.lineTo(0, -L);
      c.lineTo(6, 0);
      c.fill();
    }
  });
}

/** A light shaft: bright at the bottom, fading up, soft at the sides. */
function shaftTex() {
  return T('shaft', 128, (c, s) => {
    for (let x = 0; x < s; x++) {
      const k = Math.sin((x / (s - 1)) * Math.PI) ** 2;
      const g = c.createLinearGradient(0, s, 0, 0);
      g.addColorStop(0, `rgba(255,255,255,${k})`);
      g.addColorStop(0.5, `rgba(255,255,255,${k * 0.45})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.fillRect(x, 0, 1, s);
    }
  });
}

/** The class motif drawn white with a glow (tinted per particle). */
function motifTex(m: Motif) {
  return T(`m-${m}`, 64, (c, s) => {
    const h = s / 2;
    const halo = c.createRadialGradient(h, h, 0, h, h, h);
    halo.addColorStop(0, 'rgba(255,255,255,0.55)');
    halo.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = halo;
    c.fillRect(0, 0, s, s);
    c.translate(h, h);
    c.fillStyle = '#fff';
    c.beginPath();
    if (m === 'star') {
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 7 : 18;
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
        c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
    } else if (m === 'ember') {
      // a flame tongue
      c.moveTo(0, -20);
      c.bezierCurveTo(9, -6, 13, 6, 0, 16);
      c.bezierCurveTo(-13, 6, -9, -6, 0, -20);
    } else if (m === 'shard') {
      // a zig-zag lightning shard
      c.moveTo(4, -22);
      c.lineTo(-7, 2);
      c.lineTo(1, 2);
      c.lineTo(-5, 22);
      c.lineTo(9, -4);
      c.lineTo(1, -4);
      c.closePath();
    } else if (m === 'hex') {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        c.lineTo(Math.cos(a) * 15, Math.sin(a) * 15);
      }
      c.closePath();
      c.fill();
      c.globalCompositeOperation = 'destination-out';
      c.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        c.lineTo(Math.cos(a) * 8, Math.sin(a) * 8);
      }
    } else if (m === 'blade') {
      // a four-pointed glint off a blade
      for (let i = 0; i < 8; i++) {
        const r = i % 2 ? 4 : 21;
        const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
        c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
    } else if (m === 'crystal') {
      c.moveTo(0, -22);
      c.lineTo(8, 0);
      c.lineTo(0, 22);
      c.lineTo(-8, 0);
    } else {
      c.rect(-11, -11, 22, 22);
    }
    c.closePath();
    c.fill();
    c.globalCompositeOperation = 'source-over';
  });
}

function add(mat: THREE.Material) {
  mat.transparent = true;
  mat.depthWrite = false;
  return mat;
}

function sprite(t: THREE.Texture, color: number, blending: THREE.Blending = THREE.AdditiveBlending) {
  return new THREE.Sprite(add(new THREE.SpriteMaterial({ map: t, color, blending, depthTest: true })) as THREE.SpriteMaterial);
}

function flat(t: THREE.Texture, size: number, color: number, blending: THREE.Blending = THREE.AdditiveBlending) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), add(new THREE.MeshBasicMaterial({ map: t, color, blending, side: THREE.DoubleSide })));
  m.rotation.x = -Math.PI / 2;
  return m;
}

function kill(scene: THREE.Scene, ...objs: THREE.Object3D[]) {
  for (const o of objs) {
    scene.remove(o);
    o.traverse((x) => {
      const any = x as THREE.Mesh;
      if (any.geometry && !(x instanceof THREE.Sprite)) any.geometry.dispose();
      const mat = any.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((mm) => mm.dispose());
      else mat?.dispose();
    });
  }
}

const ease = (t: number) => 1 - (1 - t) ** 3;

/** A colour for particle i: mostly the class colour, some accent, a few white-hot (DJ: the club colours). */
function particleColor(p: Palette, i: number) {
  if (p.motif === 'neon') return new THREE.Color(NEON[i % NEON.length]);
  const r = (i * 0.618) % 1;
  return new THREE.Color(r < 0.5 ? p.glow : r < 0.82 ? p.accent : p.core);
}

/**
 * A shower of motif particles. `mode`: 'out' bursts from the point and falls back, 'up' rises and drifts,
 * 'in' starts on a ring and is pulled into the centre (charging).
 */
export function motifBurst(ctx: EpicCtx, at: THREE.Vector3, p: Palette, count: number, opts: { mode?: 'out' | 'up' | 'in'; speed?: number; size?: number; life?: number; radius?: number } = {}) {
  const n = Math.max(4, Math.round(count * Q));
  const mode = opts.mode ?? 'out';
  const speed = opts.speed ?? 5;
  const life = opts.life ?? 1.1;
  const radius = opts.radius ?? 1.6;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const base: THREE.Color[] = [];
  const vel: THREE.Vector3[] = [];
  const start: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    let s: THREE.Vector3;
    let v: THREE.Vector3;
    if (mode === 'in') {
      const r = radius * (0.7 + Math.random() * 0.5);
      s = new THREE.Vector3(at.x + Math.cos(a) * r, at.y + Math.random() * 2.2, at.z + Math.sin(a) * r);
      v = new THREE.Vector3();
    } else if (mode === 'up') {
      const r = Math.random() * radius;
      s = new THREE.Vector3(at.x + Math.cos(a) * r, at.y + Math.random() * 0.4, at.z + Math.sin(a) * r);
      v = new THREE.Vector3(Math.cos(a) * 0.4, speed * (0.4 + Math.random() * 0.8), Math.sin(a) * 0.4);
    } else {
      const up = 0.25 + Math.random() * 0.9;
      const sp = speed * (0.45 + Math.random() * 0.75);
      s = at.clone();
      v = new THREE.Vector3(Math.cos(a) * sp, up * sp, Math.sin(a) * sp);
    }
    start.push(s);
    vel.push(v);
    pos.set([s.x, s.y, s.z], i * 3);
    const c = particleColor(p, i);
    base.push(c);
    col.set([c.r, c.g, c.b], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = add(new THREE.PointsMaterial({ map: motifTex(p.motif), size: (opts.size ?? 0.42) * (PHONE ? 1.25 : 1), vertexColors: true, blending: THREE.AdditiveBlending, sizeAttenuation: true })) as THREE.PointsMaterial;
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  ctx.scene.add(pts);
  const ttl = start.map(() => life * (0.6 + Math.random() * 0.6));
  let t = 0;
  ctx.add((dt) => {
    t += dt;
    let alive = false;
    for (let i = 0; i < n; i++) {
      const k = Math.min(1, t / ttl[i]);
      if (k < 1) alive = true;
      if (mode === 'in') {
        const e = ease(k);
        pos[i * 3] = THREE.MathUtils.lerp(start[i].x, at.x, e);
        pos[i * 3 + 1] = THREE.MathUtils.lerp(start[i].y, at.y + 0.9, e);
        pos[i * 3 + 2] = THREE.MathUtils.lerp(start[i].z, at.z, e);
      } else {
        const v = vel[i];
        if (mode === 'out') v.y -= 9 * dt;
        v.multiplyScalar(1 - Math.min(0.9, dt * (mode === 'out' ? 1.6 : 0.6)));
        pos[i * 3] += v.x * dt;
        pos[i * 3 + 1] = Math.max(0.05, pos[i * 3 + 1] + v.y * dt);
        pos[i * 3 + 2] += v.z * dt;
      }
      // twinkle out (additive: darker = more transparent)
      const fade = (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85) * (0.75 + 0.25 * Math.sin(t * 30 + i));
      col[i * 3] = base[i].r * fade;
      col[i * 3 + 1] = base[i].g * fade;
      col[i * 3 + 2] = base[i].b * fade;
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
    if (!alive) kill(ctx.scene, pts);
    return alive;
  });
}

/** A ring of light rolling out along the ground. */
export function shockRing(ctx: EpicCtx, at: THREE.Vector3, color: number, radius: number, ms = 520, delay = 0) {
  const ring = flat(ringTex(), 1, color);
  ring.position.set(at.x, 0.07, at.z);
  ring.visible = false;
  ctx.scene.add(ring);
  let t = -delay / 1000;
  const life = ms / 1000;
  ctx.add((dt) => {
    t += dt;
    if (t < 0) return true;
    ring.visible = true;
    const k = Math.min(1, t / life);
    ring.scale.setScalar(0.3 + ease(k) * radius * 2);
    (ring.material as THREE.MeshBasicMaterial).opacity = (1 - k) ** 1.4;
    if (k >= 1) kill(ctx.scene, ring);
    return k < 1;
  });
}

/** A lens flare (star + wide streak) at a point. */
export function flare(ctx: EpicCtx, at: THREE.Vector3, p: Palette, size: number, ms = 420) {
  const star = sprite(flareTex(), p.core);
  const halo = sprite(glowTex(), p.glow);
  const streak = sprite(streakTex(), p.glow);
  star.position.copy(at);
  halo.position.copy(at);
  streak.position.copy(at);
  ctx.scene.add(halo, star, streak);
  let t = 0;
  const life = ms / 1000;
  ctx.add((dt) => {
    t += dt;
    const k = Math.min(1, t / life);
    const pop = k < 0.12 ? k / 0.12 : 1 - ease((k - 0.12) / 0.88);
    star.scale.setScalar(size * (0.6 + pop * 0.8));
    (star.material as THREE.SpriteMaterial).rotation = t * 1.4;
    halo.scale.setScalar(size * 1.1 * (0.7 + k * 0.6));
    streak.scale.set(size * 5 * (0.6 + k * 0.7), size * 0.55, 1);
    (star.material as THREE.SpriteMaterial).opacity = pop;
    (halo.material as THREE.SpriteMaterial).opacity = pop * 0.7;
    (streak.material as THREE.SpriteMaterial).opacity = pop * 0.9;
    if (k >= 1) kill(ctx.scene, star, halo, streak);
    return k < 1;
  });
}

/** Shafts of light out of the sky over a point, fanned round it. */
export function lightShafts(ctx: EpicCtx, at: THREE.Vector3, p: Palette, radius: number, ms = 900, n = 5) {
  const group = new THREE.Group();
  group.position.set(at.x, 0, at.z);
  const t0 = shaftTex();
  const shafts: THREE.Mesh[] = [];
  const count = Math.max(2, Math.round(n * (PHONE ? 0.6 : 1)));
  for (let i = 0; i < count; i++) {
    const w = (i === 0 ? 0.9 : 0.3 + Math.random() * 0.35) * radius;
    const h = 7 + Math.random() * 3;
    const geo = new THREE.PlaneGeometry(w, h);
    geo.translate(0, h / 2, 0);
    const color = p.motif === 'neon' && i > 0 ? NEON[i % NEON.length] : i === 0 ? p.core : p.glow;
    const m = new THREE.Mesh(geo, add(new THREE.MeshBasicMaterial({ map: t0, color, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })));
    const a = (i / count) * Math.PI;
    m.rotation.y = a;
    if (i > 0) {
      // the thin ones lean out a little
      m.rotation.z = (Math.random() - 0.5) * 0.35;
      m.position.set(Math.cos(a) * radius * 0.3, 0, Math.sin(a) * radius * 0.3);
    }
    group.add(m);
    shafts.push(m);
  }
  ctx.scene.add(group);
  let t = 0;
  const life = ms / 1000;
  ctx.add((dt) => {
    t += dt;
    const k = Math.min(1, t / life);
    const a = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
    group.rotation.y += dt * 0.6;
    shafts.forEach((m, i) => {
      (m.material as THREE.MeshBasicMaterial).opacity = a * (i === 0 ? 0.45 : 0.4);
      m.scale.x = 1 + (i === 0 ? 0 : Math.sin(t * 9 + i) * 0.15);
    });
    if (k >= 1) kill(ctx.scene, group);
    return k < 1;
  });
}

/** A soft pool of light on the ground over a dark blast mark. */
export function groundGlow(ctx: EpicCtx, at: THREE.Vector3, p: Palette, radius: number, ms = 1200, scorch = true) {
  const objs: THREE.Object3D[] = [];
  let mark: THREE.Mesh | undefined;
  if (scorch) {
    mark = flat(scorchTex(), radius * 2.4, 0xffffff, THREE.NormalBlending);
    mark.position.set(at.x, 0.045, at.z);
    mark.rotation.z = Math.random() * Math.PI * 2;
    objs.push(mark);
  }
  const pool = flat(glowTex(), radius * 2.6, p.glow);
  pool.position.set(at.x, 0.06, at.z);
  objs.push(pool);
  ctx.scene.add(...objs);
  let t = 0;
  const life = ms / 1000;
  ctx.add((dt) => {
    t += dt;
    const k = Math.min(1, t / life);
    (pool.material as THREE.MeshBasicMaterial).opacity = (k < 0.1 ? k / 0.1 : 1 - (k - 0.1) / 0.9) * 0.6;
    if (mark) (mark.material as THREE.MeshBasicMaterial).opacity = Math.min(1, (1 - k) * 2) * 0.55;
    if (k >= 1) kill(ctx.scene, ...objs);
    return k < 1;
  });
}

/** An upward spiral of light round a point (charging / buffs). */
export function spiral(ctx: EpicCtx, follow: () => THREE.Vector3, p: Palette, ms = 1200, radius = 0.9) {
  const strands = 3;
  const per = Math.round(26 * Q);
  const n = strands * per;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = add(new THREE.PointsMaterial({ map: motifTex(p.motif), size: 0.3, vertexColors: true, blending: THREE.AdditiveBlending, sizeAttenuation: true })) as THREE.PointsMaterial;
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  ctx.scene.add(pts);
  const colors = Array.from({ length: n }, (_, i) => particleColor(p, i));
  let t = 0;
  const life = ms / 1000;
  ctx.add((dt) => {
    t += dt;
    const k = Math.min(1, t / life);
    const c = follow();
    const a = k < 0.15 ? k / 0.15 : 1 - Math.max(0, (k - 0.7) / 0.3);
    for (let s = 0; s < strands; s++) {
      for (let j = 0; j < per; j++) {
        const i = s * per + j;
        const u = ((j / per + t * 0.9) % 1);
        const ang = u * Math.PI * 4 + (s / strands) * Math.PI * 2 + t * 3;
        const r = radius * (1 - u * 0.55);
        pos[i * 3] = c.x + Math.cos(ang) * r;
        pos[i * 3 + 1] = c.y + u * 3;
        pos[i * 3 + 2] = c.z + Math.sin(ang) * r;
        const f = a * Math.sin(u * Math.PI);
        col[i * 3] = colors[i].r * f;
        col[i * 3 + 1] = colors[i].g * f;
        col[i * 3 + 2] = colors[i].b * f;
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
    if (k >= 1) kill(ctx.scene, pts);
    return k < 1;
  });
}

// ------------------------------------------------------------ the grander pieces (2026-12-25)

const RUNE_PX = PHONE ? 256 : 512;
/** How many points each class's star in the middle of its magic circle has (and how far each line skips). */
const POLY: Record<Motif, [number, number]> = { star: [5, 2], ember: [6, 2], shard: [8, 3], hex: [6, 1], crystal: [7, 3], neon: [4, 1], blade: [8, 3] };

/** The outer band of a magic circle: double rings, tick marks and the class motif written round it like runes. */
function runeOuterTex(m: Motif) {
  return T(`ro-${m}`, RUNE_PX, (c, s) => {
    const h = s / 2;
    const u = s / 512;
    c.translate(h, h);
    c.strokeStyle = '#fff';
    c.fillStyle = '#fff';
    c.shadowColor = '#fff';
    c.shadowBlur = 10 * u;
    const ring = (r: number, w: number) => {
      c.lineWidth = w * u;
      c.beginPath();
      c.arc(0, 0, r * h, 0, Math.PI * 2);
      c.stroke();
    };
    ring(0.965, 7);
    ring(0.9, 2.5);
    ring(0.74, 4);
    ring(0.69, 1.5);
    // tick marks between the two outer rings, every fifth a long one
    for (let i = 0; i < 90; i++) {
      const a = (i / 90) * Math.PI * 2;
      const r0 = i % 5 === 0 ? 0.9 : 0.925;
      c.lineWidth = (i % 5 === 0 ? 3 : 1.5) * u;
      c.beginPath();
      c.moveTo(Math.cos(a) * r0 * h, Math.sin(a) * r0 * h);
      c.lineTo(Math.cos(a) * 0.955 * h, Math.sin(a) * 0.955 * h);
      c.stroke();
    }
    // the runes: the class motif and small diamonds in turn round the band
    const n = 16;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      c.save();
      c.rotate(a);
      c.translate(0, -0.82 * h);
      c.scale(u * 1.1, u * 1.1);
      if (i % 2 === 0) {
        c.beginPath();
        motifPath(c, m, 0.85);
        c.fill();
      } else {
        c.beginPath();
        c.moveTo(0, -9);
        c.lineTo(5, 0);
        c.lineTo(0, 9);
        c.lineTo(-5, 0);
        c.closePath();
        c.fill();
        c.fillRect(-14, -1.2, 7, 2.4);
        c.fillRect(7, -1.2, 7, 2.4);
      }
      c.restore();
    }
  });
}

/** The middle of a magic circle: the class's star polygon inside a ring, small circles at its points. */
function runeInnerTex(m: Motif) {
  return T(`ri-${m}`, RUNE_PX, (c, s) => {
    const h = s / 2;
    const u = s / 512;
    const [n, step] = POLY[m];
    c.translate(h, h);
    c.strokeStyle = '#fff';
    c.fillStyle = '#fff';
    c.shadowColor = '#fff';
    c.shadowBlur = 12 * u;
    const R = 0.9 * h;
    c.lineWidth = 4 * u;
    c.beginPath();
    c.arc(0, 0, R, 0, Math.PI * 2);
    c.stroke();
    const pt = (i: number, r = R) => {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      return [Math.cos(a) * r, Math.sin(a) * r];
    };
    // the star polygon (for step 1: the polygon and a second one turned half a step)
    c.lineWidth = 5 * u;
    const loops = step === 1 ? 1 : gcd(n, step);
    for (let l = 0; l < loops; l++) {
      c.beginPath();
      for (let k = 0; k <= n / loops; k++) {
        const [x, y] = pt(l + k * step);
        if (k === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.closePath();
      c.stroke();
    }
    if (step === 1) {
      c.save();
      c.rotate(Math.PI / n);
      c.beginPath();
      for (let k = 0; k <= n; k++) {
        const [x, y] = pt(k, R * 0.72);
        if (k === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.stroke();
      c.restore();
    }
    for (let i = 0; i < n; i++) {
      const [x, y] = pt(i);
      c.lineWidth = 3 * u;
      c.beginPath();
      c.arc(x, y, 14 * u, 0, Math.PI * 2);
      c.stroke();
      c.beginPath();
      c.arc(x, y, 5 * u, 0, Math.PI * 2);
      c.fill();
    }
    c.lineWidth = 3 * u;
    c.beginPath();
    c.arc(0, 0, R * 0.34, 0, Math.PI * 2);
    c.stroke();
    c.save();
    c.scale(u * 2.2, u * 2.2);
    c.beginPath();
    motifPath(c, m, 1);
    c.fill();
    c.restore();
  });
}

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a;
}

/** The class motif as a path (about 44 px across at scale 1), for the rune circles. */
function motifPath(c: CanvasRenderingContext2D, m: Motif, k: number) {
  const P = (x: number, y: number, first = false) => (first ? c.moveTo(x * k, y * k) : c.lineTo(x * k, y * k));
  if (m === 'star' || m === 'blade') {
    const pts = m === 'star' ? 10 : 8;
    for (let i = 0; i < pts; i++) {
      const r = i % 2 ? (m === 'star' ? 7 : 4) : m === 'star' ? 18 : 21;
      const a = (i / pts) * Math.PI * 2 - Math.PI / 2;
      P(Math.cos(a) * r, Math.sin(a) * r, i === 0);
    }
  } else if (m === 'ember') {
    c.moveTo(0, -20 * k);
    c.bezierCurveTo(9 * k, -6 * k, 13 * k, 6 * k, 0, 16 * k);
    c.bezierCurveTo(-13 * k, 6 * k, -9 * k, -6 * k, 0, -20 * k);
  } else if (m === 'shard') {
    [[4, -22], [-7, 2], [1, 2], [-5, 22], [9, -4], [1, -4]].forEach(([x, y], i) => P(x, y, i === 0));
  } else if (m === 'hex') {
    for (let i = 0; i < 6; i++) P(Math.cos((i / 6) * Math.PI * 2) * 15, Math.sin((i / 6) * Math.PI * 2) * 15, i === 0);
  } else if (m === 'crystal') {
    [[0, -22], [8, 0], [0, 22], [-8, 0]].forEach(([x, y], i) => P(x, y, i === 0));
  } else {
    [[-11, -11], [11, -11], [11, 11], [-11, 11]].forEach(([x, y], i) => P(x, y, i === 0));
  }
  c.closePath();
}

/**
 * A magic circle on the ground in the class colours: the rune band turns one way, the star the other, it
 * pops up a little too big, settles and fades. `grow` (0..1 per call) lets a charge make it grow with the cast.
 */
export function runeCircle(ctx: EpicCtx, follow: () => THREE.Vector3, p: Palette, radius: number, ms: number, opts: { spin?: number; grow?: () => number; alive?: () => boolean } = {}) {
  const outer = flat(runeOuterTex(p.motif), 2, p.glow);
  const inner = flat(runeInnerTex(p.motif), 2 * 0.68, p.core);
  const halo = flat(glowTex(), 2.6, p.glow);
  const g = new THREE.Group();
  g.add(halo, outer, inner);
  outer.position.y = 0.075;
  inner.position.y = 0.08;
  halo.position.y = 0.065;
  ctx.scene.add(g);
  const spin = opts.spin ?? 1;
  let t = 0;
  const life = ms / 1000;
  ctx.add((dt) => {
    t += dt;
    const k = Math.min(1, t / life);
    const ended = opts.alive ? !opts.alive() : false;
    const at = follow();
    g.position.set(at.x, 0, at.z);
    // pop: 0 -> 1.12 -> 1 in the first 0.25 s
    const pop = t < 0.18 ? ease(t / 0.18) * 1.12 : t < 0.3 ? 1.12 - ((t - 0.18) / 0.12) * 0.12 : 1;
    const grow = opts.grow ? 0.55 + 0.45 * opts.grow() : 1;
    g.scale.setScalar(radius * pop * grow);
    outer.rotation.z += dt * 0.9 * spin;
    inner.rotation.z -= dt * 1.5 * spin;
    const fade = opts.alive ? (ended ? 0 : 1) : k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
    const flick = 0.88 + 0.12 * Math.sin(t * 17);
    (outer.material as THREE.MeshBasicMaterial).opacity = fade * 0.95 * flick;
    (inner.material as THREE.MeshBasicMaterial).opacity = fade * 0.8;
    (halo.material as THREE.MeshBasicMaterial).opacity = fade * 0.35;
    const done = opts.alive ? ended || k >= 1 : k >= 1;
    if (done) kill(ctx.scene, g);
    return !done;
  });
}

/** Rings of light that lift off a magic circle and climb round the caster, shrinking. */
export function riseRings(ctx: EpicCtx, follow: () => THREE.Vector3, p: Palette, radius: number, n = 3, ms = 900) {
  for (let i = 0; i < n; i++) {
    const ring = flat(ringTex(), 1, i % 2 ? p.core : p.glow);
    ring.visible = false;
    ctx.scene.add(ring);
    let t = -i * 0.14;
    const life = ms / 1000;
    ctx.add((dt) => {
      t += dt;
      if (t < 0) return true;
      ring.visible = true;
      const k = Math.min(1, t / life);
      const at = follow();
      ring.position.set(at.x, 0.1 + ease(k) * 2.6, at.z);
      ring.scale.setScalar(radius * 2 * (1 - k * 0.55));
      (ring.material as THREE.MeshBasicMaterial).opacity = (k < 0.1 ? k / 0.1 : 1 - k) * 0.9;
      if (k >= 1) kill(ctx.scene, ring);
      return k < 1;
    });
  }
}

const domeGeo = new THREE.SphereGeometry(1, PHONE ? 20 : 32, PHONE ? 10 : 16, 0, Math.PI * 2, 0, Math.PI / 2);
const DOME_VS = `
varying vec3 vN; varying vec3 vV; varying float vH;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  vH = position.y;
  gl_Position = projectionMatrix * mv;
}`;
const DOME_FS = `
uniform vec3 uColor; uniform vec3 uCore; uniform float uOpacity; uniform float uTime;
varying vec3 vN; varying vec3 vV; varying float vH;
void main() {
  float f = pow(1.0 - abs(dot(vN, vV)), 2.0);
  float bands = 0.75 + 0.25 * sin(vH * 26.0 - uTime * 14.0);
  vec3 col = mix(uColor, uCore, f * f);
  float a = uOpacity * (f * 1.25 + 0.06) * bands * (0.55 + 0.45 * (1.0 - vH));
  gl_FragColor = vec4(col * a, a);
}`;

/** A dome of energy that swells out of a blast and thins away: bright at its rim like a soap bubble. */
export function energyDome(ctx: EpicCtx, at: THREE.Vector3, p: Palette, radius: number, ms = 650) {
  const mat = new THREE.ShaderMaterial({
    vertexShader: DOME_VS,
    fragmentShader: DOME_FS,
    uniforms: { uColor: { value: new THREE.Color(p.glow) }, uCore: { value: new THREE.Color(p.core) }, uOpacity: { value: 1 }, uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const dome = new THREE.Mesh(domeGeo, mat);
  dome.position.set(at.x, 0.02, at.z);
  dome.frustumCulled = false;
  ctx.scene.add(dome);
  let t = 0;
  const life = ms / 1000;
  ctx.add((dt) => {
    t += dt;
    const k = Math.min(1, t / life);
    const r = 0.3 + ease(k) * radius;
    dome.scale.set(r, r * 0.8, r);
    mat.uniforms.uOpacity.value = 0.75 * (1 - k) ** 1.6;
    mat.uniforms.uTime.value = t;
    if (k >= 1) {
      ctx.scene.remove(dome);
      mat.dispose();
    }
    return k < 1;
  });
}

const rockGeo = new THREE.IcosahedronGeometry(0.13, 0);
const rockMats: Record<number, THREE.MeshLambertMaterial> = {};
const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();

/**
 * Chunks of the ground thrown up by a big blast: they fly, tumble, bounce once and sink, hot at the edges
 * in the class colour (one InstancedMesh, one draw call).
 */
export function debris(ctx: EpicCtx, at: THREE.Vector3, p: Palette, count: number, speed = 6) {
  const n = Math.max(3, Math.round(count * Q));
  const mat = (rockMats[p.glow] ??= new THREE.MeshLambertMaterial({ color: 0x3a322b, emissive: p.glow, emissiveIntensity: 0.16, flatShading: true }));
  const mesh = new THREE.InstancedMesh(rockGeo, mat, n);
  mesh.frustumCulled = false;
  const pos: THREE.Vector3[] = [];
  const vel: THREE.Vector3[] = [];
  const axis: THREE.Vector3[] = [];
  const size: number[] = [];
  const spin: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = speed * (0.35 + Math.random() * 0.75);
    pos.push(new THREE.Vector3(at.x + Math.cos(a) * 0.3, 0.15, at.z + Math.sin(a) * 0.3));
    vel.push(new THREE.Vector3(Math.cos(a) * sp * 0.55, sp * (0.6 + Math.random() * 0.7), Math.sin(a) * sp * 0.55));
    axis.push(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize());
    size.push(0.45 + Math.random() * 0.9);
    spin.push((Math.random() - 0.5) * 18);
  }
  ctx.scene.add(mesh);
  let t = 0;
  const life = 1.5;
  ctx.add((dt) => {
    t += dt;
    for (let i = 0; i < n; i++) {
      const v = vel[i];
      const o = pos[i];
      v.y -= 16 * dt;
      o.addScaledVector(v, dt);
      if (o.y < 0.08) {
        o.y = 0.08;
        if (v.y < -1.5) v.y *= -0.32;
        else v.y = 0;
        v.x *= 0.55;
        v.z *= 0.55;
        spin[i] *= 0.5;
      }
      const sink = t > life - 0.4 ? (life - t) / 0.4 : 1;
      _q.setFromAxisAngle(axis[i], t * spin[i]);
      _s.setScalar(size[i] * Math.max(0.01, sink));
      _m4.compose(o, _q, _s);
      mesh.setMatrixAt(i, _m4);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (t >= life) {
      ctx.scene.remove(mesh);
      mesh.dispose();
    }
    return t < life;
  });
}

/** A low cloud of dust rolling out of a blast (normal blending: it greys the ground, the glow pops on it). */
export function dustRing(ctx: EpicCtx, at: THREE.Vector3, radius: number, count = 22) {
  const n = Math.max(6, Math.round(count * Q));
  const pos = new Float32Array(n * 3);
  const dir: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.3;
    dir.push([Math.cos(a), Math.sin(a)]);
    pos.set([at.x, 0.25, at.z], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = add(new THREE.PointsMaterial({ map: glowTex(), color: 0xb9ab95, size: 1.6, sizeAttenuation: true, opacity: 0.5 })) as THREE.PointsMaterial;
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  ctx.scene.add(pts);
  let t = 0;
  const life = 1.1;
  ctx.add((dt) => {
    t += dt;
    const k = Math.min(1, t / life);
    const r = ease(k) * radius;
    for (let i = 0; i < n; i++) {
      pos[i * 3] = at.x + dir[i][0] * r;
      pos[i * 3 + 1] = 0.25 + k * 0.5;
      pos[i * 3 + 2] = at.z + dir[i][1] * r;
    }
    geo.attributes.position.needsUpdate = true;
    mat.size = 1.2 + k * 1.8;
    mat.opacity = 0.45 * (1 - k);
    if (k >= 1) kill(ctx.scene, pts);
    return k < 1;
  });
}

/** Streaks running up a light column: bright at the foot, fading to nothing at the top. Wraps round the column. */
function beamTex() {
  return T('beam', 128, (c, s) => {
    for (let x = 0; x < s; x++) {
      const k = 0.35 + 0.65 * Math.abs(Math.sin(x * 0.21) * Math.sin(x * 0.057 + 1));
      const g = c.createLinearGradient(0, s, 0, 0);
      g.addColorStop(0, `rgba(255,255,255,${k})`);
      g.addColorStop(0.35, `rgba(255,255,255,${k * 0.6})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.fillRect(x, 0, 1, s);
    }
  });
}

/** A column of light from the sky onto a point: it snaps open, the streaks run up it, then it thins to a thread. */
export function skyBeam(ctx: EpicCtx, at: THREE.Vector3, p: Palette, radius: number, ms = 900) {
  const H = 18;
  const mk = (r: number, color: number) => {
    const geo = new THREE.CylinderGeometry(r, r * 1.15, H, 18, 1, true);
    geo.translate(0, H / 2, 0);
    const t0 = beamTex().clone();
    t0.wrapS = THREE.RepeatWrapping;
    t0.repeat.set(2, 1);
    t0.needsUpdate = true;
    return new THREE.Mesh(geo, add(new THREE.MeshBasicMaterial({ map: t0, color, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })));
  };
  const outer = mk(radius, p.glow);
  const core = mk(radius * 0.38, p.core);
  const g = new THREE.Group();
  g.add(outer, core);
  g.position.set(at.x, 0, at.z);
  g.traverse((o) => (o.frustumCulled = false));
  ctx.scene.add(g);
  let t = 0;
  const life = ms / 1000;
  ctx.add((dt) => {
    t += dt;
    const k = Math.min(1, t / life);
    const open = k < 0.1 ? ease(k / 0.1) : 1 - ease((k - 0.1) / 0.9) * 0.9;
    g.scale.set(open, 1, open);
    for (const m of [outer, core]) {
      const mm = m.material as THREE.MeshBasicMaterial;
      mm.map!.offset.x += dt * (m === core ? -1.2 : 0.8);
      mm.opacity = (1 - k) ** 0.8 * (m === core ? 0.95 : 0.6);
    }
    if (k >= 1) {
      g.traverse((o) => (o as THREE.Mesh).material && ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).map?.dispose());
      kill(ctx.scene, g);
    }
    return k < 1;
  });
}

/** Branching cracks drawn white (three of them, so blasts side by side don't look the same). */
function crackTex(v: number) {
  return T(`crack-${v}`, 256, (c, s) => {
    const h = s / 2;
    let seed = 1234 + v * 977;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    c.strokeStyle = '#fff';
    c.lineCap = 'round';
    c.shadowColor = '#fff';
    c.shadowBlur = 6;
    const branch = (x: number, y: number, a: number, len: number, w: number, depth: number) => {
      let px = x;
      let py = y;
      const steps = 7;
      for (let i = 0; i < steps; i++) {
        a += (rnd() - 0.5) * 1.1;
        const nx = px + Math.cos(a) * (len / steps);
        const ny = py + Math.sin(a) * (len / steps);
        c.lineWidth = w * (1 - i / steps) + 0.8;
        c.beginPath();
        c.moveTo(px, py);
        c.lineTo(nx, ny);
        c.stroke();
        px = nx;
        py = ny;
        if (depth > 0 && rnd() < 0.35) branch(px, py, a + (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.5), len * 0.45, w * 0.6, depth - 1);
      }
    };
    const n = 9;
    for (let i = 0; i < n; i++) branch(h, h, (i / n) * Math.PI * 2 + rnd() * 0.4, h * (0.55 + rnd() * 0.4), 2.6, 2);
  });
}
let crackN = 0;

/** Glowing cracks left in the ground by a big blast: white-hot, cooling to the class colour, then dark. */
export function glowCracks(ctx: EpicCtx, at: THREE.Vector3, p: Palette, radius: number, ms = 2400) {
  const m = flat(crackTex(crackN++ % 3), radius * 2, p.core);
  m.position.set(at.x, 0.07, at.z);
  m.rotation.z = Math.random() * Math.PI * 2;
  ctx.scene.add(m);
  const hot = new THREE.Color(p.core);
  const warm = new THREE.Color(p.glow);
  let t = 0;
  const life = ms / 1000;
  ctx.add((dt) => {
    t += dt;
    const k = Math.min(1, t / life);
    const mm = m.material as THREE.MeshBasicMaterial;
    mm.color.copy(hot).lerp(warm, Math.min(1, k * 3));
    mm.opacity = k < 0.05 ? k / 0.05 : (1 - k) ** 1.3 * (0.85 + 0.15 * Math.sin(t * 11));
    m.scale.setScalar(Math.min(1, 0.4 + t * 6));
    if (k >= 1) kill(ctx.scene, m);
    return k < 1;
  });
}

/** A crown of light over someone's head (buffs): a turning ring with motifs hanging off it. */
export function halo(ctx: EpicCtx, follow: () => THREE.Vector3, p: Palette, ms = 1600) {
  const ring = flat(runeOuterTex(p.motif), 1.3, p.glow);
  ctx.scene.add(ring);
  let t = 0;
  const life = ms / 1000;
  ctx.add((dt) => {
    t += dt;
    const k = Math.min(1, t / life);
    const at = follow();
    ring.position.set(at.x, 2.35 + Math.sin(t * 3) * 0.05, at.z);
    ring.rotation.z += dt * 1.6;
    ring.scale.setScalar(k < 0.15 ? ease(k / 0.15) : 1);
    (ring.material as THREE.MeshBasicMaterial).opacity = (k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25) * 0.9;
    if (k >= 1) kill(ctx.scene, ring);
    return k < 1;
  });
}

// ------------------------------------------------------------ the three moments of a skill

/** Phones draw the heavy extras (rocks, sky beams) only for your own skills. */
const heavy = (ctx: EpicCtx) => !PHONE || ctx.mine !== false;

/** The moment a skill is let go: a magic circle and light under the caster, rings climbing, a spiral and a burst of the motif. */
export function epicCast(ctx: EpicCtx, follow: () => THREE.Vector3, p: Palette, big = true) {
  const at = follow();
  runeCircle(ctx, follow, p, big ? 1.9 : 1.4, 1100);
  riseRings(ctx, follow, p, 1.1, big ? 3 : 2, 800);
  groundGlow(ctx, at, p, 1.5, 900, false);
  shockRing(ctx, at, p.glow, 2.2, 480);
  spiral(ctx, follow, p, 1000, 0.95);
  motifBurst(ctx, at.clone().setY(0.4), p, 22, { mode: 'up', speed: 2.8, radius: 1, life: 1.2, size: 0.36 });
  flare(ctx, at.clone().setY(1.1), p, 1.3, 360);
  ctx.light?.(at.clone().setY(1.3), p.glow, big ? 6 : 3, 420);
  ctx.glow?.(big ? 0.7 : 0.4);
}

/**
 * A hit landing. power 0..1: small hits flare and spray, the last / big ones add a dome of energy, shock
 * rings, flying rocks and dust, glowing cracks, light shafts, a column of light from the sky on the very
 * biggest, a screen flash, a darkened frame, a camera kick and the bloom.
 */
export function epicImpact(ctx: EpicCtx, at: THREE.Vector3, p: Palette, power: number) {
  const big = power >= 0.7;
  const pt = at.clone();
  const ground = pt.clone().setY(0);
  flare(ctx, pt, p, 1.1 + power * 2.2, big ? 560 : 300);
  motifBurst(ctx, pt, p, 10 + power * 34, { mode: 'out', speed: 3.5 + power * 5, size: 0.32 + power * 0.22, life: 0.75 + power * 0.7 });
  shockRing(ctx, ground, p.glow, 1 + power * 3, 380 + power * 320);
  ctx.light?.(pt.clone().setY(pt.y + 0.6), p.glow, 2.5 + power * 9, 180 + power * 420);
  if (big) {
    shockRing(ctx, ground, p.core, 2 + power * 2.4, 560, 90);
    shockRing(ctx, ground, p.accent, 3 + power * 2.6, 700, 200);
    energyDome(ctx, ground, p, 1.4 + power * 1.6, 480 + power * 240);
    groundGlow(ctx, ground, p, 1.3 + power * 1.5, 1600);
    glowCracks(ctx, ground, p, 1.4 + power * 1.0, 2400);
    dustRing(ctx, ground, 2.4 + power * 2);
    lightShafts(ctx, ground, p, 1.4 + power * 0.8, 1000, 6);
    motifBurst(ctx, ground.clone().setY(0.1), p, 22, { mode: 'up', speed: 2.4, radius: 1.8, life: 1.8, size: 0.34 });
    if (heavy(ctx)) {
      debris(ctx, ground, p, 8 + power * 10, 5 + power * 3);
      if (power >= 0.85) skyBeam(ctx, ground, p, 0.9 + power * 0.5, 950);
    }
    ctx.flash?.(p.glow, 0.32 * power);
    ctx.vignette?.(0.55 * power);
    ctx.punch?.(0.5 * power);
    ctx.shake?.(0.14 + power * 0.22);
  }
  ctx.glow?.(0.5 + power * 0.6);
}

/** A buff or a heal settling on someone: a magic circle, a crown, a beam and shafts from above, a spiral, rings and a rain of the motif. */
export function epicBless(ctx: EpicCtx, follow: () => THREE.Vector3, p: Palette) {
  const at = follow();
  runeCircle(ctx, follow, p, 1.6, 1600, { spin: 0.7 });
  halo(ctx, follow, p, 1700);
  riseRings(ctx, follow, p, 1.0, 3, 1000);
  if (heavy(ctx)) skyBeam(ctx, at, p, 0.7, 1100);
  lightShafts(ctx, at, p, 1.2, 1300, 4);
  spiral(ctx, follow, p, 1500, 1.1);
  shockRing(ctx, at, p.glow, 2.4, 600);
  shockRing(ctx, at, p.core, 1.5, 600, 150);
  groundGlow(ctx, at, p, 1.3, 1500, false);
  motifBurst(ctx, at.clone().setY(0.2), p, 28, { mode: 'up', speed: 2, radius: 1.1, life: 1.9, size: 0.34 });
  ctx.light?.(at.clone().setY(1.6), p.glow, 5, 700);
  ctx.glow?.(0.7);
}

/** Charging a long cast: a magic circle grows under the caster with the cast, the motif is pulled in again and again, rings climb. */
export function epicCharge(ctx: EpicCtx, follow: () => THREE.Vector3, p: Palette, ms: number, alive: () => boolean) {
  let t = 0;
  let next = 0;
  runeCircle(ctx, follow, p, 2.2, ms + 200, { spin: 1.6, grow: () => Math.min(1, (t * 1000) / ms), alive });
  ctx.add((dt) => {
    t += dt;
    if (!alive() || t * 1000 > ms) return false;
    if (t >= next) {
      next = t + 0.5;
      motifBurst(ctx, follow(), p, 16, { mode: 'in', radius: 2.4, life: 0.55, size: 0.32 });
      riseRings(ctx, follow, p, 1.2, 1, 600);
      ctx.light?.(follow().setY(1), p.glow, 2, 300);
      ctx.glow?.(0.3);
    }
    return true;
  });
}
