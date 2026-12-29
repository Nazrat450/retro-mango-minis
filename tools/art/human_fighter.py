"""Human Fighter - generated with PixelLab (create-character-v3, south/north), mapped to the
4 filaments by tools/art/pixellab_import.py and cleaned up in Aseprite via the MCP (aseprite/work/human-fighter.aseprite,
frame 1 front, frame 2 back). Each part uses its own near-identical shade of its
filament colour so the drawing shows the real 4-colour look while every part
stays separately recolourable."""
from canvas import from_aseprite, filament_parts, filament_palette

SPRITE = {
    'id': 'human-fighter',
    'name': 'Human Fighter',
    'race': 'Human',
    'class': 'Fighter',
    'size': 'medium',
    'order': 1,
    'tags': ['Hero', 'Melee', 'Sword', 'Shield', 'Knight'],
    'slots': ['charcoal', 'tan', 'crimson', 'silver'],
    'baseSlot': 0,
    'parts': filament_parts(['Outline & shading', 'Skin & leather', 'Tabard & shield', 'Steel']),
    'themes': [
        {'id': 'crimson', 'name': 'Crimson Guard', 'slots': ['charcoal', 'tan', 'crimson', 'silver']},
        {'id': 'royal', 'name': 'Royal Blue', 'slots': ['charcoal', 'peach', 'royal-blue', 'silver']},
        {'id': 'gilded', 'name': 'Gilded Lion', 'slots': ['charcoal', 'tan', 'navy', 'gold']},
        {'id': 'warden', 'name': 'Forest Warden', 'slots': ['dark-brown', 'peach', 'forest', 'sand']},
        {'id': 'blackguard', 'name': 'Blackguard', 'slots': ['jet-black', 'umber', 'wine', 'ash-gray']},
    ],
}

# drawing colour -> part key (see the legend used in Aseprite)
PALETTE = filament_palette(['232325', 'c68a5d', '9b1f2a', 'b9bec4'])

front, back = from_aseprite('human-fighter', PALETTE)
