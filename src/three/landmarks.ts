import * as THREE from 'three';
import type { GameMap, Obj } from '../game/maps';
import { boxUV, stoneMat, tower } from './castle';
import { compact } from './batch';
import { PHONE } from './device';
import { Kit, farHaze, farMaterial } from './landmarkKit';

/**
 * Landmarks for every map (2026-12-25), all music-themed and built from code (landmarkKit.ts):
 * - NEAR: one set piece on the map itself (`landmark` objects, placed and blocked by maps.ts)
 * - FAR: one or two giants outside the map, seen over the walls and trees when the camera is low or zoomed in.
 *   They need no tiles, no collision and no bandwidth.
 *
 * Draw order of the giants, so they never fight the map for depth and the fog can stay where it is:
 * sky dome (-100), backdrop ring (-50), ground outside the map (-45), clear depth (-44), giants (-40),
 * clear depth (-39), then the map as usual.
 */

const GOLD = 0xe2b040, STONE = 0xcfc8b8, DARK = 0x4a4652, IRON = 0x34323c, WOOD = 0x7a5232;

// ================================================================== on the map

type Build = (k: Kit) => void;

/** Windmill whose sails are four lute necks. */
const windmill: Build = (k) => {
  k.cyl(0, 0, 0, 3.0, 2.7, 0.6, 0x9a9488, 16);
  k.cyl(0, 0.6, 0, 2.5, 1.7, 7.2, 0xf0e6d2, 16);
  for (const y of [2.6, 5.0]) k.ring(0, y, 0, 2.5 - (y / 7.8) * 0.75, 0.1, WOOD);
  k.cyl(0, 7.8, 0, 2.05, 2.05, 0.3, WOOD, 16);
  k.cone(0, 8.1, 0, 2.25, 2.4, 0xb8442e, 16);
  k.ball(0, 10.6, 0, 0.22, GOLD);
  k.box(0, 0.6, 2.35, 1.3, 2.2, 0.35, WOOD);
  k.box(0, 0.6, 2.5, 0.95, 1.95, 0.2, 0x4e3220);
  for (const [a, y] of [[0.7, 3.2], [-0.7, 3.2], [0, 5.6], [2.2, 4], [-2.2, 4]]) {
    const r = 2.55 - (y / 7.8) * 0.85;
    k.box(Math.sin(a) * r, y - 0.1, Math.cos(a) * r, 0.8, 1.1, 0.12, WOOD, a);
    k.win(Math.sin(a) * (r + 0.09), y, Math.cos(a) * (r + 0.09), 0.56, 0.86, a);
  }
  k.bar([0, 7.4, 1.4], [0, 7.4, 2.7], 0.28, 0.24, WOOD);
  k.moving(0, 7.4, 2.75, (s) => {
    s.ball(0, 0, 0, 0.42, GOLD);
    for (let i = 0; i < 4; i++) s.in(0, 0, 0, () => {
      s.box(0, 0.3, 0, 0.18, 4.9, 0.12, WOOD);
      s.box(0.42, 1.3, -0.04, 0.8, 3.7, 0.05, 0xf7f0de);
      for (let j = 0; j < 5; j++) s.box(0.42, 1.4 + j * 0.85, 0.02, 0.86, 0.06, 0.06, WOOD);
      s.box(0, 5.0, 0, 0.42, 0.62, 0.14, GOLD);
    }, { rz: (i * Math.PI) / 2 });
  }, (g, t) => (g.rotation.z = -t * 0.45));
};

/** Giant glowing mushrooms; `cap` colours. */
const mushrooms = (caps: number[], stem: number, glow: number): Build => (k) => {
  const at: [number, number, number, number][] = [[0, -0.4, 8.2, 2.9], [2.3, 1.3, 4.6, 1.6], [-2.4, 0.9, 5.6, 1.9], [0.7, 2.4, 2.5, 1.0], [-1.0, 2.5, 1.7, 0.75]];
  at.forEach(([x, z, h, r], i) => {
    const lean = (k.rnd() - 0.5) * 0.8;
    k.limb([[x, 0, z], [x + lean * 0.4, h * 0.45, z], [x + lean, h * 0.86, z]], r * 0.24, r * 0.15, stem, 10);
    const cx = x + lean, cy = h * 0.82;
    k.dome(cx, cy, z, r, caps[i % caps.length], 0.72);
    k.cyl(cx, cy - 0.12, z, r * 0.8, r, 0.14, 0xf3e6cf, 18);
    k.as('night', () => k.cyl(cx, cy - 0.16, z, r * 0.6, r * 0.82, 0.04, glow, 18));
    for (let j = 0; j < 7; j++) {
      const a = j * 2.4 + i, e = 0.35 + (j % 3) * 0.28;
      k.ball(cx + Math.sin(a) * Math.cos(e) * r * 0.97, cy + Math.sin(e) * r * 0.7, z + Math.cos(a) * Math.cos(e) * r * 0.97, r * 0.12, 0xfff6e2, 0.6);
    }
    k.halo(cx, cy - 0.4, z, r > 1.5 ? 6 : 3, glow);
  });
};

/** The marsh bell: a giant bronze bell in a mossy timber frame. */
const bellShrine: Build = (k) => {
  k.box(0, 0, 0, 6, 0.4, 5, 0x7f7a6c);
  k.box(0, 0.4, 0, 5.3, 0.35, 4.3, 0x928c7c);
  for (const x of [-2.1, 2.1]) for (const z of [-1.4, 1.4]) k.cyl(x, 0.7, z, 0.26, 0.22, 6.4, 0x5e4430, 10);
  for (const z of [-1.4, 1.4]) k.box(0, 6.6, z, 5.8, 0.35, 0.34, 0x6e5038);
  for (const x of [-2.1, 0, 2.1]) k.box(x, 6.9, 0, 0.32, 0.32, 3.8, 0x6e5038);
  k.roof(0, 7.2, 0, 7.2, 1.9, 5.4, 0x4c6a52);
  k.box(0, 9.0, 0, 7.4, 0.2, 0.3, 0x3a5240);
  for (const x of [-3.5, 3.5]) k.box(x, 8.9, 0, 0.3, 0.8, 0.3, GOLD);
  k.moving(0, 6.7, 0, (b) => {
    b.cyl(0, -0.6, 0, 0.12, 0.12, 0.6, IRON, 8);
    b.put(new THREE.LatheGeometry([[0, 0], [0.55, -0.05], [0.95, -0.45], [1.1, -1.4], [1.25, -2.6], [1.65, -3.3], [1.68, -3.5], [1.45, -3.5]].map(([r, y]) => new THREE.Vector2(r, y)).reverse(), 22), 0xb88a3c, [0, -0.6, 0]);
    b.ring(0, -2.0, 0, 1.14, 0.06, 0x8a6424);
    b.ring(0, -3.5, 0, 1.45, 0.07, 0x8a6424);
    b.ball(0, -4.2, 0, 0.3, IRON);
  }, (g, t) => (g.rotation.z = Math.sin(t * 0.9) * 0.09));
  for (const x of [-2.6, 2.6]) { k.box(x, 4.4, 1.8, 0.5, 0.75, 0.5, 0x6a4a2c); k.as('night', () => k.box(x, 4.5, 1.8, 0.42, 0.55, 0.56, 0xffd070)); k.halo(x, 4.8, 1.8, 5, 0xffc060); }
};

/** Totem of stacked speaker cabinets; stone in the canyon, iron with lava light on the volcano. */
const ampTotem = (body: number, trim: number, cone: number, light: number, always: boolean): Build => (k) => {
  k.rock(0, 0.1, 0, 3.6, 0.9, 3.2, body);
  let y = 0.6;
  [[4.2, 3.4, 0], [3.5, 2.9, 0.12], [2.8, 2.4, -0.1]].forEach(([w, h, ry], i) => {
    k.in(0, y, 0, () => {
      k.box(0, 0, 0, w, h, w * 0.72, body);
      for (const x of [-1, 1]) for (const v of [0, h - 0.3]) k.box((x * (w - 0.24)) / 2, v, w * 0.36, 0.34, 0.32, 0.2, trim);
      const r = h * 0.34;
      for (const side of [1, -1]) k.in(0, h / 2, (side * w * 0.72) / 2, () => {
        const xs = i === 0 ? [-w * 0.24, w * 0.24] : [0];
        for (const x of xs) {
          const q = i === 0 ? r * 0.78 : r;
          k.put(new THREE.CylinderGeometry(q, q, 0.16, 20), trim, [x, 0, 0.05], [Math.PI / 2, 0, 0]);
          k.put(new THREE.CylinderGeometry(q * 0.86, q * 0.3, 0.12, 20), cone, [x, 0, 0.11], [Math.PI / 2, 0, 0]);
          k.as(always ? 'lit' : 'night', () => k.put(new THREE.SphereGeometry(q * 0.3, 12, 8), light, [x, 0, 0.17], [0, 0, 0], [1, 1, 0.5]));
        }
      }, { ry: side < 0 ? Math.PI : 0 });
      k.halo(0, h / 2, w * 0.45, 5, light, always);
    }, { ry });
    y += h;
  });
  for (const x of [-0.95, 0.95]) k.limb([[x * 0.8, y - 0.1, 0], [x * 1.7, y + 0.9, 0], [x * 1.75, y + 2.1, 0.1]], 0.32, 0.05, trim);
};

/** An ice harp with glowing strings. */
const iceHarp: Build = (k) => {
  k.rock(0, 0.1, 0, 3.4, 0.9, 2.5, 0xdfeaf6);
  const ice = 0x9fd4f2, pale = 0xd8f2ff;
  k.crystal(-2.3, 0.3, 0, 0.5, 9.6, ice, 0, 0.05);
  k.limb([[-2.1, 0.7, 0], [0.4, 0.9, 0], [2.7, 2.1, 0]], 0.55, 0.4, ice, 6);
  k.limb([[2.7, 2.1, 0], [2.2, 5.0, 0], [0.4, 7.0, 0], [-1.0, 7.4, 0], [-2.5, 9.0, 0]], 0.42, 0.34, pale, 6);
  k.as('lit', () => {
    for (let i = 0; i < 8; i++) {
      const u = (i + 0.7) / 8;
      const x = -2 + u * 4.3;
      k.bar([x, 1.0 + u * 0.9, 0], [x - 0.35, 7.9 - u * u * 4.2, 0], 0.035, 0.035, 0xb8f4ff, 5);
    }
  });
  for (const [x, z, h, r] of [[-3.0, 0.9, 2.4, 0.45], [-2.4, -1.4, 3.2, 0.5], [2.9, -0.8, 2.8, 0.45], [1.7, 1.4, 1.6, 0.35], [-0.6, 1.6, 1.2, 0.3]]) k.crystal(x, 0, z, r, h, k.rnd() < 0.5 ? ice : pale, (k.rnd() - 0.5) * 0.5, (k.rnd() - 0.5) * 0.5);
  k.halo(0, 4.2, 0, 11, 0x7fdcff, true);
};

/** A giant conch that sings with the tide. */
const conch: Build = (k) => {
  k.ball(0, 0, 0, 3.5, 0xe6cf9a, 0.2);
  const turns = 5;
  k.in(0.4, 2.9, 0, () => {
    for (let i = 0; i <= turns * 9; i++) {
      const u = i / (turns * 9), a = u * turns * Math.PI * 2;
      const r = 1.95 * Math.pow(1 - u, 1.25) + 0.1;
      k.put(new THREE.SphereGeometry(r, 12, 9), i % 9 < 2 ? 0xe88f8a : 0xf6d8c0, [u * 5.6, Math.sin(a) * r * 0.35, Math.cos(a) * r * 0.35]);
      if (i % 4 === 0 && u < 0.7) k.put(new THREE.ConeGeometry(r * 0.24, r * 0.8, 7), 0xfff0dc, [u * 5.6, r * 1.05 + 0.15, 0], [0, 0, -0.35]);
    }
    const lip = [[1.5, -1], [2.5, 1], [2.32, 1], [1.9, 0.2]].map(([x, y]) => new THREE.Vector2(x, y)); // outside up, inside down
    k.put(new THREE.LatheGeometry(lip, 24), 0xf7c0b0, [-1.4, 0, 0], [0, 0, Math.PI / 2]);
    k.put(new THREE.TorusGeometry(2.45, 0.24, 8, 26), 0xfff0dc, [-2.42, 0, 0], [0, Math.PI / 2, 0]);
    k.put(new THREE.CircleGeometry(2.1, 24), 0xc86a70, [-1.99, 0, 0], [0, -Math.PI / 2, 0]);
    k.as('night', () => k.put(new THREE.CircleGeometry(1.1, 20), 0xffb48a, [-2.02, 0, 0], [0, -Math.PI / 2, 0]));
  }, { rz: 0.3, ry: 0.75 });
  k.halo(-1.4, 2.4, 1.6, 7, 0xffa070);
  for (const [x, z] of [[-2.6, 2.0], [2.4, 2.2], [-3.0, -1.6]]) { k.in(x, 0.12, z, () => { for (let i = 0; i < 5; i++) k.bar([0, 0, 0], [Math.sin(i * 1.257) * 0.7, 0, Math.cos(i * 1.257) * 0.7], 0.2, 0.06, 0xf08a4a, 6); }); }
};

/** The bow of a wrecked pirate ship, run aground. */
const wreckBow: Build = (k) => {
  k.ball(0, -0.1, 0, 3.6, 0xd9c08c, 0.18);
  const W = 0x5e4632, L = 0x74583e;
  k.in(-0.4, 0.2, -0.4, () => {
    for (let i = 0; i < 9; i++) {
      // ribs with planks over the first ones: narrow at the stem, open and broken aft
      const x = 3.6 - i * 0.85, w = 0.35 + Math.sin((i / 9) * 1.5) * 2.0, h = 4.1 - i * 0.12;
      for (const s of [-1, 1]) {
        k.limb([[x, 0, 0], [x, 0.7, s * w * 0.75], [x, 2.2, s * w], [x, h, s * w * 0.92]], 0.17, 0.12, W, 6);
        if (i < 7) for (let j = 0; j < 9; j++) {
          if (i > 3 && k.rnd() < 0.18 * (i - 3)) continue; // stove in further aft
          const y = 0.35 + j * 0.42, w2 = 0.35 + Math.sin(((i + 1) / 9) * 1.5) * 2.0;
          const out = Math.min(1, 0.45 + j * 0.13);
          k.bar([x + 0.1, y, s * w * out], [x - 0.95, y, s * w2 * out], 0.25, 0.25, [W, L, 0x684e38][(i * 2 + j) % 3], 4);
        }
      }
    }
    k.limb([[3.7, 0, 0], [4.3, 2.4, 0], [4.7, 4.6, 0], [6.0, 5.8, 0]], 0.24, 0.12, L);
    k.limb([[0.6, 0.6, 0], [0.3, 6.0, 0.2], [-0.2, 9.4, 0.4]], 0.26, 0.14, W);
    k.bar([0.1, 7.2, -2.4], [0.2, 7.0, 2.7], 0.12, 0.09, W);
    k.put(new THREE.PlaneGeometry(4.2, 3.0, 1, 1), 0x2c2a34, [0.05, 5.5, 0.1], [0, Math.PI / 2, 0.05]);
    k.put(new THREE.PlaneGeometry(4.2, 3.0, 1, 1), 0x2c2a34, [0.03, 5.5, 0.1], [0, -Math.PI / 2, -0.05]);
  }, { rz: 0.16, ry: 0.5, rx: -0.12 });
  k.box(-2.6, 0.1, 2.1, 1.1, 0.7, 0.75, WOOD, 0.4);
  k.box(-2.6, 0.8, 2.1, 1.14, 0.2, 0.8, GOLD, 0.4);
  k.as('lit', () => k.ball(2.9, 5.0, 1.6, 0.2, 0x7fffd4));
  k.halo(2.9, 5.0, 1.6, 6, 0x4affc8, true);
};

/** Organ pipes of living crystal. */
const crystalOrgan: Build = (k) => {
  k.rock(0, 0.2, 0, 3.6, 1.1, 2.8, 0x4a4468);
  k.as('lit', () => {
    for (let i = 0; i < 9; i++) {
      const u = (i - 4) / 4;
      k.crystal(u * 2.7, 0.7, -0.3 - Math.abs(u) * 0.5, 0.42, 9.2 - Math.abs(u) * 5.2 + (i % 2) * 0.6, [0x3fd0e8, 0x7a8cff, 0xb07aff][i % 3], 0, -u * 0.1);
    }
  });
  for (let i = 0; i < 9; i++) k.crystal(-3 + k.rnd() * 6, 0.2, 0.7 + k.rnd() * 1.5, 0.22 + k.rnd() * 0.2, 1 + k.rnd() * 1.6, i % 2 ? 0x6a5ab8 : 0x3f8ab0, (k.rnd() - 0.2) * 0.8, (k.rnd() - 0.5) * 0.9);
  k.halo(0, 5.4, 0, 14, 0x6ac8ff, true);
  k.halo(-1.8, 3, 0.4, 7, 0xa07aff, true);
  k.halo(1.8, 3, 0.4, 7, 0xa07aff, true);
};

/** A crooked clock tower whose hands are drumsticks. */
const crookedClock: Build = (k) => {
  const S = 0x5a5464, S2 = 0x6c6676;
  k.box(0, 0, 0, 4.6, 0.7, 4.6, 0x48434f);
  k.in(0, 0.6, 0, () => {
    k.box(0, 0, 0, 3.4, 4.4, 3.4, S);
    k.box(0, 4.4, 0, 3.9, 0.4, 3.9, S2);
    k.in(0, 4.8, 0, () => {
      k.box(0, 0, 0, 3.0, 3.7, 3.0, S);
      k.box(0, 3.7, 0, 3.6, 0.35, 3.6, S2);
      for (let i = 0; i < 4; i++) k.in(0, 1.9, 0, () => {
        k.put(new THREE.CylinderGeometry(1.2, 1.2, 0.14, 24), 0x2a2630, [0, 0, 1.52], [Math.PI / 2, 0, 0]);
        k.as('night', () => k.put(new THREE.CircleGeometry(1.05, 24), 0xffe2a0, [0, 0, 1.61]));
        k.bar([0, 0, 1.66], [0.5, 0.62, 1.66], 0.07, 0.04, 0x2a2018, 6);
        k.bar([0, 0, 1.67], [-0.15, -0.88, 1.67], 0.06, 0.035, 0x2a2018, 6);
      }, { ry: (i * Math.PI) / 2 });
      k.in(0, 4.0, 0, () => {
        k.cone(0, 0, 0, 2.7, 4.6, 0x3a3048, 4);
        k.bar([0, 4.5, 0], [0.35, 5.7, 0], 0.07, 0.03, IRON);
      }, { ry: Math.PI / 4, rz: 0.06 });
    }, { rz: -0.13, ry: 0.12 });
  }, { rz: 0.07 });
  k.box(0.0, 0.7, 1.85, 1.2, 2.2, 0.3, 0x2c2630);
  for (const x of [-1.0, 1.0]) k.win(x, 3.2, 1.86, 0.5, 1.0, 0, 0xb6ff7a);
  k.halo(0, 7.4, 2.2, 8, 0xffd890);
  for (const s of [-1, 1]) k.limb([[s * 2.7, 0, 1.2], [s * 3.0, 2.2, 1.1], [s * 2.5, 3.6, 1.3], [s * 3.2, 4.8, 1.0]], 0.26, 0.05, 0x2e2826, 6);
};

/** A great broken harp, half fallen, in the ruins. */
const brokenHarp: Build = (k) => {
  const S = 0x9a968c, G = 0xb08a3a;
  k.cyl(0, 0, 0, 3.2, 3.0, 0.7, 0x807c72, 8);
  k.cyl(0, 0.7, 0, 2.4, 2.3, 0.6, S, 8);
  k.limb([[-1.7, 1.3, 0], [-1.8, 5.0, 0], [-2.0, 8.2, 0]], 0.42, 0.34, S);
  k.ball(-2.05, 8.6, 0, 0.55, G);
  k.limb([[-1.6, 1.6, 0], [0.6, 1.7, 0], [2.4, 3.0, 0]], 0.6, 0.45, S);
  k.limb([[2.4, 3.0, 0], [2.3, 5.2, 0], [1.6, 6.4, 0]], 0.4, 0.28, G);
  k.limb([[-2.0, 8.2, 0], [-1.0, 7.4, 0], [-0.4, 7.2, 0]], 0.36, 0.26, G);
  for (let i = 0; i < 4; i++) k.bar([-1.3 + i * 0.35, 1.9, 0], [-1.5 + i * 0.32, 7.4 - i * 0.1, 0], 0.03, 0.03, 0xd8d0b0, 5);
  k.limb([[0.4, 1.0, 2.0], [1.7, 0.9, 2.4], [2.9, 0.5, 2.2]], 0.3, 0.24, G);
  for (let i = 0; i < 6; i++) k.rock(-2.6 + k.rnd() * 5.2, 0.2, 1.8 + k.rnd() * 1.4, 0.35, 0.3, 0.35, S);
  k.halo(0, 4.2, 0, 8, 0xc8b0ff);
};

/** A burst war drum with bones round it. */
const boneDrum: Build = (k) => {
  const B = 0xe8dfc8;
  k.in(0, 2.4, 0, () => {
    k.put(new THREE.CylinderGeometry(2.4, 2.4, 2.9, 24, 1, true), 0x7a2a26, [0, 0, 0]);
    k.put(new THREE.CylinderGeometry(2.3, 2.3, 2.8, 24, 1), 0x2a1614, [0, -0.06, 0]);
    for (const y of [-1.45, 1.45]) k.ring(0, y, 0, 2.42, 0.16, 0xb08a4a);
    k.put(new THREE.CylinderGeometry(2.3, 2.3, 0.05, 24, 1, false, 0.7, 4.6), 0xe6d8b4, [0, 1.45, 0]);
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; k.bar([Math.sin(a) * 2.45, -1.4, Math.cos(a) * 2.45], [Math.sin(a + 0.31) * 2.45, 1.4, Math.cos(a + 0.31) * 2.45], 0.05, 0.05, 0xd8c08a, 5); }
  }, { rx: 0.55, rz: 0.2 });
  for (const s of [-1, 1]) {
    k.limb([[s * 3.0, 0, -1.4], [s * 3.6, 2.6, -1.0], [s * 3.0, 5.2, -0.4], [s * 1.6, 6.6, 0]], 0.3, 0.08, B);
    k.limb([[s * 2.8, 0, 1.6], [s * 3.3, 1.6, 1.8], [s * 2.8, 3.2, 1.7]], 0.22, 0.06, B);
  }
  k.bar([-2.2, 0.2, 3.0], [1.6, 0.4, 3.2], 0.14, 0.14, B); // a thigh-bone drumstick
  for (const x of [-2.3, 1.7]) for (const z of [-0.14, 0.14]) k.ball(x, 0.32, 3.1 + z, 0.24, B);
  k.as('lit', () => k.ball(0, 3.4, 0.9, 0.35, 0x8affc0));
  k.halo(0, 3.6, 1.4, 8, 0x5affa8, true);
};

/** A sandstone obelisk with a golden cap and glowing notes cut in it. */
const obelisk: Build = (k) => {
  k.box(0, 0, 0, 1.9, 0.5, 1.9, 0xc89a5c);
  k.put(new THREE.CylinderGeometry(0.62, 0.95, 7.4, 4), 0xe0b878, [0, 4.2, 0], [0, Math.PI / 4, 0], [1, 1, 1], true);
  k.put(new THREE.ConeGeometry(0.64, 1.1, 4), GOLD, [0, 8.45, 0], [0, Math.PI / 4, 0], [1, 1, 1], true);
  for (let i = 0; i < 4; i++) k.in(0, 0, 0, () => {
    for (let j = 0; j < 4; j++) k.as('night', () => {
      const y = 1.7 + j * 1.45, z = 0.67 - y * 0.031;
      k.ball(-0.1, y, z, 0.13, 0xffc860, 0.8, 1, 0.3);
      k.box(0.02, y, z, 0.05, 0.55, 0.05, 0xffc860);
    });
  }, { ry: (i * Math.PI) / 2 });
  k.halo(0, 8.6, 0, 5, 0xffc050);
};

/** The concert stage of the capital: deck, truss, line arrays, a light wall and moving spot lights. Faces +z, 10 x 5. */
const stage: Build = (k) => {
  k.box(0, 0, 0, 10, 1.0, 5, 0x3a3446);
  k.box(0, 1.0, 0, 9.8, 0.1, 4.8, 0x6e4a34);
  for (let i = 0; i < 20; i++) k.as('night', () => k.box(-4.75 + i * 0.5, 0.42, 2.52, 0.3, 0.12, 0.05, i % 2 ? 0xff8fd0 : 0x7fe0ff));
  for (const x of [-3.2, 3.2]) k.box(x, 0, 2.9, 1.3, 0.5, 0.8, 0x4a4458);
  // truss: four towers and a roof grid
  const T = 0xc8ccd4;
  for (const x of [-4.7, 4.7]) for (const z of [-2.2, 2.2]) {
    for (const [a, b] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) k.box(x + a, 0, z + b, 0.07, 7.6, 0.07, T);
    for (let y = 0; y < 9; y++) k.bar([x - 0.18, 0.4 + y * 0.8, z + 0.18], [x + 0.18, 1.2 + y * 0.8, z + 0.18], 0.03, 0.03, T, 4);
  }
  for (const z of [-2.2, 2.2]) for (const y of [7.2, 7.6]) k.box(0, y, z, 9.8, 0.09, 0.09, T);
  for (const x of [-4.7, 0, 4.7]) k.box(x, 7.4, 0, 0.09, 0.09, 4.5, T);
  k.roof(0, 7.7, 0, 10.6, 1.3, 5.6, 0x5a3f9a);
  k.box(0, 6.0, 2.32, 5.4, 1.1, 0.12, 0x2a2438);
  // the name board: a row of golden notes
  for (let i = 0; i < 5; i++) k.as('night', () => { const x = -2 + i; k.ball(x, 6.3, 2.42, 0.17, 0xffd060, 0.8, 1, 0.3); k.box(x + 0.15, 6.3, 2.42, 0.06, 0.62, 0.05, 0xffd060); k.box(x + 0.27, 6.8, 2.42, 0.24, 0.1, 0.05, 0xffd060); });
  // line arrays and wedges
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) k.box(s * 4.0, 6.3 - i * 0.5, 2.0 + i * i * 0.018, 1.0, 0.44, 0.6, 0x17151d, 0, 0, i * 0.05);
  for (const s of [-1, 1]) { k.box(s * 3.9, 1.1, 1.7, 1.2, 1.6, 0.9, 0x1d1a24); for (const y of [1.5, 2.25]) k.put(new THREE.CylinderGeometry(0.34, 0.34, 0.06, 16), 0x4c4a58, [s * 3.9, y, 2.18], [Math.PI / 2, 0, 0]); }
  // the kit on a riser, a keyboard and two mics
  k.box(0, 1.1, -0.7, 2.8, 0.45, 1.9, 0x2a2436);
  k.put(new THREE.CylinderGeometry(0.55, 0.55, 0.6, 18), 0xc8322e, [0, 2.1, -0.35], [Math.PI / 2, 0, 0]);
  k.put(new THREE.CylinderGeometry(0.5, 0.5, 0.05, 18), 0xf4efe0, [0, 2.1, -0.02], [Math.PI / 2, 0, 0]);
  for (const [x, z, r, y] of [[-0.75, -0.2, 0.32, 2.1], [0.78, -0.3, 0.38, 1.95], [-0.32, -0.6, 0.27, 2.75], [0.32, -0.6, 0.27, 2.75]]) k.cyl(x, y, z, r, r, 0.3, 0xc8322e, 14);
  for (const x of [-1.15, 1.15]) { k.cyl(x, 1.55, -0.6, 0.03, 0.03, 1.7, T, 6); k.cyl(x, 3.2, -0.6, 0.48, 0.05, 0.08, GOLD, 16); }
  k.box(-2.5, 1.1, 0.6, 0.1, 0.95, 0.4, IRON); k.box(-2.5, 2.05, 0.6, 1.7, 0.14, 0.5, 0x202028); k.box(-2.5, 2.19, 0.7, 1.6, 0.03, 0.26, 0xffffff);
  for (const x of [0.9, 2.5]) { k.cyl(x, 1.1, 1.6, 0.22, 0.22, 0.05, IRON); k.cyl(x, 1.1, 1.6, 0.03, 0.03, 1.4, IRON, 6); k.ball(x, 2.58, 1.6, 0.1, 0xb8bcc8); }
  // the light wall: equaliser bars that dance
  k.box(0, 1.1, -2.25, 8.2, 4.7, 0.14, 0x15121e);
  for (let i = 0; i < 14; i++) {
    const x = -3.6 + i * 0.555;
    k.moving(x, 1.4, -2.12, (b) => b.as('lit', () => b.box(0, 0, 0, 0.36, 4.0, 0.06, new THREE.Color().setHSL(0.55 + (i / 14) * 0.38, 0.85, 0.6))),
      (g, t) => (g.scale.y = 0.18 + 0.8 * Math.abs(Math.sin(t * (1.7 + (i % 5) * 0.37) + i * 1.3)) * (0.6 + 0.4 * Math.sin(t * 0.9 + i))));
  }
  // spots: bright heads and soft cones that sweep the crowd at night
  for (let i = 0; i < 4; i++) {
    const x = -3.3 + i * 2.2, col = [0xff6ab8, 0x6ad8ff, 0xffd060, 0xa07aff][i];
    k.cyl(x, 6.7, 2.2, 0.2, 0.14, 0.4, 0x1a1820, 10);
    k.as('night', () => k.ball(x, 6.68, 2.2, 0.17, col));
    k.halo(x, 6.6, 2.3, 4, col);
  }
  k.halo(0, 3.6, -1.6, 10, 0x9a7aff);
};

const NEAR: Record<string, Build> = {
  windmill, mushrooms: mushrooms([0xd84a3a, 0xe88a3a, 0xc83a5a], 0xf0e4cc, 0xffc070), bell: bellShrine,
  totem: ampTotem(0xb8764a, 0xe0b070, 0x5a3a2a, 0xffb040, false), irontotem: ampTotem(0x37323a, 0x8a8490, 0x1a161c, 0xff6a1a, true),
  harp: iceHarp, conch, wreck: wreckBow, crystals: crystalOrgan, clock: crookedClock, brokenharp: brokenHarp, bonedrum: boneDrum,
  obelisk, stage,
};

/** The set piece of a `landmark` object, at its place on the map. */
export function buildLandmark(o: Extract<Obj, { kind: 'landmark' }>): THREE.Group | null {
  const b = NEAR[o.id];
  if (!b) return null;
  const k = new Kit(o.x * 131 + o.y * 7 + 5);
  b(k);
  const g = k.build(null);
  g.position.set(o.x + o.w / 2, 0, o.y + o.h / 2);
  return g;
}

// ================================================================== giants outside the map

/** A battlemented round tower with a cone roof and a flag. */
function spireTower(k: Kit, x: number, y: number, z: number, r: number, h: number, wall: number, roof: number, win = 0xffc45e, rows = 3) {
  k.cyl(x, y, z, r * 1.12, r, h, wall, 14);
  k.cyl(x, y + h, z, r, r * 1.25, r * 0.4, wall, 14);
  k.cone(x, y + h + r * 0.4, z, r * 1.45, r * 3.1, roof, 14);
  for (let j = 0; j < rows; j++) for (const a of [-0.7, 0, 0.7]) {
    const v = y + h * (0.3 + (0.6 * j) / rows);
    k.win(x + Math.sin(a) * r * 1.09, v, z + Math.cos(a) * r * 1.09, r * 0.28, r * 0.62, a, win);
  }
}

/** Forest: a tree as tall as a mountain, hung with lanterns. */
const worldTree: Build = (k) => {
  const B = 0x6a4a34, B2 = 0x7d5a3e;
  k.limb([[0, -1, 0], [0.8, 10, 0], [-0.6, 20, 0.5], [0.6, 30, 0]], 6.2, 3.0, B, 12);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    k.limb([[Math.sin(a) * 4.0, 7, Math.cos(a) * 4.0], [Math.sin(a) * 8, 2.6, Math.cos(a) * 8], [Math.sin(a) * 14, -0.5, Math.cos(a) * 14]], 2.0, 0.8, i % 2 ? B : B2, 8);
  }
  const tips: [number, number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const a = i * 0.785 + 0.3, r = 13 + (i % 3) * 4, y = 32 + (i % 4) * 3;
    k.limb([[0, 20 + i, 0], [Math.sin(a) * r * 0.5, y - 5, Math.cos(a) * r * 0.5], [Math.sin(a) * r, y, Math.cos(a) * r]], 1.8, 0.7, B, 8);
    tips.push([Math.sin(a) * r, y, Math.cos(a) * r]);
  }
  const G = [0x3f8a4a, 0x55a552, 0x2f7244, 0x6cba5a];
  tips.forEach(([x, y, z], i) => {
    k.rock(x, y + 3, z, 9.5, 5.4, 9.5, G[i % 4]);
    k.rock(x * 0.7, y + 7, z * 0.7, 7, 4.4, 7, G[(i + 1) % 4]);
    for (let j = 0; j < 3; j++) {
      const lx = x + (k.rnd() - 0.5) * 12, lz = z + (k.rnd() - 0.2) * 9, ly = y - 3 - k.rnd() * 5;
      k.bar([lx, y + 1, lz], [lx, ly, lz], 0.08, 0.08, B, 4);
      k.as('night', () => k.ball(lx, ly, lz, 0.75, 0xffd070));
      k.halo(lx, ly, lz, 12, 0xffc050);
    }
  });
  k.rock(0, 46, 0, 12, 7, 12, G[3]);
  // a door and lit windows in the trunk
  k.as('night', () => { k.put(new THREE.CircleGeometry(1.5, 18), 0xffd890, [0.8, 9, 5.6]); k.put(new THREE.CircleGeometry(1.0, 16), 0xffd890, [-1.6, 15, 4.7]); });
};

/** Marsh: a drowned temple organ, its stone pipes furred with moss. */
const stoneOrgan: Build = (k) => {
  const S = 0x7d8478, M = 0x5f7a52;
  k.box(0, -1, 0, 40, 5, 12, 0x6a7066);
  k.box(0, 4, -1, 34, 5, 9, S);
  k.box(0, 9, -1, 36, 1, 10, M);
  for (let i = 0; i < 15; i++) {
    const u = (i - 7) / 7, h = 30 - Math.pow(Math.abs(u), 1.4) * 17 + (i % 2) * 2;
    const x = u * 15.6;
    k.cyl(x, 10, -1, 1.02, 0.95, h, i % 3 ? S : 0x8f968a, 12);
    k.ring(x, 10 + h, -1, 1.0, 0.2, M);
    k.box(x, 12, -0.05, 0.9, 1.6, 0.3, 0x2c332c);
    if (i % 2 === 0) k.ball(x, 10 + h * 0.6, -0.2, 1.05, M, 1.6);
  }
  for (const s of [-1, 1]) { spireTower(k, s * 20, 0, -1, 2.6, 22, S, 0x4a5c48, 0x9affc0, 3); }
  k.box(0, 1.5, 7, 22, 1.2, 4, S);
  for (let i = 0; i < 18; i++) k.box(-10 + i * 1.18, 2.7, 7.6, 1.05, 0.5, 2.2, i % 7 === 3 ? 0x3a4038 : 0xd8d8c4);
  for (let i = 0; i < 6; i++) { k.as('night', () => k.ball(-12 + i * 4.8, 6 + (i % 2), 4.2, 0.5, 0x8affb0)); k.halo(-12 + i * 4.8, 6 + (i % 2), 4.6, 9, 0x5affa0); }
};

/** Canyon: an electric guitar carved from the rock, as tall as a tower. */
const stoneGuitar: Build = (k) => {
  const R = 0xc07a48, R2 = 0xa8623a, L = 0xe0a468;
  k.rock(0, 0, 0, 22, 6, 13, R2);
  k.rock(-17, 4, -5, 10, 16, 9, R);
  k.rock(18, 3, -6, 9, 12, 9, R);
  k.in(0, 3, 0, () => {
    // body: two bouts and the horns
    k.put(new THREE.CylinderGeometry(7.4, 7.6, 2.8, 26), R, [0, 6, 0], [Math.PI / 2, 0, 0], [1, 1, 0.9]);
    k.put(new THREE.CylinderGeometry(5.7, 5.9, 2.8, 24), R, [0, 13, 0], [Math.PI / 2, 0, 0], [1, 1, 0.95]);
    k.limb([[-4.2, 14, 0], [-5.8, 17.5, 0], [-4.6, 19.6, 0]], 1.9, 0.8, R);
    k.limb([[4.2, 14, 0], [5.6, 16.8, 0], [5.0, 18.2, 0]], 1.8, 0.8, R);
    k.put(new THREE.CylinderGeometry(5.8, 5.8, 0.4, 24), L, [0.6, 9, 1.5], [Math.PI / 2, 0, 0], [0.8, 1, 1.1]);
    for (const y of [7, 11.4]) k.box(0, y, 1.6, 5, 1.5, 0.7, 0x5a3626);
    k.box(0, 3.2, 1.6, 5.4, 1.1, 1.0, GOLD);
    for (const [x, y] of [[4.6, 4.6], [5.1, 6.8]]) k.put(new THREE.CylinderGeometry(0.7, 0.8, 0.9, 12), GOLD, [x, y, 1.8], [Math.PI / 2, 0, 0]);
    k.box(0, 13, 0.5, 2.7, 25, 1.7, R2);
    k.box(0, 13, 1.45, 2.3, 25, 0.25, 0x6a3c28);
    for (let i = 0; i < 12; i++) k.box(0, 15 + i * 1.9, 1.65, 2.4, 0.18, 0.14, L);
    k.box(0, 38, 0.3, 4.2, 6.4, 1.6, R, 0, -0.06);
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) k.put(new THREE.CylinderGeometry(0.6, 0.6, 1.3, 10), GOLD, [s * 2.7, 39.4 + i * 1.8, 0.3], [0, 0, Math.PI / 2]);
    k.as('night', () => { for (let i = 0; i < 6; i++) k.box(-0.95 + i * 0.38, 4, 2.0, 0.09, 34.6, 0.09, 0xffd890); });
    k.halo(0, 20, 3, 30, 0xffa850);
  }, { rz: 0.13, rx: -0.1 });
};

/** Snow: the ice palace. */
const icePalace: Build = (k) => {
  const I = 0xa8d4f0, P = 0xdcefff, D = 0x7fb4de;
  k.rock(0, 0, 0, 27, 11, 17, 0xe8f0fa);
  k.box(0, 8, 0, 26, 9, 10, I);
  for (let i = 0; i < 9; i++) k.crystal(-12 + i * 3, 16, 4.4, 0.9, 4 + (i % 2) * 2, P);
  spireTower(k, 0, 8, -2, 4.4, 24, I, P, 0xbfeaff, 4);
  for (const s of [-1, 1]) {
    spireTower(k, s * 9, 8, -1, 2.8, 17, P, D, 0xbfeaff, 3);
    spireTower(k, s * 15.5, 6, 2, 2.1, 12, I, P, 0xbfeaff, 2);
    k.crystal(s * 21, 2, -2, 2.4, 20, D, 0, -s * 0.16);
    k.crystal(s * 24, 1, 3, 1.7, 13, P, 0.1, -s * 0.3);
  }
  k.put(new THREE.CylinderGeometry(2.6, 2.6, 0.5, 24, 1, false, 0, Math.PI), D, [0, 12.2, 5.1], [Math.PI / 2, Math.PI / 2, 0]);
  k.box(0, 8, 5.1, 5.2, 4.2, 0.5, D);
  for (let i = 0; i < 7; i++) if (i !== 3) k.win(-9 + i * 3, 11, 5.1, 1.1, 3, 0, 0xbfeaff);
  k.win(0, 8.2, 5.5, 2.8, 4.6, 0, 0xe8fbff);
  k.halo(0, 40, 0, 26, 0x8fe0ff);
  k.halo(0, 12, 7, 20, 0x8fe0ff);
};

/** Volcano: the iron keep of metal, walls of amplifiers and rivers of lava. */
const metalFortress: Build = (k) => {
  const S = 0x3a343c, T = 0x57505c;
  k.rock(0, 0, 0, 27, 9, 16, 0x2c2628);
  k.box(0, 6, 0, 30, 12, 10, S);
  for (let i = 0; i < 10; i++) k.cone(-13.5 + i * 3, 18, 4.4, 0.7, 3.4, T, 4);
  k.box(0, 6, -2, 13, 24, 9, S);
  for (let i = 0; i < 4; i++) k.cone(-4.8 + i * 3.2, 30, 2, 0.8, 5, T, 4);
  for (const s of [-1, 1]) {
    k.box(s * 15, 4, 0, 6.6, 24, 8, S);
    k.limb([[s * 15, 28, 0], [s * 18, 33, 0], [s * 16.5, 39, 0]], 2.2, 0.2, T);
    for (let i = 0; i < 3; i++) k.in(s * 15, 8 + i * 6.4, 4.1, () => {
      k.put(new THREE.CylinderGeometry(2.6, 2.6, 0.5, 20), T, [0, 0, 0], [Math.PI / 2, 0, 0]);
      k.put(new THREE.CylinderGeometry(2.2, 0.9, 0.4, 20), 0x181418, [0, 0, 0.3], [Math.PI / 2, 0, 0]);
      k.as('lit', () => k.ball(0, 0, 0.4, 0.9, 0xff7a20, 1, 1, 0.5));
      k.halo(0, 0, 1.2, 11, 0xff5a10, true);
    });
  }
  k.as('lit', () => {
    k.box(0, 0, 5.2, 4.6, 12, 0.5, 0xff6a14);
    k.box(0, 0, 5.5, 2.4, 11, 0.4, 0xffc040);
    for (const x of [-8.6, 8.6]) k.box(x, 0, 5.3, 1.6, 14, 0.4, 0xff5a10);
    for (let i = 0; i < 3; i++) k.box(-3.6 + i * 3.6, 21, 2.6, 1.3, 4.4, 0.3, 0xffa030);
  });
  k.box(0, 12, 5.4, 7, 1.6, 1.4, T);
  k.halo(0, 5, 7, 24, 0xff6a20, true);
  k.halo(0, 24, 4, 16, 0xff8a30, true);
};

/** Inferno: a horned skull the size of a hill, lava running from its mouth. */
const demonSkull: Build = (k) => {
  const B = 0x4a2e2a, B2 = 0x5e3c34, H = 0x2a1a1c;
  k.rock(0, 0, -4, 28, 9, 16, 0x241614);
  k.ball(0, 21, -2, 12.5, B, 0.92, 1.05, 0.95);
  k.rock(0, 13.4, 5.2, 7.2, 3.6, 5, B2);
  for (const s of [-1, 1]) {
    k.rock(s * 7.4, 14.4, 4, 4.4, 3.6, 4.6, B2);
    k.bar([s * 9.5, 24.5, 8.6], [s * 1.6, 21.4, 10.8], 1.9, 1.5, B2, 7);
    k.ball(s * 5.3, 19.4, 7.4, 3.5, 0x120a0a);
    k.as('lit', () => k.ball(s * 5.3, 19.2, 10.1, 1.5, 0xff5a18));
    k.halo(s * 5.3, 19.2, 12, 16, 0xff4a10, true);
    k.limb([[s * 9, 28, -1], [s * 17, 33, -1], [s * 20, 41, 0], [s * 15.5, 48, 2]], 3.4, 0.3, H, 10);
    for (let i = 1; i < 5; i++) k.ring(s * (9 + i * 1.7), 28 + i * 1.2, -1, 3.3 - i * 0.3, 0.3, B, [0, Math.PI / 2, 0]);
  }
  k.cone(0, 14.6, 9.4, 1.5, 3, 0x120a0a, 3);
  for (let i = 0; i < 7; i++) k.cone(-4.5 + i * 1.5, 9.4, 9 - Math.abs(i - 3) * 0.5, 0.75, 2.6, 0xd8c8b0, 6);
  k.as('lit', () => {
    k.box(0, 0, 7.6, 8.4, 10.8, 0.8, 0xff6414);
    k.box(0.6, 0, 8.2, 4, 10.4, 0.5, 0xffb83a);
  });
  k.box(0, 5.2, 8.8, 12, 2.4, 2.4, B);
  k.halo(0, 7, 11, 28, 0xff5a10, true);
};

/** Beach: the lighthouse on its rock, two beams turning at night. */
const lighthouse: Build = (k) => {
  k.rock(0, -1, 0, 17, 7, 13, 0x8a7a68);
  k.rock(9, -1, 5, 7, 4, 6, 0x9a8a76);
  for (let i = 0; i < 6; i++) k.cyl(0, 5 + i * 5, 0, 4.4 - i * 0.36, 4.04 - i * 0.36, 5, i % 2 ? 0xe04a3a : 0xfaf4e8, 20);
  k.cyl(0, 35, 0, 3.4, 3.4, 0.7, IRON, 20);
  k.ring(0, 37, 0, 3.3, 0.12, IRON);
  for (let i = 0; i < 12; i++) k.cyl(Math.sin(i * 0.5236) * 3.3, 35.7, Math.cos(i * 0.5236) * 3.3, 0.08, 0.08, 1.4, IRON, 5);
  k.as('lit', () => k.cyl(0, 35.8, 0, 1.6, 1.6, 3.6, 0xfff2b0, 14));
  k.cone(0, 39.4, 0, 2.5, 2.6, 0xe04a3a, 16);
  k.ball(0, 42.2, 0, 0.4, GOLD);
  k.box(-8, 4, 3, 7, 4, 5, 0xfaf4e8);
  k.roof(-8, 8, 3, 7.8, 2.8, 6, 0x3a6a9a);
  for (const x of [-10, -8, -6]) k.win(x, 5.4, 5.6, 1, 1.4);
  for (const y of [12, 20, 28]) k.win(0, y, 4.45 - y * 0.055, 1, 1.8);
  k.halo(0, 37.5, 0, 26, 0xfff0a8, true);
};

/** Cove: a ghost galleon on the rocks, held by something with a lot of arms. */
const galleon: Build = (k) => {
  const W = 0x4e3c30, L = 0x66503e;
  for (let i = 0; i < 5; i++) k.rock(-20 + i * 10, -1, 5 + (i % 2) * 3, 5, 3.4, 4, 0x4e5660);
  k.in(0, 1, 0, () => {
    k.put(new THREE.CylinderGeometry(5.4, 3.0, 9, 20), W, [0, 4.5, 0], [0, 0, 0], [3.3, 1, 1]);
    for (const y of [3.4, 6.2, 8.8]) k.put(new THREE.TorusGeometry(1, 0.06, 6, 30), GOLD, [0, y, 0], [Math.PI / 2, 0, 0], [3.3 * (3.0 + (y / 9) * 2.4), 3.0 + (y / 9) * 2.4, 4]);
    k.box(-13, 8.4, 0, 9, 6.4, 8.4, L);
    k.box(-14, 14.8, 0, 7, 0.6, 9, W);
    k.bar([15, 9, 0], [27, 14, 0], 0.8, 0.3, W);
    for (let i = 0; i < 4; i++) { k.box(-16.2 + i * 2.2, 10.4, 4.1, 1.3, 1.9, 0.5, W); k.win(-16.2 + i * 2.2, 10.6, 4.55, 1, 1.5, 0, 0x7affd0); }
    for (let i = 0; i < 6; i++) k.win(-6 + i * 3.4, 4.8, 4.4 - Math.abs(i - 2) * 0.25, 0.9, 0.9, 0, 0x7affd0);
    for (const [x, h] of [[-10, 24], [0, 31], [10, 25]]) {
      k.bar([x, 7, 0], [x + 0.6, h + 6, 0], 0.7, 0.35, W);
      for (let j = 0; j < 3; j++) {
        const y = 13 + j * (h - 10) / 2.6, w = 13 - j * 3;
        k.bar([x - w / 2, y + 5, 0.2], [x + w / 2, y + 5, 0.2], 0.25, 0.25, W, 6);
        k.box(x, y - 0.4, 0.2, w * (0.82 + k.rnd() * 0.1), 5 - k.rnd(), 0.14, j % 2 ? 0x6a7280 : 0x5a6270, 0, (k.rnd() - 0.5) * 0.1);
      }
    }
  }, { rz: 0.12 });
  for (const [x, z, h, d] of [[-24, 6, 20, 1], [19, 7, 25, -1], [27, 0, 16, -1], [-12, 9, 14, 1]]) k.limb([[x, -1, z], [x - d * 2, h * 0.4, z], [x + d * 0.5, h * 0.75, z], [x + d * 5, h, z], [x + d * 8, h * 0.88, z], [x + d * 7, h * 0.76, z]], 2.1, 0.45, 0x8a3a5a, 10);
  k.halo(-13, 11.5, 6, 16, 0x3affc0);
  k.halo(3, 5.5, 6, 14, 0x3affc0);
};

/** Cave: a heart of crystal behind the rock walls. */
const crystalHeart: Build = (k) => {
  k.rock(0, 0, 0, 25, 8, 13, 0x3a3456);
  k.as('lit', () => {
    k.crystal(0, 3, 0, 4.4, 38, 0x4fc8ee);
    for (const [x, z, r, h, tilt, c] of [[-7, 1, 3, 28, 0.2, 0x7a86f8], [7.5, 1, 3.2, 30, -0.2, 0xa878f8], [-13, 2, 2.3, 20, 0.38, 0x3fb8d8], [14, 2, 2.3, 21, -0.4, 0x6a90ff], [-4, 5, 1.8, 15, 0.12, 0xb890ff], [5, 5.5, 1.7, 14, -0.15, 0x5fe0f0], [-19, 1, 1.6, 12, 0.6, 0x9a78ff], [20, 1, 1.6, 13, -0.62, 0x4fd0e8]] as const) k.crystal(x, 2, z, r, h, c, 0.05, tilt);
  });
  k.halo(0, 22, 4, 60, 0x58c0ff, true);
  k.halo(-10, 12, 5, 34, 0x9a7aff, true);
  k.halo(11, 12, 5, 34, 0x9a7aff, true);
};

/** Dead forest: the mansion on the crag, every window lit. */
const mansion: Build = (k) => {
  const W = 0x4c4658, T = 0x2c2636, L = 0xffc84a;
  k.rock(0, 0, 0, 25, 11, 15, 0x3a3634);
  k.rock(-14, 3, 3, 10, 8, 8, 0x443f3c);
  k.box(0, 9, 0, 22, 11, 9, W);
  k.roof(0, 20, 0, 23.4, 6.5, 11, T);
  for (const x of [-7, 0, 7]) { k.box(x, 21, 4, 3, 2.6, 2.6, W); k.roof(x, 23.6, 4, 3, 2.4, 3.6, T, Math.PI / 2); k.win(x, 21.6, 5.4, 1.3, 1.7, 0, L); }
  k.box(-13, 8, 1, 6, 21, 6, W);
  k.cone(-13, 29, 1, 5.2, 11, T, 4);
  k.box(12.6, 8, -1, 5, 16, 5, W);
  k.cone(12.6, 24, -1, 4.5, 8.5, T, 4);
  k.put(new THREE.CylinderGeometry(1.9, 1.9, 0.4, 20), T, [-13, 25, 4.1], [Math.PI / 2, 0, 0]);
  k.as('night', () => k.put(new THREE.CircleGeometry(1.6, 20), 0xffe9a0, [-13, 25, 4.5]));
  for (let r = 0; r < 2; r++) for (let i = 0; i < 7; i++) if (!(r === 0 && i === 3)) k.win(-9 + i * 3, 11 + r * 4.6, 4.75, 1.3, 2.4, 0, L);
  for (const y of [12, 17]) { k.win(-13, y, 4.25, 1.4, 2.6, 0, L); k.win(12.6, y, 1.75, 1.2, 2.4, 0, L); }
  k.box(0, 9, 5, 4.4, 5, 1.4, T);
  k.win(0, 9.1, 5.95, 2.2, 3.8, 0, 0xff9a3a);
  for (const x of [-21, 21]) k.limb([[x, 0, 2], [x * 0.98, 9, 2], [x * 1.12, 16, 3], [x * 0.95, 22, 2]], 1.6, 0.25, 0x241e1c);
  for (const x of [-21, 21]) for (let i = 0; i < 3; i++) k.limb([[x, 9 + i * 3, 2], [x + (i % 2 ? 5 : -5), 13 + i * 3, 3]], 0.7, 0.12, 0x241e1c, 6);
  k.halo(0, 15, 7, 38, 0xffa840);
  k.halo(-13, 25, 6, 16, 0xffe090);
  // bats wheeling round the tower
  k.moving(-13, 33, 0, (b) => { for (let i = 0; i < 7; i++) { const a = i * 0.9, r = 9 + (i % 3) * 3; for (const s of [-1, 1]) b.in(Math.sin(a) * r, (i % 4) * 1.6, Math.cos(a) * r, () => b.box(s * 0.75, 0, 0, 1.5, 0.12, 0.7, 0x14101a, 0, s * 0.45)); } }, (g, t) => { g.rotation.y = t * 0.5; g.position.y = 33 + Math.sin(t * 1.7) * 1.2; });
};

/** Ruins: what is left of the opera house, three storeys of arches. */
const operaRuin: Build = (k) => {
  const S = 0x8a8478, S2 = 0x9c9688;
  const R = 30;
  k.in(0, 0, -R + 6, () => {
    for (let i = 0; i < 15; i++) {
      const a = -1.12 + i * 0.16, gone = [3, 3, 3, 2, 3, 3, 3, 3, 3, 2, 2, 3, 1, 2, 1][i];
      for (let f = 0; f < gone; f++) k.in(Math.sin(a) * R, f * 9, Math.cos(a) * R, () => {
        for (const x of [-1.95, 1.95]) k.box(x, 0, 0, 1.0, 9, 2.6, f % 2 ? S : S2);
        k.box(0, 7.6, 0, 4.9, 1.5, 3, S2);
        k.ring(0, 5.6, 0.3, 1.5, 0.4, S, [0, 0, 0], Math.PI);
        k.box(0, 0, -1.2, 3.2, 7.6, 0.3, 0x3c3842);
        if (f && i % 3 === 0) k.win(0, 1.4, -0.9, 1.8, 4, 0, 0xb89aff);
      }, { ry: a });
    }
    for (let i = 0; i < 14; i++) { const a = -1.3 + k.rnd() * 2.6; k.rock(Math.sin(a) * (R + 4), 0.4, Math.cos(a) * (R + 4), 1.4 + k.rnd() * 1.6, 1.4, 1.6, S); }
  });
  // two muses either side of the stage door, one without a head
  for (const s of [-1, 1]) k.in(s * 9, 0, 9, () => {
    k.box(0, 0, 0, 4, 4, 4, S2);
    k.cyl(0, 4, 0, 1.9, 1.1, 8, 0xaaa496, 10);
    k.ball(0, 12.4, 0, 1.5, 0xaaa496, 1.1);
    if (s < 0) k.ball(0, 15, 0, 1.05, 0xaaa496, 1.2);
    k.limb([[1.2, 12.6, 0], [2.6, 14.6, 0.8], [1.8, 17, 1.2]], 0.55, 0.35, 0xaaa496);
  });
  k.halo(0, 12, 8, 34, 0x9a7aff);
};

/** Ghost town: a dragon's skeleton across the hills. */
const dragonBones: Build = (k) => {
  const B = 0xe2d8c0, B2 = 0xcfc3a8;
  const spine: [number, number, number][] = [[-34, 2, -2], [-26, 6, -3], [-17, 13, -3], [-7, 17, -2], [3, 17, 0], [12, 15, 2], [19, 17, 4], [24, 22, 6]];
  k.limb(spine, 0.8, 1.5, B, 8);
  for (let i = 0; i < 22; i++) {
    const u = (i / 21) * (spine.length - 1), a = Math.min(spine.length - 2, Math.floor(u)), f = u - a;
    const p = spine[a].map((v, j) => v + (spine[a + 1][j] - v) * f);
    k.cone(p[0], p[1] + 0.6, p[2], 0.6, 2.6, B2, 5);
    if (i > 7 && i < 17) for (const s of [-1, 1]) k.limb([[p[0], p[1], p[2]], [p[0], p[1] - 2, p[2] + s * 5.4], [p[0] + 0.6, p[1] * 0.42, p[2] + s * 6.6], [p[0] + 1.4, 0.4, p[2] + s * 4]], 0.62, 0.22, B, 7);
  }
  // the skull
  k.in(27, 23, 8, () => {
    k.ball(0, 0, 0, 3.4, B, 0.85, 1.1, 0.95);
    k.box(5, -2.2, 0, 7.5, 2.4, 3.4, B, 0, -0.1);
    k.box(4.6, -5.6, 0, 7, 1.2, 3, B2, 0, -0.36);
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) k.cone(2.6 + i * 1.1, -3.2, s * 1.5, 0.28, 1.3, 0xf4ecd8, 5);
    for (const s of [-1, 1]) { k.limb([[-1.6, 1.8, s * 1.8], [-6, 5, s * 3], [-10, 5.6, s * 3.4]], 0.9, 0.12, B2); k.ball(1.4, 0.6, s * 2.7, 1.0, 0x1a1420); k.as('lit', () => k.ball(1.6, 0.6, s * 3.3, 0.5, 0x7affb0)); k.halo(1.8, 0.6, s * 3.6, 10, 0x4aff9a, true); }
  }, { ry: -0.75 });
  for (const s of [-1, 1]) { k.limb([[12, 14, s * 2], [6, 25, s * 8 - 4], [-4, 33, s * 12 - 6], [-22, 24, s * 12 - 6]], 1.0, 0.25, B); for (const [x, y] of [[-14, 13], [-3, 11], [7, 8]]) k.limb([[-4, 33, s * 12 - 6], [x, y, s * 14 - 6]], 0.4, 0.12, B2, 6); }
  k.rock(-4, -1, -3, 34, 3, 12, 0x57544c);
};

/** Abyss: the gate of the end, a red moon-disc between two scythe blades. */
const abyssGate: Build = (k) => {
  const O = 0x2a1826, O2 = 0x3c2234;
  k.rock(0, 0, 0, 26, 7, 13, 0x1c1018);
  for (let i = 0; i < 4; i++) k.box(0, 3 + i * 1.1, 8 - i * 1.6, 16 - i * 2, 1.2, 2, O2);
  for (const s of [-1, 1]) {
    k.limb([[s * 11, 0, 0], [s * 12.5, 14, 0], [s * 10.6, 30, 0]], 2.8, 1.7, O, 6);
    // the blade: a long curve over the gate
    k.limb([[s * 10.6, 30, 0], [s * 15, 37, 0], [s * 12, 43, 0], [s * 4, 46, 0], [s * -3, 42.5, 0]], 2.0, 0.15, 0x9a8fa4, 5);
    for (let i = 0; i < 5; i++) { k.cone(s * 14.6, 4 + i * 5, 0.5, 0.8, 4, O2, 4); k.as('lit', () => k.ball(s * 11.6, 5 + i * 5, 2.8 - i * 0.15, 0.5, 0xff2a4a)); }
    k.limb([[s * 19, 0, 3], [s * 21, 12, 3], [s * 18, 22, 4]], 1.9, 0.1, O, 5);
    k.limb([[s * 25, 0, 0], [s * 27, 8, 0], [s * 24.5, 15, 1]], 1.6, 0.1, O2, 5);
  }
  k.as('lit', () => {
    k.put(new THREE.CircleGeometry(8.2, 36), 0xd8102e, [0, 18, -0.6]);
    k.put(new THREE.CircleGeometry(5.8, 32), 0xff3a4a, [0, 18, -0.2]);
    k.put(new THREE.CircleGeometry(2.8, 28), 0xffb0a0, [0, 18, 0.2]);
  });
  k.ring(0, 18, 0, 8.6, 0.7, O2, [0, 0, 0]);
  k.moving(0, 18, 0.8, (r) => { r.as('lit', () => { for (let i = 0; i < 12; i++) r.in(0, 0, 0, () => r.cone(0, 6.6, 0, 0.35, 1.4, 0x3a0010, 4), { rz: (i * Math.PI) / 6 }); }); }, (g, t) => (g.rotation.z = t * 0.12));
  k.halo(0, 18, 3, 56, 0xff1a3a, true);
};

/** Desert: the temple of the great drum between two seated giants. */
const drumTemple: Build = (k) => {
  const S = 0xdcae70, S2 = 0xc89656, S3 = 0xeac48c;
  for (let i = 0; i < 6; i++) k.box(0, i * 3.6, -4, 46 - i * 6.6, 3.7, 24 - i * 2.8, i % 2 ? S : S2);
  for (let i = 0; i < 12; i++) k.box(0, i * 1.8, 11 - i * 1.15, 7, 1.9, 2.4, S3);
  k.put(new THREE.CylinderGeometry(7.4, 7.4, 6, 30), 0xa8342a, [0, 30, -4], [Math.PI / 2, 0, 0]);
  for (const z of [-7, -1]) k.put(new THREE.TorusGeometry(7.4, 0.7, 8, 34), GOLD, [0, 30, z]);
  k.put(new THREE.CylinderGeometry(6.9, 6.9, 0.3, 30), 0xf6e6c0, [0, 30, -0.8], [Math.PI / 2, 0, 0]);
  k.put(new THREE.CylinderGeometry(2.4, 2.4, 0.2, 24), GOLD, [0, 30, -0.55], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 12; i++) k.in(0, 30, -4, () => k.cone(0, 8, 0, 0.9, 3.2, GOLD, 4), { rz: (i * Math.PI) / 6 });
  // the drummers
  for (const s of [-1, 1]) k.in(s * 25, 0, 6, () => {
    k.box(0, 0, 0, 10, 8, 9, S2);
    k.box(0, 8, -2.6, 9, 11, 3, S2);
    k.box(0, 8, 0, 7.4, 9, 4.6, S);
    for (const x of [-2.1, 2.1]) { k.box(x, 7, 3, 2.9, 3, 6, S3); k.box(x, 0, 5.8, 2.7, 8.6, 2.6, S3); k.limb([[x * 2.1, 16, 0], [x * 2.3, 12, 1.4], [x * 1.0, 10.6, 5]], 1.3, 0.9, S); }
    k.ball(0, 20.4, 0, 2.9, S3, 1.1);
    k.box(0, 17.6, -0.6, 7, 5.4, 2.2, GOLD);
    k.box(0, 22.4, 0, 5.4, 1.4, 4.6, GOLD);
    k.cyl(0, 10, 4.6, 2.2, 2.2, 2, 0xa8342a, 16);
    for (const x of [-1, 1]) k.as('night', () => k.ball(x, 20.8, 2.8, 0.36, 0xffd070));
  }, { ry: -s * 0.3 });
  for (const x of [-15, -8, 8, 15]) { k.cyl(x, 0, 14, 1.1, 0.8, 5, S2, 10); k.as('night', () => k.cone(x, 5, 14, 0.9, 2.6, 0xff9a30, 8)); k.halo(x, 6.4, 14, 13, 0xff8a28); }
  k.halo(0, 30, 2, 34, 0xffb040);
};

/** Magic town: a floating citadel with a staircase of piano keys. */
const skyCitadel: Build = (k) => {
  k.moving(0, 24, 0, (c) => {
    const W = 0xd8ccf0, R = 0x6a4ac0;
    c.put(new THREE.ConeGeometry(17, 20, 11, 4), 0x6e6488, [0, -10, 0], [Math.PI, 0, 0], [1, 1, 0.8], true);
    c.cyl(0, -0.6, 0, 16.6, 17.4, 1.6, 0x6fae62, 11);
    for (let i = 0; i < 9; i++) c.rock(Math.sin(i * 0.7) * 14, 1.6, Math.cos(i * 0.7) * 10.5, 2, 1.8, 2, 0x4f9a56);
    c.box(0, 1, 0, 15, 8, 8, W);
    c.roof(0, 9, 0, 16, 4.6, 9.4, R);
    spireTower(c, 0, 1, -2, 3.4, 21, W, R, 0xffd890, 4);
    for (const s of [-1, 1]) { spireTower(c, s * 8, 1, 1, 2.3, 13, 0xe6dcf8, R, 0xffd890, 3); spireTower(c, s * 12.6, 1, 3, 1.5, 7.5, W, 0x8a64d8, 0xffd890, 2); }
    for (let i = 0; i < 5; i++) c.win(-5.6 + i * 2.8, 3.4, 4.1, 1.2, 3, 0, 0xffd890);
    for (const [x, z, h] of [[-7, 4, 8], [4, 6, 10], [9, -3, 7]]) c.crystal(x, -13, z, 1.1, h, 0xa884ff);
    c.halo(0, 8, 6, 34, 0xffc878);
    c.halo(0, -10, 0, 34, 0x9a6aff, true);
  }, (g, t) => (g.position.y = 24 + Math.sin(t * 0.5) * 0.9));
  // the keys climb from the ground to the citadel
  for (let i = 0; i < 26; i++) {
    const u = i / 25, a = -0.4 + u * 3.6;
    k.in(Math.sin(a) * 21, 1 + u * 22, Math.cos(a) * 17, () => { k.box(0, 0, 0, 2.2, 0.5, 5, 0xfaf6ff); if (i % 7 !== 2 && i % 7 !== 6) k.box(1.15, 0.5, -0.9, 1.1, 0.45, 3, 0x2a2238); }, { ry: a });
  }
  k.moving(0, 26, 0, (o) => { o.as('lit', () => { for (let i = 0; i < 8; i++) o.crystal(Math.sin(i * 0.785) * 25, (i % 3) * 3 - 3, Math.cos(i * 0.785) * 25, 0.8, 3.4, i % 2 ? 0xc8a0ff : 0x7fe0ff); }); }, (g, t) => (g.rotation.y = t * 0.13));
};

/** Field: hot-air balloons, drums and all, drifting at anchor. */
const balloons: Build = (k) => {
  ([[-14, 24, 0, 1, 0xe05a4a, 0xfbeed0], [6, 34, -8, 1.25, 0x3f86c8, 0xffd86a], [21, 21, 4, 0.85, 0x8a5ac8, 0xffb8d8], [-32, 33, -10, 0.8, 0x4aa86a, 0xfff2c0]] as const).forEach(([x, y, z, s, a, b], n) => k.moving(x, y, z, (c) => c.in(0, 0, 0, () => {
    for (let i = 0; i < 12; i++) c.put(new THREE.SphereGeometry(6, 4, 12, (i / 12) * Math.PI * 2, Math.PI / 6, 0, Math.PI * 0.8), i % 2 ? a : b, [0, 6, 0], [0, 0, 0], [1, 1.12, 1]);
    c.cyl(0, -0.6, 0, 1.6, 3.4, 1.4, a, 16);
    for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) c.bar([u * 1.1, -3.8, v * 1.1], [u * 1.6, -0.4, v * 1.6], 0.06, 0.06, WOOD, 4);
    c.cyl(0, -5.6, 0, 1.4, 1.7, 1.9, 0x9a6a3a, 14);
    c.ring(0, -3.7, 0, 1.7, 0.16, WOOD);
    c.as('night', () => c.ball(0, -1.6, 0, 0.6, 0xffb040));
    c.halo(0, 3, 0, 22, 0xffa040);
  }, { s }), (g, t) => { g.position.y = y + Math.sin(t * 0.35 + n * 2) * 1.6; g.position.x = x + Math.sin(t * 0.13 + n) * 3; }));
};

/** The capital's airship, circling far over the town. */
const airship: Build = (k) => {
  k.moving(0, 40, 0, (s) => {
    s.in(62, 0, 0, () => {
      s.put(new THREE.SphereGeometry(1, 22, 14), 0xf0e2c4, [0, 0, 0], [0, 0, 0], [3.4, 3.4, 9.5]);
      for (const z of [-5, 0, 5]) s.put(new THREE.TorusGeometry(3.45 * Math.sqrt(1 - (z / 9.5) ** 2), 0.14, 6, 26), GOLD, [0, 0, z]);
      for (let i = 0; i < 4; i++) s.in(0, 0, 0, () => s.put(new THREE.BoxGeometry(0.2, 3.4, 3), 0xb8442e, [0, 3, 8]), { rz: (i * Math.PI) / 2 });
      s.box(0, -5.4, 0, 1.9, 1.7, 5.4, WOOD);
      for (const z of [-1.6, 0, 1.6]) for (const x of [-1, 1]) s.win(x, -5, z, 0.7, 0.8, (x * Math.PI) / 2);
      for (const z of [-2, 2]) s.bar([0, -3.8, z], [0, -2.8, z], 0.1, 0.1, IRON, 5);
      s.halo(0, -4.6, 0, 12, 0xffc870);
    });
  }, (g, t) => { g.rotation.y = -t * 0.035; g.position.y = 40 + Math.sin(t * 0.4) * 1.2; });
};

/** Arena: stands all round, packed with people, flags on the rim. Built round the arena's own centre. */
const stands = (N: number): Build => (k) => {
  const cols = [0xd84a4a, 0x4a7ad8, 0xe8b840, 0x4aa868, 0x9a5ac8, 0xf0ece0];
  for (let i = 0; i < 4; i++) k.in(0, 0, 0, () => {
    for (let r = 0; r < 6; r++) {
      const z = -N / 2 - 3 - r * 2.4, y = 2.4 + r * 1.7, w = N + 4 + r * 4.8;
      k.box(0, 0, z, w, y, 2.4, r % 2 ? 0xc89a68 : 0xb88858);
      const step = PHONE ? 2.6 : 1.5;
      for (let x = -w / 2 + 1; x < w / 2 - 1; x += step) if (k.rnd() < 0.8) {
        k.box(x + k.rnd() * 0.5, y, z, 0.75, 1.0, 0.5, cols[Math.floor(k.rnd() * cols.length)]);
        k.box(x + k.rnd() * 0.4, y + 1.0, z, 0.42, 0.44, 0.42, 0xf0c8a0);
      }
    }
    for (let x = -N / 2; x <= N / 2; x += 12) { k.cyl(x, 10, -N / 2 - 17.6, 0.18, 0.14, 9, WOOD, 6); k.box(x + 1.5, 15.6, -N / 2 - 17.6, 3, 3, 0.1, cols[Math.abs(Math.round(x / 12)) % 5]); }
  }, { ry: (i * Math.PI) / 2 });
};

/** The capital: the royal keep behind the north wall, in the same stone as the town's castle. */
function royalKeep(haze: number): THREE.Group {
  const g = new THREE.Group();
  const stone = farMaterial(stoneMat(), haze, 0.3);
  const block = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(boxUV(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z)), stone);
    g.add(m);
  };
  block(60, 2, 28, 0, -0.6, 0);
  block(32, 12, 12, 0, 1.4, 1);
  block(44, 6.5, 9, 0, 1.4, 4);
  for (let i = 0; i < 17; i++) block(1.2, 1, 1, -16 + i * 2, 13.4, 6.6);
  for (let i = 0; i < 23; i++) if (Math.abs(i - 11) > 8) block(1.2, 0.9, 1, -22 + i * 2, 7.9, 8);
  const seen = new Map<THREE.Material, THREE.Material>();
  const place = (t: THREE.Group, x: number, z: number, y = 1.2) => {
    t.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const one = (q: THREE.Material) => seen.get(q) ?? seen.set(q, farMaterial(q.clone(), haze, 0.3)).get(q)!;
      m.material = Array.isArray(m.material) ? m.material.map(one) : one(m.material);
    });
    t.position.set(x, y, z);
    g.add(t);
  };
  place(tower(4.6, 26, 14), 0, -3);
  for (const s of [-1, 1]) {
    place(tower(2.9, 19, 9), s * 12.5, -1);
    place(tower(2.0, 13, 6.5), s * 21.5, 6);
    place(tower(1.7, 10.5, 5.5), s * 27, -4);
    place(tower(1.5, 23, 6), s * 6.6, -8);
    place(tower(1.3, 12.5, 4.6), s * 16, 6.5);
  }
  const k = new Kit(77);
  const ROOF = 0x4f6fa8;
  k.roof(0, 13.6, 0.4, 33, 6, 10.6, ROOF);
  for (const x of [-9, 0, 9]) { k.box(x, 13.4, 5.2, 4, 3.4, 2.4, 0xe0d9c8); k.roof(x, 16.8, 5.2, 3.4, 2.8, 4.8, ROOF, Math.PI / 2); k.win(x, 13.9, 6.5, 1.5, 2.4); }
  k.cyl(0, 41.4, -3, 0.24, 0.05, 5, GOLD, 8);
  k.ball(0, 46.5, -3, 0.5, GOLD);
  for (const [x, y, z, h, c] of [[-1.9, 24, 1.85, 9, 0xb71c1c], [1.9, 24, 1.85, 9, 0x3a5fa8], [-12, 12.6, 7.35, 6, 0x3a5fa8], [12, 12.6, 7.35, 6, 0xb71c1c], [-4.5, 12.6, 7.35, 6, GOLD], [4.5, 12.6, 7.35, 6, GOLD]]) k.box(x, y - h, z, 1.6, h, 0.12, c);
  for (let r = 0; r < 2; r++) for (let i = 0; i < 9; i++) if (Math.abs(i - 4) !== 1 || r) k.win(-14 + i * 3.5, 8.9 + r * 0 - (r ? 4.6 : 0), r ? 8.75 : 7.3, 0.95, 2.2);
  for (let r = 0; r < 4; r++) for (let i = 0; i < 5; i++) { const a = -0.8 + i * 0.4; k.win(Math.sin(a) * 4.95, 15.5 + r * 3.1, -3 + Math.cos(a) * 4.95, 0.8, 1.7, a); }
  for (const s of [-1, 1]) for (let r = 0; r < 3; r++) k.win(s * 12.5, 14 + r * 2.4, 2.15, 0.7, 1.4);
  k.box(0, 1.2, 8.6, 5.4, 6.4, 0.6, 0x5a3f2c);
  k.win(0, 1.4, 9, 3.6, 5.2, 0, 0xffd890);
  k.halo(0, 9, 10, 34, 0xffb85a);
  k.halo(0, 22, 3, 22, 0xffb85a);
  compact(g);
  const part = k.build({ haze, foot: 0.3 });
  g.add(part);
  g.userData.tick = part.userData.tick;
  return g;
}

type Far = { build: Build | 'keep'; x: number; z: number; ry?: number; s?: number; r: number; haze?: number };

/** Which giants stand round a map: `x`, `z` = tiles, `r` = its radius (it hides when the camera comes that close). */
function giants(m: GameMap): Far[] {
  const W = m.w, H = m.h, cx = W / 2;
  switch (m.id) {
    case 'town': return [{ build: 'keep', x: cx, z: -11, r: 24 }, { build: airship, x: cx, z: H / 2, r: 0, haze: 0.22 }];
    case 'field': return [{ build: 'keep', x: -40, z: H / 2 - 14, ry: Math.PI / 2, r: 30 }, { build: balloons, x: cx + 8, z: -26, r: 26 }];
    case 'forest': return [{ build: worldTree, x: cx - 6, z: -30, r: 26 }];
    case 'marsh': return [{ build: stoneOrgan, x: cx + 26, z: -22, ry: -0.3, r: 24 }];
    case 'canyon': return [{ build: stoneGuitar, x: cx - 24, z: -24, ry: 0.3, r: 24 }];
    case 'snow': return [{ build: icePalace, x: cx + 24, z: -26, ry: -0.3, r: 28 }];
    case 'volcano': return [{ build: metalFortress, x: cx - 20, z: -26, ry: 0.25, r: 28 }];
    case 'inferno': return [{ build: demonSkull, x: -26, z: 14, ry: 1.05, r: 28 }, { build: metalFortress, x: W + 24, z: 6, ry: -1.0, r: 28 }];
    case 'beach': return [{ build: lighthouse, x: W + 6, z: -22, ry: -0.5, r: 18 }];
    case 'cove': return [{ build: galleon, x: W + 22, z: 8, ry: -0.9, r: 30 }];
    case 'cave': return [{ build: crystalHeart, x: cx - 4, z: -20, r: 24, haze: 0.08 }];
    case 'deadwood': return [{ build: mansion, x: cx + 22, z: -24, ry: -0.3, r: 26 }];
    case 'ruins': return [{ build: operaRuin, x: cx - 24, z: -18, ry: 0.25, r: 34 }];
    case 'ghosttown': return [{ build: dragonBones, x: cx + 4, z: -20, r: 36 }];
    case 'abyss': return [{ build: abyssGate, x: cx, z: -20, r: 28, haze: 0.1 }];
    case 'desert': return [{ build: drumTemple, x: cx, z: -26, r: 34 }];
    case 'magic': return [{ build: skyCitadel, x: cx, z: -28, r: 28 }];
    case 'arena': return [{ build: stands(W), x: cx, z: H / 2, r: 0, haze: 0.02 }];
    case 'gvg': return [{ build: airship, x: cx, z: H / 2, r: 0, haze: 0.22 }];
    default: return [];
  }
}

/** An invisible speck that wipes the depth buffer when its turn in the draw order comes. */
function depthWipe(order: number) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.001, 0.001), new THREE.MeshBasicMaterial({ colorWrite: false, depthTest: false }));
  m.frustumCulled = false;
  m.renderOrder = order;
  m.onAfterRender = (r) => r.clearDepth();
  return m;
}

export class Landmarks {
  private items: { g: THREE.Group; x: number; z: number; r: number }[] = [];
  private wipes: THREE.Mesh[] = [];

  constructor(scene: THREE.Scene, map: GameMap, haze: THREE.Color) {
    farHaze.value = haze;
    for (const f of giants(map)) {
      let g: THREE.Group;
      const k = f.haze ?? 0.16;
      if (f.build === 'keep') {
        g = royalKeep(k);
      } else {
        const kit = new Kit(map.id.length * 977 + map.w);
        f.build(kit);
        g = kit.build({ haze: k, foot: 0.34 });
      }
      g.position.set(f.x, -0.4, f.z);
      g.rotation.y = f.ry ?? 0;
      g.scale.setScalar(f.s ?? 1);
      g.name = 'giant';
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        o.frustumCulled = false; // their real distance is past the camera's far plane
        if (!m.isMesh) return;
        m.renderOrder = -40;
        m.castShadow = m.receiveShadow = false;
      });
      scene.add(g);
      this.items.push({ g, x: f.x, z: f.z, r: f.r });
    }
    if (!this.items.length) return;
    this.wipes = [depthWipe(-44), depthWipe(-39)];
    scene.add(...this.wipes);
  }

  /** `sky` = the horizon is in view (sky.ts); looking down from above none of this is drawn. */
  update(camera: THREE.Camera, sky: boolean, t: number) {
    for (const w of this.wipes) w.visible = sky;
    for (const it of this.items) {
      const p = camera.position;
      it.g.visible = sky && Math.hypot(p.x - it.x, p.z - it.z) > it.r;
      if (it.g.visible) (it.g.userData.tick as ((t: number) => void) | undefined)?.(t);
    }
  }
}

