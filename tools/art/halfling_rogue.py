"""Halfling Rogue - generated with PixelLab (create-character-v3), mapped to 4 filaments
by tools/art/pixellab_import.py and cleaned up in Aseprite via the MCP (aseprite/work/halfling-rogue.aseprite,
frame 1 front, frame 2 back). Small size. Part-coded drawing colours, see PALETTE."""
from canvas import from_aseprite, filament_parts, filament_palette

SPRITE = {
    'id': 'halfling-rogue',
    'name': 'Halfling Rogue',
    'race': 'Halfling',
    'class': 'Rogue',
    'size': 'small',
    'order': 4,
    'tags': ['Hero', 'Stealth', 'Daggers', 'Thief', 'Small'],
    'slots': ['charcoal', 'tan', 'forest', 'silver'],
    'baseSlot': 0,
    'parts': filament_parts(['Outline, hair & vest', 'Skin & leather', 'Hood & capelet', 'Shirt & daggers']),
    'themes': [
        {'id': 'hedge', 'name': 'Hedge Sneak', 'slots': ['charcoal', 'tan', 'forest', 'silver']},
        {'id': 'night', 'name': 'Night Cutpurse', 'slots': ['jet-black', 'peach', 'slate', 'ash-gray']},
        {'id': 'crimson', 'name': 'Crimson Knives', 'slots': ['charcoal', 'tan', 'crimson', 'sand']},
        {'id': 'meadow', 'name': 'Meadow Wanderer', 'slots': ['dark-brown', 'peach', 'sky-blue', 'snow-white']},
        {'id': 'plum', 'name': 'Plum Shadow', 'slots': ['charcoal', 'umber', 'plum', 'lavender']},
    ],
}

PALETTE = filament_palette(['232325', 'c68a5d', '2c5e3a', 'b9bec4'])


front, back = from_aseprite('halfling-rogue', PALETTE)
