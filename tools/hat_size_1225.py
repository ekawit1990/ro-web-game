"""2026-12-25: every hat (not helmets/hoods, not crowns) has one size, `s`, in src/data/gamedata.json items[*].mhat.
Until now the size was searched per head (hat width at mid-head = 1.3 x head width), which jumped between heads
for hats whose brim or goggles cross that height (steampunk aviator 0.9-1.7). The hat slot already follows each
skull, so a fixed size per hat keeps every hat the same over every head; placeMeshyHat only adds a little for
puffy hair. Values = the old search's median over 18 heads, then set by eye where that was off.
Run after tools/hat_fit_1207.py: python3 tools/hat_size_1225.py"""
import json, pathlib

S = {
  'cowboy_diamond': 0.76,
  'cowboy_sheriff': 0.81,
  'cowboy_midnight': 0.81,
  'cowboy_patchwork': 1.03,
  'safari': 0.95,
  'steampunk_brass': 0.93,
  'steampunk_aviator': 0.95,
  'frog_bucket': 1.07,
  'straw': 1.05,
  'clockwork_top': 1.0,
  'gothic_skull_top': 1.1,
  'midnight_top': 1.0,
  'witch_vintage': 1.05,
  'wizard_leather': 1.0,
  'witch_stars': 1.1,
  'wizard_moonlit': 1.0,
  'mythical': 1.0,
  'witch_sunflower': 0.85,
  'army_cap': 0.98,
  'aviator_blue_cap': 0.93,
  'chain_leather_cap': 0.95,
  'xmas_wreath_cap': 1.1,
  'baseball_red': 0.93,
  'beret_charcoal': 0.97,
  'dino_cap': 0.93,
  'devil_cap': 0.97,
  'star_cap': 0.95,
  'beret_green': 1.15,
  'cream_cap': 0.95,
  'round_army': 1.15,
  'sombrero': 0.88,
  'flat_cap_teal': 0.97,
  'beanie_blossom': 0.97,
  'beanie_black': 0.93,
  'santa_girl': 1.3,
  'beanie_pompom': 0.98,
  'astral_fedora': 1.15,
  'festive_imp': 0.99,
  'field_cap': 0.93,
  'scavenger_cap': 1.0,
  'royal_guard': 1.12,
  'pirate_captain': 0.9,
  'flame_garrison': 0.98,
  'bunny_strawberry': 0.78,
  'puppy': 0.95,
}
# crowns sit on top at their own size: set a little into the hair instead of resting on it
CROWN_DY = -0.03

def main():
  p = pathlib.Path(__file__).resolve().parent.parent / 'src/data/gamedata.json'
  d = json.loads(p.read_text())
  n = 0
  for it in d['items'].values():
    m = it.get('mhat')
    if not m: continue
    m.pop('s', None)
    if m['f'] in S: m['s'] = S[m['f']]; n += 1
    if m.get('perch'): m['dy'] = CROWN_DY
  p.write_text(json.dumps(d, ensure_ascii=False, indent=1) + '\n')
  print('sized', n)

if __name__ == '__main__':
  main()
