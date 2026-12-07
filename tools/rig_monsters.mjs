// Gives the Meshy monster sculpts (public/models/monsters/MLxxx.glb.gz, a single mesh, no skeleton) a skeleton,
// skin weights and baked clips named like the Quaternius ones (Idle, Walk, Punch, HitReact, Death), so the game's
// MonsterAnim plays them instead of moving the whole statue (PropAnim): legs step, arms swing, weapons strike.
//
// Three body plans:
//   biped: Root > Hips > Chest > Head, Chest > UpperArm > ForeArm (L/R), Hips > Thigh > Shin (L/R)
//   quad:  Root > Hips > Chest > Head, Chest > front legs, Hips > back legs (each Upper > Lower), Hips > Tail
//   bug:   Root > Body > Head, Body > Tail0 > Tail1 ..., Body > Leg<j><R|L> > Low<j><R|L> for every leg (spiders,
//          scorpions with claws and a curled sting, the mantis with its raptorial arms), see measureBug
// Where the joints are is measured from the mesh (cross-sections of the body at each height: where the legs part,
// where the arms leave the torso), and can be overridden per model in RIGS below, in units of the model's height
// (u = across, 0 = middle, the model's right is -u; v = up from the feet; w = front/back, + is the front).
// A held weapon (or shield) is given to the hand by a box in those units, so it swings with the arm.
// The attack clip ('Punch') depends on `attack`: melee = an overhead swing of the weapon arm (or a hook of the
// right arm for a bare-handed one), bow = draw and loose, staff = raise and thrust (the game fires the arrow or
// spell at RELEASE seconds into the clip, see src/three/monsters.ts).
//
// Needs @gltf-transform/core, /extensions, /functions and meshoptimizer (not game dependencies), e.g. in a scratch dir:
//   npm i @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer
//   node rig_monsters.mjs <models dir> <out dir> [ML031 ...]     (all of RIGS when no ids are given)
//   node rig_monsters.mjs <models dir> <out dir> ML031 debug    (colours the vertices by bone instead)
// The input is the un-rigged model: public/models/monsters/MLxxx.glb.gz as it was before this tool ran on it (git
// history, e.g. `git show 7880335:public/models/monsters/ML031.glb.gz > in/ML031.glb.gz`); the output is quantized
// and gzipped, ready for public/models/monsters/.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize, quantize } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import zlib from 'zlib';
import fs from 'fs';
import path from 'path';

/** Seconds into the bow / staff attack clip when the shot leaves (the game spawns the arrow or spell then). */
export const RELEASE = 0.42;

/*
 * Per model: type, attack, and any measured value that came out wrong.
 *   crotch: v where the legs meet; shoulder: v of the armpit top; torso: half width u of the chest (arms start
 *   beyond it); handLow: v of the lowest point of the hands (fists hanging by the thighs); armTop: v above which
 *   nothing is arm (big heads, hair); weapons: [{ side: 'R' | 'L', box: [u0, u1, v0, v1, w0?, w1?] }] given to that
 *   hand; weaponSide: the arm that strikes; armW: [w0, w1] depth the arms are in (keeps a cape behind them on the
 *   body); robe: legs hidden under a robe (shorter steps); shot: what a staff fires ('magic' default, 'fire').
 *   tpose: { elbow, down } the sculpt holds its arms out level (T-pose): the elbow is at u = elbow and the arms are
 *   lowered by `down` radians in every clip so it stands with them by its sides. tail: w behind which (and under
 *   tailTop) the body is a tail (a Tail bone that sways) instead of legs. armU: |u| beyond which nothing is arm
 *   (wing tips). offStill: the free arm keeps its pose in the staff attack (a raised hand with a big sleeve). attack 'breath': the head draws back and lunges (the game fires from the mouth at RELEASE).
 * quad: belly (v under the body where the legs start), front / back (w of the front and back legs' tops),
 *   legU (u of the legs), neck (w beyond which it's the head and neck), tail (w behind which it's the tail).
 */
export const RIGS = {
  ML012: { type: 'biped', attack: 'melee', crotch: 0.21, shoulder: 0.49, torso: 0.17, handLow: 0.22, armTop: 0.53, neck: 0.52, weapons: [{ side: 'R', box: [-0.45, -0.15, 0.36, 0.6] }, { side: 'R', box: [-0.2, 0.5, 0.56, 1.0, -0.6, 0.0] }] }, // rabbit swordsman
  ML016: { type: 'biped', attack: 'none', crotch: 0.26, shoulder: 0.64, torso: 0.13, handLow: 0.3, neck: 0.67 }, // zombie kid
  ML017: { type: 'biped', attack: 'none', crotch: 0.09, shoulder: 0.42, torso: 0.17, handLow: 0.36, armTop: 0.46, neck: 0.46 }, // bud fighter
  ML018: { type: 'biped', attack: 'bow', crotch: 0.25, shoulder: 0.71, torso: 0.15, handLow: 0.35, neck: 0.74, weaponSide: 'R', weapons: [{ side: 'R', box: [-0.36, -0.17, 0.27, 0.68] }, { side: 'R', box: [-0.36, 0.0, 0.27, 0.68, 0.08, 0.45] }] }, // goblin archer
  Dark_Saber: { type: 'biped', attack: 'melee', crotch: 0.32, shoulder: 0.68, torso: 0.15, handLow: 0.5, neck: 0.86, armU: 0.27, armW: [-0.08, 0.3], robe: true, weaponSide: 'R', weapons: [{ side: 'R', box: [-0.2, 0.36, 0.12, 0.56, 0.08, 0.45] }] }, // MVP Dark Saber (Meshy Crimson Soulreaper, 2026-12-06)
  Crimson_Necromancer: { type: 'biped', attack: 'staff', crotch: 0.3, shoulder: 0.73, torso: 0.15, handLow: 0.52, neck: 0.8, armU: 0.42, armW: [-0.1, 0.45], offStill: true, robe: true, weaponSide: 'L', weapons: [{ side: 'L', box: [0.25, 0.62, 0.3, 0.95, 0.0, 0.4] }] }, // MVP necromancer (Meshy Crimson Moon Necromancer, 2026-12-06)
  ML025: { type: 'biped', attack: 'staff', crotch: 0.2, robe: true, shoulder: 0.68, torso: 0.19, handLow: 0.45, neck: 0.68, weapons: [{ side: 'R', box: [-0.46, -0.21, 0.0, 0.84] }] }, // goblin poison brewer
  ML027: { type: 'biped', attack: 'melee', crotch: 0.42, shoulder: 0.78, torso: 0.12, handLow: 0.46, neck: 0.86, weapons: [{ side: 'R', box: [-0.4, -0.13, 0.03, 0.42] }, { side: 'R', box: [-0.26, -0.1, 0.42, 0.56] }, { side: 'R', box: [-0.15, 0.0, 0.56, 0.72, -0.5, -0.1] }, { side: 'L', box: [0.06, 0.4, 0.24, 0.78, 0.03, 0.5] }] }, // skeleton, axe + shield
  ML023: { type: 'biped', attack: 'melee', crotch: 0.22, shoulder: 0.63, torso: 0.15, handLow: 0.32, neck: 0.75, weaponSide: 'R', weapons: [{ side: 'R', box: [-0.42, -0.14, 0.33, 0.84, 0.05, 0.6] }] }, // goblin with a curved blade (2026-12-06)
  ML028: { type: 'biped', attack: 'none', crotch: 0.3, shoulder: 0.8, torso: 0.26, handLow: 0.28, neck: 0.88 }, // rock golem
  ML029: { type: 'biped', attack: 'none', crotch: 0.28, shoulder: 0.54, torso: 0.09, handLow: 0.2, armTop: 0.58, neck: 0.62 }, // tree spirit
  ML031: { type: 'biped', attack: 'none', crotch: 0.36, shoulder: 0.78, handLow: 0.41, neck: 0.84 }, // mummy knight
  ML032: { type: 'biped', attack: 'none', crotch: 0.33, shoulder: 0.825, torso: 0.11, handLow: 0.74, armTop: 0.86, neck: 0.84, tpose: { elbow: 0.25, down: 1.38 } }, // pharaoh, arms out level in the sculpt
  ML033: { type: 'biped', attack: 'melee', crotch: 0.33, shoulder: 0.72, torso: 0.17, handLow: 0.38, neck: 0.76, weapons: [{ side: 'R', box: [-0.4, -0.13, 0.3, 0.56] }, { side: 'R', box: [-0.3, 0.0, 0.08, 0.32, 0.08, 0.5] }, { side: 'L', box: [0.12, 0.4, 0.28, 0.66] }] }, // orc warlord, axe + shield
  ML034: { type: 'biped', attack: 'none', crotch: 0.3, shoulder: 0.6, handLow: 0.22, neck: 0.66 }, // zombie
  ML035: { type: 'biped', attack: 'melee', crotch: 0.33, shoulder: 0.72, torso: 0.14, handLow: 0.38, neck: 0.78, weapons: [{ side: 'R', box: [-0.45, -0.15, 0.02, 0.48] }, { side: 'L', box: [0.15, 0.38, 0.25, 0.62, 0.0, 0.5] }] }, // skeleton knight, sword + shield
  ML036: { type: 'biped', attack: 'melee', crotch: 0.42, shoulder: 0.75, torso: 0.1, handLow: 0.33, neck: 0.8, weapons: [{ side: 'R', box: [-0.4, -0.15, 0.26, 0.5] }, { side: 'L', box: [0.16, 0.4, 0.16, 0.45] }, { side: 'L', box: [-0.35, 0.3, 0.45, 0.96, -0.6, -0.15] }] }, // skeleton swordsman
  ML037: { type: 'biped', attack: 'bow', crotch: 0.44, shoulder: 0.74, torso: 0.09, handLow: 0.44, neck: 0.8, weaponSide: 'L', weapons: [{ side: 'L', box: [0.12, 0.33, 0.35, 0.6] }, { side: 'L', box: [0.09, 0.33, 0.6, 0.96, -0.6, -0.06] }] }, // skeleton archer
  ML038: { type: 'biped', attack: 'staff', crotch: 0.43, shoulder: 0.73, torso: 0.09, handLow: 0.37, neck: 0.8, weapons: [{ side: 'R', box: [-0.42, -0.15, 0.2, 1.0] }, { side: 'R', box: [-0.2, -0.06, 0.0, 0.2, -0.6, -0.08] }, { side: 'L', box: [0.12, 0.45, 0.0, 0.45] }] }, // skeleton mage
  ML041: { type: 'biped', attack: 'none', crotch: 0.16, shoulder: 0.57, torso: 0.2, handLow: 0.05, neck: 0.62 }, // orc warrior
  ML042: { type: 'biped', attack: 'melee', crotch: 0.21, shoulder: 0.55, torso: 0.16, handLow: 0.37, armTop: 0.6, neck: 0.58, weapons: [{ side: 'R', box: [-0.42, -0.2, 0.0, 1.0] }] }, // goblin spear
  ML044: { type: 'biped', attack: 'none', crotch: 0.33, shoulder: 0.66, torso: 0.17, handLow: 0.22, neck: 0.7 }, // ice golem
  ML045: { type: 'biped', attack: 'none', crotch: 0.31, shoulder: 0.68, torso: 0.2, handLow: 0.13, armTop: 0.85, neck: 0.7 }, // ice beast
  ML047: { type: 'biped', attack: 'none', crotch: 0.2, shoulder: 0.5, torso: 0.15, handLow: 0.15, armTop: 0.55, neck: 0.55, armW: [0.05, 0.6] }, // red demon
  ML050: { type: 'biped', attack: 'none', crotch: 0.28, shoulder: 0.58, torso: 0.18, handLow: 0.17, armTop: 0.7, neck: 0.62 }, // tree guardian
  ML052: { type: 'biped', attack: 'none', crotch: 0.42, shoulder: 0.72, torso: 0.14, handLow: 0.1, neck: 0.8 }, // white werewolf
  ML053: { type: 'biped', attack: 'none', neck: 0.74 }, // black werewolf
  ML054: { type: 'biped', attack: 'staff', crotch: 0.23, shoulder: 0.7, torso: 0.12, handLow: 0.45, neck: 0.78, shot: 'fire', weaponSide: 'L', weapons: [{ side: 'L', box: [0.17, 0.32, 0.03, 0.35] }, { side: 'L', box: [0.14, 0.32, 0.35, 0.5] }] }, // fire mummy with a cane
  ML055: { type: 'biped', attack: 'melee', crotch: 0.33, shoulder: 0.8, torso: 0.12, handLow: 0.5, neck: 0.84, weapons: [{ side: 'R', box: [-0.33, -0.16, 0.02, 0.48] }, { side: 'L', box: [0.07, 0.3, 0.32, 0.78, 0.0, 0.5] }] }, // crusader skeleton
  ML056: { type: 'biped', attack: 'none', crotch: 0.28, shoulder: 0.62, torso: 0.17, handLow: 0.26, neck: 0.66 }, // mummy
  ML057: { type: 'biped', attack: 'melee', crotch: 0.29, shoulder: 0.66, torso: 0.17, handLow: 0.27, neck: 0.69, weapons: [{ side: 'R', box: [-0.4, -0.2, 0.15, 0.4, 0.05, 0.6] }] }, // dark knight
  ML059: { type: 'biped', attack: 'staff', crotch: 0.3, shoulder: 0.72, torso: 0.18, handLow: 0.46, neck: 0.75, robe: true, weapons: [{ side: 'R', box: [-0.42, -0.22, 0.3, 0.84] }, { side: 'R', box: [-0.42, -0.2, 0.0, 0.3, 0.17, 0.6] }] }, // lich
  ML060: { type: 'biped', attack: 'staff', crotch: 0.25, shoulder: 0.68, torso: 0.12, neck: 0.72, robe: true, handLow: 0.33, armW: [0.0, 0.6], weapons: [{ side: 'R', box: [-0.45, -0.2, 0.25, 0.84, 0.15, 0.6] }] }, // skeleton king
  ML061: { type: 'biped', attack: 'none', crotch: 0.42, shoulder: 0.76, handLow: 0.34, neck: 0.83 }, // ice general
  ML062: { type: 'biped', attack: 'none', crotch: 0.38, shoulder: 0.8, handLow: 0.38, neck: 0.85 }, // rotten bone warrior
  ML063: { type: 'biped', attack: 'none', crotch: 0.27, shoulder: 0.74, torso: 0.22, handLow: 0.25, neck: 0.8 }, // bone giant
  ML064: { type: 'biped', attack: 'none', crotch: 0.26, shoulder: 0.7, torso: 0.2, handLow: 0.22, neck: 0.74 }, // crystal guardian
  ML065: { type: 'biped', attack: 'none', crotch: 0.4, shoulder: 0.72, torso: 0.12, handLow: 0.0, neck: 0.9, armW: [0.05, 0.9] }, // ghoul
  ML066: { type: 'biped', attack: 'none', crotch: 0.18, shoulder: 0.5, torso: 0.2, handLow: 0.18, armTop: 0.56, neck: 0.56 }, // flower monster
  ML069: { type: 'biped', attack: 'none', crotch: 0.42, shoulder: 0.77, torso: 0.15, handLow: 0.34, armTop: 0.84, neck: 0.86 }, // ice crystal giant
  ML072: { type: 'biped', attack: 'melee', crotch: 0.27, robe: true, shoulder: 0.72, torso: 0.17, handLow: 0.33, neck: 0.76, armW: [-0.02, 0.6], weapons: [{ side: 'R', box: [-0.34, -0.15, 0.33, 0.5, 0.08, 0.6] }, { side: 'R', box: [-0.15, 0.0, 0.24, 0.42, 0.12, 0.6] }, { side: 'R', box: [0.0, 0.3, 0.04, 0.33, 0.12, 0.6] }] }, // orc warlord with a crown
  ML077: { type: 'biped', attack: 'melee', crotch: 0.25, shoulder: 0.68, torso: 0.17, handLow: 0.33, neck: 0.7, weapons: [{ side: 'R', box: [-0.37, -0.17, 0.25, 1.0] }] }, // armoured orc
  // mini-bosses (MB_<id>.glb.gz); crystal_king / inferno_lord (no legs to speak of), king_jelly, snow_queen and the
  // flying banshee_queen keep the whole-statue motion
  MB_rock_dragon: { type: 'biped', attack: 'breath', crotch: 0.27, shoulder: 0.47, torso: 0.15, handLow: 0.1, armTop: 0.48, neck: 0.55, armU: 0.42, armW: [0.1, 0.7], tail: -0.1, tailTop: 0.4 }, // winged dragon
  MB_phantom_king: { type: 'biped', attack: 'melee', crotch: 0.21, shoulder: 0.5, torso: 0.13, handLow: 0.15, armTop: 0.53, neck: 0.56, armW: [-0.15, 0.6], tail: -0.1, tailTop: 0.3, weapons: [{ side: 'R', box: [-0.5, -0.24, 0.0, 1.0, -0.08, 0.35] }] }, // gargoyle with a trident
  MB_elder_tree: { type: 'biped', attack: 'melee', crotch: 0.15, shoulder: 0.43, torso: 0.15, handLow: 0.06, armTop: 0.46, neck: 0.47, weaponSide: 'L', weapons: [{ side: 'L', box: [0.02, 0.23, 0.04, 0.27, 0.12, 0.5] }, { side: 'L', box: [0.23, 0.48, 0.04, 0.26] }] }, // mushroom man with a club
  MB_kraken: { type: 'biped', attack: 'none', crotch: 0.17, shoulder: 0.44, torso: 0.13, handLow: 0.02, armTop: 0.47, neck: 0.5, tail: -0.05, tailTop: 0.3 }, // shark man
  MB_marsh_queen: { type: 'biped', attack: 'none', crotch: 0.15, shoulder: 0.46, torso: 0.13, handLow: 0.04, armTop: 0.48, neck: 0.5, tail: -0.05, tailTop: 0.32 }, // shark man
  MB_metal_lord: { type: 'biped', attack: 'none', crotch: 0.1, shoulder: 0.33, torso: 0.13, handLow: 0.02, armTop: 0.31, neck: 0.31 }, // tiki mask with claws
  // bugs: legs found around the body outline (see measureBug); claws = how many of the front legs are claws / arms
  ML011: { type: 'bug', kind: 'spider', legs: 4, legTop: 0.7, head: 0.2, tail: [[0.5, 0.0]], body: [[0.34, 0.06], [0.28, 0.1], [0.05, 0.11], [0.0, 0.17], [-0.1, 0.23], [-0.35, 0.24], [-0.5, 0.15]] }, // amethyst spider
  ML021: { type: 'bug', kind: 'spider', legs: 3, wholePieces: true, bend: 0, stride: 0.5, lift: 0.45, under: [0.6, 0.12], legTop: 0.6, head: 0.38, tail: [], body: [[0.55, 0.03], [0.45, 0.12], [0.3, 0.2], [0.1, 0.25], [-0.1, 0.24], [-0.2, 0.2], [-0.3, 0.15], [-0.45, 0.08], [-0.55, 0.02]] }, // red-shelled spider
  ML046: { type: 'bug', kind: 'spider', legs: 3, legTop: 1.1, head: 0.3, tail: [[0.65, -0.12]], body: [[0.5, 0.03], [0.35, 0.07], [0.1, 0.1], [-0.1, 0.07], [-0.55, 0.03]] }, // blade spider
  ML022: { type: 'bug', kind: 'scorpion', legs: 5, claws: 1, clawW: 0.27, legTop: 0.42, head: 0.3, body: [[0.52, 0.05], [0.42, 0.14], [0.3, 0.15], [0.0, 0.17], [-0.25, 0.14], [-0.8, 0.1]], tail: [[0.25, -0.25], [0.3, -0.52], [0.55, -0.7], [0.92, -0.55]], tailTip: [0.87, -0.2], isTail: (u, v, w) => w < -0.25 || v > 0.45 }, // purple scorpion
  ML070: { type: 'bug', kind: 'scorpion', legs: 5, claws: 1, clawW: 0.26, legTop: 0.45, head: 0.3, body: [[0.45, 0.05], [0.38, 0.15], [0.25, 0.18], [0.0, 0.19], [-0.3, 0.18], [-0.45, 0.14], [-0.85, 0.12]], tail: [[0.3, -0.35], [0.33, -0.6], [0.62, -0.74], [0.95, -0.55]], tailTip: [0.72, -0.3], isTail: (u, v, w) => w < -0.32 || v > 0.45 }, // fire scorpion
  ML071: { type: 'bug', kind: 'scorpion', legs: 5, claws: 1, clawW: 0.27, legTop: 0.5, head: 0.35, body: [[0.5, 0.05], [0.42, 0.14], [0.3, 0.17], [0.0, 0.18], [-0.3, 0.16], [-0.95, 0.1]], tail: [[0.35, -0.33], [0.4, -0.66], [0.67, -0.88], [0.9, -0.6]], tailTip: [0.83, -0.2], isTail: (u, v, w) => w < -0.31 || v > 0.55 }, // dark scorpion
  ML013: { type: 'bug', kind: 'mantis', legs: 3, claws: 1, clawW: 0.1, legTop: 0.8, headV: 0.8, tail: [[0.5, -0.05], [0.3, -0.28]], body: [[0.32, 0.0], [0.28, 0.06], [0.15, 0.1], [0.0, 0.1], [-0.1, 0.12], [-0.45, 0.1]], isTail: (u, v, w) => w < -0.05 }, // emerald mantis
  ML010: { type: 'bug', kind: 'beetle', legs: 2, stride: 0.4, lift: 0.4, legTop: 0.65, head: 0.5, under: [0.2, 0.1], tail: [], body: [[0.85, 0.1], [0.75, 0.3], [0.5, 0.29], [0.0, 0.29], [-0.4, 0.22], [-0.6, 0.1], [-0.85, 0.02]] }, // golden beetle, big fists
  ML014: { type: 'bug', kind: 'beetle', legs: 3, legTop: 0.6, head: 0.7, body: [[1.0, 0.12], [0.6, 0.18], [0.0, 0.18], [-1.0, 0.15]], tail: [[0.55, -0.05], [0.4, -0.45], [0.3, -0.8]], isTail: (u, v, w) => w < -0.02 }, // digging beetle (a long larva)
  ML019: { type: 'bug', kind: 'scorpion', legs: 4, claws: 1, clawW: 0.5, legTop: 0.75, head: 0.75, body: [[1.0, 0.06], [0.5, 0.09], [0.0, 0.09], [-1.0, 0.06]], tail: [[0.45, 0.0], [0.35, -0.4], [0.3, -0.8]], isTail: (u, v, w) => w < -0.05 }, // sand crawler with pincers
  // no legs: a fish tail that sways (tailSway radians), tentacles that wave (kind octopus)
  ML067: { type: 'bug', kind: 'mermaid', legs: 0, hub: 0.05, hipV: 0.4, headV: 0.62, tailSway: 0.35, legTop: -1, body: [[1, 1]], tail: [[0.33, 0.1], [0.15, 0.05], [0.07, -0.1]], tailTip: [0.25, -0.28], isTail: (u, v, w) => v < 0.32 }, // mermaid
  ML068: { type: 'bug', kind: 'octopus', legs: 4, legTop: 0.45, head: 0.9, tail: [], under: [0.45, 0.14], body: [[0.3, 0.12], [0.15, 0.2], [0.0, 0.22], [-0.15, 0.2], [-0.3, 0.1]] }, // octopus pirate
  ML024: { type: 'bug', kind: 'shark', legs: 0, hub: 0.1, hipV: 0.45, head: 0.7, tailSway: 0.3, legTop: -1, body: [[2, 2]], tail: [[0.45, -0.1], [0.45, -0.45], [0.45, -0.75]], tailTip: [0.45, -1.1], isTail: (u, v, w) => w < -0.07 }, // shark
  ML005: { type: 'quad', belly: 0.16, front: 0.38, back: -0.2, legU: 0.18, neck: 0.28, tail: -0.48 }, // calico cat
  ML015: { type: 'quad', belly: 0.33, front: 0.45, back: -0.3, legU: 0.2, neck: 0.42, tail: -0.45 }, // wolf
  ML026: { type: 'quad', belly: 0.35, front: 0.38, back: -0.32, legU: 0.18, neck: 0.42, tail: -0.5 }, // grey wolf
  ML040: { type: 'quad', belly: 0.36, front: 0.52, back: -0.22, legU: 0.14, neck: 0.65, tail: -0.42 }, // shadow wolf
  ML049: { type: 'quad', belly: 0.39, front: 0.4, back: -0.28, legU: 0.25, neck: 0.5, tail: -0.45 }, // claw beast
  ML076: { type: 'quad', belly: 0.3, front: 0.42, back: -0.28, legU: 0.12, neck: 0.5, tail: -0.42 }, // ice wolf
};

// ------------------------------------------------------------------ geometry helpers
const ss = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

/** Cross-section of the mesh at height y: sorted, merged intervals along axis `ax` (0 = x, 2 = z) of the triangles cut. */
function section(P, I, y, ax, tol, filter) {
  const iv = [];
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const ya = P[3 * a + 1], yb = P[3 * b + 1], yc = P[3 * c + 1];
    if ((ya < y && yb < y && yc < y) || (ya > y && yb > y && yc > y)) continue;
    const pts = [];
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const yp = P[3 * p + 1], yq = P[3 * q + 1];
      if ((yp - y) * (yq - y) > 0 || yp === yq) continue;
      const k = (y - yp) / (yq - yp);
      pts.push([P[3 * p] + (P[3 * q] - P[3 * p]) * k, P[3 * p + 2] + (P[3 * q + 2] - P[3 * p + 2]) * k]);
    }
    if (pts.length < 2) continue;
    if (filter && !pts.every((p) => filter(p[0], p[1]))) continue;
    const vals = pts.map((p) => (ax === 0 ? p[0] : p[1]));
    iv.push([Math.min(...vals), Math.max(...vals)]);
  }
  iv.sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const s of iv) {
    const l = out[out.length - 1];
    if (l && s[0] <= l[1] + tol) l[1] = Math.max(l[1], s[1]);
    else out.push([...s]);
  }
  return out;
}

/** Measures a biped's joints (normalised units) from cross-sections; `o` overrides any of them. */
function measureBiped(P, I, H, o) {
  const tol = 0.006;
  const sec = (v, f) => section(P, I, v, 0, tol, f);
  // the crotch: going up from the ankles, the last height where the middle is empty with body on both sides
  let crotch = o.crotch;
  if (crotch === undefined) {
    crotch = 0.3;
    let seen = false;
    for (let v = 0.06; v < 0.62; v += 0.01) {
      const iv = sec(v);
      const mid = iv.some((s) => s[0] < 0.012 && s[1] > -0.012);
      const l = iv.some((s) => s[1] < -0.012 && s[1] > -0.3), r = iv.some((s) => s[0] > 0.012 && s[0] < 0.3);
      if (!mid && l && r) { crotch = v; seen = true; } else if (seen && v > crotch + 0.04) break;
    }
    crotch += 0.01;
  }
  // the arms: above the crotch, pieces on either side of the one in the middle
  let shoulder = o.shoulder, torso = o.torso;
  const widths = [];
  let top = crotch;
  for (let v = crotch + 0.02; v < 0.92; v += 0.01) {
    const iv = sec(v);
    const mid = iv.find((s) => s[0] <= 0.02 && s[1] >= -0.02);
    if (!mid) continue;
    const l = iv.some((s) => s[1] < mid[0]), r = iv.some((s) => s[0] > mid[1]);
    if (l || r) { widths.push(Math.max(-mid[0], mid[1])); top = v; }
  }
  if (shoulder === undefined) shoulder = Math.min(0.85, top + 0.03);
  if (torso === undefined) {
    widths.sort((a, b) => a - b);
    torso = widths.length ? widths[Math.floor(widths.length * 0.6)] : 0.15;
  }
  // legs: their middles a little under the crotch
  const lowIv = sec(crotch * 0.6);
  const legL = lowIv.filter((s) => s[0] > 0).map((s) => (s[0] + s[1]) / 2)[0] ?? 0.08;
  const legR = lowIv.filter((s) => s[1] < 0).map((s) => (s[0] + s[1]) / 2).pop() ?? -0.08;
  const legU = Math.min(Math.max(Math.abs(legL), Math.abs(legR)), torso * 0.8);
  // the hands: the lowest point outside the torso line, above the knees
  let handLow = o.handLow;
  if (handLow === undefined) {
    handLow = shoulder - 0.2;
    for (let v = shoulder - 0.05; v > crotch * 0.5; v -= 0.01) {
      const iv = sec(v);
      if (iv.some((s) => s[1] < -torso - 0.01 || s[0] > torso + 0.01)) handLow = v; else if (v < crotch) break;
    }
  }
  return { crotch, shoulder, torso, legU, handLow, armTop: o.armTop ?? shoulder + 0.03, neck: o.neck ?? shoulder + 0.04, tpose: o.tpose, tail: o.tail, tailTop: o.tailTop ?? crotch + 0.1 };
}

// ------------------------------------------------------------------ bones + weights
function bipedBones(m) {
  const { crotch, shoulder, torso, legU, handLow, neck } = m;
  const sY = shoulder - 0.035;
  const hand = [torso + 0.06, handLow + 0.03];
  const elbow = m.tpose ? [m.tpose.elbow, sY] : [(torso * 0.9 + hand[0]) / 2, (sY + hand[1]) / 2];
  const tail = m.tail === undefined ? [] : [{ name: 'Tail', p: [0, Math.min(m.tailTop, crotch + 0.05), m.tail], parent: 1 }];
  return [
    { name: 'Root', p: [0, 0, 0], parent: -1 },
    { name: 'Hips', p: [0, crotch + 0.04, 0], parent: 0 },
    { name: 'Chest', p: [0, (crotch + shoulder) / 2, 0], parent: 1 },
    { name: 'Head', p: [0, neck, 0], parent: 2 },
    { name: 'UpperArmR', p: [-torso * 0.9, sY, 0], parent: 2 },
    { name: 'ForeArmR', p: [-elbow[0], elbow[1], 0], parent: 4 },
    { name: 'UpperArmL', p: [torso * 0.9, sY, 0], parent: 2 },
    { name: 'ForeArmL', p: [elbow[0], elbow[1], 0], parent: 6 },
    { name: 'ThighR', p: [-legU, crotch, 0], parent: 1 },
    { name: 'ShinR', p: [-legU, crotch * 0.5, 0], parent: 8 },
    { name: 'ThighL', p: [legU, crotch, 0], parent: 1 },
    { name: 'ShinL', p: [legU, crotch * 0.5, 0], parent: 10 },
    ...tail,
  ];
}

function bipedWeights(m, B, o) {
  const { crotch, shoulder, torso, handLow, armTop, neck } = m;
  const sY = shoulder - 0.035;
  const elbowY = B[5].p[1];
  // (weapon vertices are given to the hand before this is asked, see rig())
  return (u, v, w) => {
    const side = u < 0 ? 'R' : 'L';
    const au = Math.abs(u);
    // a tail behind the legs: its own bone, blended into the hips at its root
    if (m.tail !== undefined && w < m.tail + 0.03 && v < m.tailTop) {
      const t = ss(m.tail + 0.03, m.tail - 0.05, w) * (1 - ss(m.tailTop - 0.05, m.tailTop, v));
      if (t > 0) return { Tail: t, Hips: 1 - t };
    }
    // arms: outside the torso line, between the hands and the shoulders
    const [aw0, aw1] = o.armW ?? [-9, 9];
    if (v > handLow - 0.02 && v < armTop && w > aw0 && w < aw1 && au < (o.armU ?? 9)) {
      const k = ss(torso - 0.01, torso + 0.025, au) * (1 - ss(armTop - 0.04, armTop, v));
      if (k > 0) {
        // (arms held out level split at the elbow across, hanging ones by height)
        const f = m.tpose ? ss(m.tpose.elbow - 0.03, m.tpose.elbow + 0.03, au) : ss(elbowY + 0.03, elbowY - 0.03, v);
        const body = v > (crotch + shoulder) / 2 ? 'Chest' : 'Hips';
        return { [`UpperArm${side}`]: k * (1 - f), [`ForeArm${side}`]: k * f, [body]: 1 - k };
      }
    }
    // legs, softened over the crotch
    if (v < crotch + 0.05) {
      const k = 1 - ss(crotch - 0.03, crotch + 0.05, v);
      const f = ss(crotch * 0.5 + 0.03, crotch * 0.5 - 0.03, v);
      return { [`Thigh${side}`]: k * (1 - f), [`Shin${side}`]: k * f, Hips: 1 - k };
    }
    // spine
    const mid = (crotch + shoulder) / 2;
    if (v < mid + 0.04) { const t = ss(mid - 0.05, mid + 0.04, v); return { Hips: 1 - t, Chest: t }; }
    const t = ss(neck - 0.03, neck + 0.02, v);
    return { Chest: 1 - t, Head: t };
    void sY;
  };
}

/** Measures a four-legged body: the belly (where the legs leave it), the legs' front/back positions, the neck. */
function measureQuad(P, I, o, D) {
  // depth of the model (w from -D/2 to D/2); legs: under the belly, the body is split front and back
  let belly = o.belly;
  if (belly === undefined) {
    belly = 0.25;
    for (let v = 0.04; v < 0.7; v += 0.01) {
      const iv = section(P, I, v, 2, 0.006);
      const split = iv.length >= 2 && iv[0][1] < -0.02 * D && iv[iv.length - 1][0] > 0.0;
      if (split) belly = v; else if (v > 0.15) break;
    }
  }
  // front and back legs: the middle of the front-most and back-most pieces a little under the belly
  const iv = section(P, I, belly * 0.6, 2, 0.006);
  const front = o.front ?? (iv.length ? (iv[iv.length - 1][0] + iv[iv.length - 1][1]) / 2 : 0.2);
  const back = o.back ?? (iv.length ? (iv[0][0] + iv[0][1]) / 2 : -0.2);
  const xs = section(P, I, belly * 0.5, 0, 0.006);
  const legU = o.legU ?? (xs.length ? Math.max(0.02, (xs[xs.length - 1][0] + xs[xs.length - 1][1]) / 2) : 0.08);
  return { belly: belly + 0.02, front, back, legU, neck: o.neck ?? front + 0.05, tail: o.tail ?? back - 0.06 };
}

function quadBones(m) {
  const { belly, front, back, legU, neck, tail } = m;
  return [
    { name: 'Root', p: [0, 0, 0], parent: -1 },
    { name: 'Hips', p: [0, belly + 0.05, back], parent: 0 },
    { name: 'Chest', p: [0, belly + 0.05, (front + back) / 2], parent: 1 },
    { name: 'Head', p: [0, belly + 0.1, neck], parent: 2 },
    { name: 'FrontR', p: [-legU, belly, front], parent: 2 },
    { name: 'FrontLowR', p: [-legU, belly * 0.45, front], parent: 4 },
    { name: 'FrontL', p: [legU, belly, front], parent: 2 },
    { name: 'FrontLowL', p: [legU, belly * 0.45, front], parent: 6 },
    { name: 'BackR', p: [-legU, belly, back], parent: 1 },
    { name: 'BackLowR', p: [-legU, belly * 0.45, back], parent: 8 },
    { name: 'BackL', p: [legU, belly, back], parent: 1 },
    { name: 'BackLowL', p: [legU, belly * 0.45, back], parent: 10 },
    { name: 'Tail', p: [0, belly + 0.05, tail], parent: 1 },
  ];
}

function quadWeights(m) {
  const { belly, front, back, neck, tail } = m;
  const midW = (front + back) / 2;
  return (u, v, w) => {
    const side = u < 0 ? 'R' : 'L';
    if (v < belly + 0.03 && w > tail) {
      const k = 1 - ss(belly - 0.04, belly + 0.03, v);
      const fr = w > midW ? 'Front' : 'Back';
      const f = ss(belly * 0.45 + 0.03, belly * 0.45 - 0.03, v);
      const body = fr === 'Front' ? 'Chest' : 'Hips';
      return { [`${fr}${side}`]: k * (1 - f), [`${fr}Low${side}`]: k * f, [body]: 1 - k };
    }
    if (w > neck - 0.04) { const t = ss(neck - 0.04, neck + 0.03, w); return { Chest: 1 - t, Head: t }; }
    if (w < tail + 0.03) { const t = ss(tail + 0.03, tail - 0.04, w); return { Hips: 1 - t, Tail: t }; }
    const t = ss(back + 0.02, midW + 0.04, w);
    return { Hips: 1 - t, Chest: t };
  };
}

// ------------------------------------------------------------------ clips (euler keys per bone, radians)
const S = Math.sin;
const loop = (dur, steps, f) => Array.from({ length: steps + 1 }, (_, i) => [(i / steps) * dur, f((i / steps) * Math.PI * 2)]);
const keys = (frames) => frames; // [[t, [rx, ry, rz]], ...]

function bipedClips(o, m) {
  const atk = o.attack ?? 'none';
  const ws = o.weaponSide ?? (atk === 'bow' ? 'L' : 'R'); // bow arm / weapon arm
  const os = ws === 'R' ? 'L' : 'R';
  // the arms hang at their own angle; rotations here are about the shoulder, + x = swing back, - x = forward/up
  const zOut = (s) => (s === 'R' ? -1 : 1); // + z turns the left arm outward
  const bob = 0.02;
  // a long robe or cape hides the legs: they step shorter so the cloth doesn't tear apart
  const leg = o.robe ? 0.22 : 0.5;
  const clips = {};
  clips.Idle = {
    Hips: loop(2.4, 16, (a) => [0, S(a) * 0.03, 0]),
    Chest: loop(2.4, 16, (a) => [S(a * 2) * 0.03, 0, S(a) * 0.015]),
    Head: loop(2.4, 16, (a) => [S(a * 2 + 0.7) * 0.04, S(a) * 0.06, 0]),
    UpperArmR: loop(2.4, 16, (a) => [S(a + 0.4) * 0.05, 0, -0.03 - S(a * 2) * 0.03]),
    UpperArmL: loop(2.4, 16, (a) => [S(a + 1.6) * 0.05, 0, 0.03 + S(a * 2) * 0.03]),
    'Hips.t': loop(2.4, 16, (a) => [0, S(a * 2) * 0.004, 0]),
  };
  // walk: a step a half cycle, thighs swing ±0.5, the back shin folds, arms swing against the legs
  clips.Walk = {
    Hips: loop(0.9, 16, (a) => [0.05, S(a) * 0.1, 0]),
    Chest: loop(0.9, 16, (a) => [0.04, -S(a) * 0.14, 0]),
    Head: loop(0.9, 16, (a) => [-0.04, S(a) * 0.05, 0]),
    ThighR: loop(0.9, 16, (a) => [-S(a) * leg, 0, 0]),
    ThighL: loop(0.9, 16, (a) => [S(a) * leg, 0, 0]),
    // the knee folds while its leg swings forward (the foot lifts off), straight while it pushes back
    ShinR: loop(0.9, 16, (a) => [Math.max(0, Math.cos(a)) * leg * 1.2, 0, 0]),
    ShinL: loop(0.9, 16, (a) => [Math.max(0, -Math.cos(a)) * leg * 1.2, 0, 0]),
    UpperArmR: loop(0.9, 16, (a) => [S(a) * 0.45, 0, -0.06]),
    UpperArmL: loop(0.9, 16, (a) => [-S(a) * 0.45, 0, 0.06]),
    ForeArmR: loop(0.9, 16, (a) => [-0.2 + S(a) * 0.15, 0, 0]),
    ForeArmL: loop(0.9, 16, (a) => [-0.2 - S(a) * 0.15, 0, 0]),
    'Hips.t': loop(0.9, 16, (a) => [0, Math.abs(Math.cos(a)) * bob - bob * 0.5, 0]),
  };
  // held arms in a walk (a weapon / bow / staff): swing less so the weapon doesn't flail
  if (atk !== 'none') {
    clips.Walk[`UpperArm${ws}`] = loop(0.9, 16, (a) => [(ws === 'R' ? 1 : -1) * S(a) * 0.15 - 0.1, 0, 0.04 * zOut(ws)]);
  }
  const R = RELEASE;
  if (atk === 'bow') {
    // bow arm up and forward, the other draws back to the chin, looses at R, follows through
    clips.Punch = {
      Chest: [[0, [0, 0, 0]], [0.2, [0, (ws === 'L' ? -1 : 1) * 0.5, 0]], [R, [0, (ws === 'L' ? -1 : 1) * 0.55, 0]], [R + 0.15, [-0.05, (ws === 'L' ? -1 : 1) * 0.45, 0]], [0.95, [0, 0, 0]]],
      [`UpperArm${ws}`]: [[0, [0, 0, 0]], [0.2, [-1.45, 0, 0.15 * zOut(ws)]], [R, [-1.5, 0, 0.15 * zOut(ws)]], [R + 0.15, [-1.4, 0, 0.2 * zOut(ws)]], [0.95, [0, 0, 0]]],
      [`ForeArm${ws}`]: [[0, [0, 0, 0]], [0.2, [0, 0, 0]], [0.95, [0, 0, 0]]],
      [`UpperArm${os}`]: [[0, [0, 0, 0]], [0.2, [-1.3, 0, 0.2 * zOut(os)]], [R - 0.02, [-1.2, 0, 0.5 * zOut(os)]], [R + 0.08, [-0.9, 0, 0.9 * zOut(os)]], [0.95, [0, 0, 0]]],
      [`ForeArm${os}`]: [[0, [0, 0, 0]], [0.2, [-0.6, 0, 0]], [R - 0.02, [-1.6, 0, 0]], [R + 0.08, [-0.3, 0, 0]], [0.95, [0, 0, 0]]],
      Head: [[0, [0, 0, 0]], [0.2, [0.05, (ws === 'L' ? 1 : -1) * 0.4, 0]], [R + 0.15, [0.05, (ws === 'L' ? 1 : -1) * 0.35, 0]], [0.95, [0, 0, 0]]],
    };
  } else if (atk === 'staff') {
    // the staff raised high, then thrust at the target at R (the spell leaves its tip)
    clips.Punch = {
      Chest: [[0, [0, 0, 0]], [0.25, [-0.12, (ws === 'R' ? 1 : -1) * 0.2, 0]], [R, [0.15, (ws === 'R' ? -1 : 1) * 0.1, 0]], [0.6, [0.15, 0, 0]], [0.95, [0, 0, 0]]],
      [`UpperArm${ws}`]: [[0, [0, 0, 0]], [0.25, [-2.2, 0, 0.2 * zOut(ws)]], [R, [-1.35, 0, 0]], [0.6, [-1.3, 0, 0]], [0.95, [0, 0, 0]]],
      [`ForeArm${ws}`]: [[0, [0, 0, 0]], [0.25, [-0.3, 0, 0]], [R, [0, 0, 0]], [0.95, [0, 0, 0]]],
      [`UpperArm${os}`]: [[0, [0, 0, 0]], [0.25, [-0.6, 0, 0.5 * zOut(os)]], [R, [-1.2, 0, 0.3 * zOut(os)]], [0.6, [-1.1, 0, 0.3 * zOut(os)]], [0.95, [0, 0, 0]]],
      Head: [[0, [0, 0, 0]], [0.25, [-0.15, 0, 0]], [R, [0.1, 0, 0]], [0.95, [0, 0, 0]]],
    };
    if (o.offStill) delete clips.Punch[`UpperArm${os}`];
  } else if (atk === 'breath') {
    // rears back with the head high, then lunges with the jaws forward at R (the fire leaves the mouth), arms spread
    clips.Punch = {
      Hips: [[0, [0, 0, 0]], [0.25, [-0.12, 0, 0]], [R, [0.15, 0, 0]], [0.6, [0.12, 0, 0]], [0.95, [0, 0, 0]]],
      Chest: [[0, [0, 0, 0]], [0.25, [-0.25, 0, 0]], [R, [0.3, 0, 0]], [0.6, [0.25, 0, 0]], [0.95, [0, 0, 0]]],
      Head: [[0, [0, 0, 0]], [0.25, [-0.35, 0, 0]], [R, [0.2, 0, 0]], [0.6, [0.15, 0, 0]], [0.95, [0, 0, 0]]],
      UpperArmR: [[0, [0, 0, 0]], [0.25, [-0.4, 0, -0.5]], [R, [-0.7, 0, -0.3]], [0.95, [0, 0, 0]]],
      UpperArmL: [[0, [0, 0, 0]], [0.25, [-0.4, 0, 0.5]], [R, [-0.7, 0, 0.3]], [0.95, [0, 0, 0]]],
      ForeArmR: [[0, [0, 0, 0]], [0.25, [-0.6, 0, 0]], [0.95, [0, 0, 0]]],
      ForeArmL: [[0, [0, 0, 0]], [0.25, [-0.6, 0, 0]], [0.95, [0, 0, 0]]],
      ThighR: [[0, [0, 0, 0]], [0.25, [0.2, 0, 0]], [R, [-0.35, 0, 0]], [0.95, [0, 0, 0]]],
      ShinR: [[0, [0, 0, 0]], [R, [0.3, 0, 0]], [0.95, [0, 0, 0]]],
      Tail: [[0, [0, 0, 0]], [0.25, [-0.2, 0, 0]], [R, [0.25, 0, 0]], [0.95, [0, 0, 0]]],
    };
  } else if (atk === 'melee') {
    // the weapon raised over the head, brought down across the front, then back to guard
    clips.Punch = {
      Hips: [[0, [0, 0, 0]], [0.22, [-0.05, (ws === 'R' ? -1 : 1) * 0.15, 0]], [0.36, [0.1, (ws === 'R' ? 1 : -1) * 0.2, 0]], [0.55, [0.08, (ws === 'R' ? 1 : -1) * 0.15, 0]], [0.9, [0, 0, 0]]],
      Chest: [[0, [0, 0, 0]], [0.22, [-0.2, (ws === 'R' ? -1 : 1) * 0.3, 0]], [0.36, [0.3, (ws === 'R' ? 1 : -1) * 0.3, 0]], [0.55, [0.25, (ws === 'R' ? 1 : -1) * 0.25, 0]], [0.9, [0, 0, 0]]],
      [`UpperArm${ws}`]: [[0, [0, 0, 0]], [0.22, [-2.6, 0, 0.3 * zOut(ws)]], [0.36, [-0.5, 0, -0.2 * zOut(ws)]], [0.55, [-0.4, 0, -0.25 * zOut(ws)]], [0.9, [0, 0, 0]]],
      [`ForeArm${ws}`]: [[0, [0, 0, 0]], [0.22, [-0.8, 0, 0]], [0.36, [-0.1, 0, 0]], [0.9, [0, 0, 0]]],
      [`UpperArm${os}`]: [[0, [0, 0, 0]], [0.22, [-0.5, 0, 0.2 * zOut(os)]], [0.36, [-0.8, 0, 0.1 * zOut(os)]], [0.9, [0, 0, 0]]],
      Head: [[0, [0, 0, 0]], [0.22, [-0.1, 0, 0]], [0.36, [0.12, 0, 0]], [0.9, [0, 0, 0]]],
      ThighR: [[0, [0, 0, 0]], [0.36, [ws === 'R' ? 0.25 : -0.35, 0, 0]], [0.9, [0, 0, 0]]],
      ThighL: [[0, [0, 0, 0]], [0.36, [ws === 'L' ? 0.25 : -0.35, 0, 0]], [0.9, [0, 0, 0]]],
    };
  } else {
    // bare hands: a wide swing of the right arm, then the left (a claw / a club of a fist)
    clips.Punch = {
      Chest: [[0, [0, 0, 0]], [0.18, [-0.1, -0.35, 0]], [0.32, [0.25, 0.35, 0]], [0.5, [0.2, -0.3, 0]], [0.62, [0.25, -0.35, 0]], [0.95, [0, 0, 0]]],
      UpperArmR: [[0, [0, 0, 0]], [0.18, [-1.5, 0, -0.4]], [0.32, [-0.6, 0, 0.35]], [0.5, [-0.3, 0, 0]], [0.95, [0, 0, 0]]],
      ForeArmR: [[0, [0, 0, 0]], [0.18, [-0.9, 0, 0]], [0.32, [-0.2, 0, 0]], [0.95, [0, 0, 0]]],
      UpperArmL: [[0, [0, 0, 0]], [0.32, [-0.6, 0, 0.3]], [0.48, [-1.5, 0, 0.4]], [0.62, [-0.6, 0, -0.35]], [0.95, [0, 0, 0]]],
      ForeArmL: [[0, [0, 0, 0]], [0.48, [-0.9, 0, 0]], [0.62, [-0.2, 0, 0]], [0.95, [0, 0, 0]]],
      Head: [[0, [0, 0, 0]], [0.32, [0.15, 0, 0]], [0.62, [0.15, 0, 0]], [0.95, [0, 0, 0]]],
      ThighR: [[0, [0, 0, 0]], [0.32, [-0.3, 0, 0]], [0.95, [0, 0, 0]]],
    };
  }
  clips.HitReact = {
    Hips: [[0, [0, 0, 0]], [0.1, [-0.1, 0, 0.04]], [0.4, [0, 0, 0]]],
    Chest: [[0, [0, 0, 0]], [0.1, [-0.2, 0.1, 0]], [0.4, [0, 0, 0]]],
    Head: [[0, [0, 0, 0]], [0.1, [-0.3, -0.12, 0.08]], [0.4, [0, 0, 0]]],
    UpperArmR: [[0, [0, 0, 0]], [0.1, [-0.3, 0, -0.3]], [0.4, [0, 0, 0]]],
    UpperArmL: [[0, [0, 0, 0]], [0.1, [-0.3, 0, 0.3]], [0.4, [0, 0, 0]]],
  };
  clips.Death = {
    Root: [[0, [0, 0, 0]], [0.3, [0.12, 0, 0]], [1.0, [-1.5, 0, 0.12]]],
    Chest: [[0, [0, 0, 0]], [0.3, [0.3, 0, 0]], [1.0, [-0.15, 0, 0]]],
    Head: [[0, [0, 0, 0]], [0.3, [0.35, 0, 0]], [1.0, [-0.3, 0.3, 0.1]]],
    UpperArmR: [[0, [0, 0, 0]], [0.3, [0.3, 0, -0.2]], [1.0, [-0.8, 0, -1.1]]],
    UpperArmL: [[0, [0, 0, 0]], [0.3, [0.3, 0, 0.2]], [1.0, [-0.8, 0, 1.1]]],
    ThighR: [[0, [0, 0, 0]], [0.3, [-0.5, 0, 0]], [1.0, [-0.2, 0, 0]]],
    ShinR: [[0, [0, 0, 0]], [0.3, [0.8, 0, 0]], [1.0, [0.2, 0, 0]]],
    'Root.t': [[0, [0, 0, 0]], [0.3, [0, -0.04, 0]], [1.0, [0, 0.02, -0.05]]],
  };
  if (o.tail !== undefined) {
    clips.Idle.Tail = loop(2.4, 16, (a) => [S(a * 2) * 0.05, S(a) * 0.25, 0]);
    clips.Walk.Tail = loop(0.9, 16, (a) => [S(a * 2) * 0.06, -S(a) * 0.3, 0]);
    clips.HitReact.Tail = [[0, [0, 0, 0]], [0.1, [0.2, 0.2, 0]], [0.4, [0, 0, 0]]];
  }
  if (o.tpose) {
    // every clip keys both arms (the lowering is put under their keys when baked, see rig())
    for (const c of Object.values(clips)) for (const s of ['R', 'L']) for (const b of ['UpperArm', 'ForeArm']) {
      const k = c[`${b}${s}`] ?? [[0, [0, 0, 0]]];
      c[`${b}${s}`] = k;
    }
  }
  void m; void keys;
  return clips;
}

function quadClips() {
  const clips = {};
  clips.Idle = {
    Chest: loop(2.4, 16, (a) => [S(a * 2) * 0.02, 0, 0]),
    Head: loop(2.4, 16, (a) => [S(a * 2 + 0.6) * 0.05, S(a) * 0.12, 0]),
    Tail: loop(2.4, 16, (a) => [0, S(a) * 0.3, 0]),
    'Hips.t': loop(2.4, 16, (a) => [0, S(a * 2) * 0.004, 0]),
  };
  // a trot: diagonal pairs together (front right with back left)
  const sw = 0.55;
  clips.Walk = {
    FrontR: loop(0.7, 16, (a) => [-S(a) * sw, 0, 0]),
    BackL: loop(0.7, 16, (a) => [-S(a) * sw, 0, 0]),
    FrontL: loop(0.7, 16, (a) => [S(a) * sw, 0, 0]),
    BackR: loop(0.7, 16, (a) => [S(a) * sw, 0, 0]),
    FrontLowR: loop(0.7, 16, (a) => [-Math.max(0, S(a + 1)) * 0.6, 0, 0]),
    FrontLowL: loop(0.7, 16, (a) => [-Math.max(0, -S(a + 1)) * 0.6, 0, 0]),
    BackLowR: loop(0.7, 16, (a) => [Math.max(0, -S(a + 1)) * 0.6, 0, 0]),
    BackLowL: loop(0.7, 16, (a) => [Math.max(0, S(a + 1)) * 0.6, 0, 0]),
    Chest: loop(0.7, 16, (a) => [S(a * 2) * 0.03, S(a) * 0.04, 0]),
    Head: loop(0.7, 16, (a) => [S(a * 2 + 1) * 0.06, 0, 0]),
    Tail: loop(0.7, 16, (a) => [S(a * 2) * 0.1, S(a) * 0.3, 0]),
    'Hips.t': loop(0.7, 16, (a) => [0, Math.abs(S(a)) * 0.02, 0]),
  };
  // a pounce and bite: crouch back, spring forward with the forelegs up, head snapping down
  clips.Punch = {
    Hips: [[0, [0, 0, 0]], [0.2, [0.12, 0, 0]], [0.38, [-0.18, 0, 0]], [0.55, [0.05, 0, 0]], [0.85, [0, 0, 0]]],
    'Hips.t': [[0, [0, 0, 0]], [0.2, [0, -0.04, -0.06]], [0.38, [0, 0.05, 0.12]], [0.55, [0, 0, 0.06]], [0.85, [0, 0, 0]]],
    Chest: [[0, [0, 0, 0]], [0.2, [0.05, 0, 0]], [0.38, [-0.2, 0, 0]], [0.55, [0.2, 0, 0]], [0.85, [0, 0, 0]]],
    Head: [[0, [0, 0, 0]], [0.2, [-0.3, 0, 0]], [0.38, [-0.35, 0, 0]], [0.48, [0.45, 0, 0]], [0.6, [0.3, 0, 0]], [0.85, [0, 0, 0]]],
    FrontR: [[0, [0, 0, 0]], [0.2, [0.3, 0, 0]], [0.38, [-0.9, 0, 0]], [0.55, [0.1, 0, 0]], [0.85, [0, 0, 0]]],
    FrontL: [[0, [0, 0, 0]], [0.2, [0.3, 0, 0]], [0.4, [-0.8, 0, 0]], [0.57, [0.1, 0, 0]], [0.85, [0, 0, 0]]],
    FrontLowR: [[0, [0, 0, 0]], [0.38, [-0.7, 0, 0]], [0.55, [0, 0, 0]]],
    FrontLowL: [[0, [0, 0, 0]], [0.4, [-0.7, 0, 0]], [0.57, [0, 0, 0]]],
    BackR: [[0, [0, 0, 0]], [0.2, [-0.3, 0, 0]], [0.38, [0.4, 0, 0]], [0.85, [0, 0, 0]]],
    BackL: [[0, [0, 0, 0]], [0.2, [-0.3, 0, 0]], [0.38, [0.4, 0, 0]], [0.85, [0, 0, 0]]],
  };
  clips.HitReact = {
    Chest: [[0, [0, 0, 0]], [0.1, [-0.12, 0.1, 0]], [0.4, [0, 0, 0]]],
    Head: [[0, [0, 0, 0]], [0.1, [-0.35, -0.2, 0]], [0.4, [0, 0, 0]]],
    'Hips.t': [[0, [0, 0, 0]], [0.1, [0, 0, -0.03]], [0.4, [0, 0, 0]]],
  };
  clips.Death = {
    Root: [[0, [0, 0, 0]], [0.25, [0, 0, -0.1]], [0.9, [0, 0, 1.45]]],
    'Root.t': [[0, [0, 0, 0]], [0.9, [0.02, 0.01, 0]]],
    Head: [[0, [0, 0, 0]], [0.9, [0.4, 0, 0]]],
    FrontR: [[0, [0, 0, 0]], [0.9, [-0.5, 0, 0]]],
    BackR: [[0, [0, 0, 0]], [0.9, [0.5, 0, 0]]],
    Tail: [[0, [0, 0, 0]], [0.9, [0.3, 0, 0]]],
  };
  return clips;
}

// ------------------------------------------------------------------ bugs: spiders, scorpions, a mantis
// Legs radiate from the body: a vertex outside the body's outline (seen from above) and below legTop is leg. Each
// side's leg vertices are split into `legs` legs by their angle around the hub (where the legs leave the body), so a
// leg that bends forward or back still stays whole. Each leg gets an upper bone at its root and a lower one at its
// highest point (a spider's knee); the body gets a Head in front and a chain of Tail bones behind (a spider's abdomen,
// a scorpion's curled sting).

/** Half width of the body at depth w: o.body = [[w, half u], ...] front to back, else measured from thick columns. */
function bodyOutline(N, o) {
  if (o.body) return o.body;
  // a column (u, w) of the body is tall; a leg seen from above is thin. From the middle outward, the body ends at
  // the first thin column.
  const bins = new Map();
  for (let i = 0; i < N.length; i += 3) {
    const u = N[i], v = N[i + 1], w = N[i + 2];
    const k = `${Math.round(w / 0.025)},${Math.round(Math.abs(u) / 0.015)}`;
    const b = bins.get(k) ?? [9, -9];
    b[0] = Math.min(b[0], v); b[1] = Math.max(b[1], v);
    bins.set(k, b);
  }
  let w0 = 9, w1 = -9;
  for (let i = 2; i < N.length; i += 3) { w0 = Math.min(w0, N[i]); w1 = Math.max(w1, N[i]); }
  const out = [];
  for (let wi = Math.round(w1 / 0.025); wi >= Math.round(w0 / 0.025); wi--) {
    let ui = 0;
    while (true) {
      const b = bins.get(`${wi},${ui}`);
      if (!b || b[1] - b[0] < (o.thick ?? 0.12)) break;
      ui++;
    }
    out.push([wi * 0.025, ui * 0.015]);
  }
  return out;
}

function halfAt(prof, w) {
  if (w >= prof[0][0]) return prof[0][1];
  for (let i = 1; i < prof.length; i++) if (w >= prof[i][0]) {
    const [wa, ua] = prof[i - 1], [wb, ub] = prof[i];
    return ub + ((w - wb) / (wa - wb)) * (ua - ub);
  }
  return prof[prof.length - 1][1];
}

function measureBug(N, I, o) {
  const prof = bodyOutline(N, o);
  const legTop = o.legTop ?? 0.6;
  // (under: [v, half u]: below v, under an overhanging shell, the body is only that wide)
  const edge = (u, v, w) => (v < legTop && !(o.noLeg && o.noLeg(u, v, w)) ? Math.abs(u) - (o.under && v < o.under[0] ? Math.min(o.under[1], halfAt(prof, w)) : halfAt(prof, w)) : -1);
  const nv = N.length / 3;
  const pts = [];
  const isLeg = new Uint8Array(nv);
  for (let i = 0; i < nv; i++) {
    const u = N[3 * i], v = N[3 * i + 1], w = N[3 * i + 2];
    const e = edge(u, v, w);
    if (e > 0) { pts.push([u, v, w, e, i]); isLeg[i] = 1; }
  }
  const near = pts.filter((p) => p[3] < 0.04);
  const hub = o.hub ?? near.reduce((a, p) => a + p[2], 0) / Math.max(1, near.length);
  const hipV = o.hipV ?? near.reduce((a, p) => a + p[1], 0) / Math.max(1, near.length);
  const n = o.legs ?? 4;
  const ang = (u, w) => Math.atan2(Math.abs(u), w - hub);
  // the leg vertices fall apart into pieces once the body is taken away: each piece is a leg (or a bit of one)
  const par = Int32Array.from({ length: nv }, (_, i) => i);
  const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  // (vertices split along texture seams are one point: join them first)
  const at = new Map();
  for (let i = 0; i < nv; i++) {
    if (!isLeg[i]) continue;
    const k = `${Math.round(N[3 * i] * 2000)},${Math.round(N[3 * i + 1] * 2000)},${Math.round(N[3 * i + 2] * 2000)}`;
    if (at.has(k)) par[find(i)] = find(at.get(k)); else at.set(k, i);
  }
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    if (isLeg[a] && isLeg[b]) par[find(a)] = find(b);
    if (isLeg[b] && isLeg[c]) par[find(b)] = find(c);
    if (isLeg[a] && isLeg[c]) par[find(a)] = find(c);
  }
  const avg = (a) => a.reduce((s, p) => [s[0] + p[0] / a.length, s[1] + p[1] / a.length, s[2] + p[2] / a.length], [0, 0, 0]);
  const legOf = new Int16Array(nv).fill(-1);
  const legs = { R: [], L: [] };
  // neighbours over the leg vertices (welded), for growing each leg out from its root along the surface
  const adj = Array.from({ length: nv }, () => []);
  for (let t = 0; t < I.length; t += 3) for (const [x, y] of [[I[t], I[t + 1]], [I[t + 1], I[t + 2]], [I[t], I[t + 2]]]) {
    if (!isLeg[x] || !isLeg[y]) continue;
    const d = Math.hypot(N[3 * x] - N[3 * y], N[3 * x + 1] - N[3 * y + 1], N[3 * x + 2] - N[3 * y + 2]);
    adj[x].push([y, d]); adj[y].push([x, d]);
  }
  for (const [, i] of at) { const r = find(i); if (r !== i) { adj[i].push([r, 0]); adj[r].push([i, 0]); } }
  for (let i = 0; i < nv; i++) if (isLeg[i] && find(i) !== i) { const r = find(i); adj[i].push([r, 0]); adj[r].push([i, 0]); }
  const touchesBody = new Uint8Array(nv);
  for (let t = 0; t < I.length; t += 3) {
    const tri = [I[t], I[t + 1], I[t + 2]];
    if (tri.some((x) => !isLeg[x])) for (const x of tri) if (isLeg[x]) touchesBody[x] = 1;
  }
  for (const S of ['R', 'L']) {
    const all = pts.filter((p) => (S === 'R' ? p[0] < 0 : p[0] >= 0));
    const sideOk = (i) => isLeg[i] && (S === 'R' ? N[3 * i] < 0 : N[3 * i] >= 0);
    // each side's leg vertices grouped by their angle around the hub (claws, big, cut off first by depth)
    const clawPts = o.clawW !== undefined ? all.filter((p) => p[2] > o.clawW) : [];
    const rest = clawPts.length ? all.filter((p) => p[2] <= o.clawW) : all;
    const off = clawPts.length ? 1 : 0;
    const nc = n - off;
    const th = rest.map((p) => ang(p[0], p[2])).sort((x, y) => x - y);
    let cen = o.legAng ? o.legAng.map((d) => (d * Math.PI) / 180) : Array.from({ length: nc }, (_, i) => th[Math.floor(((i + 0.5) / nc) * th.length)] ?? 0);
    for (let it = 0; it < 40 && !o.legAng; it++) {
      const sm = cen.map(() => [0, 0]);
      for (const t of th) { let j = 0; for (let k = 1; k < cen.length; k++) if (Math.abs(t - cen[k]) < Math.abs(t - cen[j])) j = k; sm[j][0] += t; sm[j][1]++; }
      cen = sm.map((x, j) => (x[1] ? x[0] / x[1] : cen[j]));
    }
    if (process.env.BUGDBG) console.log(S, 'centres', cen.map((c) => Math.round((c * 180) / Math.PI)).join(' '), 'n', rest.length);
    for (const p of clawPts) legOf[p[4]] = 0;
    for (const p of rest) { const t = ang(p[0], p[2]); let j = 0; for (let k = 1; k < cen.length; k++) if (Math.abs(t - cen[k]) < Math.abs(t - cen[j])) j = k; legOf[p[4]] = j + off; }
    // whole pieces first: a piece that is mostly one leg is all that leg (its tip curving toward the next leg's angle
    // stays on it); a small loose piece (a foot not joined on) goes with the leg nearest to it
    {
      const seen = new Uint8Array(nv);
      const comps = [];
      for (const p of all) {
        if (seen[p[4]]) continue;
        const cp = [p[4]];
        seen[p[4]] = 1;
        for (let q = 0; q < cp.length; q++) for (const [y] of adj[cp[q]]) if (sideOk(y) && !seen[y]) { seen[y] = 1; cp.push(y); }
        comps.push(cp);
      }
      if (o.wholePieces) {
        // legs modelled as separate sticks: the n biggest pieces are the legs, front to back by angle; every other
        // piece hangs off the leg piece nearest to it
        const big = [...comps].sort((x, y) => y.length - x.length).slice(0, n);
        const angOf = (cp) => { const c = avg(cp.map((v) => [N[3 * v], N[3 * v + 1], N[3 * v + 2]])); return ang(c[0], c[2]); };
        big.sort((x, y) => angOf(x) - angOf(y));
        big.forEach((cp, j) => { for (const v of cp) legOf[v] = j; });
        for (const cp of comps) if (!big.includes(cp)) {
          let bd = 9, bj = 0;
          big.forEach((bc, j) => {
            for (let z = 0; z < cp.length; z += Math.max(1, Math.floor(cp.length / 30))) for (let q = 0; q < bc.length; q += 3) {
              const d = Math.hypot(N[3 * bc[q]] - N[3 * cp[z]], N[3 * bc[q] + 1] - N[3 * cp[z] + 1], N[3 * bc[q] + 2] - N[3 * cp[z] + 2]);
              if (d < bd) { bd = d; bj = j; }
            }
          });
          for (const v of cp) legOf[v] = bj;
        }
      }
      const tot = new Map();
      for (const p of all) tot.set(legOf[p[4]], (tot.get(legOf[p[4]]) ?? 0) + 1);
      for (const cp of comps) {
        const h = new Map();
        for (const v of cp) h.set(legOf[v], (h.get(legOf[v]) ?? 0) + 1);
        const [best] = [...h.entries()].sort((a2, b2) => b2[1] - a2[1])[0];
        if (process.env.BUGDBG && cp.length > 50) console.log(S, 'comp', cp.length, JSON.stringify(Object.fromEntries(h)));
        // (a label with most of its vertices here is a leg of its own, fused to this one: it stays)
        for (const v of cp) if (legOf[v] !== best && h.get(legOf[v]) < 0.5 * tot.get(legOf[v])) legOf[v] = best;
      }
      // (a piece that never touches the body, a foot or a shin modelled on its own, hangs off the piece nearest to it;
      // pieces are taken nearest the body first, so a chain of them follows its leg out)
      const avgLeg = all.length / Math.max(1, n);
      const minE = (cp) => Math.min(...cp.map((v) => edge(N[3 * v], N[3 * v + 1], N[3 * v + 2])));
      const loose = o.wholePieces ? [] : comps.filter((cp) => cp.length < avgLeg * 0.2 || (cp.length < avgLeg * 0.5 && !cp.some((v) => touchesBody[v])));
      loose.sort((x, y) => minE(x) - minE(y));
      // (only joined to pieces that are anchored to the body, or ones already joined: never all onto one leg)
      const pending = new Set(loose.flat());
      if (process.env.BUGDBG) console.log(S, 'pieces', comps.map((cp) => `${cp.length}:${minE(cp).toFixed(2)}:${legOf[cp[0]]}`).join(' '));
      if (process.env.BUGDBG) console.log(S, 'comps', comps.length, 'loose', loose.length, 'touching', comps.filter((cp) => cp.some((v) => touchesBody[v])).map((cp) => cp.length).join(','));
      if (loose.length < comps.length) for (const cp of loose) {
        for (const v of cp) pending.delete(v);
        const inC = new Set(cp);
        const c0 = cp[0];
        let bd = 9, bl = legOf[c0];
        for (let q = 0; q < all.length; q += 2) {
          const y = all[q][4];
          if (inC.has(y) || pending.has(y)) continue;
          let d = 9;
          for (let z = 0; z < cp.length; z += Math.max(1, Math.floor(cp.length / 40))) d = Math.min(d, Math.hypot(N[3 * y] - N[3 * cp[z]], N[3 * y + 1] - N[3 * cp[z] + 1], N[3 * y + 2] - N[3 * cp[z] + 2]));
          if (d < bd) { bd = d; bl = legOf[y]; }
        }
        for (const v of cp) legOf[v] = bl;
      }
    }
    // a leg that curves into its neighbour's angle leaves an island of the wrong label: an island much smaller than
    // its leg takes the label of the leg it touches most
    for (let pass = 0; pass < (o.wholePieces ? 0 : 3); pass++) {
      const seen = new Uint8Array(nv);
      const isls = [];
      for (const p of all) {
        if (seen[p[4]]) continue;
        const lab0 = legOf[p[4]];
        const isl = [p[4]], touch = new Map();
        seen[p[4]] = 1;
        for (let q = 0; q < isl.length; q++) for (const [y] of adj[isl[q]]) {
          if (!sideOk(y)) continue;
          if (legOf[y] === lab0) { if (!seen[y]) { seen[y] = 1; isl.push(y); } } else touch.set(legOf[y], (touch.get(legOf[y]) ?? 0) + 1);
        }
        isls.push({ lab0, isl, touch });
      }
      const biggest = new Map();
      for (const x of isls) if (x.isl.length > (biggest.get(x.lab0)?.isl.length ?? 0)) biggest.set(x.lab0, x);
      for (const x of isls) if (x.isl.length < 0.25 * biggest.get(x.lab0).isl.length && x.touch.size) {
        const to = [...x.touch.entries()].sort((a2, b2) => b2[1] - a2[1])[0][0];
        for (const v of x.isl) legOf[v] = to;
      }
    }
    if (process.env.BUGDBG) { const h = {}; for (const p of all) h[legOf[p[4]]] = (h[legOf[p[4]]] ?? 0) + 1; console.log(S, 'after', JSON.stringify(h)); }
    const groups = Array.from({ length: cen.length + off }, () => []);
    for (const p of all) groups[legOf[p[4]]].push(p);
    const claws = clawPts;
    groups.forEach((mem, j) => {
      const byE = [...mem].sort((a, b) => a[3] - b[3]);
      const hip = avg(byE.slice(0, Math.max(1, Math.floor(byE.length * 0.08))));
      if (!mem.length) { legs[S].push({ hip: [0, hipV, hub], knee: [0, hipV, hub], tip: [0, hipV, hub], dir: [S === 'R' ? -1 : 1, 0], kt: 0, claw: false }); return; }
      const far = (p) => Math.hypot(p[0] - hip[0], p[1] - hip[1], p[2] - hip[2]);
      const byD = [...mem].sort((a, b) => far(a) - far(b));
      const tip = avg(byD.slice(Math.floor(byD.length * 0.92)));
      const out = mem.filter((p) => p[3] > 0.06);
      const byV = [...(out.length ? out : mem)].sort((a, b) => b[1] - a[1]);
      let knee = avg(byV.slice(0, Math.max(1, Math.floor(byV.length * 0.08))));
      // a leg that only goes down and out (no raised knee): bend it halfway
      if (knee[1] < hip[1] + 0.02) knee = [(hip[0] + tip[0]) / 2, (hip[1] + tip[1]) / 2, (hip[2] + tip[2]) / 2];
      const d = [tip[0] - hip[0], tip[2] - hip[2]];
      const dl = Math.hypot(d[0], d[1]) || 1;
      const kt = ((knee[0] - hip[0]) * d[0] + (knee[2] - hip[2]) * d[1]) / dl;
      for (const p of mem) legOf[p[4]] = j;
      legs[S].push({ hip, knee, tip, dir: [d[0] / dl, d[1] / dl], kt, claw: claws.length > 0 && j === 0 });
    });
  }
  const bodyFront = prof[0][0];
  return { prof, legTop, edge, hub, hipV, legs, legOf, ang, head: o.head ?? bodyFront - 0.12, tail: o.tail ?? [[hipV + 0.05, hub - 0.12]] };
}

const legName = (S, j) => `Leg${j}${S}`;
const lowName = (S, j) => `Low${j}${S}`;

function bugBones(m, o) {
  const B = [
    { name: 'Root', p: [0, 0, 0], parent: -1 },
    { name: 'Body', p: [0, m.hipV, m.hub], parent: 0 },
    { name: 'Head', p: o.headV !== undefined ? [0, o.headV, m.hub] : [0, m.hipV, m.head], parent: 1 },
  ];
  m.tail.forEach(([v, w], i) => B.push({ name: `Tail${i}`, p: [0, v, w], parent: i ? B.length - 1 : 1 }));
  for (const S of ['R', 'L']) m.legs[S].forEach((l, j) => {
    B.push({ name: legName(S, j), p: l.hip, parent: 1 });
    B.push({ name: lowName(S, j), p: l.knee, parent: B.length - 1 });
  });
  return B;
}

function bugWeights(m, o) {
  const T = m.tail;
  return (u, v, w, _, i) => {
    const e = m.edge(u, v, w);
    const body = () => {
      // the tail chain: nearest point on the polyline (v, w) through its bones, from the body's back
      if (T.length && (o.isTail ? o.isTail(u, v, w) : w < T[0][1] + 0.03)) {
        const last = T[T.length - 1], prev = T[T.length - 2] ?? [last[0], last[1] + 0.3];
        const pts = [...T, o.tailTip ?? [2 * last[0] - prev[0], 2 * last[1] - prev[1]]];
        let best = 9, bi = 0, bt = 0;
        for (let i = 0; i < pts.length - 1; i++) {
          const [va, wa] = pts[i], [vb, wb] = pts[i + 1];
          const dv = vb - va, dw = wb - wa, L2 = dv * dv + dw * dw || 1;
          const t = Math.max(0, Math.min(1, ((v - va) * dv + (w - wa) * dw) / L2));
          const dd = Math.hypot(v - va - dv * t, w - wa - dw * t);
          if (dd < best) { best = dd; bi = i; bt = t; }
        }
        // blend the root of each segment into the previous bone
        const k = o.isTail ? 1 : ss(T[0][1] + 0.03, T[0][1] - 0.03, w);
        const cur = `Tail${Math.min(bi, T.length - 1)}`;
        if (bi === 0) return { [cur]: k, Body: 1 - k };
        const blend = ss(0, 0.25, bt);
        if (bi > T.length - 1) return { [cur]: 1 };
        return { [cur]: blend, [`Tail${bi - 1}`]: 1 - blend };
      }
      if (o.headV !== undefined) { const t = ss(o.headV - 0.03, o.headV + 0.03, v); return t > 0 ? { Head: t, Body: 1 - t } : { Body: 1 }; }
      if (w > m.head - 0.03) { const t = ss(m.head - 0.03, m.head + 0.03, w); return { Head: t, Body: 1 - t }; }
      return { Body: 1 };
    };
    if (e <= 0) return body();
    const S = m.legSide?.[i] ?? (u < 0 ? 'R' : 'L');
    const j = m.legOf[i];
    if (j < 0) return body();
    const l = m.legs[S][j];
    const t = (u - l.hip[0]) * l.dir[0] + (w - l.hip[2]) * l.dir[1];
    const k = ss(0, 0.035, e);
    const f = ss(l.kt - 0.03, l.kt + 0.03, t);
    const rest = body();
    const wts = { [legName(S, j)]: k * (1 - f), [lowName(S, j)]: k * f };
    for (const [b, x] of Object.entries(rest)) wts[b] = (wts[b] ?? 0) + x * (1 - k);
    return wts;
  };
}

/** Axis-angle quaternion. */
const qAx = (ax, a) => { const s = Math.sin(a / 2); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(a / 2)]; };
const qMul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];

function bugClips(m, o) {
  const clips = { Idle: {}, Walk: {}, Punch: {}, HitReact: {}, Death: {} };
  const kind = o.kind ?? 'spider';
  // a leg's pose: `fwd` radians of swing toward the front (about the vertical), `lift` radians raising its tip
  // (about the horizontal across the leg); the lower leg bends by `bend` about the same horizontal
  const pose = (S, l, fwd, lift) => {
    const yaw = qAx([0, 1, 0], fwd * (S === 'L' ? -1 : 1));
    const k = [-l.dir[1], 0, l.dir[0]];
    return qMul(yaw, qAx(k, lift));
  };
  const bendQ = (l, a) => qAx([-l.dir[1], 0, l.dir[0]], a);
  const T = 0.62;
  const steps = 16;
  const A = o.stride ?? 0.32, LIFT = o.lift ?? 0.32;
  for (const S of ['R', 'L']) m.legs[S].forEach((l, j) => {
    const up = legName(S, j), lo = lowName(S, j);
    if (l.claw) {
      // claws / raptorial arms: held up, open and close; a little sway in a walk
      clips.Idle[up] = loop(2.4, steps, (a) => pose(S, l, 0.04 * Math.sin(a), 0.05 + 0.04 * Math.sin(a * 2)));
      clips.Idle[lo] = loop(2.4, steps, (a) => bendQ(l, 0.1 * Math.sin(a * 2 + (S === 'L' ? 1 : 0))));
      if (kind === 'mantis') {
        // the mantis's big raptorial arms rock with its steps: left and right in turn, lifting and folding
        const ph = S === 'L' ? Math.PI : 0;
        clips.Walk[up] = loop(T, steps, (a) => pose(S, l, 0.22 * Math.sin(a + ph), 0.1 + 0.2 * Math.max(0, Math.cos(a + ph))));
        clips.Walk[lo] = loop(T, steps, (a) => bendQ(l, -0.3 * Math.max(0, Math.cos(a + ph)) + 0.12 * Math.sin(a + ph)));
      } else {
        clips.Walk[up] = loop(T, steps, (a) => pose(S, l, 0.08 * Math.sin(a + (S === 'L' ? Math.PI : 0)), 0.08));
        clips.Walk[lo] = loop(T, steps, (a) => bendQ(l, -0.08 + 0.06 * Math.sin(a)));
      }
      // the strike: wind up (raised, pulled back), then lunge forward and down, snap shut
      const sgn = kind === 'mantis' ? 1 : 1;
      clips.Punch[up] = [[0, pose(S, l, 0, 0)], [0.22, pose(S, l, -0.25, 0.55 * sgn)], [0.38, pose(S, l, 0.35, -0.25)], [0.55, pose(S, l, 0.25, -0.15)], [0.9, pose(S, l, 0, 0)]];
      clips.Punch[lo] = [[0, bendQ(l, 0)], [0.22, bendQ(l, -0.5)], [0.38, bendQ(l, 0.35)], [0.55, bendQ(l, 0.2)], [0.9, bendQ(l, 0)]];
      clips.HitReact[up] = [[0, pose(S, l, 0, 0)], [0.1, pose(S, l, -0.15, 0.25)], [0.4, pose(S, l, 0, 0)]];
      clips.Death[up] = [[0, pose(S, l, 0, 0)], [0.3, pose(S, l, -0.2, 0.4)], [1.0, pose(S, l, -0.3, -0.5)]];
      clips.Death[lo] = [[0, bendQ(l, 0)], [1.0, bendQ(l, -0.9)]];
      return;
    }
    if (kind === 'octopus') {
      // tentacles: each waves on its own beat, curling at the tip, faster and wider while it moves
      const ph = j * 1.7 + (S === 'L' ? 0.9 : 0);
      const wave = (sp, amp) => (a) => pose(S, l, Math.cos(a * sp + ph) * amp * 0.6, Math.sin(a * sp + ph) * amp);
      const curl = (sp, amp) => (a) => bendQ(l, Math.sin(a * sp + ph + 1.2) * amp);
      clips.Idle[up] = loop(2.4, 32, wave(2, 0.22));
      clips.Idle[lo] = loop(2.4, 32, curl(2, 0.45));
      clips.Walk[up] = loop(T * 2, 32, wave(2, 0.35));
      clips.Walk[lo] = loop(T * 2, 32, curl(2, 0.6));
      clips.Punch[up] = [[0, pose(S, l, 0, 0)], [0.22, pose(S, l, -0.1, 0.5)], [0.38, pose(S, l, 0.3, -0.2)], [0.9, pose(S, l, 0, 0)]];
      clips.Punch[lo] = [[0, bendQ(l, 0)], [0.22, bendQ(l, 0.6)], [0.38, bendQ(l, -0.3)], [0.9, bendQ(l, 0)]];
      clips.HitReact[up] = [[0, pose(S, l, 0, 0)], [0.1, pose(S, l, 0, 0.3)], [0.4, pose(S, l, 0, 0)]];
      clips.Death[up] = [[0, pose(S, l, 0, 0)], [1.0, pose(S, l, 0, -0.3)]];
      clips.Death[lo] = [[0, bendQ(l, 0)], [1.0, bendQ(l, 0.8)]];
      return;
    }
    // walking legs: alternate groups (front right with the second left...), each swings forward with its tip lifted,
    // then pushes back planted
    const ph = ((j + (S === 'L' ? 1 : 0)) % 2) * Math.PI;
    clips.Walk[up] = loop(T, steps, (a) => pose(S, l, Math.sin(a + ph) * A, Math.max(0, Math.cos(a + ph)) * LIFT));
    clips.Walk[lo] = loop(T, steps, (a) => bendQ(l, -Math.max(0, Math.cos(a + ph)) * LIFT * (o.bend ?? 0.45)));
    clips.Idle[up] = loop(2.4, steps, (a) => pose(S, l, 0.025 * Math.sin(a + j), 0.02 * Math.sin(a * 2 + j * 1.3)));
    // the attack: the front pair rises (a spider rearing up), the rest brace
    const front = j === (o.claws ?? 0);
    if (kind === 'spider' && front) {
      clips.Punch[up] = [[0, pose(S, l, 0, 0)], [0.22, pose(S, l, 0.2, 0.8)], [0.38, pose(S, l, 0.15, -0.15)], [0.55, pose(S, l, 0.1, -0.05)], [0.9, pose(S, l, 0, 0)]];
      clips.Punch[lo] = [[0, bendQ(l, 0)], [0.22, bendQ(l, -0.3)], [0.38, bendQ(l, 0.25)], [0.9, bendQ(l, 0)]];
    } else {
      clips.Punch[up] = [[0, pose(S, l, 0, 0)], [0.22, pose(S, l, -0.06, 0.06)], [0.38, pose(S, l, 0.06, -0.04)], [0.9, pose(S, l, 0, 0)]];
    }
    clips.HitReact[up] = [[0, pose(S, l, 0, 0)], [0.1, pose(S, l, 0, 0.18)], [0.4, pose(S, l, 0, 0)]];
    // death: the legs curl in under it like a dead bug's
    clips.Death[up] = [[0, pose(S, l, 0, 0)], [0.3, pose(S, l, 0, 0.3)], [1.0, pose(S, l, 0, 0.55)]];
    clips.Death[lo] = [[0, bendQ(l, 0)], [0.3, bendQ(l, -0.4)], [1.0, bendQ(l, -1.3)]];
  });
  const X = (a) => qAx([1, 0, 0], a), Y = (a) => qAx([0, 1, 0], a), Z = (a) => qAx([0, 0, 1], a);
  clips.Idle.Body = loop(2.4, steps, (a) => qMul(X(0.015 * Math.sin(a * 2)), Z(0.01 * Math.sin(a))));
  clips.Idle['Body.t'] = loop(2.4, steps, (a) => [0, 0.004 * Math.sin(a * 2), 0]);
  clips.Idle.Head = loop(2.4, steps, (a) => qMul(Y(0.06 * Math.sin(a)), X(0.03 * Math.sin(a * 2 + 0.6))));
  clips.Walk.Body = loop(T, steps, (a) => qMul(Z(0.025 * Math.sin(a)), X(0.015 * Math.sin(a * 2))));
  clips.Walk['Body.t'] = loop(T, steps, (a) => [0, Math.abs(Math.sin(a)) * 0.012, 0]);
  clips.Walk.Head = loop(T, steps, (a) => Y(0.05 * Math.sin(a)));
  m.tail.forEach((_, i) => {
    const n = `Tail${i}`;
    if (o.tailSway) {
      // a fish tail: each joint swings side to side about the axis across its own length, the wave running down it
      const p0 = m.tail[i], p1 = m.tail[i + 1] ?? o.tailTip ?? [p0[0], p0[1] - 0.2];
      const dv = p1[0] - p0[0], dw = p1[1] - p0[1], dl = Math.hypot(dv, dw) || 1;
      const k = [0, -dw / dl, dv / dl];
      clips.Idle[n] = loop(2.4, 32, (a) => qAx(k, o.tailSway * 0.6 * Math.sin(a * 2 - i * 0.9)));
      clips.Walk[n] = loop(T * 2, 32, (a) => qAx(k, o.tailSway * Math.sin(a * 2 - i * 0.9)));
      clips.HitReact[n] = [[0, X(0)], [0.1, qAx(k, 0.3)], [0.4, X(0)]];
      clips.Punch[n] = [[0, X(0)], [0.22, qAx(k, -0.4)], [0.38, qAx(k, 0.5)], [0.9, X(0)]];
      clips.Death[n] = [[0, X(0)], [1.0, qAx(k, 0.3)]];
      return;
    }
    const sc = kind === 'scorpion' ? 1 : 0.6;
    clips.Idle[n] = loop(2.4, steps, (a) => qMul(Y(0.05 * sc * Math.sin(a - i * 0.6)), X(0.04 * sc * Math.sin(a * 2 - i * 0.5))));
    clips.Walk[n] = loop(T, steps, (a) => qMul(Y(0.07 * sc * Math.sin(a - i * 0.8)), X(0.03 * Math.sin(a * 2 - i))));
    clips.HitReact[n] = [[0, X(0)], [0.1, X(-0.12)], [0.4, X(0)]];
    if (kind === 'scorpion') {
      // the sting: the tail coils back, then whips over the body at the target
      clips.Punch[n] = [[0, X(0)], [0.22, X(-0.25)], [0.36, X(0.42)], [0.55, X(0.3)], [0.9, X(0)]];
    } else {
      clips.Punch[n] = [[0, X(0)], [0.22, X(0.1)], [0.38, X(-0.12)], [0.9, X(0)]];
    }
    clips.Death[n] = [[0, X(0)], [1.0, X(0.25)]];
  });
  // the attack: rear back, then lunge at the target
  const rear = kind === 'spider' ? -0.32 : kind === 'mantis' ? -0.15 : -0.08;
  clips.Punch.Body = [[0, X(0)], [0.22, X(rear)], [0.38, X(0.12)], [0.55, X(0.06)], [0.9, X(0)]];
  clips.Punch['Body.t'] = [[0, [0, 0, 0]], [0.22, [0, 0.02, -0.04]], [0.38, [0, -0.01, 0.1]], [0.55, [0, 0, 0.06]], [0.9, [0, 0, 0]]];
  clips.Punch.Head = [[0, X(0)], [0.22, X(-0.15)], [0.38, X(0.2)], [0.9, X(0)]];
  clips.HitReact.Body = [[0, X(0)], [0.1, qMul(X(-0.14), Z(0.06))], [0.4, X(0)]];
  clips.HitReact['Body.t'] = [[0, [0, 0, 0]], [0.1, [0, 0.01, -0.04]], [0.4, [0, 0, 0]]];
  // death: it drops onto its belly and rolls half onto its side
  clips.Death.Body = [[0, X(0)], [0.3, X(-0.2)], [1.0, qMul(Z(0.5), X(0.1))]];
  clips.Death['Body.t'] = [[0, [0, 0, 0]], [0.3, [0, 0.03, 0]], [1.0, [0, -m.hipV * 0.55, 0]]];
  return clips;
}

// ------------------------------------------------------------------ main
const COLORS = { Root: [0.5, 0.5, 0.5], Hips: [0.2, 0.4, 1], Chest: [0.1, 0.8, 0.3], Head: [1, 0.9, 0.1], Tail: [0.6, 0.3, 0.1] };
const LEG_COL = [[1, 0.2, 0.2], [1, 0.8, 0.1], [0.2, 0.9, 1], [0.7, 0.3, 1], [0.3, 1, 0.4]];
const sideCol = (n) => {
  if (n === 'Body') return [0.2, 0.4, 1];
  if (/^Tail\d/.test(n)) return [[0.6, 0.3, 0.1], [0.9, 0.6, 0.3], [0.5, 0.2, 0.4], [1, 1, 1]][+n[4] % 4];
  const lg = /^(Leg|Low)(\d)([RL])$/.exec(n);
  if (lg) { const c = LEG_COL[+lg[2] % 5].map((x) => (lg[1] === 'Low' ? x * 0.5 : x)); return lg[3] === 'L' ? c.map((x) => x * 0.8 + 0.1) : c; }
  const base = /Upper|^Front[RL]$|Thigh|^Back[RL]$/.test(n) ? [1, 0.35, 0.05] : [1, 0, 0.6];
  return n.endsWith('L') ? base.map((c) => c * 0.55 + 0.1) : base;
};

async function rig(io, inFile, outFile, id, debug) {
  const o = RIGS[id];
  const doc = await io.readBinary(zlib.gunzipSync(fs.readFileSync(inFile)));
  if (doc.getRoot().listSkins().length) throw new Error(`${id}: already rigged (start from the model before tools/rig_monsters.mjs, see the header)`);
  await doc.transform(dequantize());
  const root = doc.getRoot();
  const buf = root.listBuffers()[0];
  const meshNode = root.listNodes().find((n) => n.getMesh());
  const prim = meshNode.getMesh().listPrimitives()[0];
  // bake the node's transform into the vertices (a skinned mesh's node transform is ignored)
  let P = prim.getAttribute('POSITION').getArray().slice();
  const mtx = meshNode.getWorldMatrix();
  for (let i = 0; i < P.length; i += 3) {
    const [x, y, z] = [P[i], P[i + 1], P[i + 2]];
    P[i] = mtx[0] * x + mtx[4] * y + mtx[8] * z + mtx[12];
    P[i + 1] = mtx[1] * x + mtx[5] * y + mtx[9] * z + mtx[13];
    P[i + 2] = mtx[2] * x + mtx[6] * y + mtx[10] * z + mtx[14];
  }
  for (let n = meshNode; n; n = n.getParentNode?.() ?? null) { n.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]); }
  const I = prim.getIndices().getArray();
  const nv = P.length / 3;
  // normalise: u, v, w in units of the height, feet at v = 0, centred
  let min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], P[3 * i + k]); max[k] = Math.max(max[k], P[3 * i + k]); }
  const H = max[1] - min[1];
  const cx = (min[0] + max[0]) / 2, cz = (min[2] + max[2]) / 2;
  let N = new Float32Array(P.length);
  for (let i = 0; i < nv; i++) { N[3 * i] = (P[3 * i] - cx) / H; N[3 * i + 1] = (P[3 * i + 1] - min[1]) / H; N[3 * i + 2] = (P[3 * i + 2] - cz) / H; }
  const D = (max[2] - min[2]) / H;
  let m, BONES, wf, clips;
  if (o.type === 'biped') {
    m = measureBiped(N, I, H, o);
    BONES = bipedBones(m);
    wf = bipedWeights(m, BONES, o);
    clips = bipedClips(o, m);
  } else if (o.type === 'bug') {
    m = measureBug(N, I, o);
    BONES = bugBones(m, o);
    wf = bugWeights(m, o);
    clips = bugClips(m, o);
    console.log(id, 'legs', JSON.stringify(Object.fromEntries(Object.entries(m.legs).map(([S, L]) => [S, L.map((l) => [l.hip.map((x) => +x.toFixed(2)), l.knee.map((x) => +x.toFixed(2))])]))));
  } else {
    m = measureQuad(N, I, o, D);
    BONES = quadBones(m);
    wf = quadWeights(m);
    clips = quadClips();
  }
  console.log(id, o.type, Object.fromEntries(Object.entries(m).filter(([, v]) => typeof v === "number").map(([k, v]) => [k, +v.toFixed(3)])));
  const B = Object.fromEntries(BONES.map((b, i) => [b.name, i]));
  // A held weapon is usually fused to the body (a fist round the haft, an axe head against a boot): cut it off along
  // its edge, or a swing drags sheets of body along. A triangle with two or more weapon vertices belongs to the
  // weapon; a vertex shared by weapon and body triangles is split into two copies.
  const wsideOf = (i) => {
    for (const wp of o.weapons ?? []) {
      const [u0, u1, v0, v1, w0 = -9, w1 = 9] = wp.box;
      const u = N[3 * i], v = N[3 * i + 1], w = N[3 * i + 2];
      if (u >= u0 && u <= u1 && v >= v0 && v <= v1 && w >= w0 && w <= w1) return wp.side;
    }
    return '';
  };
  const wside = Array.from({ length: nv }, (_, i) => wsideOf(i));
  const triW = new Array(I.length / 3).fill('');
  const usedW = new Uint8Array(nv), usedB = new Uint8Array(nv);
  for (let t = 0; t < triW.length; t++) {
    const vs = [I[3 * t], I[3 * t + 1], I[3 * t + 2]];
    const ws = vs.map((v) => wside[v]).filter(Boolean);
    triW[t] = ws.length >= 2 ? ws[0] : '';
    for (const v of vs) (triW[t] ? usedW : usedB)[v] = 1;
  }
  const copyOf = new Int32Array(nv).fill(-1);
  let extra = 0;
  for (let i = 0; i < nv; i++) if (usedW[i] && usedB[i]) copyOf[i] = nv + extra++;
  let NV = nv + extra;
  const newI = new Uint32Array(I.length);
  const vside = new Array(NV).fill('');
  for (let t = 0; t < triW.length; t++) for (let k = 0; k < 3; k++) {
    const v = I[3 * t + k];
    const to = triW[t] && copyOf[v] >= 0 ? copyOf[v] : v;
    newI[3 * t + k] = to;
    if (triW[t] && !usedB[v]) vside[v] = triW[t];
    if (triW[t] && copyOf[v] >= 0) vside[to] = triW[t];
  }
  if (extra) {
    for (const sem of prim.listSemantics()) {
      const acc = prim.getAttribute(sem);
      const src = sem === 'POSITION' ? P : acc.getArray();
      const sz = acc.getElementSize();
      const dst = new src.constructor(NV * sz);
      dst.set(src);
      for (let i = 0; i < nv; i++) if (copyOf[i] >= 0) for (let k = 0; k < sz; k++) dst[copyOf[i] * sz + k] = src[i * sz + k];
      if (sem === 'POSITION') P = dst; else acc.setArray(dst);
    }
    const N2 = new Float32Array(NV * 3);
    N2.set(N);
    for (let i = 0; i < nv; i++) if (copyOf[i] >= 0) for (let k = 0; k < 3; k++) N2[copyOf[i] * 3 + k] = N[i * 3 + k];
    N = N2;
  }
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(NV > 65535 ? newI : new Uint16Array(newI)).setBuffer(buf));
  if (extra) console.log(id, 'weapon cut: split', extra, 'vertices');
  // A bug's legs touch each other here and there (a foot against the next knee): a triangle between two legs would
  // stretch into a sheet as they step apart. Each triangle goes to the leg most of its corners are on, and a vertex
  // two legs share is split into one copy per leg (the same cut as a weapon's, above).
  if (m.legOf && o.cut) {
    const key = (i) => (m.legOf[i] >= 0 ? `${N[3 * i] < 0 ? 'R' : 'L'}${m.legOf[i]}` : '');
    const cur = prim.getIndices().getArray();
    const nv0 = N.length / 3;
    const labs = Array.from({ length: nv0 }, () => new Set());
    const triL = [];
    for (let t = 0; t < cur.length; t += 3) {
      const ks = [key(cur[t]), key(cur[t + 1]), key(cur[t + 2])];
      const lab = ks.find((k, q) => k && ks.filter((x) => x === k).length >= 2) ?? (ks.filter(Boolean).length === 1 ? '' : ks.find(Boolean) ?? '');
      triL.push(lab);
      if (lab) for (let q = 0; q < 3; q++) labs[cur[t + q]].add(lab);
    }
    const copies = new Map();
    let NV2 = nv0;
    const side = [], leg = [];
    for (let i = 0; i < nv0; i++) {
      const own = key(i);
      for (const l of labs[i]) if (l !== own) { copies.set(`${i}|${l}`, NV2); side[NV2] = l[0]; leg[NV2] = +l.slice(1); NV2++; }
    }
    if (NV2 > nv0) {
      const out = new Uint32Array(cur.length);
      for (let t = 0; t < cur.length; t += 3) for (let q = 0; q < 3; q++) {
        const v = cur[t + q];
        out[t + q] = triL[t / 3] && triL[t / 3] !== key(v) ? copies.get(`${v}|${triL[t / 3]}`) : v;
      }
      const src = [...copies.entries()].map(([k, to]) => [+k.split('|')[0], to]);
      for (const sem of prim.listSemantics()) {
        const acc = prim.getAttribute(sem);
        const arr = sem === 'POSITION' ? P : acc.getArray();
        const sz = acc.getElementSize();
        const dst = new arr.constructor(NV2 * sz);
        dst.set(arr);
        for (const [f, to] of src) for (let k = 0; k < sz; k++) dst[to * sz + k] = arr[f * sz + k];
        if (sem === 'POSITION') P = dst; else acc.setArray(dst);
      }
      const N2 = new Float32Array(NV2 * 3);
      N2.set(N);
      for (const [f, to] of src) for (let k = 0; k < 3; k++) N2[to * 3 + k] = N[f * 3 + k];
      N = N2;
      const lo = new Int16Array(NV2);
      lo.set(m.legOf);
      const ls = [];
      for (let i = 0; i < nv0; i++) ls[i] = N[3 * i] < 0 ? 'R' : 'L';
      for (const [, to] of src) { lo[to] = leg[to]; ls[to] = side[to]; }
      m.legOf = lo;
      m.legSide = ls;
      prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(NV2 > 65535 ? out : new Uint16Array(out)).setBuffer(buf));
      console.log(id, 'legs cut apart: split', NV2 - nv0, 'vertices');
      NV = NV2;
    }
  }
  const J = new Uint16Array(NV * 4), W = new Float32Array(NV * 4), C = new Float32Array(NV * 3);
  let all = Array.from({ length: NV }, (_, i) => (vside[i] ? { [`ForeArm${vside[i]}`]: 1 } : wf(N[3 * i], N[3 * i + 1], N[3 * i + 2], true, i)));
  if (m.legOf && !o.cut) {
    // a bug's legs are fused where they touch: soften the weights over the surface there, so the joint stretches over
    // a few triangles instead of tearing one sheet
    const posKey = new Map(), weld = new Int32Array(NV);
    for (let i = 0; i < NV; i++) {
      const k = `${Math.round(N[3 * i] * 2000)},${Math.round(N[3 * i + 1] * 2000)},${Math.round(N[3 * i + 2] * 2000)}`;
      if (!posKey.has(k)) posKey.set(k, i);
      weld[i] = posKey.get(k);
    }
    const nb = Array.from({ length: NV }, () => new Set());
    const ix = prim.getIndices().getArray();
    for (let t = 0; t < ix.length; t += 3) for (const [x, y] of [[ix[t], ix[t + 1]], [ix[t + 1], ix[t + 2]], [ix[t], ix[t + 2]]]) {
      nb[weld[x]].add(weld[y]); nb[weld[y]].add(weld[x]);
    }
    const legV = [];
    for (let i = 0; i < NV; i++) if (weld[i] === i && m.legOf[i] >= 0) legV.push(i);
    for (let it = 0; it < (o.smooth ?? 4); it++) {
      const next = all.slice();
      for (const i of legV) {
        const acc = {};
        let n = 0;
        for (const y of nb[i]) { n++; for (const [k, x] of Object.entries(all[y])) acc[k] = (acc[k] ?? 0) + x; }
        if (!n) continue;
        const mix = {};
        for (const [k, x] of Object.entries(all[i])) mix[k] = x * 0.5;
        for (const [k, x] of Object.entries(acc)) mix[k] = (mix[k] ?? 0) + (x / n) * 0.5;
        next[i] = mix;
      }
      all = next;
    }
    for (let i = 0; i < NV; i++) all[i] = all[weld[i]];
  }
  for (let i = 0; i < NV; i++) {
    const wts = all[i];
    const w = Object.entries(wts).filter(([, x]) => x > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const s = w.reduce((a, [, x]) => a + x, 0);
    w.forEach(([k, x], j) => { J[i * 4 + j] = B[k]; W[i * 4 + j] = x / s; });
    for (const [k, x] of w) { const col = COLORS[k] ?? sideCol(k); for (let c = 0; c < 3; c++) C[i * 3 + c] += (col[c] * x) / s; }
  }
  prim.getAttribute('POSITION').setArray(P);
  if (debug) {
    prim.setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(C).setBuffer(buf));
    fs.writeFileSync(outFile, await io.writeBinary(doc));
    return;
  }
  // skeleton: bone positions back to model space
  const toM = (p) => [p[0] * H + cx, p[1] * H + min[1], p[2] * H + cz];
  const BP = BONES.map((b) => toM(b.p));
  const nodes = BONES.map((b) => doc.createNode(b.name));
  BONES.forEach((b, i) => {
    const pp = b.parent >= 0 ? BP[b.parent] : [0, 0, 0];
    nodes[i].setTranslation([BP[i][0] - pp[0], BP[i][1] - pp[1], BP[i][2] - pp[2]]);
    if (b.parent >= 0) nodes[b.parent].addChild(nodes[i]);
  });
  const scene = root.listScenes()[0];
  const armature = doc.createNode('Armature');
  armature.addChild(nodes[0]);
  scene.addChild(armature);
  const ibm = new Float32Array(16 * BONES.length);
  BP.forEach((p, i) => ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -p[0], -p[1], -p[2], 1], i * 16));
  const skin = doc.createSkin(`${id}Skin`).setSkeleton(nodes[0]).setInverseBindMatrices(doc.createAccessor().setType('MAT4').setArray(ibm).setBuffer(buf));
  nodes.forEach((nd) => skin.addJoint(nd));
  meshNode.setSkin(skin);
  prim.setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(new Uint8Array(J)).setBuffer(buf));
  prim.setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(W).setBuffer(buf));
  const quat = ([x, y, z]) => {
    const c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2), s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
    return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3];
  };
  const qmul = (a, b) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
  // arms held out level: each upper arm is first lowered (about the forward axis), then its clip rotation applies in
  // the chest's frame; the forearm's clip rotation is carried into the lowered arm's frame (down⁻¹ · r · down), so a
  // bend of the elbow still bends it forward as it does for hanging arms
  const down = {};
  if (o.tpose) for (const s of ['R', 'L']) {
    const a = (s === 'R' ? 1 : -1) * o.tpose.down; // the right arm points -x: lowering it is +z
    down[s] = [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
  }
  const inv = (q) => [-q[0], -q[1], -q[2], q[3]];
  const qFor = (bone, e) => {
    if (e.length === 4) return e; // already a quaternion (the bugs' clips)
    const q = quat(e);
    const mm = /^(UpperArm|ForeArm)([RL])$/.exec(bone);
    if (!o.tpose || !mm) return q;
    const d = down[mm[2]];
    return mm[1] === 'UpperArm' ? qmul(q, d) : qmul(qmul(inv(d), q), d);
  };
  if (o.tpose) for (const s of ['R', 'L']) nodes[B[`UpperArm${s}`]].setRotation(down[s]);
  for (const [name, tracks] of Object.entries(clips)) {
    const anim = doc.createAnimation(name);
    for (const [k, frames] of Object.entries(tracks)) {
      const [bone, what] = k.split('.');
      const bi = B[bone];
      if (bi === undefined) continue;
      const base = nodes[bi].getTranslation();
      const vals = what === 't'
        ? frames.flatMap((f) => [base[0] + f[1][0] * H, base[1] + f[1][1] * H, base[2] + f[1][2] * H])
        : frames.flatMap((f) => qFor(bone, f[1]));
      const sampler = doc.createAnimationSampler()
        .setInput(doc.createAccessor().setType('SCALAR').setArray(new Float32Array(frames.map((f) => f[0]))).setBuffer(buf))
        .setOutput(doc.createAccessor().setType(what === 't' ? 'VEC3' : 'VEC4').setArray(new Float32Array(vals)).setBuffer(buf))
        .setInterpolation('LINEAR');
      anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(nodes[bi]).setTargetPath(what === 't' ? 'translation' : 'rotation').setSampler(sampler));
    }
  }
  // keep the look the sculpts had: their painted texture partly self-lit (see load() in src/three/monsters.ts)
  scene.setExtras({ ...(scene.getExtras() ?? {}), selfLit: 0.5 });
  await doc.transform(quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12, quantizeWeight: 8 }));
  fs.writeFileSync(outFile, zlib.gzipSync(Buffer.from(await io.writeBinary(doc)), { level: 9 }));
}

const [,, inDir, outDir, ...rest] = process.argv;
if (inDir) {
  await MeshoptDecoder.ready; await MeshoptEncoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  const debug = rest.includes('debug');
  const ids = rest.filter((r) => r !== 'debug');
  fs.mkdirSync(outDir, { recursive: true });
  for (const id of ids.length ? ids : Object.keys(RIGS)) {
    await rig(io, path.join(inDir, `${id}.glb.gz`), path.join(outDir, debug ? `${id}_dbg.glb` : `${id}.glb.gz`), id, debug);
  }
}
