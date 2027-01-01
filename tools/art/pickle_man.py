"""Pickle-man - dapper human sorcerer from the user's concept art (he doesn't hold his pickle jar;
the jar is a base decoration). Generated with PixelLab (create-character-v3, south/north, seed 8202,
re-prompted so the spirit reads as a horned dragon and not a "$"), mapped to the 4 filaments by
tools/art/pixellab_import.py (skin + gold chain to tan, hair/beard/waistcoat/tie to charcoal, coat to
stone grey, shirt/trim/spirit to white with the spirit's mid blues as grey ripples). Hand cleanups:
face redrawn per the style rules (forehead, brows, white-outer/dark-inner eyes, nose shadow,
moustache and jaw beard), hair highlight patch removed, no shoe buckles from behind.
Source: aseprite/work/pickle-man.pixels.json (frame 1 front, frame 2 back)."""
from canvas import from_aseprite, filament_parts, filament_palette

SPRITE = {
    'id': 'pickle-man',
    'name': 'Pickle-man',
    'race': 'Human',
    'class': 'Sorcerer',
    'size': 'medium',
    'order': 13,
    'tags': ['Hero', 'Sorcerer', 'Human', 'Dragon', 'Spirit', 'Coat', 'Pickles'],
    'slots': ['charcoal', 'tan', 'stone-gray', 'snow-white'],
    'baseSlot': 0,
    'parts': filament_parts(['Outline, hair, beard & waistcoat', 'Skin & gold chain', 'Frock coat & trousers', 'Shirt, trim & spirit dragon']),
    'themes': [
        {'id': 'dapper', 'name': 'Dapper', 'slots': ['charcoal', 'tan', 'stone-gray', 'snow-white']},
        {'id': 'pickled', 'name': 'Pickled', 'slots': ['charcoal', 'tan', 'olive', 'snow-white']},
        {'id': 'midnight', 'name': 'Midnight', 'slots': ['jet-black', 'umber', 'slate', 'ice-blue']},
        {'id': 'royal', 'name': 'Royal Warrant', 'slots': ['charcoal', 'tan', 'navy', 'gold']},
        {'id': 'ember', 'name': 'Ember Spirit', 'slots': ['charcoal', 'peach', 'wine', 'amber']},
    ],
}

PALETTE = filament_palette(['232325', 'c68a5d', '6d7074', 'f4f4f1'])

front, back = from_aseprite('pickle-man', PALETTE)
