"""Elf Ranger - generated with PixelLab (create-character-v3), mapped to 4 filaments
by tools/art/pixellab_import.py and cleaned up in Aseprite via the MCP (aseprite/work/elf-ranger.aseprite,
frame 1 front, frame 2 back with the quiver). Part-coded drawing colours, see PALETTE."""
from canvas import from_aseprite, filament_parts, filament_palette

SPRITE = {
    'id': 'elf-ranger',
    'name': 'Elf Ranger',
    'race': 'Elf',
    'class': 'Ranger',
    'size': 'medium',
    'order': 5,
    'tags': ['Hero', 'Ranged', 'Bow', 'Archer', 'Nature'],
    'slots': ['charcoal', 'peach', 'forest', 'snow-white'],
    'baseSlot': 0,
    'parts': filament_parts(['Outline & shading', 'Skin & leather', 'Hood, cloak & tunic', 'Hair, sleeves & bowstring']),
    'themes': [
        {'id': 'greenwood', 'name': 'Greenwood', 'slots': ['charcoal', 'peach', 'forest', 'snow-white']},
        {'id': 'autumn', 'name': 'Autumn Stalker', 'slots': ['chocolate', 'tan', 'terracotta', 'amber']},
        {'id': 'winter', 'name': 'Winter Scout', 'slots': ['slate', 'tan', 'snow-white', 'sky-blue']},
        {'id': 'shadow', 'name': 'Shadow Archer', 'slots': ['jet-black', 'umber', 'purple', 'silver']},
        {'id': 'moss', 'name': 'Mossy Tracker', 'slots': ['dark-brown', 'peach', 'olive', 'sand']},
    ],
}

PALETTE = filament_palette(['232325', 'e8b48f', '2c5e3a', 'f4f4f1'])


front, back = from_aseprite('elf-ranger', PALETTE)
