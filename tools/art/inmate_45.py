"""Inmate #45 - silver baby dragonborn, born in prison and serving out a generational sentence.
Original character concept. Generated with PixelLab (create-character-v3, south/north), mapped to the 4 filaments by
tools/art/pixellab_import.py and cleaned up in Aseprite via the MCP
(aseprite/work/inmate-45.aseprite, frame 1 front, frame 2 back). Small size.
Big-headed baby proportions: swept horns + crest + spiky cheek fins, big glinting eyes,
nostrils + small smile, striped jumpsuit with a "45" inmate patch, clawed paws and feet,
rolled cuffs, spiky tail curling out behind him. Part-coded drawing colours, see PALETTE."""
from canvas import from_aseprite, filament_parts, filament_palette

SPRITE = {
    'id': 'inmate-45',
    'name': 'Inmate #45',
    'race': 'Dragonborn',
    'class': 'Prisoner',
    'size': 'small',
    'order': 7,
    'tags': ['Hero', 'Dragonborn', 'Baby', 'Prisoner', 'Small', 'Silver'],
    'slots': ['charcoal', 'silver', 'stone-gray', 'snow-white'],
    'baseSlot': 0,
    'parts': filament_parts(['Outline & shading', 'Silver scales', 'Dark stripes', 'Light stripes, patch & claws']),
    'themes': [
        {'id': 'cellblock', 'name': 'Cell Block', 'slots': ['charcoal', 'silver', 'stone-gray', 'snow-white']},
        {'id': 'county', 'name': 'County Orange', 'slots': ['charcoal', 'silver', 'orange', 'snow-white']},
        {'id': 'gold', 'name': 'Gold Wyrmling', 'slots': ['charcoal', 'gold', 'slate', 'bone-white']},
        {'id': 'red', 'name': 'Red Wyrmling', 'slots': ['charcoal', 'crimson', 'stone-gray', 'snow-white']},
        {'id': 'bronze', 'name': 'Bronze Wyrmling', 'slots': ['dark-brown', 'bronze', 'stone-gray', 'bone-white']},
    ],
}

PALETTE = filament_palette(['232325', 'b9bec4', '6d7074', 'f4f4f1'])


front, back = from_aseprite('inmate-45', PALETTE)
