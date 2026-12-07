# Mounts (พาหนะ)

The three scooters were made by the game's author with Meshy AI (https://www.meshy.ai) on the free plan,
licensed CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Credit: Meshy AI.
The author removed the brand logos and changed the colours before handing them over.

- scooter_silver.glb.gz: "Silver Sprint Scooter" (สกู๊ตเตอร์ซิลเวอร์สปรินต์)
- scooter_red.glb.gz: "Red Scooter" (สกู๊ตเตอร์แดงเพลิง)
- scooter_retro.glb.gz: "Blue and Yellow Retro" (สกู๊ตเตอร์เรโทรฟ้าเหลือง)

Changes for the game (`tools/blender/build_mounts.py`): the front and rear wheels cut out of the single
mesh so they can spin, 1.5-2.7 million triangles simplified to about 19,000, the colours baked onto one new
1024 px texture (the normal and metal/roughness maps dropped: the game uses toon shading), anchor points for
the rider (Seat, GripL, GripR, Foot) added, scaled to 1.5 tiles long and gzipped.

Added 2026-12-06 (MVP boss drops, same licence and credit, same treatment by build_mounts.py, 1.5-1.8 tiles long):
- vespa_beige.glb.gz: "Beige Vespa GT Scooter"
- vespa_gold.glb.gz: "Golden Vespa"
- vespa_pastel.glb.gz: "Pastel blue Vespa scooter"
- moto_street.glb.gz: "moto"
- superbike_real.glb.gz: "Realistic Superbike"
- superbike_style.glb.gz: "Stylized Superbike"
- superbike_fury.glb.gz: "Red Fury"

2026-12-07 (`tools/blender/round_wheels.py`, all ten): the simplified wheels came out as jagged polygons, so
each WheelF / WheelR was replaced with a modelled round wheel (tyre, rim, spokes or dished hub, brake discs on
the bikes) of the same size and axle, coloured from the old wheel's texture; bits of old tyre left in the body
were removed. Run it again after build_mounts.py when a model is rebuilt.
