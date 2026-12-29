"""Lana - elf rogue with snake blood, original character concept. Generated with PixelLab
(create-character-v3, south/north), mapped to the 4 filaments by tools/art/pixellab_import.py and
cleaned up in Aseprite via the MCP (aseprite/work/lana.aseprite, frame 1 front, frame 2 back).
Long black curls with a waist-length braid over one shoulder, pointed ears, gold hoop earrings,
gold snake eyes, gold scales on the temples, scaled leather pauldrons, laced corset with gold trim
and snake buckle, clawed fingerless gloves, dark leggings, knee boots with gold chevrons; laced
back with a rear leather flap. Part-coded drawing colours, see PALETTE."""
from canvas import from_aseprite, filament_parts, filament_palette

SPRITE = {
    'id': 'lana',
    'name': 'Lana',
    'race': 'Elf',
    'class': 'Rogue',
    'size': 'medium',
    'order': 9,
    'tags': ['Hero', 'Rogue', 'Elf', 'Serpent', 'Claws', 'Leather'],
    'slots': ['charcoal', 'tan', 'leather', 'gold'],
    'baseSlot': 0,
    'parts': filament_parts(['Outline, hair & leggings', 'Skin', 'Leather armour & boots', 'Gold trim, scales & eyes']),
    'themes': [
        {'id': 'serpent', 'name': 'Gilded Serpent', 'slots': ['charcoal', 'tan', 'leather', 'gold']},
        {'id': 'viper', 'name': 'Emerald Viper', 'slots': ['charcoal', 'tan', 'forest', 'gold']},
        {'id': 'coral', 'name': 'Coral Snake', 'slots': ['charcoal', 'peach', 'crimson', 'amber']},
        {'id': 'nightshade', 'name': 'Nightshade', 'slots': ['jet-black', 'peach', 'plum', 'silver']},
        {'id': 'asp', 'name': 'Desert Asp', 'slots': ['dark-brown', 'peach', 'sand', 'bronze']},
    ],
}

PALETTE = filament_palette(['232325', 'c68a5d', '7a5135', 'd4a63a'])


front, back = from_aseprite('lana', PALETTE)
