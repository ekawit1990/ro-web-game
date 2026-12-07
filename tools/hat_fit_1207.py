"""2026-12-07: hats are set down onto each wearer's own head (src/three/meshyHats.ts placeMeshyHat). This sets the
per-hat extras in src/data/gamedata.json items[*].mhat on top of tools/meshy_hats_1206.py (run that first):
  k   = size (width x 0.59), replaces the 1206 value when given
  low = may come down past the brow (helmets, hoods)
  dy  = nudge up (+) / down (-) after it is set down, hat space
  cz  = nudge forward (+) / back (-)
Run: python3 tools/hat_fit_1207.py"""
import json, pathlib

LOW = {'shearling_aviator', 'moto_helmet', 'wolfhead_helm', 'arcane_hood', 'centurion_helm', 'leopard_helm',
       'neon_mech_helm', 'plaid_trapper', 'traveler_hood', 'iron_helm'}
FIT = {
  'sombrero': {'k': 2.6, 'dy': -0.04},
  'witch_sunflower': {'k': 1.7, 'dy': -0.08},
  'bunny_strawberry': {'cz': 0.24, 'rx': 0.0},
  'santa_girl': {'dy': -0.12},
}

def main():
  p = pathlib.Path(__file__).resolve().parent.parent / 'src/data/gamedata.json'
  d = json.loads(p.read_text())
  n = 0
  for it in d['items'].values():
    m = it.get('mhat')
    if not m: continue
    for key in ('low', 'dy', 'cz'): m.pop(key, None)
    if m['f'] in LOW: m['low'] = True
    m.update(FIT.get(m['f'], {}))
    n += 1
  p.write_text(json.dumps(d, ensure_ascii=False, indent=1) + '\n')
  print('hats', n)

if __name__ == '__main__':
  main()
