"""2026-12-06: the user's Meshy goblin (Goblin of the Torchlight, a curved blade in the right hand) replaces the masked
priest statue (key 'mosquito', model ML023). Same rules as tools/meshy_singles_1123.py: the monster takes the design's
name, kind, gait and voice; its card and loot follow; stats, drops, spawns and element stay. Model: decimate_blender.py
(9,000) -> optimize_single.mjs (8,000 tri, 1024 px) -> rig_monsters.mjs (RIGS.ML023).

    python3 tools/meshy_single_1206.py
"""
import meshy_singles_1123 as base

base.NEW = {
    'mosquito': ('ก็อบลินดาบโค้ง', 'เผ่าพันธุ์', 'walk', 'squeak', 'ก็อบลินหูแหลมในเกราะหนังหนาม ถือดาบโค้งคม', 'ดาบโค้งก็อบลิน', None),
}

if __name__ == '__main__':
    base.main()
