"""Horse Puncher - dwarf brawler who wears no clothes, original character concept. Generated with
PixelLab (create-character-v3, south/north), mapped to the 4 filaments by tools/art/pixellab_import.py
and cleaned up in Aseprite via the MCP (aseprite/work/horse-puncher.aseprite, frame 1 front, frame 2
back). Enormous braided ginger beard with gold rings covering him down to the knees, bushy brows,
fists on hips, bare feet; back: braided hair tied at the nape, triceps, heels. Part-coded drawing
colours, see PALETTE."""
from canvas import from_aseprite, filament_parts, filament_palette

SPRITE = {
    'id': 'horse-puncher',
    'name': 'Horse Puncher',
    'race': 'Dwarf',
    'class': 'Brawler',
    'size': 'medium',
    'order': 10,
    'tags': ['Hero', 'Dwarf', 'Brawler', 'Beard', 'Unarmed', 'Barefoot'],
    'slots': ['charcoal', 'peach', 'copper', 'gold'],
    'baseSlot': 0,
    'parts': filament_parts(['Outline & shading', 'Skin', 'Beard & hair', 'Beard rings']),
    'themes': [
        {'id': 'ginger', 'name': 'Ginger Brawler', 'slots': ['charcoal', 'peach', 'copper', 'gold']},
        {'id': 'ember', 'name': 'Ember Fist', 'slots': ['charcoal', 'tan', 'scarlet', 'gold']},
        {'id': 'stone', 'name': 'Stonebeard', 'slots': ['charcoal', 'peach', 'stone-gray', 'silver']},
        {'id': 'golden', 'name': 'Golden Beard', 'slots': ['dark-brown', 'tan', 'amber', 'bronze']},
        {'id': 'frost', 'name': 'Frost Giant', 'slots': ['navy', 'porcelain', 'ice-blue', 'snow-white']},
    ],
}

PALETTE = filament_palette(['232325', 'e8b48f', 'b8673f', 'd4a63a'])


front, back = from_aseprite('horse-puncher', PALETTE)
