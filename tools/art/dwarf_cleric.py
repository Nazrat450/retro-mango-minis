"""Dwarf Cleric v3 - redrawn from scratch in Aseprite via the MCP (aseprite/work/dwarf-cleric.aseprite,
frame 1 front, frame 2 back). Riveted helm, nose + mustache, strand-lined beard into a ringed
braid, battle-cry pose: warhammer raised overhead, sun shield forward,
wide stance, shouting, holy-sun tabard. Part-coded drawing colours, see PALETTE."""
from canvas import from_aseprite, filament_parts, filament_palette

SPRITE = {
    'id': 'dwarf-cleric',
    'name': 'Dwarf Cleric',
    'race': 'Dwarf',
    'class': 'Cleric',
    'size': 'medium',
    'order': 3,
    'tags': ['Hero', 'Healer', 'Divine', 'Hammer', 'Shield'],
    'slots': ['charcoal', 'tan', 'orange', 'silver'],
    'baseSlot': 0,
    'parts': filament_parts(['Outline & shading', 'Skin & leather', 'Beard, tabard & sun', 'Steel']),
    'themes': [
        {'id': 'dawnforge', 'name': 'Dawnforge', 'slots': ['charcoal', 'tan', 'orange', 'silver']},
        {'id': 'stoneborn', 'name': 'Stoneborn', 'slots': ['dark-brown', 'peach', 'ash-gray', 'bronze']},
        {'id': 'grave', 'name': 'Grave Domain', 'slots': ['jet-black', 'porcelain', 'purple', 'stone-gray']},
        {'id': 'tempest', 'name': 'Tempest', 'slots': ['navy', 'umber', 'snow-white', 'sky-blue']},
        {'id': 'ember', 'name': 'Emberbeard', 'slots': ['charcoal', 'peach', 'scarlet', 'gold']},
    ],
}

PALETTE = filament_palette(['232325', 'c68a5d', 'ec7a2c', 'b9bec4'])


front, back = from_aseprite('dwarf-cleric', PALETTE)
