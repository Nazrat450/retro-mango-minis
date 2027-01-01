"""Percefanie - wood elf druid from the user's concept art. Generated with PixelLab
(create-character-v3, south/north, seed 7108), mapped to the 4 filaments by tools/art/pixellab_import.py
(browns pinned to leather, skin shadows and cream cloth to tan, the back view's dark hair shade to
leather; the cream hem recoloured to the dress green before converting) with the eyes redrawn as a
mirrored pair (the user's pick, style D): a 3 px lash line, then a green outer pixel and a dark pupil
on the inner side of each eye. Curly hair with the hood down, pointed ears, olive cloak with a bronze
clasp, knee-length olive dress with a cream hem, crossbody strap and belts, satchel with a spotted
mushroom and lavender, tall brown boots, gnarled vine-wrapped staff with a green orb.
Source: aseprite/work/percefanie.pixels.json (frame 1 front, frame 2 back)."""
from canvas import from_aseprite, filament_parts, filament_palette

SPRITE = {
    'id': 'percefanie',
    'name': 'Percefanie',
    'race': 'Elf',
    'class': 'Druid',
    'size': 'medium',
    'order': 12,
    'tags': ['Hero', 'Druid', 'Elf', 'Staff', 'Nature', 'Mushrooms', 'Cloak'],
    'slots': ['charcoal', 'tan', 'moss', 'leather'],
    'baseSlot': 0,
    'parts': filament_parts(['Outline & shadow', 'Skin & cream cloth', 'Cloak, dress, vines & orb', 'Hair, leather & staff']),
    'themes': [
        {'id': 'grove', 'name': 'Grove Keeper', 'slots': ['charcoal', 'tan', 'moss', 'leather']},
        {'id': 'fern', 'name': 'Fern Walker', 'slots': ['charcoal', 'umber', 'forest', 'latte']},
        {'id': 'autumn', 'name': 'Autumn Witch', 'slots': ['charcoal', 'tan', 'terracotta', 'dark-brown']},
        {'id': 'toadstool', 'name': 'Toadstool', 'slots': ['charcoal', 'peach', 'crimson', 'leather']},
        {'id': 'moonlit', 'name': 'Moonlit Glade', 'slots': ['jet-black', 'deep-brown', 'teal', 'silver']},
    ],
}

PALETTE = filament_palette(['232325', 'c68a5d', '4f5a2e', '7a5135'])

front, back = from_aseprite('percefanie', PALETTE)
