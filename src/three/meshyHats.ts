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

/** The hat placed in hat space, toon-shaded with its own texture. */
export function placeMeshyHat(model: THREE.Object3D, h: MeshyHat) {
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
  return g;
}

/** Puts the hat into `g` now if loaded, else once it arrives (and `still()` says it's still worn). */
export function useMeshyHat(g: THREE.Group, h: MeshyHat, still: () => boolean) {
  const put = (model: THREE.Object3D) => g.add(placeMeshyHat(model, h));
  const now = blenderModelNow(fileOf(h));
  if (now) return put(now);
  void loadBlenderModel(fileOf(h)).then((m) => m && still() && put(m));
}
