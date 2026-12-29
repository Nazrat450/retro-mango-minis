"""Log - elf rogue, original character concept. Generated with PixelLab (create-character-v3, south/north), mapped to the 4 filaments by
tools/art/pixellab_import.py and cleaned up in Aseprite via the MCP
(aseprite/work/log.aseprite, frame 1 front, frame 2 back). Split black/lime hair, pointed ears,
bushy brow, monocle, lime handlebar mustache, lime toga with a white-trimmed cloak over one
shoulder, white rope belt and hem, sheathed dagger at the hip, a dagger flipped up in a raised
gloved hand, rope sandals, wide cocky stance. Part-coded drawing colours, see PALETTE."""
from canvas import from_aseprite, filament_parts, filament_palette

SPRITE = {
    'id': 'log',
    'name': 'Log',
    'race': 'Elf',
    'class': 'Rogue',
    'size': 'medium',
    'order': 8,
    'tags': ['Hero', 'Rogue', 'Daggers', 'Monocle', 'Mustache', 'Elf'],
    'slots': ['charcoal', 'peach', 'lime', 'snow-white'],
    'baseSlot': 0,
    'parts': filament_parts(['Outline, hair & shading', 'Skin', 'Lime hair, mustache, toga & cloak', 'Monocle, blades & trim']),
    'themes': [
        {'id': 'trickster', 'name': 'Lime Trickster', 'slots': ['charcoal', 'peach', 'lime', 'snow-white']},
        {'id': 'sage', 'name': 'Old Sage', 'slots': ['charcoal', 'tan', 'olive', 'sand']},
        {'id': 'forest', 'name': 'Forest Cutpurse', 'slots': ['charcoal', 'peach', 'forest', 'sand']},
        {'id': 'scarlet', 'name': 'Scarlet Dandy', 'slots': ['jet-black', 'peach', 'crimson', 'snow-white']},
        {'id': 'shadow', 'name': 'Shadow Step', 'slots': ['jet-black', 'tan', 'slate', 'ash-gray']},
    ],
}

PALETTE = filament_palette(['232325', 'e8b48f', '9fcf4a', 'f4f4f1'])


front, back = from_aseprite('log', PALETTE)
