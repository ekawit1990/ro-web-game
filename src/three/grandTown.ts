import * as THREE from 'three';
import type { GameMap, Obj } from '../game/maps';
import { tower } from './castle';
import { nightLevel } from './sky';
import { outline, shadows, toon } from './toon';
import { buildFountain } from './townprops';

/**
 * The grand town (2026-12-24): what makes เมืองเมโลเดีย feel like a capital.
 * - the monument in the middle of the plaza: the old fountain, bigger, on stepped marble, under a tall white-and-gold
 *   spire with golden notes circling it and a floating crystal on top (glows and throws light beams at night)
 * - flag poles round the plaza with strings of festival bulbs running up to the spire
 * - bulb strings across every avenue between the lamp posts
 * - the royal keep: a giant castle behind the north wall, outside the tile grid (no tiles, no collision, no bandwidth)
 * - warm window light on the houses at night
 * Everything reads `nightLevel` (sky.ts) every frame, so the lights come up at dusk.
 */

const BULB_COLS = [0xffd36a, 0xff8fc8, 0x7fe8ff, 0xfff1c4, 0xb48cff];

let glowTex: THREE.Texture | null = null;
function glow(): THREE.Texture {
  if (glowTex) return glowTex;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const c = cv.getContext('2d')!;
  const gr = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = gr;
  c.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(cv);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

/** Additive glow dots, one per position, fading in with the night (`base` = how much shows by day). */
function glowPoints(pos: number[], cols: number[], size: number, base = 0): THREE.Points {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const c: number[] = [];
  const tmp = new THREE.Color();
  for (const k of cols) c.push(...tmp.set(k).toArray());
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  const mat = new THREE.PointsMaterial({ size, map: glow(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: base });
  const p = new THREE.Points(g, mat);
  p.renderOrder = 5;
  p.frustumCulled = false;
  p.userData.tick = () => (mat.opacity = base + (1 - base) * nightLevel.value);
  return p;
}

/** A sagging string of bulbs from a to b: positions + colours appended to the lists. */
function string(a: THREE.Vector3, b: THREE.Vector3, sag: number, step: number, pos: number[], cols: number[], k0: number) {
  const n = Math.max(2, Math.round(a.distanceTo(b) / step));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const p = a.clone().lerp(b, t);
    p.y -= Math.sin(t * Math.PI) * sag;
    pos.push(p.x, p.y, p.z);
    cols.push(BULB_COLS[(i + k0) % BULB_COLS.length]);
  }
}

/** Bulbs as tiny bright spheres (one instanced mesh) + their night glow + the wire between them. */
function bulbs(pos: number[], cols: number[], wires: number[]): THREE.Group {
  const g = new THREE.Group();
  const n = pos.length / 3;
  const im = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    im.setMatrixAt(i, m.makeTranslation(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]));
    im.setColorAt(i, c.set(cols[i]));
  }
  im.frustumCulled = false;
  g.add(im);
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
  g.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x2a2320 })));
  g.add(glowPoints(pos, cols, 0.9));
  return g;
}

function wireOf(pos: number[], from: number, a: THREE.Vector3, b: THREE.Vector3, out: number[]) {
  let prev = a;
  for (let i = from; i < pos.length; i += 3) {
    out.push(prev.x, prev.y, prev.z, pos[i], pos[i + 1], pos[i + 2]);
    prev = new THREE.Vector3(pos[i], pos[i + 1], pos[i + 2]);
  }
  out.push(prev.x, prev.y, prev.z, b.x, b.y, b.z);
}

// ---------------------------------------------------------------- the monument

const SPIRE_TOP = 11.2;
const CRYSTAL_Y = 13.4;

function note(mat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 10), mat);
  head.scale.set(1.25, 0.9, 0.7);
  head.rotation.z = 0.4;
  g.add(head);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.15, 6), mat);
  stem.position.set(0.32, 0.58, 0);
  g.add(stem);
  const flag = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, 0.06), mat);
  flag.position.set(0.48, 1.05, 0);
  flag.rotation.z = -0.7;
  g.add(flag);
  return g;
}

/** Soft vertical light beams from the crystal into the night sky. */
function beams(): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uOp: { value: 0 }, uCol: { value: new THREE.Color(0x9fdcff) } },
    vertexShader: 'varying float vH; void main(){ vH = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform float uOp; uniform vec3 uCol; varying float vH; void main(){ gl_FragColor = vec4(uCol, uOp * pow(1.0 - vH, 1.6)); }',
  });
  const H = 60;
  // a cone opening upwards; uv.y runs 0 at the top to 1 at the bottom on CylinderGeometry, flipped below
  const geo = new THREE.CylinderGeometry(3.2, 0.25, H, 20, 1, true).translate(0, H / 2, 0);
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Mesh(geo, mat);
    b.rotation.order = 'YXZ';
    b.rotation.y = (i / 4) * Math.PI * 2;
    b.rotation.x = 0.32;
    b.frustumCulled = false;
    b.userData.noOutline = true;
    g.add(b);
  }
  g.userData.tick = (t: number) => {
    mat.uniforms.uOp.value = 0.22 * nightLevel.value;
    g.rotation.y = t * 0.25;
    g.visible = nightLevel.value > 0.02;
  };
  return g;
}

export function buildMonument(o: Extract<Obj, { kind: 'monument' }>): THREE.Group {
  const g = new THREE.Group();
  g.position.set(o.x + 3, 0, o.y + 3);
  const marble = toon('#ece6d8');
  const marble2 = toon('#d4ccb9');
  const gold = toon('#e6b53c', { emissive: 0x3a2400 });
  // stepped octagonal plinth
  for (let i = 0; i < 3; i++) {
    const r = 3.05 - i * 0.28;
    const s = new THREE.Mesh(new THREE.CylinderGeometry(r, r + 0.04, 0.18, 8), i % 2 ? marble : marble2);
    s.position.y = 0.09 + i * 0.18;
    s.rotation.y = Math.PI / 8;
    g.add(s);
  }
  const f = buildFountain();
  f.scale.setScalar(1.22);
  f.position.y = 0.52;
  g.add(f);
  // four golden lamp pillars on the corners of the plinth
  const lampPos: number[] = [];
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const x = Math.sin(a) * 2.75, z = Math.cos(a) * 2.75;
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 2.6, 10), gold);
    p.position.set(x, 0.54 + 1.3, z);
    g.add(p);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 10), new THREE.MeshBasicMaterial({ color: 0xfff0b8 }));
    orb.position.set(x, 3.36, z);
    orb.userData.noOutline = true;
    g.add(orb);
    lampPos.push(x, 3.36, z);
  }
  // the spire: marble, tapering, ringed in gold
  const pts: THREE.Vector2[] = [];
  const base = 2.6;
  for (const [r, y] of [[0, base], [0.62, base], [0.62, base + 0.5], [0.5, base + 0.7], [0.46, 6], [0.4, 8.5], [0.33, SPIRE_TOP], [0, SPIRE_TOP]] as const) pts.push(new THREE.Vector2(r, y));
  g.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 20), marble));
  for (const y of [base + 0.6, 4.6, 6.6, 8.6, 10.2]) {
    const r = 0.46 - (y - base) * 0.016;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r + 0.04, 0.07, 6, 24), gold);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y;
    g.add(ring);
  }
  // a crown at the top that holds the crystal
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.36, 0.55, 16, 1, true), gold);
  (crown.material as THREE.Material).side = THREE.DoubleSide;
  crown.position.y = SPIRE_TOP + 0.2;
  g.add(crown);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const sp = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.55, 6), gold);
    sp.position.set(Math.sin(a) * 0.92, SPIRE_TOP + 0.72, Math.cos(a) * 0.92);
    g.add(sp);
  }
  // the crystal
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(1.0, 0), new THREE.MeshLambertMaterial({ color: 0x9fe7ff, emissive: 0x4a3cff, emissiveIntensity: 0.55, flatShading: true }));
  crystal.scale.set(0.95, 1.7, 0.95);
  crystal.position.y = CRYSTAL_Y;
  g.add(crystal);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow(), color: 0x9fd8ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  halo.scale.setScalar(7);
  halo.position.y = CRYSTAL_Y;
  halo.renderOrder = 5;
  g.add(halo);
  // golden notes circling the spire
  const orbit = new THREE.Group();
  orbit.position.y = 8.2;
  for (let i = 0; i < 6; i++) {
    const n = note(gold);
    const a = (i / 6) * Math.PI * 2;
    n.position.set(Math.sin(a) * 2.2, Math.sin(i * 1.7) * 0.6, Math.cos(a) * 2.2);
    n.rotation.y = a + Math.PI / 2;
    orbit.add(n);
  }
  g.add(orbit);
  const lamps = glowPoints(lampPos, [0xffd98a, 0xffd98a, 0xffd98a, 0xffd98a], 2.6, 0.15);
  g.add(lamps);
  const light = beams();
  light.position.y = CRYSTAL_Y;
  g.add(light);
  outline(g, 0.02);
  shadows(g, true, true);
  g.userData.tick = (t: number) => {
    const night = nightLevel.value;
    crystal.rotation.y = t * 0.6;
    crystal.position.y = CRYSTAL_Y + Math.sin(t * 1.3) * 0.18;
    (crystal.material as THREE.MeshLambertMaterial).emissiveIntensity = 0.45 + night * 0.9;
    halo.position.y = crystal.position.y;
    (halo.material as THREE.SpriteMaterial).opacity = 0.35 + night * 0.65;
    halo.scale.setScalar(6 + night * 5 + Math.sin(t * 2) * 0.4);
    orbit.rotation.y = -t * 0.35;
    for (const n of orbit.children) n.position.y = Math.sin(t * 1.5 + n.id) * 0.45;
    lamps.userData.tick(t);
    light.userData.tick(t);
  };
  return g;
}

// ---------------------------------------------------------------- the royal keep, beyond the north wall

function royalKeep(map: GameMap): THREE.Group | null {
  const c = map.objects.find((o) => o.kind === 'castle') as Extract<Obj, { kind: 'castle' }> | undefined;
  if (!c) return null;
  const g = new THREE.Group();
  const mid = c.x + c.w / 2;
  g.position.set(mid, 0, -11);
  const stone = toon('#ddd6c6');
  const stoneDark = toon('#bfb7a6');
  // a terrace for it all to stand on, and the great hall
  const terrace = new THREE.Mesh(new THREE.BoxGeometry(56, 1.2, 26), stoneDark);
  terrace.position.y = 0.6;
  g.add(terrace);
  const hall = new THREE.Mesh(new THREE.BoxGeometry(30, 11, 12), stone);
  hall.position.set(0, 6.7, 1);
  g.add(hall);
  const hallRoof = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 7.5, 5.5, 4, 1), toon('#4f6fa8'));
  hallRoof.scale.set(2.85, 1, 0.82);
  hallRoof.rotation.y = Math.PI / 4;
  hallRoof.position.set(0, 12.2 + 2.75, 1);
  g.add(hallRoof);
  // the donjon, two great towers either side, and turrets out on the terrace
  const place = (t: THREE.Group, x: number, z: number, y = 1.2) => {
    t.position.set(x, y, z);
    g.add(t);
  };
  place(tower(4.4, 24, 13), 0, -3);
  for (const s of [-1, 1]) {
    place(tower(2.8, 18, 8.5), s * 12, -1);
    place(tower(1.9, 13, 6), s * 21, 5);
    place(tower(1.6, 10.5, 5), s * 24, -6);
    place(tower(1.4, 15, 5.5), s * 6.5, -9);
  }
  // gold spire on the donjon
  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.22, 4, 8), toon('#e6b53c'));
  spire.position.set(0, 1.2 + 24 + 13 + 2.4, -3);
  g.add(spire);
  // long banners down the donjon and the hall
  for (const [x, z, y, h, col] of [[-1.7, -3 + 4.45, 22, 9, '#b71c1c'], [1.7, -3 + 4.45, 22, 9, '#3a5fa8'], [-9, 7.05, 11.5, 6, '#3a5fa8'], [9, 7.05, 11.5, 6, '#b71c1c'], [-4.5, 7.05, 11.5, 6, '#e6b53c'], [4.5, 7.05, 11.5, 6, '#e6b53c']] as const) {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(1.5, h), toon(col));
    b.position.set(x, y - h / 2, z);
    g.add(b);
  }
  // windows: dark by day, warm light at night
  const winMat = new THREE.MeshBasicMaterial({ color: 0x2f2c38 });
  const day = new THREE.Color(0x2f2c38), night = new THREE.Color(0xffc45e);
  const wins: THREE.BufferGeometry[] = [];
  const winPos: number[] = [];
  for (let row = 0; row < 3; row++) for (let i = 0; i < 9; i++) {
    const x = -12 + i * 3, y = 4.2 + row * 3;
    wins.push(new THREE.PlaneGeometry(0.8, 1.6).translate(x, y, 7.03));
    winPos.push(x, y, 7.4);
  }
  for (let row = 0; row < 5; row++) for (let i = 0; i < 7; i++) {
    const a = -0.9 + i * 0.3;
    const r = 4.42, y = 6 + row * 4;
    const pl = new THREE.PlaneGeometry(0.7, 1.5).rotateY(a).translate(Math.sin(a) * r, y + 1.2, -3 + Math.cos(a) * r);
    wins.push(pl);
    winPos.push(Math.sin(a) * (r + 0.4), y + 1.2, -3 + Math.cos(a) * (r + 0.4));
  }
  const w = new THREE.Mesh(mergeAll(wins), winMat);
  w.userData.noOutline = true;
  g.add(w);
  const wg = glowPoints(winPos, winPos.map(() => 0xffb85a), 2.4);
  g.add(wg);
  for (const m of [terrace, hall, hallRoof]) outline(m, 0.03); // not the towers: their geometry is translated, the hull would float
  shadows(g, true, false);
  g.userData.tick = (t: number) => {
    winMat.color.copy(day).lerp(night, nightLevel.value);
    wg.userData.tick(t);
  };
  return g;
}

function mergeAll(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // a tiny merge (no index, positions only): the window planes share one material
  const pos: number[] = [];
  for (const geo of list) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    pos.push(...(g.getAttribute('position').array as Float32Array));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return out;
}

// ---------------------------------------------------------------- festival lights

function festival(map: GameMap): THREE.Group {
  const g = new THREE.Group();
  const pos: number[] = [];
  const cols: number[] = [];
  const wires: number[] = [];
  const lamps = map.objects.filter((o) => o.kind === 'lamp');
  const at = new Set(lamps.map((o) => `${o.x},${o.y}`));
  const TOP = 2.3;
  let k = 0;
  for (const l of lamps) {
    for (const [dx, dy] of [[9, 0], [0, 9]]) {
      if (!at.has(`${l.x + dx},${l.y + dy}`)) continue;
      const a = new THREE.Vector3(l.x + 0.5, TOP, l.y + 0.5), b = new THREE.Vector3(l.x + dx + 0.5, TOP, l.y + dy + 0.5);
      const from = pos.length;
      string(a, b, 0.5, 0.42, pos, cols, k++);
      wireOf(pos, from, a, b, wires);
    }
  }
  // flag poles round the plaza, strung to the spire
  const mon = map.objects.find((o) => o.kind === 'monument');
  if (mon) {
    const cx = mon.x + 3, cz = mon.y + 3;
    const top = new THREE.Vector3(cx, 8.6, cz);
    for (const p of map.objects) {
      if (p.kind !== 'flagpole') continue;
      const pole = new THREE.Group();
      pole.position.set(p.x + 0.5, 0, p.y + 0.5);
      // (meshes placed by position, not by translating the geometry: the outline hull grows from the origin)
      const at = (m: THREE.Mesh, y: number) => (m.position.y = y, pole.add(m));
      at(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 6.4, 8), toon('#e6b53c')), 3.2);
      at(new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 0.3, 8), toon('#bfb7a6')), 0.15);
      at(new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), toon('#e6b53c')), 6.5);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.9).translate(0.52, 0, 0), toon(p.color % 2 ? '#3a5fa8' : '#b71c1c'));
      (flag.material as THREE.Material).side = THREE.DoubleSide;
      flag.position.y = 5.0;
      flag.name = 'flag';
      flag.userData.noOutline = true;
      pole.add(flag);
      outline(pole, 0.015);
      shadows(pole);
      g.add(pole);
      const a = new THREE.Vector3(p.x + 0.5, 6.2, p.y + 0.5);
      const from = pos.length;
      string(a, top, 0.9, 0.42, pos, cols, k++);
      wireOf(pos, from, a, top, wires);
    }
  }
  if (pos.length) g.add(bulbs(pos, cols, wires));
  return g;
}

/** Warm light in the house windows at night: a glow either side of the door, one row per storey. */
function windowLights(map: GameMap): THREE.Points | null {
  const pos: number[] = [];
  for (const o of map.objects) {
    if (o.kind !== 'building' || o.style) continue;
    const face = o.face ?? 0;
    const cx = o.x + o.w / 2, cz = o.y + o.h / 2;
    const along = face === 0 || face === 2 ? o.w : o.h;
    const out = (face === 0 || face === 2 ? o.h : o.w) / 2 + 0.15;
    const [nx, nz] = [[0, 1], [1, 0], [0, -1], [-1, 0]][face];
    const [tx, tz] = [nz, nx];
    for (let f = 0; f < o.floors; f++) {
      for (const s of [-0.3, 0.3]) {
        const d = s * along;
        pos.push(cx + nx * out + tx * d, 1.6 + f * 1.6, cz + nz * out + tz * d);
      }
    }
  }
  if (!pos.length) return null;
  return glowPoints(pos, pos.filter((_, i) => i % 3 === 0).map(() => 0xffb24f), 1.6);
}

/** Everything grand for the town, or null on other maps. */
export function buildGrandTown(map: GameMap): THREE.Group | null {
  if (map.id !== 'town') return null;
  const g = new THREE.Group();
  g.name = 'grand-town';
  const keep = royalKeep(map);
  if (keep) g.add(keep);
  g.add(festival(map));
  const wl = windowLights(map);
  if (wl) g.add(wl);
  return g;
}
