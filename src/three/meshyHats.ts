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
  /** brow height: the lowest a hat's rim may come over the head */
  brow: number;
}
const CELL = 0.02;
const FACE = 0.16;

export function headShape(pts: THREE.Vector3[], brow: number): HeadShape {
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
  return { x0, z0, nx, nz, top, cz, brow };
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
    const pts = surfacePoints(tilt);
    // crown: the middle (front-back) of the band of the hat that wraps the head, 30-60% of the way up
    const hh = box.max.y - box.min.y;
    const zs = pts.filter((p) => p.y > box.min.y + 0.3 * hh && p.y < box.min.y + 0.6 * hh).map((p) => p.z).sort((a, b) => a - b);
    const dz = (h.cz ?? 0) + (zs.length ? head.cz - (zs[0] + zs[zs.length - 1]) / 2 : 0);
    // Meshy hats are closed solids (no hollow inside), so the head is hidden inside the hat: it goes down until
    // the skull/hair is just under the hat's top surface, but its rim not below the brow (helmets/hoods: `low`)
    const hi = new Float32Array(head.nx * head.nz).fill(-Infinity), lo = new Float32Array(head.nx * head.nz).fill(Infinity);
    for (const p of pts) {
      const ix = Math.floor((p.x - head.x0) / CELL), iz = Math.floor((p.z + dz - head.z0) / CELL);
      if (ix < 0 || iz < 0 || ix >= head.nx || iz >= head.nz) continue;
      const i = ix + iz * head.nx;
      if (p.y > hi[i]) hi[i] = p.y;
      if (p.y < lo[i]) lo[i] = p.y;
    }
    let d = -Infinity, rim = Infinity;
    for (let ix = 0; ix < head.nx; ix++) {
      // the brim must also stay off the eyes in front of the face (a cowboy brim curls down there)
      let front = -1;
      for (let iz = 0; iz < head.nz; iz++) if (!isNaN(head.top[ix + iz * head.nx])) front = iz;
      for (let iz = 0; iz < head.nz; iz++) {
        const i = ix + iz * head.nx;
        if (hi[i] === -Infinity) continue;
        if (!isNaN(head.top[i])) {
          d = Math.max(d, head.top[i] + WALL - hi[i]);
          rim = Math.min(rim, lo[i]);
        } else if (front >= 0 && iz > front) rim = Math.min(rim, lo[i]);
      }
    }
    if (!h.low && rim < Infinity) d = Math.max(d, head.brow - rim);
    if (d > -Infinity) g.position.set(0, d + (h.dy ?? 0), dz);
  }
  return g;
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
