import * as THREE from 'three';
import { buildVrmCharacter, animateRig } from '../src/three/vrm';
import { setHat } from '../src/three/models';
import { blenderModelNow } from '../src/three/blenderProps';
const q = new URLSearchParams(location.search);
const ids = (q.get('ids') ?? '').split(',').filter(Boolean);
const gender = (q.get('g') ?? 'm') as 'm' | 'f';
const hair = +(q.get('hair') ?? 0);
const W = 240, H = 260;
const views = (q.get('v') ?? 'f,s').split(',');
const cols = ids.length;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W * cols, H * views.length);
renderer.setScissorTest(true);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xcfd8e0);
scene.add(new THREE.AmbientLight(0xffffff, 1.6));
const dl = new THREE.DirectionalLight(0xffffff, 2); dl.position.set(2, 4, 3); scene.add(dl);
(window as any).run = async () => {
  const rig = await buildVrmCharacter({ gender, hair, hair_color: +(q.get('hc') ?? 0), face: 0, cls: q.get('cls') ?? 'teen' } as any, '');
  if (!rig) throw new Error('no rig');
  scene.add(rig.root);
  for (let i = 0; i < 5; i++) animateRig(rig, i * 0.016, { moving: false, sitting: false, dead: false, attack: 0, armed: false });
  rig.root.updateMatrixWorld(true);
  const headPos = rig.head.getWorldPosition(new THREE.Vector3());
  for (let c = 0; c < cols; c++) {
    setHat(rig, ids[c]);
    // wait for the model
    for (let k = 0; k < 200; k++) { if (rig.hatSlot.children[0]?.children.length) break; await new Promise((r) => setTimeout(r, 50)); }
    animateRig(rig, 0.1, { moving: false, sitting: false, dead: false, attack: 0, armed: false });
    rig.root.updateMatrixWorld(true);
    views.forEach((v, r) => {
      const cam = new THREE.PerspectiveCamera(30, W / H, 0.05, 50);
      const d = 1.25, y = headPos.y + 0.05;
      const ang = v === 'f' ? 0 : v === 's' ? Math.PI / 2 : v === 'q' ? Math.PI / 5 : Math.PI;
      const up = v === 't' ? 0.9 : 0.25;
      cam.position.set(Math.sin(ang) * d, y + up, Math.cos(ang) * d);
      cam.lookAt(0, y, 0);
      renderer.setViewport(c * W, (views.length - 1 - r) * H, W, H);
      renderer.setScissor(c * W, (views.length - 1 - r) * H, W, H);
      renderer.render(scene, cam);
    });
  }
  return true;
};
(window as any).dbg = async () => {
  const rig = await buildVrmCharacter({ gender, hair, hair_color: 0, face: 0 } as any, '');
  const hs = rig!.hatSlot.userData.head;
  let mx = -1e9; for (const t of hs.top) if (t > mx) mx = t;
  const rows: string[] = [];
  for (let z = 0; z < hs.nz; z++) { let r = ''; for (let x = 0; x < hs.nx; x++) { const t = hs.top[x + z * hs.nx]; r += isNaN(t) ? '  .' : String(Math.round(t * 100)).padStart(3); } rows.push(r); }
  return { pos: rig!.hatSlot.position.y, sc: rig!.hatSlot.scale.x, x0: hs.x0, z0: hs.z0, nx: hs.nx, nz: hs.nz, cz: hs.cz, mx, rows };
};
(window as any).box = async () => {
  const rig = await buildVrmCharacter({ gender, hair, hair_color: 0, face: 0 } as any, '');
  scene.add(rig!.root);
  for (let i = 0; i < 5; i++) animateRig(rig!, i * 0.016, { moving: false, sitting: false, dead: false, attack: 0, armed: false });
  setHat(rig!, ids[0]);
  for (let k = 0; k < 200; k++) { if (rig!.hatSlot.children[0]?.children.length) break; await new Promise((r) => setTimeout(r, 50)); }
  rig!.root.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(rig!.hatSlot); const hp = rig!.head.getWorldPosition(new THREE.Vector3());
  const g = rig!.hatSlot.children[0]?.children[0] as any;
  return JSON.stringify({ min: b.min.y - hp.y, max: b.max.y - hp.y, w: b.max.x - b.min.x, gy: g?.position.y, gz: g?.position.z, ms: g?.children[0]?.children[0]?.scale.x });
};
