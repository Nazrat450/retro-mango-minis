"""Luther - sly human rogue, original character concept. Generated with PixelLab (create-character-v3,
south/north), mapped to the 4 filaments by tools/art/pixellab_import.py and cleaned up in Aseprite via
the MCP (aseprite/work/luther.aseprite, frame 1 front, frame 2 back). Bald head, raised eyebrow, black
curled handlebar moustache, ragged olive scarf, patchwork leather jerkin and pauldrons, crossed belts
with buckle, sheathed sword at the hip, knee pads, wrapped shins, curled pointy boots. Part-coded
drawing colours, see PALETTE."""
from canvas import from_aseprite, filament_parts, filament_palette

SPRITE = {
    'id': 'luther',
    'name': 'Luther',
    'race': 'Human',
    'class': 'Rogue',
    'size': 'medium',
    'order': 11,
    'tags': ['Hero', 'Rogue', 'Human', 'Moustache', 'Sword', 'Leather'],
    'slots': ['charcoal', 'peach', 'latte', 'olive'],
    'baseSlot': 0,
    'parts': filament_parts(['Outline, moustache & dark leather', 'Skin & metal', 'Leather patches', 'Scarf & eyes']),
    'themes': [
        {'id': 'scoundrel', 'name': 'Scoundrel', 'slots': ['charcoal', 'peach', 'latte', 'olive']},
        {'id': 'cutpurse', 'name': 'Cutpurse', 'slots': ['charcoal', 'tan', 'leather', 'forest']},
        {'id': 'crimson', 'name': 'Crimson Knave', 'slots': ['charcoal', 'peach', 'sand', 'wine']},
        {'id': 'night', 'name': 'Night Thief', 'slots': ['jet-black', 'porcelain', 'slate', 'plum']},
        {'id': 'dandy', 'name': 'Gilded Dandy', 'slots': ['dark-brown', 'peach', 'bronze', 'teal']},
    ],
}

PALETTE = filament_palette(['232325', 'e8b48f', 'a9825d', '6b6b35'])


front, back = from_aseprite('luther', PALETTE)
