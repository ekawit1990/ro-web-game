import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MONSTERS } from '../data';
import type { MonsterRig } from './models';
import { toon } from './toon';
import { track } from '../ui/loadProgress';

/**
 * Rigged, animated monsters by Quaternius (Ultimate Monsters, CC0), packed as gzipped GLB in
 * public/models/monsters/. Each one replaces the code-drawn body of its monster once loaded,
 * so the hit cylinder, label and server data stay the same. The models face +Z.
 * A model without animation clips (a sculpt from an AI generator) is moved by PropAnim. The abyss reaper is such a
 * sculpt (made with Meshy AI) given a skeleton and clips by tools/rig_reaper.mjs, so it plays like the others; so are
 * the Meshy monsters with arms and legs or four legs (tools/rig_monsters.mjs): they step, swing their weapon, draw a
 * bow or raise a staff (the arrow or spell leaves at MONSTER_RELEASE_MS into the attack, see World3D.monsterShot).
 * A model whose glTF scene has extras { selfLit } shows its painted texture partly self-lit (see load()).
 */

const BASE = `${import.meta.env.BASE_URL ?? '/'}models/monsters/`;
const loader = new GLTFLoader();
const cache = new Map<string, Promise<{ scene: THREE.Object3D; clips: THREE.AnimationClip[]; selfLit: number } | null>>();

async function gunzip(buf: ArrayBuffer) {
  const b = new Uint8Array(buf);
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf;
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

/** model -> how its monster moves (the sculpts share no model, so the first monster using it decides). */
const MODEL_MOVE = new Map<string, MoveStyle>();
function moveOf(model: string) {
  if (!MODEL_MOVE.size) for (const d of Object.values(MONSTERS)) if (d.model && d.move && !MODEL_MOVE.has(d.model)) MODEL_MOVE.set(d.model, d.move);
  return MODEL_MOVE.get(model);
}

function load(model: string) {
  moveOf(model);
  if (!cache.has(model)) {
    cache.set(model, track((async () => {
      try {
        const res = await fetch(`${BASE}${model}.glb.gz`);
        if (!res.ok) return null;
        const gltf = await loader.parseAsync(await gunzip(await res.arrayBuffer()), BASE);
        // a sculpt's painted texture is its whole look: light it a little from within, so a tinted map light (the
        // purple abyss) doesn't drown its colours. Set by the model (scene extras), else on for models without clips.
        const selfLit = Number(gltf.scene.userData.selfLit ?? (gltf.animations.length ? 0 : 0.5)) || 0;
        gltf.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const src = m.material as THREE.MeshStandardMaterial;
          // the world is cel-shaded: keep the atlas colours, toon bands
          const mat = toon(0xffffff, { map: src.map ?? undefined });
          if (selfLit && src.map) {
            mat.color.setScalar(1 - selfLit * 0.6);
            mat.emissive.setScalar(selfLit);
            mat.emissiveMap = src.map;
          }
          const style = MODEL_MOVE.get(model);
          if (style && !gltf.animations.length) {
            m.geometry.computeBoundingBox();
            deform(mat, style, m.geometry.boundingBox!);
          }
          m.material = mat;
          m.castShadow = true;
          m.frustumCulled = false; // skinned bounds don't follow the animation
        });
        return { scene: gltf.scene, clips: gltf.animations, selfLit };
      } catch (e) {
        console.warn('monster model failed', model, e);
        return null;
      }
    })()));
  }
  return cache.get(model)!;
}

/** Starts loading every model a map needs, so they pop in together. */
export function preloadMonsters(keys: Iterable<string>) {
  for (const k of keys) {
    const model = MONSTERS[k]?.model;
    if (model) void load(model);
  }
}

/** When a bow or staff monster's shot leaves its hand, ms into the attack clip (RELEASE in tools/rig_monsters.mjs). */
export const MONSTER_RELEASE_MS = 420;

type Clip = 'idle' | 'move' | 'attack' | 'hit' | 'death';
const PICK: Record<Clip, RegExp> = {
  idle: /^(Flying_)?Idle$/,
  move: /^(Walk|Fast_Flying)$/,
  attack: /^(Bite_Front|Punch|Headbutt)$/,
  hit: /^Hit(Recieve|React)$/,
  death: /^Death$/,
};

/**
 * A rigged monster: its clips, plus a little motion of the whole body on top (in `jolt`, a group round the model):
 * it steps in with each blow, recoils and squashes when hit, and no two of a kind move in step.
 */
export class MonsterAnim {
  private actions: Partial<Record<Clip, THREE.AnimationAction>> = {};
  private base: Clip = 'idle';
  private cur?: THREE.AnimationAction;
  private busy = 0; // seconds left of a one-shot
  private atk = -1; // seconds into the attack clip, -1 none
  private atkLen = 1;
  private hurt = 0; // seconds left of the recoil
  static readonly HURT = 0.26;
  readonly mixer: THREE.AnimationMixer;

  /** `h` = the model's height in world units (how far it steps in scales with it). */
  constructor(obj: THREE.Object3D, clips: THREE.AnimationClip[], private jolt?: THREE.Object3D, private h = 1) {
    this.mixer = new THREE.AnimationMixer(obj);
    // each one at its own pace, a few percent either way
    this.mixer.timeScale = 0.92 + Math.random() * 0.16;
    for (const k of Object.keys(PICK) as Clip[]) {
      const c = clips.find((c) => PICK[k].test(c.name)) ?? (k === 'move' ? clips.find((c) => c.name === 'Run') : undefined);
      if (c) this.actions[k] = this.mixer.clipAction(c);
    }
    this.play('idle', true);
    // and not all breathing at once
    if (this.cur) this.cur.time = Math.random() * this.cur.getClip().duration;
  }

  private play(k: Clip, loop: boolean, fade = 0.18) {
    const a = this.actions[k];
    if (!a || a === this.cur) return;
    a.reset();
    a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    a.clampWhenFinished = !loop;
    a.play();
    if (this.cur) a.crossFadeFrom(this.cur, fade, false);
    this.cur = a;
    if (!loop) this.busy = a.getClip().duration / a.timeScale;
  }

  /** One-shot reactions; a death cannot be interrupted. */
  attack() {
    if (this.base === 'death') return;
    this.play('attack', false, 0.08);
    const a = this.actions.attack;
    if (a) {
      this.atk = 0;
      this.atkLen = a.getClip().duration;
    }
  }
  hit() {
    if (this.base === 'death') return;
    // the body always flinches; the hit clip only plays when it isn't in the middle of a blow
    this.hurt = MonsterAnim.HURT;
    if (this.busy <= 0) this.play('hit', false, 0.06);
  }
  die() {
    this.base = 'death';
    this.busy = 0;
    this.atk = -1;
    this.hurt = 0;
    this.jolt?.position.set(0, 0, 0);
    this.jolt?.rotation.set(0, 0, 0);
    this.jolt?.scale.setScalar(1);
    this.cur = undefined;
    this.mixer.stopAllAction();
    this.play('death', false, 0);
  }
  revive() {
    this.base = 'idle';
    this.cur = undefined;
    this.mixer.stopAllAction();
    this.play('idle', true, 0);
  }

  update(dt: number, moving: boolean) {
    if (this.base !== 'death') {
      this.base = moving ? 'move' : 'idle';
      if (this.busy > 0) this.busy -= dt;
      if (this.busy <= 0) this.play(this.base, true);
      this.body(dt * this.mixer.timeScale);
    }
    this.mixer.update(dt);
  }

  private body(dt: number) {
    const j = this.jolt;
    if (!j) return;
    let z = 0, rx = 0, sxz = 1, sy = 1;
    if (this.atk >= 0) {
      // steps in as the blow comes down (the middle of the clip), and back
      this.atk += dt;
      const u = this.atk / this.atkLen;
      if (u >= 1) this.atk = -1;
      else {
        const k = THREE.MathUtils.clamp((u - 0.2) / 0.55, 0, 1);
        z = Math.sin(k * Math.PI) * 0.09 * this.h;
        rx = Math.sin(k * Math.PI) * 0.05;
      }
    }
    if (this.hurt > 0) {
      // knocked back a touch and squashed, fast in and slower out
      this.hurt = Math.max(0, this.hurt - dt);
      const e = 1 - this.hurt / MonsterAnim.HURT;
      const f = e < 0.2 ? e / 0.2 : (1 - e) / 0.8;
      z -= f * 0.05 * this.h;
      rx -= f * 0.12;
      sy -= f * 0.08;
      sxz += f * 0.05;
    }
    j.position.set(0, 0, z);
    j.rotation.set(rx, 0, 0);
    j.scale.set(sxz, sy, sxz);
  }
}

/** What World3D drives a monster's model with: MonsterAnim (clips) or PropAnim (no clips). */
export type MonsterAnimator = Pick<MonsterAnim, 'attack' | 'hit' | 'die' | 'revive' | 'update'>;

export type MoveStyle = 'hop' | 'walk' | 'fly' | 'float' | 'slither' | 'plant';

/**
 * A model with no skeleton or clips (the Meshy sculpts): moved by a pivot at its feet, never the body, because
 * World3D's lunge() moves the body. How it moves comes from the monster's `move`:
 * hop = slimes and blobs bounce with squash and stretch, walk = waddles side to side, fly = hovers with a quick
 * flutter (its wings flap in the shader, see deform()), float = drifts slowly (ghosts, fish, flames),
 * slither = stretches and wiggles along its length, plant = stays rooted and sways, snapping forward to bite.
 * Every style rears back and strikes, jolts when hit and falls (or melts, or sinks) when it dies.
 */
export class PropAnim {
  private t = Math.random() * 6;
  private lean = 0;
  private move = 0; // 0..1 eased "is walking"
  private atk = 0; // seconds left of the strike
  private hurt = 0; // seconds left of the jolt
  private dead = -1; // 0..1 into the fall, -1 alive
  static readonly ATK = 0.5;
  static readonly HURT = 0.22;

  /** `h` = the model's height in world units (hops and hovers scale with it). */
  /** `hx`, `hz` = half its width and depth: a tilt about the feet would sink an edge that far out, so it is lifted. */
  constructor(private pivot: THREE.Object3D, private style: MoveStyle = 'walk', private h = 1, private hx = 0, private hz = 0) {}

  /** Depth over height: above ~1.1 it's a four-legged or crawling body that shouldn't waddle like a duck. */
  private get long() {
    return this.hz > this.h * 0.55;
  }

  attack() {
    if (this.dead < 0) this.atk = PropAnim.ATK;
  }
  hit() {
    if (this.dead < 0 && this.atk <= 0) this.hurt = PropAnim.HURT;
  }
  die() {
    this.dead = 0;
    this.atk = this.hurt = 0;
  }
  revive() {
    this.dead = -1;
    this.pivot.rotation.set(0, 0, 0);
    this.pivot.position.set(0, 0, 0);
    this.pivot.scale.setScalar(1);
  }

  update(dt: number, moving: boolean) {
    const p = this.pivot;
    const st = this.style;
    const h = this.h;
    if (this.dead >= 0) {
      this.dead = Math.min(1, this.dead + dt * 1.8);
      const k = 1 - (1 - this.dead) ** 2;
      if (st === 'hop') {
        // melts into a puddle
        p.rotation.set(0, 0, 0);
        p.scale.set(1 + 0.45 * k, 1 - 0.85 * k, 1 + 0.45 * k);
        p.position.y = 0;
      } else if (st === 'float' || st === 'fly') {
        // drops out of the air and tips over
        p.position.y = Math.max(-0.3 * h, p.position.y - dt * 2.5 * h);
        p.rotation.set(-1.0 * k, 0, 0.5 * k);
        p.scale.setScalar(1 - 0.25 * k);
      } else {
        // topples over and bounces once where it lands
        const b = this.dead > 0.8 ? Math.sin(((this.dead - 0.8) / 0.2) * Math.PI) * 0.1 : 0;
        p.rotation.set(-1.2 * k + b, 0, 0.18 * k);
        p.scale.setScalar(1);
        p.position.y = 0;
      }
      return;
    }
    this.t += dt;
    const t = this.t;
    this.move += ((moving ? 1 : 0) - this.move) * Math.min(1, dt * 6);
    const mv = this.move;
    let rx = 0, ry = Math.sin(t * 0.7) * 0.05, rz = 0, y = 0, z = 0, sx = 1, sy = 1;
    if (st === 'hop') {
      // a hop every ~0.4 s while moving: up in an arc, squashed on landing, stretched at take-off
      const ph = (t * 2.6) % 1;
      const air = Math.sin(ph * Math.PI);
      y = air * 0.32 * h * mv;
      const squash = mv * (ph < 0.12 ? (1 - ph / 0.12) * 0.22 : ph > 0.88 ? ((ph - 0.88) / 0.12) * 0.22 : -air * 0.08);
      const idle = (1 - mv) * Math.sin(t * 2.4) * 0.05;
      sy = 1 - squash - idle;
      sx = 1 + squash * 0.7 + idle;
      rx = mv * 0.08;
    } else if (st === 'walk') {
      const idleSway = Math.sin(t * 1.1) * 0.02 * (1 - mv);
      if (this.long) {
        // a trot: the body rocks nose-to-tail twice a stride and bobs, barely any side roll
        rx = Math.sin(t * 16) * 0.035 * mv;
        rz = Math.sin(t * 8) * 0.025 * mv + idleSway;
        y = Math.abs(Math.sin(t * 8)) * 0.035 * h * mv;
      } else {
        // a stride: a light sway onto each foot, bob up between steps, lean a little into the walk
        rz = Math.sin(t * 8) * 0.055 * mv + idleSway;
        y = Math.abs(Math.sin(t * 8)) * 0.045 * h * mv;
        rx = 0.06 * mv;
      }
      const breath = Math.sin(t * 2.2) * 0.015 * (1 - mv);
      sx = 1 + breath;
      sy = 1 - breath;
    } else if (st === 'fly') {
      y = (0.06 + Math.sin(t * 3.2) * 0.06 + Math.sin(t * 13) * 0.015) * h;
      rx = 0.22 * mv;
      rz = Math.sin(t * 1.7) * 0.08;
    } else if (st === 'float') {
      y = (0.05 + Math.sin(t * 1.6) * 0.06) * h;
      rx = 0.12 * mv;
      rz = Math.sin(t * 1.1) * 0.06;
      ry += Math.sin(t * 0.5) * 0.08;
    } else if (st === 'slither') {
      // a wave runs along it: stretch and squeeze, wiggle its heading
      const w = Math.sin(t * (4 + 4 * mv));
      p.scale.set(1 - w * 0.06, 1 + Math.sin(t * 1.5) * 0.02, 1 + w * 0.1);
      ry += w * (0.08 + 0.18 * mv);
      rz = w * 0.05;
    } else {
      // plant: rooted, sways from the base
      rz = Math.sin(t * 1.3) * 0.07 + Math.sin(t * 9) * 0.05 * mv;
      rx = Math.sin(t * 0.9) * 0.04;
      y = Math.abs(Math.sin(t * 7)) * 0.04 * h * mv;
    }
    if (this.atk > 0) {
      this.atk = Math.max(0, this.atk - dt);
      const u = 1 - this.atk / PropAnim.ATK;
      // rear back for the first third, then swing through and settle
      const swing = u < 0.35 ? -0.16 * Math.sin((u / 0.35) * Math.PI * 0.5) : -0.16 + 0.42 * Math.sin(((u - 0.35) / 0.65) * Math.PI);
      rx += st === 'plant' ? swing * 1.6 : swing;
      ry += Math.sin(u * Math.PI) * (st === 'hop' ? 0 : 0.25);
      // and steps in with it
      if (st !== 'plant') z = u < 0.35 ? -0.03 * h * (u / 0.35) : Math.sin(((u - 0.35) / 0.65) * Math.PI) * 0.1 * h;
      if (st === 'hop') {
        // a body slam: crouch, then spring up and forward
        const k = u < 0.35 ? u / 0.35 : 1 - (u - 0.35) / 0.65;
        sy *= u < 0.35 ? 1 - 0.25 * k : 1 + 0.2 * k;
        sx *= u < 0.35 ? 1 + 0.2 * k : 1 - 0.1 * k;
        y += u < 0.35 ? 0 : Math.sin(((u - 0.35) / 0.65) * Math.PI) * 0.25 * h;
      }
    }
    if (this.hurt > 0) {
      this.hurt = Math.max(0, this.hurt - dt);
      const j = Math.sin((1 - this.hurt / PropAnim.HURT) * Math.PI);
      rx -= j * 0.14;
      sx *= 1 + j * 0.06;
      sy *= 1 - j * 0.08;
      z -= j * 0.04 * h;
    }
    p.rotation.set(rx + this.lean, ry, rz);
    // a tilt about the feet pushes one edge into the ground: lift it by that much (not fliers, they hover anyway)
    const lift = st === 'fly' || st === 'float' ? 0 : Math.abs(Math.sin(rx + this.lean)) * this.hz + Math.abs(Math.sin(rz)) * this.hx;
    p.position.y = y + lift;
    p.position.z = z;
    if (st !== 'slither') p.scale.set(sx, sy, sx);
  }
}

/** Shared clock of the shader-side motion (wings, hems), ticked by tickMonsterDeform(). */
const deformTime = { value: 0 };
export function tickMonsterDeform(t: number) {
  deformTime.value = t;
}

/**
 * Motion a pivot can't give, done in the vertex shader of a sculpt's material: a flier's wings (its far left and
 * right) flap up and down, a floater's lower half ripples like a cloak hem or tentacles. Each monster gets its own
 * phase from where it stands. The box is the model's own (unscaled) bounds.
 */
function deform(mat: THREE.Material, style: MoveStyle, box: THREE.Box3) {
  if (style !== 'fly' && style !== 'float') return;
  const half = Math.max(1e-3, (box.max.x - box.min.x) / 2);
  const cx = (box.max.x + box.min.x) / 2;
  const y0 = box.min.y;
  const hgt = Math.max(1e-3, box.max.y - box.min.y);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uDefT = deformTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uDefT;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  float ph = modelMatrix[3].x * 1.7 + modelMatrix[3].z * 1.3;
  ${style === 'fly'
    ? `float ax = abs(position.x - ${cx.toFixed(4)}) / ${half.toFixed(4)};
  float w = smoothstep(0.38, 1.0, ax);
  float flap = sin(uDefT * 15.0 + ph);
  transformed.y += flap * w * w * ${(half * 0.55).toFixed(4)};
  transformed.x -= sign(position.x - ${cx.toFixed(4)}) * abs(flap) * w * ${(half * 0.12).toFixed(4)};`
    : `float low = 1.0 - smoothstep(0.0, 0.55, (position.y - ${y0.toFixed(4)}) / ${hgt.toFixed(4)});
  transformed.x += sin(uDefT * 3.2 + ph + position.y * ${(9 / hgt).toFixed(3)}) * low * ${(half * 0.12).toFixed(4)};
  transformed.z += cos(uDefT * 2.6 + ph + position.x * ${(7 / half).toFixed(3)}) * low * ${(half * 0.08).toFixed(4)};`}
}`);
  };
  mat.customProgramCacheKey = () => `monster-deform-${style}-${half.toFixed(3)}-${cx.toFixed(3)}-${y0.toFixed(3)}-${hgt.toFixed(3)}`;
}

/** How far a sculpt leans back toward the camera, radians (~20 degrees). */
const LEAN = 0.35;
const leanAxis = new THREE.Vector3();

/**
 * A Meshy sculpt is modelled for a straight-on look: its face is on its front and its top is the least detailed part.
 * The game camera looks down at ~52 degrees, so upright it shows mostly the top of its head (a mushroom shows only its
 * cap) and reads as a lump. Tipping it back from its feet toward the camera shows the face, like a figure on a
 * tilted stand. `toCam` = the camera's direction in the monster's own frame (radians around Y, 0 = straight ahead).
 */
export function leanToCamera(body: THREE.Object3D, toCam: number) {
  const lean = body.userData.lean as THREE.Object3D | undefined;
  if (!lean) return;
  // the top tips toward u = (sin, 0, cos): rotate about up x u
  leanAxis.set(Math.cos(toCam), 0, -Math.sin(toCam));
  // a long, low body (a cat, a beetle) tips less: it already shows its side to the camera
  const [hx, hz, ht] = (body.userData.half as [number, number, number] | undefined) ?? [0, 0, 1];
  const a = LEAN * Math.min(1, Math.max(0.45, ht / (2 * Math.max(hx, hz, 1e-3))));
  lean.quaternion.setFromAxisAngle(leanAxis, a);
  // tipping from the feet sinks the near edge of its footprint: lift it so it stands on the ground
  lean.position.y = Math.sin(a) * (Math.abs(hx * Math.sin(toCam)) + Math.abs(hz * Math.cos(toCam)));
}

/** Height of a player's character (world units), see HEIGHT in vrm.ts. */
const HERO_H = 1.55;

/** How much bigger mini-bosses and MVP bosses are drawn than their size would make them
 *  (1.5 on 2026-12-06, then 30% smaller on 2026-12-07: 1.5 x 0.7). */
const BOSS_GROW = 1.05;

/**
 * How much the model is scaled. A Meshy monster (one with `move`) stands taller than a player: a normal one from
 * 1.8 (size 0.75, a slime) to ~2.4 (size 1.7), measured on its height or, for a long low body (a wolf, a scorpion),
 * on most of its length, so a four-legged one isn't three tiles long. Mini-bosses stay bigger than all of them.
 * Other models (the reaper, the tiger king) are as tall as their data says.
 */
export function modelScaleFor(def: { size: number; model?: string; modelScale?: number; move?: string; boss?: boolean; mvp?: boolean }, size: THREE.Vector3) {
  const base = Math.max(0.7, def.size * (def.modelScale ?? (def.model?.startsWith('Big_') ? 1.25 : 1.0)));
  // mini-bosses and MVP bosses: drawn BOSS_GROW times bigger
  if (def.mvp) return (base * BOSS_GROW) / Math.max(size.y, 1e-3);
  if (!def.move) return (base * (def.boss ? BOSS_GROW : 1)) / Math.max(size.y, 1e-3);
  if (def.boss) return (Math.max(base, HERO_H * 1.75) * BOSS_GROW) / Math.max(size.y, 1e-3);
  const target = HERO_H * 1.16 + Math.max(0, def.size - 0.75) * 0.6;
  return target / Math.max(size.y, 0.8 * Math.max(size.x, size.z), 1e-3);
}

const recoloured = new Map<string, THREE.Material>();

/**
 * Several monsters share a model: recolour it. The texture's shading (its brightness) is kept and painted in the
 * tint, so a green blob becomes a lava-orange one rather than a muddy mix; `glow` adds a self-lit rim of colour.
 */
function recolour(obj: THREE.Object3D, key: string, tint?: string, glow?: string) {
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const src = m.material as THREE.MeshToonMaterial;
    const id = `${key}:${src.uuid}`;
    let mat = recoloured.get(id) as THREE.MeshToonMaterial | undefined;
    if (!mat) {
      mat = src.clone();
      const tintC = new THREE.Color(tint ?? '#ffffff');
      const glowC = new THREE.Color(glow ?? '#000000');
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uTint = { value: tintC };
        sh.uniforms.uGlow = { value: glowC };
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 uTint; uniform vec3 uGlow;')
          .replace('#include <map_fragment>', `#include <map_fragment>
            ${tint ? 'float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)); diffuseColor.rgb = mix(diffuseColor.rgb, uTint * clamp(0.25 + lum * 1.4, 0.0, 1.5), 0.75);' : ''}`)
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            totalEmissiveRadiance += uGlow * 0.1;`);
      };
      mat.customProgramCacheKey = () => `monster-recolour-${tint ? 1 : 0}`;
      recoloured.set(id, mat);
    }
    m.material = mat;
  });
}

/**
 * Swaps the code-drawn body of `rig` for the monster's model when it arrives. Resolves to the
 * animation driver, or null if the monster has no model (or the rig was dropped meanwhile).
 */
export async function upgradeMonster(rig: MonsterRig, key: string, alive: () => boolean): Promise<MonsterAnimator | null> {
  const def = MONSTERS[key];
  if (!def?.model) return null;
  const src = await load(def.model);
  if (!src || !alive()) return null;
  const obj = clone(src.scene);
  // a self-lit sculpt keeps its own painted colours (its glow only colours its death burst)
  if (def.tint || (def.glow && !src.selfLit)) recolour(obj, key, def.tint, def.glow);
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const flying = def.model.startsWith('Flying_') || def.move === 'fly' || def.move === 'float';
  const s = modelScaleFor(def, size);
  const want = size.y * s;
  obj.scale.setScalar(s);
  const c = box.getCenter(new THREE.Vector3());
  obj.position.set(-c.x * s, -box.min.y * s + (flying ? 0.25 * def.size : 0), -c.z * s);

  const body = new THREE.Group();
  // a model without clips is moved by a pivot at its feet
  const pivot = src.clips.length ? null : new THREE.Group();
  if (pivot) {
    pivot.add(obj);
    // and leans back toward the camera (see leanToCamera), under the pivot's own motion
    const lean = new THREE.Group();
    lean.add(pivot);
    body.add(lean);
    body.userData.lean = lean;
    body.userData.half = [(size.x * s) / 2, (size.z * s) / 2, size.y * s];
  } else {
    // a rigged one sits in a group that steps and flinches on top of its clips (see MonsterAnim)
    const jolt = new THREE.Group();
    jolt.add(obj);
    body.add(jolt);
    body.userData.jolt = jolt;
  }
  // a sculpt mini-boss wears its own crown; the drawn one goes with the drawn body
  const crown = def.move ? undefined : rig.body.getObjectByName('crown');
  const top = obj.position.y + box.max.y * s;
  if (crown) {
    crown.position.set(0, top - 0.04, 0);
    crown.scale.setScalar(Math.max(1, want / 1.6));
    body.add(crown);
  }
  const root = rig.root;
  const i = root.children.indexOf(rig.body);
  root.remove(rig.body);
  root.add(body);
  // lunge() moves the first child, so the new body takes the old one's place
  root.children.splice(root.children.indexOf(body), 1);
  root.children.splice(Math.max(0, i), 0, body);
  rig.body = body;
  rig.height = top + (crown ? 0.3 : 0);
  return pivot ? new PropAnim(pivot, def.move ?? 'walk', want, (size.x * s) / 2, (size.z * s) / 2) : new MonsterAnim(obj, src.clips, body.userData.jolt as THREE.Object3D, want);
}
