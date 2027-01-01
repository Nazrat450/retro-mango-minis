"""Builds every base sprite JSON from the art scripts in this folder, plus the bestiary
(PixelLab-made monsters and heroes listed in bestiary.json), and bundles them for the app.

    python tools/art/build.py [sprite_module_or_bestiary_id ...]
"""
import importlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from canvas import save, from_aseprite, filament_parts, filament_palette  # noqa: E402

OUT = os.path.normpath(os.path.join(HERE, '..', '..', 'public', 'sprites', 'base'))
MODULES = ['human_fighter', 'elf_wizard', 'dwarf_cleric', 'halfling_rogue', 'elf_ranger', 'rove_r', 'inmate_45', 'log_elf_rogue', 'lana', 'horse_puncher', 'luther', 'percefanie', 'pickle_man']
BESTIARY = os.path.join(HERE, 'bestiary.json')
FILAMENT_HEX = {}


def filament_hexes():
    """id -> hex from the app's palette (public/js/core/palette.js)."""
    if not FILAMENT_HEX:
        import re
        src = open(os.path.join(HERE, '..', '..', 'public', 'js', 'core', 'palette.js'), encoding='utf-8').read()
        for fid, hx in re.findall(r"id: '([a-z-]+)', name: '[^']*', hex: '#([0-9a-f]{6})'", src):
            FILAMENT_HEX[fid] = hx
    return FILAMENT_HEX


def bestiary_sprite(entry):
    """SPRITE dict + front/back canvases for an approved bestiary entry."""
    hexes = [filament_hexes()[f] for f in entry['slots']]
    sprite = {k: v for k, v in entry.items() if k not in ('parts',)}
    sprite['parts'] = filament_parts(entry['parts'])
    sprite.setdefault('baseSlot', 0)
    front, back = from_aseprite(entry['id'], filament_palette(hexes))
    return sprite, front, back


bestiary = json.load(open(BESTIARY, encoding='utf-8')) if os.path.exists(BESTIARY) else []
names = sys.argv[1:] or MODULES + [e['id'] for e in bestiary]
by_id = {e['id']: e for e in bestiary}
for name in names:
    if name in by_id:
        sprite, front, back = bestiary_sprite(by_id[name])
    elif os.path.exists(os.path.join(HERE, f'{name}.py')):
        mod = importlib.import_module(name)
        sprite, front, back = mod.SPRITE, mod.front, mod.back
    else:
        print(f'skip {name} (not drawn yet)')
        continue
    path = save(sprite, front, back, OUT)
    if len(names) <= 20:
        print(f'built {path}')
print(f'built {len(names)} sprite(s)')

# drop bestiary sprites that were removed from the manifest
known = {e['id'] for e in bestiary}
for f in os.listdir(OUT):
    if f.endswith('.json'):
        s = json.load(open(os.path.join(OUT, f), encoding='utf-8'))
        if s.get('category') and s['id'] not in known:
            os.remove(os.path.join(OUT, f))
            print(f'removed {f} (not in bestiary.json)')

index = sorted(f for f in os.listdir(OUT) if f.endswith('.json') and not f.startswith('zz-'))
with open(os.path.join(OUT, '..', 'index.json'), 'w') as f:
    json.dump(index, f)
# one compact bundle so the static site loads every sprite in a single request
bundle = [json.load(open(os.path.join(OUT, f), encoding='utf-8')) for f in index]
with open(os.path.join(OUT, '..', 'all.json'), 'w', encoding='utf-8') as f:
    json.dump(bundle, f, separators=(',', ':'))
