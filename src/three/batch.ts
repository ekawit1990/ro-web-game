import * as THREE from 'three';

/**
 * Fewer draw calls for still scenery (2026-12-25; the capital grew and the low camera sees a lot of it at once).
 * - `compact` melts the parts of one prop into one mesh per material
 * - `instanceProps` draws props that share their parts (clones) as instanced meshes, patch by patch so the ones off
 *   screen can still be skipped
 * Parts that move keep their own mesh: anything with `userData.tick`, or named flag or water (World3D animates those).
 */

const moving = (o: THREE.Object3D) => !!o.userData.tick || o.name === 'flag' || o.name === 'water';

/** The plain, still meshes under `root`, outline hulls included. */
function stillMeshes(root: THREE.Object3D, skip?: Set<THREE.Object3D>) {
  const out: THREE.Mesh[] = [];
  const walk = (o: THREE.Object3D) => {
    if (o !== root && (moving(o) || skip?.has(o))) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh && !(m as THREE.SkinnedMesh).isSkinnedMesh && !Array.isArray(m.material)) out.push(m);
    for (const c of o.children) walk(c);
  };
  walk(root);
  return out;
}

const look = (m: THREE.Mesh) => `${(m.material as THREE.Material).uuid}|${+m.castShadow}${+m.receiveShadow}|${m.renderOrder}`;

/** Merges the still parts of `root` in place, one mesh per material. `skip` = subtrees to leave alone. */
export function compact<T extends THREE.Object3D>(root: T, ...skip: THREE.Object3D[]): T {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const groups = new Map<string, THREE.Mesh[]>();
  for (const m of stillMeshes(root, new Set(skip))) {
    if (m === (root as THREE.Object3D)) continue;
    const k = look(m);
    groups.set(k, [...(groups.get(k) ?? []), m]);
  }
  const made: THREE.Mesh[] = [];
  const v = new THREE.Vector3(), mat = new THREE.Matrix4(), nm = new THREE.Matrix3();
  for (const list of groups.values()) {
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
    const first = list[0].material as THREE.Material & { map?: THREE.Texture | null };
    const useUv = list.some((m) => m.geometry.getAttribute('uv')), useCol = first.vertexColors;
    for (const m of list) {
      const g = m.geometry;
      mat.multiplyMatrices(inv, m.matrixWorld);
      nm.getNormalMatrix(mat);
      const flip = mat.determinant() < 0;
      const base = pos.length / 3;
      const p = g.getAttribute('position'), n = g.getAttribute('normal'), t = g.getAttribute('uv'), c = g.getAttribute('color');
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(mat);
        pos.push(v.x, v.y, v.z);
        if (n) v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize();
        else v.set(0, 1, 0);
        nor.push(v.x, v.y, v.z);
        if (useUv) uv.push(t ? t.getX(i) : 0, t ? t.getY(i) : 0);
        if (useCol) col.push(c ? c.getX(i) : 1, c ? c.getY(i) : 1, c ? c.getZ(i) : 1);
      }
      const count = g.index ? g.index.count : p.count;
      for (let i = 0; i < count; i += 3) {
        const [a, b, d] = [0, 1, 2].map((j) => base + (g.index ? g.index.getX(i + j) : i + j));
        if (flip) idx.push(a, d, b);
        else idx.push(a, b, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    if (useUv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (useCol) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    const one = new THREE.Mesh(g, first);
    one.castShadow = list[0].castShadow;
    one.receiveShadow = list[0].receiveShadow;
    one.renderOrder = list[0].renderOrder;
    one.userData.noOutline = true;
    made.push(one);
  }
  for (const list of groups.values()) for (const m of list) m.removeFromParent();
  if (made.length) root.add(...made);
  return root;
}

/**
 * Takes the still parts out of `objs` (children of `parent`) and draws every part that appears more than once as
 * one instanced mesh per `patch` x `patch` tiles. Objects left empty are removed.
 */
export function instanceProps(parent: THREE.Object3D, objs: THREE.Object3D[], patch = 32) {
  parent.updateMatrixWorld(true);
  const inv = parent.matrixWorld.clone().invert();
  const groups = new Map<string, THREE.Mesh[]>();
  const at = new THREE.Vector3();
  for (const o of objs) {
    at.setFromMatrixPosition(o.matrixWorld);
    const spot = `${Math.floor(at.x / patch)},${Math.floor(at.z / patch)}`;
    for (const m of stillMeshes(o)) {
      const k = `${spot}|${m.geometry.uuid}|${look(m)}`;
      groups.set(k, [...(groups.get(k) ?? []), m]);
    }
  }
  const taken: THREE.Mesh[] = [];
  const mat = new THREE.Matrix4();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const im = new THREE.InstancedMesh(list[0].geometry, list[0].material, list.length);
    list.forEach((m, i) => im.setMatrixAt(i, mat.multiplyMatrices(inv, m.matrixWorld)));
    im.castShadow = list[0].castShadow;
    im.receiveShadow = list[0].receiveShadow;
    im.renderOrder = list[0].renderOrder;
    im.userData.noOutline = true;
    im.computeBoundingSphere();
    parent.add(im);
    taken.push(...list);
  }
  const swap = (m: THREE.Mesh) => {
    const left = m.children.filter((c) => !gone.has(c));
    if (left.length && m.parent) {
      // something under it is still drawn on its own: an empty node holds its place
      const node = new THREE.Object3D();
      node.position.copy(m.position);
      node.quaternion.copy(m.quaternion);
      node.scale.copy(m.scale);
      m.parent.add(node.add(...left));
    }
    m.removeFromParent();
  };
  const gone = new Set<THREE.Object3D>(taken);
  taken.forEach(swap);
  for (const o of objs) {
    let any = false;
    o.traverse((c) => ((c as THREE.Mesh).isMesh || (c as THREE.Points).isPoints || (c as THREE.Sprite).isSprite || c.userData.tick) && (any = true));
    if (!any) o.removeFromParent();
  }
}
