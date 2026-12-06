/**
 * Houses at life size (2026-12-06). A character stands 1.55 tiles (vrm.ts HEIGHT), so a storey has to be about
 * two tiles for a door to clear a head. The desert and magic-town houses (code and Blender) were modelled with
 * ~1-tile storeys, so their merged meshes are stretched up by HOUSE_TALL (footprints, and so collisions, are the
 * map's own; maps.ts now lays out bigger lots).
 */
export const HOUSE_TALL = 1.75;
/** The village models (village.ts) fill their lot; this lets them grow with the bigger lots. */
export const VILLAGE_MAX_SCALE = 4.5;
/** …and stand a little taller than their lot allows (the models' storeys are squat next to a character). */
export const VILLAGE_TALL = 1.25;
