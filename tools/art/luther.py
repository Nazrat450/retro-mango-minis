"""Luther - sneaky human rogue, original character concept. Generated with PixelLab (create-character-v3,
south/north), mapped to the 4 filaments by tools/art/auto_import.py with pinned glove/blade colours
(aseprite/work/luther.pixels.json, frame 1 front, frame 2 back). Bald head, narrowed shifty eyes, black
curled moustache, gloved finger to his lips, hunched tiptoe sneak, dagger held low behind him, ragged
olive scarf trailing, patchwork leather, curled boots. Part-coded drawing colours, see PALETTE."""
from canvas import from_aseprite, filament_parts, filament_palette

SPRITE = {
    'id': 'luther',
    'name': 'Luther',
    'race': 'Human',
    'class': 'Rogue',
    'size': 'medium',
    'order': 11,
    'tags': ['Hero', 'Rogue', 'Human', 'Moustache', 'Dagger', 'Sneaky'],
    'slots': ['charcoal', 'deep-brown', 'olive', 'peach'],
    'baseSlot': 0,
    'parts': filament_parts(['Outline, moustache & shading', 'Leather & gloves', 'Scarf & sleeves', 'Skin & blade']),
    'themes': [
        {'id': 'scoundrel', 'name': 'Scoundrel', 'slots': ['charcoal', 'deep-brown', 'olive', 'peach']},
        {'id': 'cutpurse', 'name': 'Cutpurse', 'slots': ['charcoal', 'dark-brown', 'forest', 'tan']},
        {'id': 'crimson', 'name': 'Crimson Knave', 'slots': ['charcoal', 'chocolate', 'crimson', 'peach']},
        {'id': 'night', 'name': 'Night Thief', 'slots': ['jet-black', 'slate', 'plum', 'porcelain']},
        {'id': 'dandy', 'name': 'Gilded Dandy', 'slots': ['charcoal', 'leather', 'teal', 'peach']},
    ],
}

PALETTE = filament_palette(['232325', '5a3826', '6b6b35', 'e8b48f'])


front, back = from_aseprite('luther', PALETTE)
