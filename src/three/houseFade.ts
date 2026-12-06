import * as THREE from 'three';

/**
 * Life-size houses (2026-12-06) can stand between the camera and the player. Their materials cut a dithered
 * hole round the player on screen, for the parts nearer the camera than the player, so you always see your
 * character. Works on merged meshes (desert / magic towns) as well as the separate village models.
 * World3D.update calls `updateHouseFade` every frame.
 */

const U = {
  uFadeCenter: { value: new THREE.Vector2(-9999, -9999) }, // player on screen, drawing-buffer pixels
  uFadeRadius: { value: 0 }, // pixels
  uFadeDepth: { value: 0 }, // player's distance along the view axis
};

const patched = new WeakMap<THREE.Material, THREE.Material>();

function patch(src: THREE.Material) {
  let m = patched.get(src);
  if (m) return m;
  m = src.clone();
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('void main() {', 'varying float vFadeZ;\nvoid main() {')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvFadeZ = -mvPosition.z;');
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'varying float vFadeZ;\nuniform vec2 uFadeCenter;\nuniform float uFadeRadius;\nuniform float uFadeDepth;\nvoid main() {')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      {
        float fd = length(gl_FragCoord.xy - uFadeCenter) / max(uFadeRadius, 1.0);
        if (fd < 1.0 && vFadeZ < uFadeDepth - 0.6) {
          // 4x4 ordered dither: solid hole in the middle, thinning out to the rim
          vec2 p = mod(floor(gl_FragCoord.xy), 4.0);
          float b = mod(p.x * 4.0 + p.y * 9.0 + floor(p.x / 2.0) * 3.0, 16.0) / 16.0;
          if (b > smoothstep(0.55, 1.0, fd)) discard;
        }
      }`);
  };
  m.customProgramCacheKey = () => `houseFade:${src.customProgramCacheKey()}`;
  patched.set(src, m);
  return m;
}

/** Gives every mesh under `root` (outline hulls included) the see-through-round-the-player materials. */
export function fadeable<T extends THREE.Object3D>(root: T): T {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(patch) : patch(mesh.material);
  });
  return root;
}

const v = new THREE.Vector3();
const size = new THREE.Vector2();

/** Puts the hole on the player (feet at x, z in world units; `off` hides it, e.g. when no player). */
export function updateHouseFade(camera: THREE.PerspectiveCamera, renderer: THREE.WebGLRenderer, x: number, z: number, off = false) {
  if (off) {
    U.uFadeRadius.value = 0;
    return;
  }
  v.set(x, 0.85, z).applyMatrix4(camera.matrixWorldInverse);
  const depth = -v.z;
  renderer.getDrawingBufferSize(size);
  v.set(x, 0.85, z).project(camera);
  U.uFadeCenter.value.set((v.x * 0.5 + 0.5) * size.x, (v.y * 0.5 + 0.5) * size.y);
  U.uFadeDepth.value = depth;
  // ~1.7 tiles round the chest, in pixels at the player's distance
  U.uFadeRadius.value = depth > 0 ? (1.7 / depth) * (size.y / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) : 0;
}
