"""Elf Wizard - generated with PixelLab (create-character-v3), mapped to 4 filaments
by tools/art/pixellab_import.py and cleaned up in Aseprite via the MCP (aseprite/work/elf-wizard.aseprite,
frame 1 front, frame 2 back). Part-coded drawing colours, see PALETTE."""
from canvas import from_aseprite, filament_parts, filament_palette

SPRITE = {
    'id': 'elf-wizard',
    'name': 'Elf Wizard',
    'race': 'Elf',
    'class': 'Wizard',
    'size': 'medium',
    'order': 2,
    'tags': ['Hero', 'Caster', 'Magic', 'Staff', 'Arcane'],
    'slots': ['charcoal', 'peach', 'purple', 'snow-white'],
    'baseSlot': 0,
    'parts': filament_parts(['Outline & shading', 'Skin & staff', 'Hat & robe', 'Hair, trim, orb & crystal']),
    'themes': [
        {'id': 'starweaver', 'name': 'Starweaver', 'slots': ['charcoal', 'peach', 'purple', 'snow-white']},
        {'id': 'arcane', 'name': 'Arcane Gold', 'slots': ['charcoal', 'peach', 'royal-blue', 'gold']},
        {'id': 'ember', 'name': 'Ember Witch', 'slots': ['jet-black', 'tan', 'wine', 'amber']},
        {'id': 'frost', 'name': 'Frost Sage', 'slots': ['navy', 'tan', 'sky-blue', 'snow-white']},
        {'id': 'grove', 'name': 'Grove Mage', 'slots': ['dark-brown', 'peach', 'forest', 'lime']},
    ],
}

PALETTE = filament_palette(['232325', 'e8b48f', '5d3592', 'f4f4f1'])


front, back = from_aseprite('elf-wizard', PALETTE)
