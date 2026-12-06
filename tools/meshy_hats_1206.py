"""2026-12-06: the user's Meshy hats replace every old hat (the 65 code/Blender music hats, the VRoid witch hat, the
reaper hood, the tiger head, rock_cap, note_ribbon). Size rule from the user (approved devil cap, "every hat this
size"): a cap is as wide as the head (0.59 in hat space) and its bottom sits at -0.18.

Model files: public/models/hats/meshy/<file>.glb.gz (tools/meshy/optimize_single.mjs 3000-4000 tri, 512 jpeg, or a
Blender re-bake for the few with too many UV seams; then tools/meshy/normalize_hat.mjs = 1 wide, bottom at 0).
ItemDef.mhat = {f: file, k: width x 0.59, y: bottom in hat space, rx: tilt (front up)}.
Crowns: MVP bosses only (every monster with mvp: true), 1% each (user). Others: one monster each, rates like the old hats, stats by its level.
Players' old hats become a new hat (OLD_TO_NEW below, also in supabase/meshy-hats.sql).
Left out (look like someone else's character/brand): Chopper's hat (One Piece), the Cat in the Hat, Loki's helmet
(Marvel), the LA cap (Dodgers logo).
Usage: python3 tools/meshy_hats_1206.py src/data/gamedata.json [supabase/meshy-hats.sql]"""
import json, sys

# the old hats (main before this change): id -> [reqLevel, was an MVP/boss hat]
OLD = {"hat_alien_goggles": [15, False], "hat_ancient_laurel": [24, True], "hat_angel_halo": [78, False], "hat_banshee_halo": [68, True], "hat_bat_wings": [10, False], "hat_beat_bandana": [3, False], "hat_bee_beanie": [7, False], "hat_bell_fez": [71, False], "hat_bog_witch": [61, False], "hat_bunny_band": [5, False], "hat_captain": [32, False], "hat_cat_band": [2, False], "hat_chick": [3, False], "hat_cowboy_solo": [18, False], "hat_crystal_band": [41, False], "hat_crystal_crown": [58, True], "hat_devil_horns": [28, False], "hat_dj_goggles": [37, False], "hat_dragon_horns": [31, True], "hat_echo_halo": [43, False], "hat_flame_crown": [26, False], "hat_flower_chorus": [13, False], "hat_frog": [8, False], "hat_gem_turban": [46, False], "hat_gull_tricorn": [34, False], "hat_hell_horns": [86, False], "hat_hymn_board": [76, False], "hat_ice_tiara": [22, False], "hat_inferno_chada": [99, True], "hat_jazz_fedora": [15, False], "hat_jelly_crown": [20, True], "hat_jester": [50, False], "hat_knight_helm": [69, False], "hat_kraken_tricorn": [45, True], "hat_mariachi": [17, False], "hat_marsh_tiara": [27, True], "hat_metal_helm": [40, True], "hat_metronome_top": [14, False], "hat_mint_beanie": [2, False], "hat_mushroom": [4, False], "hat_ngob": [18, False], "hat_ninja_band": [14, False], "hat_note_cap": [1, False], "hat_opera_beret": [66, False], "hat_owl_beret": [11, False], "hat_party_cone": [19, False], "hat_phantom_top": [82, True], "hat_pumpkin": [27, False], "hat_punk_spikes": [30, False], "hat_rap_cap": [55, False], "hat_reaper_hood": [99, True], "hat_reggae_beanie": [35, False], "hat_samurai": [21, False], "hat_santa_bell": [24, False], "hat_shako": [73, False], "hat_snare": [48, False], "hat_snow_crown": [35, True], "hat_speaker": [39, False], "hat_spring_notes": [6, False], "hat_synth_cloud": [31, False], "hat_tiger_head": [95, True], "hat_tribal_plume": [20, False], "hat_tuba_bell": [14, False], "hat_viking_drum": [16, False], "hat_vinyl": [52, False], "hat_witch": [27, False], "hat_wizard_note": [13, False], "hat_yeti_beanie": [21, False], "note_ribbon": [3, False], "rock_cap": [14, False]}
CROWN_RATE = 0.01

# src index (tools list), id, name, file, monster (None = crown), stats (first gets most), fit [k, y, rx], description
H = [
  (0, 'hat_crimson_crown', 'มงกุฎโลหิตราชันย์', 'crimson_crown', None, ['str', 'vit'], [0.85, 0.0, -0.1], 'มงกุฎทองแดงเข้มยอดแหลมประดับทับทิม ของราชันย์ผู้ไม่เคยแพ้ศึก'),
  (1, 'hat_eclipse_circlet', 'รัดเกล้าสุริยคราส', 'eclipse_circlet', None, ['int', 'dex'], [0.85, 0.0, -0.1], 'รัดเกล้าเหล็กดำยอดเดียว เย็นเฉียบเหมือนเงาของสุริยคราส'),
  (2, 'hat_void_spire_crown', 'มงกุฎยอดหนามแห่งความมืด', 'void_spire_crown', None, ['int', 'vit'], [0.85, 0.0, -0.1], 'มงกุฎเหล็กดำยอดหนามแหลม ฝังอัญมณีม่วงจากโลกแห่งความว่างเปล่า'),
  (3, 'hat_golden_empire_crown', 'มงกุฎจักรพรรดิทองคำ', 'golden_empire_crown', None, ['str', 'luk'], [1.0, 0.0, -0.1], 'มงกุฎทองคำเลื้อยเป็นเปลวพลิ้ว ของจักรพรรดิผู้ครองทั้งแผ่นดิน'),
  (4, 'hat_jeweled_crown', 'มงกุฎทองประดับอัญมณี', 'jeweled_crown', None, ['luk', 'dex'], [0.85, 0.0, -0.1], 'มงกุฎทองคลาสสิกประดับอัญมณีรอบวง ใส่แล้วสง่าเหมือนกษัตริย์ในนิทาน'),
  (5, 'hat_crystal_horn_tiara', 'มงกุฎเขาผลึกบุปผา', 'crystal_horn_tiara', None, ['int', 'agi'], [1.0, -0.02, -0.1], 'เครื่องประดับศีรษะเขาแกะโค้งพันดอกไม้ผลึกสีชมพู'),
  (6, 'hat_venomshard_crown', 'มงกุฎหนามพิษ', 'venomshard_crown', None, ['agi', 'dex'], [0.85, 0.0, -0.1], 'มงกุฎหนามเถาวัลย์เขียวพิษ ใครแตะก็ชาไปทั้งมือ'),
  (8, 'hat_cowboy_diamond', 'หมวกคาวบอยแถบเพชร', 'cowboy_diamond', 'ninja', ['dex', 'agi'], [1.45, -0.12, -0.1], 'หมวกคาวบอยสีดำคาดแถบประดับเพชร ของมือปืนเท่ที่สุดในหุบผา'),
  (9, 'hat_cowboy_sheriff', 'หมวกนายอำเภอฝุ่นทราย', 'cowboy_sheriff', 'drum_golem', ['vit', 'str'], [1.45, -0.35, -0.1], 'หมวกคาวบอยหนังเก่าห้อยพู่ ผ่านพายุทรายมานับไม่ถ้วน'),
  (10, 'hat_cowboy_midnight', 'หมวกโรดิโอเที่ยงคืน', 'cowboy_midnight', 'alpaking', ['agi', 'dex'], [1.6, -0.12, -0.1], 'หมวกคาวบอยดำคาดริบบิ้นแดง สำหรับโรดิโอกลางดึก'),
  (11, 'hat_cowboy_patchwork', 'หมวกคาวบอยผ้าปะ', 'cowboy_patchwork', 'squidle', ['luk', 'vit'], [1.6, -0.12, -0.1], 'หมวกคาวบอยปะผ้าหลายชิ้น ขาดตรงไหนก็ปะตรงนั้น'),
  (12, 'hat_safari', 'หมวกซาฟารี', 'safari', 'bat', ['dex', 'vit'], [1.45, -0.12, -0.1], 'หมวกปีกกว้างสีกากีของนักสำรวจป่า กันแดดกันฝนได้ดี'),
  (13, 'hat_steampunk_brass', 'หมวกสตีมพังก์แว่นทองเหลือง', 'steampunk_brass', 'flame_metronome', ['int', 'dex'], [1.05, -0.12, -0.1], 'หมวกทรงสูงคาดแว่นทองเหลือง ของนักประดิษฐ์ใต้ภูเขาไฟ'),
  (14, 'hat_steampunk_aviator', 'หมวกสตีมพังก์แว่นนักบิน', 'steampunk_aviator', 'big_ninja', ['dex', 'agi'], [1.05, -0.12, -0.1], 'หมวกทรงสูงสีดำคาดแว่นนักบินกลมโต'),
  (15, 'hat_frog_bucket', 'หมวกบักเก็ตกบน้อย', 'frog_bucket', 'rabbit', ['luk', 'agi'], [1.15, -0.18, -0.1], 'หมวกบักเก็ตสีเขียวมีตากบกลมโตสองข้าง ใส่แล้วน่ารักเกินห้ามใจ'),
  (16, 'hat_straw', 'หมวกฟางชาวไร่', 'straw', 'buzzer', ['vit', 'luk'], [1.45, -0.12, -0.1], 'หมวกสานฟางปีกกว้างคาดแถบฟ้า ใส่ทำไร่ได้ทั้งวัน'),
  (17, 'hat_clockwork_top', 'หมวกทรงสูงจักรกล', 'clockwork_top', 'conch_fish', ['int', 'dex'], [1.05, -0.12, -0.1], 'หมวกทรงสูงประดับเฟืองและกะโหลกโลหะ ของท่านมาร์ควิสนักประดิษฐ์'),
  (18, 'hat_gothic_skull_top', 'หมวกทรงสูงกะโหลกโกธิค', 'gothic_skull_top', 'fire_bat', ['int', 'luk'], [1.05, -0.12, -0.1], 'หมวกทรงสูงสีดำยอดหนามกะโหลก ของนักมายากลแห่งเมืองร้าง'),
  (19, 'hat_midnight_top', 'หมวกทรงสูงราตรี', 'midnight_top', 'yeti', ['dex', 'luk'], [1.05, -0.12, -0.1], 'หมวกทรงสูงสีดำสนิท ของนักมายากลที่แสดงเฉพาะยามดึก'),
  (20, 'hat_witch_vintage', 'หมวกแม่มดวินเทจ', 'witch_vintage', 'ice_jelly', ['int', 'agi'], [1.4, -0.12, -0.1], 'หมวกแม่มดสีดำปลายงอ คาดผ้าม่วงเก่าแก่หลายร้อยปี'),
  (21, 'hat_wizard_leather', 'หมวกพ่อมดหนังเก่า', 'wizard_leather', 'sand_drop', ['int', 'vit'], [1.6, -0.12, -0.1], 'หมวกพ่อมดหนังสีน้ำตาลปลายงอ ของพ่อมดแห่งป่าลึก'),
  (22, 'hat_witch_stars', 'หมวกแม่มดดวงดาว', 'witch_stars', 'alpaking_evo', ['int', 'dex'], [1.4, -0.12, -0.1], 'หมวกแม่มดสีดำประดับดาวทอง คาดผ้าม่วง'),
  (23, 'hat_wizard_moonlit', 'หมวกพ่อมดแสงจันทร์', 'wizard_moonlit', 'surf_frog', ['int', 'luk'], [1.4, -0.12, -0.1], 'หมวกพ่อมดสีม่วงอ่อนเหมือนแสงจันทร์ยามค่ำ'),
  (24, 'hat_mythical', 'หมวกเวทมนตร์ตำนาน', 'mythical', 'storm_squid', ['int', 'dex'], [1.25, -0.12, -0.1], 'หมวกพ่อมดน้ำเงินทองบิดเกลียว เล่าขานกันว่าเป็นของจอมเวทคนแรก'),
  (25, 'hat_witch_sunflower', 'หมวกแม่มดทานตะวัน', 'witch_sunflower', 'goleling', ['int', 'luk'], [1.4, -0.12, -0.1], 'หมวกแม่มดสีทองประดับดอกทานตะวัน หันตามแสงแดดเสมอ'),
  (27, 'hat_army_cap', 'หมวกแก๊ปทหารเขียวขี้ม้า', 'army_cap', 'rocky', ['vit', 'str'], [1.0, -0.18, -0.15], 'หมวกแก๊ปผ้าสีเขียวขี้ม้าแบบทหารอากาศรุ่นเก่า'),
  (28, 'hat_aviator_blue_cap', 'หมวกแก๊ปนักบินสีฟ้า', 'aviator_blue_cap', 'alien', ['agi', 'dex'], [1.0, -0.18, -0.15], 'หมวกแก๊ปสีฟ้าสดคาดแว่นนักบิน พร้อมบินได้ทุกเมื่อ'),
  (29, 'hat_chain_leather_cap', 'หมวกกะลาสีหนังโซ่', 'chain_leather_cap', 'hywirl', ['str', 'vit'], [1.0, -0.18, -0.15], 'หมวกทรงกะลาสีหนังดำคาดโซ่เงิน สายร็อกแท้'),
  (30, 'hat_xmas_wreath_cap', 'หมวกแก๊ปพวงหรีดคริสต์มาส', 'xmas_wreath_cap', 'orc_skull', ['luk', 'vit'], [1.0, -0.18, -0.15], 'หมวกแก๊ปเขียวแดงปักพวงหรีด มีหมวกซานต้าเล็กๆ ติดอยู่ด้านบน'),
  (31, 'hat_baseball_red', 'หมวกแก๊ปเบสบอลขาวแดง', 'baseball_red', 'jelly', ['dex', 'luk'], [1.0, -0.18, -0.15], 'หมวกแก๊ปเบสบอลขาวปีกแดง ของคนเพิ่งเริ่มผจญภัย'),
  (32, 'hat_beret_charcoal', 'หมวกเบเร่ต์สีถ่าน', 'beret_charcoal', 'wizard', ['int', 'dex'], [1.1, -0.1, -0.2], 'หมวกเบเร่ต์สีเทาถ่านทรงคลาสสิก ของศิลปินช่างฝัน'),
  (33, 'hat_dino_cap', 'หมวกแก๊ปไดโนน้อย', 'dino_cap', 'pigeon', ['agi', 'luk'], [1.0, -0.18, -0.15], 'หมวกแก๊ปเขียวหน้าไดโนเสาร์ยิ้มกว้าง มีหนามบนหลัง'),
  (34, 'hat_devil_cap', 'หมวกแก๊ปเขาปีศาจ', 'devil_cap', 'bluedemon', ['str', 'agi'], [1.0, -0.18, -0.15], 'หมวกแก๊ปดำลายปีศาจแดง มีเขาแหลมสองข้าง'),
  (35, 'hat_star_cap', 'หมวกแก๊ปดาวสีเทาสายสตรีท', 'star_cap', 'mosquito', ['agi', 'dex'], [1.0, -0.18, -0.15], 'หมวกแก๊ปสีเทาฟอกซีดปักดาว สายสตรีทตัวจริง'),
  (36, 'hat_beret_green', 'หมวกเบเร่ต์เขียว', 'beret_green', 'mossy', ['str', 'dex'], [1.0, -0.35, -0.1], 'หมวกเบเร่ต์สีเขียวเข้มห้อยริบบิ้น ของหน่วยลาดตระเวนป่า'),
  (38, 'hat_cream_cap', 'หมวกแก๊ปสีครีมเรียบ', 'cream_cap', 'drop', ['vit', 'agi'], [1.0, -0.18, -0.15], 'หมวกแก๊ปสีครีมเรียบๆ ใส่ได้ทุกวัน'),
  (39, 'hat_round_army', 'หมวกทรงกลมทหารพราน', 'round_army', 'penguin', ['vit', 'str'], [1.1, -0.12, -0.1], 'หมวกทรงกลมสีเขียวหม่น ของทหารพรานชายหาด'),
  (40, 'hat_sombrero', 'หมวกซอมเบรโรแฟนตาซี', 'sombrero', 'tribal', ['luk', 'vit'], [2.2, -0.12, -0.1], 'หมวกซอมเบรโรปีกกว้างสุดๆ ลายสามเหลี่ยมหลากสี'),
  (42, 'hat_flat_cap_teal', 'หมวกติงลี่ลายก้างปลา', 'flat_cap_teal', 'dove', ['dex', 'int'], [0.95, -0.12, 0.0], 'หมวกติงลี่สีเขียวน้ำทะเลลายก้างปลา ดูเป็นผู้ดีอังกฤษ'),
  (43, 'hat_shearling_aviator', 'หมวกนักบินขนแกะ', 'shearling_aviator', 'magma_golem', ['vit', 'agi'], [1.15, -0.4, 0.0], 'หมวกนักบินหนังบุขนแกะ ปิดหูกันหนาวได้ดี'),
  (44, 'hat_moto_helmet', 'หมวกกันน็อกเปิดหน้าสีขาว', 'moto_helmet', 'orc', ['vit', 'str'], [1.0, -0.45, 0.0], 'หมวกกันน็อกเปิดหน้าสีขาวดำ ขี่รถเที่ยวชายหาดอย่างปลอดภัย'),
  (45, 'hat_wolfhead_helm', 'หมวกศึกหัวหมาป่า', 'wolfhead_helm', 'abyss_knight', ['str', 'agi'], [1.15, -0.4, 0.0], 'หมวกเกราะทองดำรูปหัวหมาป่า ของนักรบแห่งอเวจี'),
  (46, 'hat_beanie_blossom', 'บีนนี่ดอกไม้ราตรี', 'beanie_blossom', 'mushy', ['luk', 'int'], [0.95, -0.2, -0.1], 'หมวกไหมพรมสีดำลายดอกไม้ราตรี'),
  (47, 'hat_beanie_black', 'บีนนี่ดำสตรีท', 'beanie_black', 'frog', ['agi', 'luk'], [1.0, -0.2, -0.1], 'หมวกไหมพรมสีดำทรงสูง สายสตรีทใส่แล้วเท่'),
  (48, 'hat_santa_girl', 'หมวกซานต้าสาวน้อย', 'santa_girl', 'demon', ['luk', 'agi'], [1.2, -0.15, -0.1], 'หมวกซานต้าแดงขอบขนนุ่มห้อยลูกบอลขาว'),
  (49, 'hat_beanie_pompom', 'บีนนี่ไหมพรมปอมแดง', 'beanie_pompom', 'chick', ['vit', 'luk'], [1.0, -0.2, -0.1], 'หมวกไหมพรมถักสีแดงมีปอมปอมบนยอด อุ่นสบาย'),
  (50, 'hat_astral_fedora', 'หมวกเฟดอร่าดวงดาว', 'astral_fedora', 'coral_golem', ['int', 'dex'], [1.45, -0.08, 0.0], 'หมวกเฟดอร่าสีน้ำเงินกาแล็กซี ประดับขนนกเรืองแสง'),
  (51, 'hat_festive_imp', 'หมวกเขาปีศาจคริสต์มาส', 'festive_imp', 'sea_jelly', ['str', 'luk'], [1.2, -0.25, 0.0], 'หมวกแดงมีเขาเกลียวและพวงใบไม้ ของภูตซนวันคริสต์มาส'),
  (52, 'hat_field_cap', 'หมวกแก๊ปทหารภาคสนาม', 'field_cap', 'owl', ['str', 'vit'], [1.0, -0.18, -0.15], 'หมวกแก๊ปทรงทหารสีเขียวมะกอก คาดหนังน้ำตาล'),
  (53, 'hat_scavenger_cap', 'หมวกแก๊ปลายพรางนักล่า', 'scavenger_cap', 'monkroose', ['agi', 'str'], [1.0, -0.18, -0.15], 'หมวกแก๊ปลายพรางเก่าๆ ของนักล่าในป่า'),
  (54, 'hat_royal_guard', 'หมวกทหารองครักษ์โบราณ', 'royal_guard', 'cave_orc', ['vit', 'str'], [0.85, -0.15, 0.0], 'หมวกทรงสูงหนังน้ำตาลคาดเชือกทอง ของทหารองครักษ์ยุคเก่า'),
  (55, 'hat_pirate_captain', 'หมวกกัปตันโจรสลัด', 'pirate_captain', 'tuba_toad', ['dex', 'luk'], [1.5, -0.12, -0.1], 'หมวกสามมุมสีดำขลิบทอง ปักกะโหลกและขนนกแดง ของกัปตันเรือ'),
  (56, 'hat_arcane_hood', 'ฮู้ดเข็มทิศเวทมนตร์', 'arcane_hood', 'ghost_skull', ['int', 'agi'], [1.25, -0.6, 0.0], 'ฮู้ดผ้าสีกรมปักลายเข็มทิศเวทมนตร์ ไม่มีวันหลงทาง'),
  (57, 'hat_flame_garrison', 'หมวกหนีบเปลวไฟฟ้า', 'flame_garrison', 'metronome', ['dex', 'str'], [1.0, -0.12, 0.0], 'หมวกหนีบสีน้ำเงินปักตราเปลวไฟ ของหน่วยรักษาชายหาด'),
  (58, 'hat_centurion_helm', 'หมวกเกราะนายร้อยสีเลือด', 'centurion_helm', 'wisp', ['str', 'vit'], [0.85, -0.5, 0.0], 'หมวกเกราะโลหะหงอนแดง ปิดแก้มทั้งสองข้าง'),
  (59, 'hat_leopard_helm', 'หมวกเกราะหนามลายเสือดาว', 'leopard_helm', 'lava_crablet', ['str', 'agi'], [1.15, -0.4, 0.0], 'หมวกเกราะหนามสีดำหุ้มลายเสือดาว ดุดันน่ากลัว'),
  (60, 'hat_neon_mech_helm', 'หมวกเกราะจักรกลนีออน', 'neon_mech_helm', 'hell_hound', ['vit', 'dex'], [1.15, -0.4, 0.0], 'หมวกเกราะจักรกลเต็มหน้าเรืองแสงนีออนสีฟ้า'),
  (61, 'hat_bunny_strawberry', 'หมวกแก๊ปหูกระต่ายสตรอว์เบอร์รี', 'bunny_strawberry', 'cat', ['luk', 'agi'], [1.0, -0.15, -0.15], 'หมวกแก๊ปสีชมพูหูกระต่ายยาว ประดับสตรอว์เบอร์รีลูกโต'),
  (62, 'hat_puppy', 'หมวกลูกหมาขนปุย', 'puppy', 'dog', ['vit', 'luk'], [1.2, -0.18, -0.1], 'หมวกขนปุยสีขาวรูปลูกหมาหูตก ยิ้มแก้มแดง'),
  (63, 'hat_plaid_trapper', 'หมวกพรานลายสก็อตแดง', 'plaid_trapper', 'howler', ['vit', 'str'], [1.0, -0.75, 0.0], 'หมวกพรานลายสก็อตแดงบุขนขาว ปิดหูกันหิมะ'),
  (64, 'hat_traveler_hood', 'ฮู้ดนักเดินทางสีขี้ม้า', 'traveler_hood', 'glub_evo', ['agi', 'dex'], [1.15, -0.6, 0.0], 'ฮู้ดผ้าหนาสีขี้ม้าพร้อมผ้าปิดปาก ของนักเดินทางไกล'),
  (65, 'hat_iron_helm', 'หมวกเหล็กทหารโบราณ', 'iron_helm', 'echo_slime', ['vit', 'str'], [1.1, -0.35, 0.0], 'หมวกเหล็กสีเขียวเข้มมีแผ่นปิดหู ของทหารรักษาถ้ำ'),
]

def main():
  path = sys.argv[1]
  d = json.load(open(path, encoding='utf8'))
  M, I = d['monsters'], d['items']
  assert len(H) == len({h[1] for h in H}) == len({h[3] for h in H})
  mons = [h[4] for h in H if h[4]]
  assert len(mons) == len(set(mons)), 'a monster with two hats'
  new_ids = {h[1] for h in H}
  old = sorted(OLD)
  old_info = OLD
  gone = set(old) | new_ids
  for k in old: I.pop(k, None)
  MVP_BOSSES = sorted(k for k, m in M.items() if m.get('mvp'))
  for m in M.values(): m['drops'] = [x for x in m['drops'] if x[0] not in gone]
  d['shop'] = [x for x in d['shop'] if x not in gone]
  d['weaponShop'] = [x for x in d['weaponShop'] if x not in gone]
  for src, hid, name, f, mon, stats, fit, desc in H:
    crown = mon is None
    lv = 99 if crown else M[mon]['level']
    pts = 1 + lv // 12 + (6 if crown else 0)
    bonus = {stats[0]: (pts + 1) // 2, stats[1]: pts // 2}
    if lv >= 45: bonus['maxHp' if stats[0] in ('str', 'vit', 'agi') else 'maxSp'] = lv * (3 if stats[0] in ('str', 'vit', 'agi') else 1)
    if crown: bonus['pvpDefPct'] = 6
    where = ('บอส MVP เท่านั้น (' + ', '.join(M[b]['name'] for b in MVP_BOSSES) + ') โอกาส 1%' if crown else f'{M[mon]["name"]} Lv {lv}')
    it = {'name': name, 'type': 'head', 'def': 1 + lv // 10 + (4 if crown else 0), 'price': 200 + lv * 30 + (6000 if crown else 0),
          'color': '#c9a227' if crown else '#7a6a58', 'weight': 20, 'slots': 2 if crown else 1, 'bonus': bonus,
          'mhat': {'f': f, 'k': fit[0], 'y': fit[1], 'rx': fit[2]},
          'desc': f'{desc} (ดรอปจาก{where}, ไม่มีขายในร้าน)', 'reqLevel': 90 if crown else max(1, lv)}
    if crown: it['mvp'] = True
    I[hid] = it
    if crown:
      for b in MVP_BOSSES: M[b]['drops'].append([hid, CROWN_RATE])
    else:
      M[mon]['drops'].append([hid, 0.01 if lv < 30 else 0.007 if lv < 60 else 0.005])
  # each old hat -> the new normal hat nearest its level (old boss hats -> a crown)
  normal = sorted([(I[h[1]]['reqLevel'], h[1]) for h in H if h[4]])
  crowns = [h[1] for h in H if not h[4]]
  o2n = {}
  for n, k in enumerate(old):
    lv, mvp = old_info[k]
    o2n[k] = crowns[n % len(crowns)] if mvp else min(normal, key=lambda x: (abs(x[0] - lv), x[1]))[1]
  json.dump(d, open(path, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
  print('removed', len(old), 'old hats; added', len(H), '; crowns on', MVP_BOSSES)
  if len(sys.argv) > 2: write_sql(sys.argv[2], d, old, o2n)

def q(s): return "'" + s.replace("'", "''") + "'"

def write_sql(out, d, old, o2n):
  I, M = d['items'], d['monsters']
  L = ['-- 2026-12-06: Meshy hats replace every old hat (tools/meshy_hats_1206.py). Run once in the Supabase SQL editor.',
       '-- Players keep a hat: each old one becomes a new one (refine and cards stay). Idempotent.', 'begin;']
  for h in H:
    it = I[h[1]]
    L.append(f"insert into public.item_defs (id, type, price, classes, in_shop, weight, slots, card_slot, gender, shop_kind, req_level) values ({q(h[1])}, 'head', {it['price']}, null, false, {it['weight']}, {it['slots']}, null, null, null, {it['reqLevel']}) on conflict (id) do update set type = excluded.type, price = excluded.price, in_shop = false, weight = excluded.weight, slots = excluded.slots, req_level = excluded.req_level;")
  for k in old:
    for t in ('inventory', 'account_storage'):
      L.append(f"update public.{t} set item_id = {q(o2n[k])} where item_id = {q(k)};")
  for mid, m in M.items():
    L.append(f"update public.monster_defs set drops = {q(json.dumps(m['drops'], ensure_ascii=False, separators=(',', ':')))} where id = {q(mid)};")
  L.append('delete from public.item_defs where id in (' + ', '.join(q(k) for k in old) + ');')
  L.append('commit;')
  open(out, 'w', encoding='utf8').write('\n'.join(L) + '\n')
  print('sql', out)

main()
