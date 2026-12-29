"""Rove-R - human paladin original character concept, generated with PixelLab (create-character-v3), mapped to 4 filaments
by tools/art/pixellab_import.py and cleaned up in Aseprite via the MCP
(aseprite/work/rove-r.aseprite, frame 1 front, frame 2 back). Ivory plate with gold trim and
gold star, T-visor helm with fins, mail arms, blue gauntlets, greataxe planted at his side,
greatsword on his back. Part-coded drawing colours, see PALETTE."""
from canvas import from_aseprite, filament_parts, filament_palette

SPRITE = {
    'id': 'rove-r',
    'name': 'Rove-R',
    'race': 'Human',
    'class': 'Paladin',
    'size': 'medium',
    'order': 6,
    'tags': ['Hero', 'Holy', 'Knight', 'Axe', 'Greatsword', 'Plate'],
    'slots': ['charcoal', 'gold', 'royal-blue', 'bone-white'],
    'baseSlot': 0,
    'parts': filament_parts(['Outline, mail & visor', 'Gold trim & haft', 'Gauntlets', 'Ivory plate & blades']),
    'themes': [
        {'id': 'radiant', 'name': 'Radiant Oath', 'slots': ['charcoal', 'gold', 'royal-blue', 'bone-white']},
        {'id': 'silver', 'name': 'Silver Vow', 'slots': ['charcoal', 'gold', 'navy', 'snow-white']},
        {'id': 'crimson', 'name': 'Crimson Crusade', 'slots': ['charcoal', 'gold', 'crimson', 'silver']},
        {'id': 'oathbreaker', 'name': 'Oathbreaker', 'slots': ['jet-black', 'bronze', 'purple', 'ash-gray']},
    ],
}

PALETTE = filament_palette(['232325', 'd4a63a', '2156b3', 'd9d0bc'])


front, back = from_aseprite('rove-r', PALETTE)
