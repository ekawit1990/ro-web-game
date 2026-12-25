// Preview page for character and monster motion: steps a fixed clock and returns JPEG frames.
// /dev/motion.html?cls=guitarist&g=f&mon=magma_golem  then call  await shoot()  from Playwright.
import * as THREE from 'three';
import { buildVrmCharacter, animateRig, attackTime, type AnimState } from '../src/three/vrm';
import { buildMonster } from '../src/three/models';
import { upgradeMonster } from '../src/three/monsters';
const q = new URLSearchParams(location.search);
const W = 480, H = 360;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W * 2, H);
renderer.setScissorTest(true);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xbfd3c2);
scene.add(new THREE.AmbientLight(0xffffff, 1.4));
const dl = new THREE.DirectionalLight(0xffffff, 2.2); dl.position.set(3, 5, 4); scene.add(dl);
const grid = new THREE.GridHelper(40, 40, 0x557755, 0x88aa88); scene.add(grid);

(window as any).shoot = async () => {
  const rig = await buildVrmCharacter({ gender: q.get('g') ?? 'm', hair: 1, hair_color: 0, face: 0, cls: q.get('cls') ?? 'teen' } as any, '');
  if (!rig) throw new Error('no rig');
  scene.add(rig.root);
  const mrig = buildMonster(q.get('mon') ?? 'magma_golem');
  scene.add(mrig.root);
  const anim = await upgradeMonster(mrig, q.get('mon') ?? 'magma_golem', () => true);
  mrig.root.position.set(0, 0, 0);
  const frames: string[] = [];
  const fps = 24, dt = 1 / fps;
  let t = 0, x = 0;
  const cls = q.get('cls') ?? 'teen';
  let attack = 0, combo = 0, hurt = 0;
  // script: [seconds, what]
  const plan: [number, string][] = [[0.6, 'idle'], [1.6, 'walk'], [1.2, 'run'], [1.0, 'stop'], [1.6, 'fight'], [0.8, 'hurt'], [1.6, 'die']];
  const camC = new THREE.PerspectiveCamera(32, W / H, 0.05, 80);
  const camM = new THREE.PerspectiveCamera(32, W / H, 0.05, 80);
  for (const [len, what] of plan) {
    const n = Math.round(len * fps);
    for (let i = 0; i < n; i++) {
      t += dt;
      const speed = what === 'walk' ? 2.75 : what === 'run' ? 3.8 : 0;
      x += speed * dt;
      rig.root.position.set(x, 0, 0);
      rig.root.rotation.y = speed ? Math.PI / 2 : what === 'fight' || what === 'hurt' || what === 'die' ? -Math.PI / 2 : rig.root.rotation.y;
      if (what === 'fight' && attack <= 0 && i < n - 10) { attack = 1; combo++; }
      if (what === 'hurt' && i === 2) hurt = 1;
      const at = attackTime(cls) || 0.25;
      attack = Math.max(0, attack - dt / at);
      hurt = Math.max(0, hurt - dt / 0.38);
      const s: AnimState = { moving: speed > 0, sitting: false, dead: what === 'die', attack, drawn: what === 'fight' || what === 'hurt', armed: true, combo, ready: what === 'fight' || what === 'hurt', hurt };
      animateRig(rig, t, s);
      // the monster: walks on the spot, attacks, is hit, dies
      if (anim) {
        if (what === 'fight' && i % 18 === 0) anim.attack();
        if (what === 'hurt' && i === 2) anim.hit();
        if (what === 'fight' && i % 18 === 9) anim.hit();
        if (what === 'die' && i === 0) anim.die();
        anim.update(dt, what === 'walk' || what === 'run');
      }
      // side-ish views, following the character
      camC.position.set(x + 1.6, 1.4, 3.6); camC.lookAt(x, 0.75, 0);
      mrig.root.position.set(0, 0, 0);
      mrig.root.rotation.y = Math.PI / 2;
      const mh = mrig.height || 2;
      camM.position.set(mh * 0.9 + 0.5, mh * 0.75, mh * 2.0 + 1); camM.lookAt(0, mh * 0.45, 0);
      rig.root.visible = true; mrig.root.position.x = -1000;
      renderer.setViewport(0, 0, W, H); renderer.setScissor(0, 0, W, H); renderer.render(scene, camC);
      rig.root.visible = false; mrig.root.position.x = 0;
      renderer.setViewport(W, 0, W, H); renderer.setScissor(W, 0, W, H); renderer.render(scene, camM);
      rig.root.visible = true;
      frames.push(renderer.domElement.toDataURL('image/jpeg', 0.85));
    }
  }
  return frames;
};
