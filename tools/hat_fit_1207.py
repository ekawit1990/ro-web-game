"""2026-12-07: hats are set down onto each wearer's own head (src/three/meshyHats.ts placeMeshyHat). This sets the
per-hat extras in src/data/gamedata.json items[*].mhat on top of tools/meshy_hats_1206.py (run that first):
  k   = size (width x 0.59), replaces the 1206 value when given
  low = may come down past the brow (helmets, hoods)
  perch = sits on top at its own size (crowns); others grow up to x1.6 to reach the brow
  dy  = nudge up (+) / down (-) after it is set down, hat space
  cz  = nudge forward (+) / back (-)
Run: python3 tools/hat_fit_1207.py"""
import json, pathlib

LOW = {'shearling_aviator', 'moto_helmet', 'wolfhead_helm', 'arcane_hood', 'centurion_helm', 'leopard_helm',
       'neon_mech_helm', 'plaid_trapper', 'traveler_hood', 'iron_helm'}
PERCH = {'crimson_crown', 'eclipse_circlet', 'void_spire_crown', 'golden_empire_crown', 'jeweled_crown',
         'crystal_horn_tiara', 'venomshard_crown'}
FIT = {
  'bunny_strawberry': {'cz': 0.12, 'dy': -0.1, 'rx': -0.05},
  'arcane_hood': {'k': 1.55, 'cz': -0.08},
}

def main():
  p = pathlib.Path(__file__).resolve().parent.parent / 'src/data/gamedata.json'
  d = json.loads(p.read_text())
  n = 0
  for it in d['items'].values():
    m = it.get('mhat')
    if not m: continue
    for key in ('low', 'perch', 'dy', 'cz'): m.pop(key, None)
    if m['f'] in LOW: m['low'] = True
    if m['f'] in PERCH: m['perch'] = True
    # caps were tipped back 0.15 (brim up): worn on the head that looks pushed back, keep it nearly level
    if m.get('rx') == -0.15: m['rx'] = -0.05
    m.update(FIT.get(m['f'], {}))
    n += 1
  p.write_text(json.dumps(d, ensure_ascii=False, indent=1) + '\n')
  print('hats', n)

if __name__ == '__main__':
  main()
