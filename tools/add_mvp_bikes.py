"""2026-12-06: the user's 7 Meshy vehicles (รถ.zip): 3 Vespa-style scooters, a street bike and 3 superbikes, as mounts
that only the MVP bosses drop (ยมทูตเคียวโลหิต and ราชาเสือโคร่ง), 0.01% each (user's rate). Same stats as the other
mounts (All Status +20, ride x1.5). Models: tools/blender/build_mounts.py -> public/models/mounts/<model>.glb.gz.
Idempotent. Usage: python3 tools/add_mvp_bikes.py src/data/gamedata.json"""
import json, sys
path = sys.argv[1]
d = json.load(open(path, encoding='utf8'))
ALL = ['str', 'agi', 'vit', 'int', 'dex', 'luk']
BOSSES = ['abyss_reaper', 'tiger_king']
RATE = 0.0001
WHERE = '(ดรอปจากบอส MVP ยมทูตเคียวโลหิต และราชาเสือโคร่ง เท่านั้น โอกาส 0.01%, ไม่มีขายในร้าน)'
BIKES = [
  # id, name, model, colour, look
  ('mount_vespa_beige', 'สกู๊ตเตอร์คลาสสิกครีม', 'vespa_beige', '#e8d9b5', 'สกู๊ตเตอร์ทรงคลาสสิกสีครีม เบาะหนังนุ่ม ขี่เล่นในเมืองชิลๆ'),
  ('mount_vespa_gold', 'สกู๊ตเตอร์ทองคำ', 'vespa_gold', '#e0b84a', 'สกู๊ตเตอร์ทรงคลาสสิกทาสีทองเงาวับ ขี่ผ่านที่ไหนก็เป็นจุดสนใจ'),
  ('mount_vespa_pastel', 'สกู๊ตเตอร์ฟ้าพาสเทล', 'vespa_pastel', '#9ccbe8', 'สกู๊ตเตอร์สีฟ้าพาสเทล ล้อซี่ลวด มีกล่องท้ายใส่ของ'),
  ('mount_moto_street', 'มอเตอร์ไซค์สตรีท', 'moto_street', '#5d6b78', 'มอเตอร์ไซค์ทรงสตรีทแฮนด์สูง เครื่องยนต์เปลือย ขี่ได้ทุกเส้นทาง'),
  ('mount_superbike_real', 'ซูเปอร์ไบค์สายฟ้า', 'superbike_real', '#cfd8dc', 'ซูเปอร์ไบค์ตัวแรง แฟริ่งเพรียวลม ก้มตัวขี่ ทะลุลมไปข้างหน้า'),
  ('mount_superbike_style', 'ซูเปอร์ไบค์สตาร์', 'superbike_style', '#ef6c00', 'ซูเปอร์ไบค์ทรงสปอร์ตสีสด ท้ายเชิด เสียงท่อดังกระหึ่ม'),
  ('mount_superbike_fury', 'ซูเปอร์ไบค์เรดฟิวรี่', 'superbike_fury', '#d32f2f', 'ซูเปอร์ไบค์สีแดงเพลิง ดุดันที่สุดในบรรดาพาหนะทั้งหมด'),
]
for mid, name, model, colour, look in BIKES:
  d['items'][mid] = {'name': name, 'type': 'mount', 'price': 50000, 'color': colour, 'weight': 50,
                     'bonus': {k: 20 for k in ALL}, 'mount': {'model': model}, 'mvp': True, 'reqLevel': 1,
                     'desc': f'{look} สวมใส่แล้ว All Status +20 กดปุ่ม 🛵 ขี่รถ เดินเร็วขึ้น 150% {WHERE}'}
for b in BOSSES:
  drops = [x for x in d['monsters'][b]['drops'] if x[0] not in {m[0] for m in BIKES}]
  d['monsters'][b]['drops'] = drops + [[m[0], RATE] for m in BIKES]
json.dump(d, open(path, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print('ok', len(BIKES), 'mounts on', BOSSES)
