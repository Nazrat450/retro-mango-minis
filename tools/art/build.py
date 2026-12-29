"""Builds every base sprite JSON from the art scripts in this folder.

    python tools/art/build.py [sprite_module ...]
"""
import importlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from canvas import save  # noqa: E402

OUT = os.path.normpath(os.path.join(HERE, '..', '..', 'public', 'sprites', 'base'))
MODULES = ['human_fighter', 'elf_wizard', 'dwarf_cleric', 'halfling_rogue', 'elf_ranger', 'rove_r', 'inmate_45', 'log_elf_rogue', 'lana', 'horse_puncher', 'luther']

names = sys.argv[1:] or MODULES
built = []
for name in names:
    if not os.path.exists(os.path.join(HERE, f'{name}.py')):
        print(f'skip {name} (not drawn yet)')
        continue
    mod = importlib.import_module(name)
    path = save(mod.SPRITE, mod.front, mod.back, OUT)
    built.append(os.path.basename(path))
    print(f'built {path}')

index = sorted(f for f in os.listdir(OUT) if f.endswith('.json') and not f.startswith('zz-'))
with open(os.path.join(OUT, '..', 'index.json'), 'w') as f:
    json.dump(index, f)
