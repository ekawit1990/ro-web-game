import * as THREE from 'three';
import { loadBlenderModel, blenderModelNow } from './blenderProps';
import { toon } from './toon';
import type { ItemDef } from '../data';

/**
 * The hats (2026-12-06): Meshy models (tools/meshy_hats_1206.py -> public/models/hats/meshy/<f>.glb.gz), each one
 * 1 unit wide with its bottom at y 0, facing +Z like the hat space. ItemDef.mhat says how it sits on the head:
 * k = width as a share of a cap's (0.59, the user's approved size), y = where its lowest point goes, rx = tilt.
 */
export const CAP_WIDTH = 0.59;
export type MeshyHat = NonNullable<ItemDef['mhat']>;

const fileOf = (h: MeshyHat) => `hats/meshy/${h.f}`;
const toonCache = new WeakMap<THREE.Material, THREE.Material>();

/** The top of a head seen from above, in hat space: the highest point of skull/hair in each grid cell (NaN = none). */
export interface HeadShape {
  x0: number;
  z0: number;
  nx: number;
  nz: number;
  top: Float32Array;
  /** middle of the skull (front-back) */
  cz: number;
  /** highest point of the head */
  crown: number;
  /** the lowest a hat's band may come over the head (just above the eyes) */
  brow: number;
  /** the lowest a brim may come in front of the face (off the eyes) */
  browFront: number;
}
const CELL = 0.02;
const FACE = 0.16;

export function headShape(pts: THREE.Vector3[], brow: number, browFront: number): HeadShape {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
    z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z);
  }
  const cz = (z0 + z1) / 2;
  z1 += FACE; // room in front of the head for a brim over the face
  const nx = Math.max(1, Math.ceil((x1 - x0) / CELL) + 1), nz = Math.max(1, Math.ceil((z1 - z0) / CELL) + 1);
  const top = new Float32Array(nx * nz).fill(NaN);
  for (const p of pts) {
    const i = Math.floor((p.x - x0) / CELL) + Math.floor((p.z - z0) / CELL) * nx;
    if (!(top[i] >= p.y)) top[i] = p.y;
  }
  let crown = -Infinity;
  for (const t of top) if (t > crown) crown = t;
  return { x0, z0, nx, nz, top, cz, crown, brow, browFront };
}

/** Points on the hat's surface (vertices plus points inside big triangles), in the space of `root`. */
function surfacePoints(root: THREE.Object3D): THREE.Vector3[] {
  root.updateMatrixWorld(true);
  const out: THREE.Vector3[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.getAttribute('position');
    const idx = mesh.geometry.getIndex();
    const n = idx ? idx.count : pos.count;
    const at = (k: number, v: THREE.Vector3) => v.fromBufferAttribute(pos, idx ? idx.getX(k) : k).applyMatrix4(mesh.matrixWorld);
    for (let t = 0; t + 2 < n; t += 3) {
      at(t, a); at(t + 1, b); at(t + 2, c);
      const m = Math.min(8, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / (CELL * 0.7)));
      for (let i = 0; i <= m; i++) {
        for (let j = 0; i + j <= m; j++) {
          const u = i / m || 0, w = j / m || 0;
          out.push(new THREE.Vector3().copy(a).multiplyScalar(1 - u - w).addScaledVector(b, u).addScaledVector(c, w));
        }
      }
    }
  });
  return out;
}

/**
 * The hat placed in hat space, toon-shaded with its own texture. With the wearer's head shape it is set down
 * onto that head (2026-12-07): moved front/back so its crown is over the skull, then lowered until it touches
 * the skull or the (pressed) hair, so no hat floats or sinks into the face. Without one: lowest point at `y`.
 */
export function placeMeshyHat(model: THREE.Object3D, h: MeshyHat, head?: HeadShape) {
  const m = model.clone();
  m.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const src = mesh.material as THREE.MeshStandardMaterial;
    let mat = toonCache.get(src);
    if (!mat) toonCache.set(src, (mat = toon(0xffffff, { map: src.map ?? undefined })));
    mesh.material = mat;
    mesh.castShadow = true;
  });
  m.scale.multiplyScalar(CAP_WIDTH * h.k);
  const tilt = new THREE.Group();
  tilt.add(m);
  tilt.rotation.x = h.rx ?? 0;
  tilt.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(tilt, true);
  const g = new THREE.Group();
  g.add(tilt);
  g.position.y = h.y - box.min.y;
  if (head) {
    // the columns depend only on the model, its size and tilt: worked out once per hat
    const key = `${h.k},${h.rx ?? 0}`;
    const per = pointCache.get(model) ?? pointCache.set(model, new Map()).get(model)!;
    const pts = per.get(key) ?? per.set(key, hatPoints(tilt, box)).get(key)!;
    // size: as wide as this head (with its pressed hair) where it sits, a little more for the hat's own thickness,
    // then worn pulled down to the brow. Helmets/hoods (`low`) and crowns (`perch`) keep their own size.
    let best = fitOnHead(pts, head, h), f = 1;
    if (!h.low && !h.perch) {
      const yMid = head.brow + (head.crown - head.brow) * 0.5;
      const headW = widthAt(head, yMid);
      const err = (k: number) => {
        const t = fitOnHead(pts, head, h, k);
        const d = Math.max(t.top, t.brow);
        let x0 = Infinity, x1 = -Infinity;
        // the hat's width at that height: the columns that reach it
        for (let i = 0; i < pts.xyz.length; i += 4) {
          if (pts.xyz[i + 2] * k + d > yMid || pts.xyz[i + 3] * k + d < yMid) continue;
          x0 = Math.min(x0, pts.xyz[i] * k);
          x1 = Math.max(x1, pts.xyz[i] * k);
        }
        return { t, e: x1 > x0 ? Math.abs((x1 - x0) / headW - HAT_W) : Infinity };
      };
      // coarse, then finer round the best
      let e = Infinity;
      const tryK = (k: number) => {
        const r = err(k);
        if (r.e < e) [e, best, f] = [r.e, r.t, k];
      };
      for (let k = MIN_SIZE; k <= MAX_SIZE + 1e-6; k += 0.1) tryK(k);
      const c = f;
      for (let k = c - 0.075; k <= c + 0.076; k += 0.025) if (k >= MIN_SIZE && Math.abs(k - c) > 1e-6) tryK(k);
    }
    m.scale.multiplyScalar(f);
    const d = h.low || h.perch ? best.top : Math.max(best.top, best.brow);
    if (d > -Infinity) g.position.set(0, d + (h.dy ?? 0), best.dz);
  }
  return g;
}

/** Range of sizes tried (x the data's k), and the hat's width over the head's where it sits. */
const MIN_SIZE = 0.5, MAX_SIZE = 1.6, HAT_W = 1.3;

/** Width (x) of the head at height y: the cells whose top reaches y. */
function widthAt(head: HeadShape, y: number) {
  let x0 = Infinity, x1 = -Infinity;
  for (let iz = 0; iz < head.nz; iz++) {
    for (let ix = 0; ix < head.nx; ix++) {
      if (!(head.top[ix + iz * head.nx] >= y)) continue;
      x0 = Math.min(x0, ix);
      x1 = Math.max(x1, ix);
    }
  }
  return x1 >= x0 ? (x1 - x0 + 1) * CELL : 0.3;
}

/** The hat seen from above as thin columns: in each, its lowest and highest surface (the hat is a solid). */
interface HatPoints {
  /** x, z, lo, hi per column */
  xyz: Float32Array;
  /** middle (front-back) of the band that wraps the head, 30-60% of the way up */
  mid: number;
}
const COL = 0.006;
const pointCache = new WeakMap<THREE.Object3D, Map<string, HatPoints>>();

function hatPoints(tilt: THREE.Object3D, box: THREE.Box3): HatPoints {
  const all = surfacePoints(tilt);
  const cols = new Map<number, number[]>();
  const hh = box.max.y - box.min.y;
  let z0 = Infinity, z1 = -Infinity, ymin = Infinity;
  for (const p of all) ymin = Math.min(ymin, p.y);
  for (const p of all) {
    const key = Math.round(p.x / COL) * 100000 + Math.round(p.z / COL);
    const c = cols.get(key);
    if (!c) cols.set(key, [p.x, p.z, p.y, p.y]);
    else {
      if (p.y < c[2]) c[2] = p.y;
      if (p.y > c[3]) c[3] = p.y;
    }
    if (p.y > ymin + 0.3 * hh && p.y < ymin + 0.6 * hh) {
      z0 = Math.min(z0, p.z);
      z1 = Math.max(z1, p.z);
    }
  }
  const xyz = new Float32Array(cols.size * 4);
  let i = 0;
  for (const c of cols.values()) xyz.set(c, (i++) * 4);
  return { xyz, mid: z1 > z0 ? (z0 + z1) / 2 : 0 };
}

/**
 * Where the hat (its points, made k times bigger) goes on this head: `dz` front-back, and how far up it must be
 * so the head stays under its top (`top`) and so its rim stays off the brow and eyes (`brow`).
 */
function fitOnHead(pts: HatPoints, head: HeadShape, h: MeshyHat, k = 1) {
  const dz = (h.cz ?? 0) + head.cz - pts.mid * k;
  // Meshy hats are closed solids (no hollow inside), so the head is hidden inside the hat
  const hi = new Float32Array(head.nx * head.nz).fill(-Infinity), lo = new Float32Array(head.nx * head.nz).fill(Infinity);
  const a = pts.xyz;
  for (let j = 0; j < a.length; j += 4) {
    const ix = Math.floor((a[j] * k - head.x0) / CELL), iz = Math.floor((a[j + 1] * k + dz - head.z0) / CELL);
    if (ix < 0 || iz < 0 || ix >= head.nx || iz >= head.nz) continue;
    const i = ix + iz * head.nx;
    if (a[j + 3] * k > hi[i]) hi[i] = a[j + 3] * k;
    if (a[j + 2] * k < lo[i]) lo[i] = a[j + 2] * k;
  }
  let top = -Infinity, rim = Infinity, rimF = Infinity;
  for (let ix = 0; ix < head.nx; ix++) {
    // the brim must also stay off the eyes in front of the face (a cowboy brim curls down there)
    let front = -1;
    for (let iz = 0; iz < head.nz; iz++) if (!isNaN(head.top[ix + iz * head.nx])) front = iz;
    for (let iz = 0; iz < head.nz; iz++) {
      const i = ix + iz * head.nx;
      if (hi[i] === -Infinity) continue;
      if (!isNaN(head.top[i])) {
        top = Math.max(top, head.top[i] + WALL - hi[i]);
        rim = Math.min(rim, lo[i]);
      } else if (front >= 0 && iz > front) rimF = Math.min(rimF, lo[i]);
    }
  }
  return { dz, top, brow: Math.max(head.brow - rim, head.browFront - rimF) };
}

/** Thickness of a hat's top over the head (hat space). */
const WALL = 0.03;

/** Puts the hat into `g` now if loaded, else once it arrives (and `still()` says it's still worn). */
export function useMeshyHat(g: THREE.Group, h: MeshyHat, still: () => boolean, head?: HeadShape) {
  const put = (model: THREE.Object3D) => g.add(placeMeshyHat(model, h, head));
  const now = blenderModelNow(fileOf(h));
  if (now) return put(now);
  void loadBlenderModel(fileOf(h)).then((m) => m && still() && put(m));
}
