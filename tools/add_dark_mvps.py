"""2026-12-06: two new MVP bosses, both Lv 100 (Meshy AI models the user made, rigged by tools/rig_monsters.mjs):
  * ดาร์กเซเบอร์ (Dark_Saber) in เมืองปราสาทร้างโอเปร่า (ruins): a blood-sword knight, melee,
    card: weapon slot, AGI +99
  * จอมเวทจันทร์โลหิต (Crimson_Necromancer) in ป่าไม้ตายเพลงหลอน (deadwood): a staff caster, ranged magic,
    card: head slot, cast time -100% (castPct) and skill cooldown -50% (delayPct)
Both drop the 7 MVP motorbikes (tools/add_mvp_bikes.py) at 0.01% each and their card at 0.01% (the user's rates);
the loot and refine materials follow the other two MVPs. Both attack on sight (their maps are Lv 46-82).
Idempotent. Usage: python3 tools/add_dark_mvps.py src/data/gamedata.json"""
import json, sys
path = sys.argv[1]
d = json.load(open(path, encoding='utf8'))

BIKES = ['mount_vespa_beige', 'mount_vespa_gold', 'mount_vespa_pastel', 'mount_moto_street',
         'mount_superbike_real', 'mount_superbike_style', 'mount_superbike_fury']
for b in BIKES:
  assert b in d['items'], b

items = {
  'dark_saber_shard': {'name': 'เศษดาบโลหิตเซเบอร์', 'type': 'loot', 'price': 1500, 'color': '#c0102a', 'weight': 2,
                       'desc': 'เศษใบดาบสีเลือดที่ยังอุ่นอยู่ ร่องรอยจากดาบของดาร์กเซเบอร์ (ขายได้)'},
  'dark_saber_cloak': {'name': 'ผ้าคลุมวิญญาณขาดวิ่น', 'type': 'loot', 'price': 1500, 'color': '#3a1450', 'weight': 4,
                       'desc': 'ผ้าคลุมสีม่วงดำขาดเป็นริ้ว มีหน้าวิญญาณลอยวนอยู่รอบๆ (ขายได้)'},
  'necro_moon_orb': {'name': 'ลูกแก้วจันทร์โลหิต', 'type': 'loot', 'price': 1500, 'color': '#e0203a', 'weight': 2,
                     'desc': 'ลูกแก้วสีแดงจากหัวคทาจอมเวท ข้างในมีแสงจันทร์สีเลือดวนอยู่ (ขายได้)'},
  'necro_crown_spike': {'name': 'หนามมงกุฎจอมเวท', 'type': 'loot', 'price': 1500, 'color': '#c9a24a', 'weight': 2,
                        'desc': 'หนามทองหม่นที่หักจากมงกุฎของจอมเวทจันทร์โลหิต (ขายได้)'},
  'card_dark_saber': {'name': 'การ์ดดาร์กเซเบอร์', 'type': 'card', 'price': 10000, 'color': '#c0102a', 'weight': 1,
                      'card': {'slot': 'weapon', 'bonus': {'agi': 99}},
                      'desc': 'อัศวินดาบโลหิตแห่งปราสาทร้างโอเปร่า วิญญาณที่ตายด้วยดาบเล่มนี้ลอยวนรอบตัวเขา (บอส MVP) · เสียบได้ในช่องการ์ดของอาวุธ · AGI +99 · เสียบแล้วถอดไม่ได้'},
  'card_crimson_necro': {'name': 'การ์ดจอมเวทจันทร์โลหิต', 'type': 'card', 'price': 10000, 'color': '#e0203a', 'weight': 1,
                         'card': {'slot': 'head', 'bonus': {'castPct': 100, 'delayPct': 50}},
                         'desc': 'จอมเวทผู้ปลุกวิญญาณใต้แสงจันทร์สีเลือดแห่งป่าไม้ตาย (บอส MVP) · เสียบได้ในช่องการ์ดของหมวก · ลดเวลาร่ายเวทย์ 100% (ร่ายทันที) · ลดดีเลย์ใช้สกิล (คูลดาวน์) 50% · เสียบแล้วถอดไม่ได้'},
}
for k, it in items.items():
  d['items'][k] = it

def drops(loot):
  return [[loot[0], 1.0], [loot[1], 1.0], ['pure_tuning_ore', 0.3], ['gold_velvet', 0.3]] + [[b, 0.0001] for b in BIKES]

BOSSES = {
  'dark_saber': {
    'name': 'ดาร์กเซเบอร์', 'level': 100, 'hp': 540000, 'atk': 860, 'def': 115, 'exp': 40000, 'jobExp': 30000,
    'zeny': [8000, 20000], 'speed': 75, 'aggressive': True, 'color': '#c0102a', 'size': 2.2, 'glow': '#7a2cff',
    'element': ['shadow', 4], 'boss': True, 'mvp': True,
    'skills': ['saber_sweep', 'saber_dash', 'saber_storm', 'saber_doom'],
    'drops': drops(['dark_saber_shard', 'dark_saber_cloak']) + [['card_dark_saber', 0.0001]],
    'model': 'Dark_Saber', 'modelScale': 1.8, 'voice': 'growl', 'kind': 'อันเดด', 'rarity': 'MVP',
    'spawn': {'map': 'ruins', 'area': [56, 56, 70, 70]},
  },
  'crimson_necro': {
    'name': 'จอมเวทจันทร์โลหิต', 'level': 100, 'hp': 480000, 'atk': 800, 'def': 95, 'exp': 40000, 'jobExp': 30000,
    'zeny': [8000, 20000], 'speed': 60, 'aggressive': True, 'color': '#e0203a', 'size': 2.2, 'glow': '#ff2a4a',
    'element': ['undead', 4], 'boss': True, 'mvp': True, 'ranged': 'magic',
    'skills': ['necro_chain', 'necro_moonfire', 'necro_curse', 'necro_eclipse'],
    'drops': drops(['necro_moon_orb', 'necro_crown_spike']) + [['card_crimson_necro', 0.0001]],
    'model': 'Crimson_Necromancer', 'modelScale': 1.8, 'voice': 'wail', 'kind': 'อันเดด', 'rarity': 'MVP',
    'spawn': {'map': 'deadwood', 'area': [36, 36, 48, 48]},
  },
}
for key, b in BOSSES.items():
  sp = b.pop('spawn')
  d['monsters'][key] = b
  d['spawns'] = [s for s in d['spawns'] if s['monster'] != key]
  d['spawns'].append({'map': sp['map'], 'monster': key, 'count': 1, 'area': sp['area'], 'respawnSec': 3600})

json.dump(d, open(path, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print('ok', len(items), 'items,', len(BOSSES), 'bosses')
