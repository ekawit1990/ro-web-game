// One optimised Meshy hat -> game hat file: centred on x/z, bottom at y 0, 1 unit wide on x (the game scales it to
// the head with ItemDef.mhat). Meshy models face +Z, as the game's hat space does.
//   node normalize_hat.mjs IN.glb OUT.glb && gzip -9 OUT.glb
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/functions';
const [src, dst] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(src);
const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
const { min, max } = getBounds(scene);
const s = 1 / (max[0] - min[0]);
const root = doc.createNode('hat').setScale([s, s, s]).setTranslation([-(min[0] + max[0]) / 2 * s, -min[1] * s, -(min[2] + max[2]) / 2 * s]);
for (const n of scene.listChildren()) { scene.removeChild(n); root.addChild(n); }
scene.addChild(root);
await io.write(dst, doc);
console.log(dst, 'h', ((max[1] - min[1]) * s).toFixed(2), 'd', ((max[2] - min[2]) * s).toFixed(2));
