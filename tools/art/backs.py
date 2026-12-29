"""Derive a back view from a hand-drawn front frame, for drawing onto frame 2 with the
Aseprite MCP (draw_rows). usage: python tools/art/backs.py <id>

Reads aseprite/work/<id>.pixels.json (`node tools/aseprite.mjs dump <id>`), mirrors
frame 1, then applies the edits in BACKS[id] (all coordinates are in the MIRRORED
image). Prints {"rows": [...], "legend": {...}} ready for draw_rows."""
import json, os, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')


def box(g, x0, y0, x1, y1, frm, to):
    """Recolour colours in `frm` (or every opaque pixel if frm is None) inside the inclusive box."""
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            if g[y][x] != '.' and (frm is None or g[y][x] in frm):
                g[y][x] = to


def put(g, pts, to):
    for x, y in pts:
        g[y][x] = to


O = '232325'  # outline


def quiver(g, top, bottom, tube, fletch, band):
    """Quiver slung diagonally across the back: fletching at `top` (x, y), tube running down to `bottom`."""
    (x0, y0), (x1, y1) = top, bottom
    for y in range(y0, y1 + 1):
        cx = round(x0 + (x1 - x0) * (y - y0) / (y1 - y0))
        for x in range(cx - 1, cx + 2):
            g[y][x] = band if y in (y0, y0 + 1, y1) else tube
        g[y][cx - 2] = g[y][cx + 2] = O
    g[y1 + 1][round(x1) - 1:round(x1) + 2] = [O] * 3
    fx = x0
    for dx, dy in ((-1, -1), (0, -1), (1, -1), (-2, -2), (-1, -2), (1, -2), (2, -2), (-2, -3), (0, -3), (2, -3)):
        g[y0 + dy][fx + dx] = fletch
    for dx, dy in ((-3, -2), (3, -2), (-3, -3), (3, -3), (-1, -3), (1, -3), (-2, -4), (0, -4), (2, -4), (-2, -1), (2, -1)):
        if g[y0 + dy][fx + dx] != fletch:
            g[y0 + dy][fx + dx] = O

BACKS = {
    'elf-wizard': lambda g: [
        box(g, 12, 13, 19, 18, {'e8b48f', '232326', 'f4f4f2'}, 'f4f4f1'),  # face -> hair
        box(g, 13, 19, 18, 19, {O}, 'f4f4f1'),                              # chin line -> hair
        box(g, 10, 20, 21, 23, None, 'f4f4f1'),                             # hair hangs down the back
        put(g, [(10, 20), (21, 20)], O),
        box(g, 9, 24, 22, 24, {'f4f4f3', '232327'}, '5d3593'),
        put(g, [(11, 24), (12, 24), (19, 24), (20, 24), (13, 25), (18, 25)], O),  # pointed tail
        box(g, 13, 24, 18, 24, None, 'f4f4f1'), box(g, 14, 25, 17, 25, None, 'f4f4f1'),
        box(g, 14, 26, 17, 26, None, O),
        box(g, 13, 27, 18, 28, {'f4f4f3'}, '5d3593'),
        box(g, 9, 30, 22, 30, {'f4f4f3'}, '232327'),                        # sash, no buckle
        box(g, 9, 31, 22, 42, {'f4f4f3', '232327'}, '5d3593'),             # closed robe back
        box(g, 13, 3, 19, 7, {'f4f4f3'}, '5d3592'),                         # no star on the back
    ],
    'elf-ranger': lambda g: [
        box(g, 11, 5, 20, 12, {'e8b48f', '232326', 'f4f4f2', 'f4f4f1', O}, '2c5e3a'),  # face -> back of hood
        box(g, 13, 15, 18, 16, {'f4f4f5', '2c5e3d', O}, '2c5e3a'),                    # no clasp / V on the back
        box(g, 14, 17, 17, 17, {'2c5e3d'}, O),
        box(g, 11, 23, 20, 23, {'f4f4f5'}, 'e8b495'),                                  # belt, no buckle
        quiver(g, (22, 8), (13, 26), 'e8b493', 'f4f4f4', 'f4f4f8'),
    ],
    'rove-r': lambda g: [
        line(g, (18, 12), (4, 29), '23232b', 3),                 # greatsword scabbard across the back (3 px)
        box(g, 0, 18, 31, 18, {'23232b'}, 'd4a63d'),            # gold scabbard bands
        box(g, 0, 24, 31, 24, {'23232b'}, 'd4a63d'),
    ],
    'inmate-45': lambda g: [
        box(g, 10, 37, 16, 39, None, 'b9bec5'),                 # tail growing out of the base of the back
        box(g, 11, 36, 16, 36, {'6d7074'}, '232325'),
    ],
}


def line(g, p0, p1, color, width=2, tip=None):
    """Thick diagonal line (e.g. a scabbard on the back); optional `tip` colour on the last 2 rows."""
    (x0, y0), (x1, y1) = p0, p1
    for y in range(y0, y1 + 1):
        x = round(x0 + (x1 - x0) * (y - y0) / max(1, y1 - y0))
        for dx in range(width):
            g[y][x + dx] = tip if tip and y >= y1 - 1 else color


# Edits applied in FRONT coordinates, before mirroring.
BACKS_FRONT = {
    'dwarf-cleric': lambda g: [
        box(g, 10, 11, 21, 15, None, 'ec7a2c'),                 # face -> hair under the helm
        box(g, 9, 16, 22, 16, None, O),                         # neck line
        box(g, 9, 17, 22, 20, None, 'b9bec5'),                  # beard -> mail back
        box(g, 9, 21, 21, 21, None, 'b9bec5'),
        box(g, 9, 22, 19, 30, None, 'b9bec5'),
        box(g, 20, 22, 20, 30, {'ec7a2c', '252526'}, 'b9bec5'),
        box(g, 15, 31, 16, 32, None, 'c68a60'),                 # belt, no buckle
        box(g, 13, 34, 18, 38, {'b9becc'}, 'ec7a2e'),           # plain tabard back
        box(g, 21, 21, 30, 32, {'232328', 'ec7a2f'}, 'c68a61'), # shield back: boards
        box(g, 22, 24, 29, 24, {'c68a61'}, '232329'), box(g, 22, 28, 29, 28, {'c68a61'}, '232329'),
        box(g, 15, 16, 16, 26, None, 'ec7a2c'),                 # braid
        box(g, 15, 25, 16, 25, None, 'b9becb'),
        box(g, 14, 17, 14, 26, None, O), box(g, 17, 17, 17, 26, None, O), box(g, 15, 27, 16, 27, None, O),
    ],
    'rove-r': lambda g: [
        box(g, 14, 8, 21, 11, {'232327'}, 'd9d0bc'),             # no visor on the back of the helm
        box(g, 15, 16, 20, 21, {'d4a63a'}, 'd9d0bc'),           # plain back plate (no star)
        box(g, 17, 26, 18, 26, {'d4a63a'}, '232326'),           # belt, no buckle
    ],
    'halfling-rogue': lambda g: [
        box(g, 10, 23, 21, 28, None, '242425'),                 # face -> curls
        box(g, 15, 30, 16, 30, None, '2c5e3a'),                 # no clasp
        box(g, 13, 33, 18, 33, None, '2c5e3a'),                 # hood lying on the back
        box(g, 12, 34, 19, 34, None, O),
        box(g, 12, 35, 19, 36, {'b9bec5', O}, '232327'),       # vest back
        box(g, 15, 37, 16, 37, None, 'c68a5e'),                 # belt, no buckle
    ],
    'inmate-45': lambda g: [
        box(g, 9, 16, 22, 25, {'232326', 'f4f4f3', 'f4f4f4', '232327', '232328'}, 'b9bec4'),  # no face on the back of the head
        box(g, 14, 27, 17, 27, None, 'f4f4f1'),                 # collar all the way round
        box(g, 11, 28, 20, 29, {'f4f4f1', 'f4f4f5', '232329', 'b9bec4'}, '6d7074'),  # patch -> stripes
        box(g, 11, 30, 20, 31, {'6d7074', 'f4f4f5', '232329'}, 'f4f4f1'),
        box(g, 11, 32, 20, 33, {'f4f4f1', 'f4f4f5', '232329'}, '6d7074'),
        box(g, 7, 36, 24, 36, {'f4f4f6'}, 'b9bec4'),            # backs of the paws
        box(g, 8, 44, 23, 44, {'f4f4f6'}, 'b9bec4'),            # heels
    ],
    'log': lambda g: [
        box(g, 11, 7, 15, 12, None, '232326'),                  # back of the split hair: black half...
        box(g, 16, 7, 20, 12, None, '9fcf4a'),                  # ...and lime half (mirrors to the right sides)
        box(g, 12, 13, 15, 13, None, '232326'),
        box(g, 16, 13, 19, 13, None, '9fcf4a'),
    ],
}


def main(sprite_id):
    with open(os.path.join(ROOT, 'aseprite', 'work', f'{sprite_id}.pixels.json')) as f:
        data = json.load(f)
    g = [row.split(',') for row in data['frames'][0]]
    BACKS_FRONT.get(sprite_id, lambda g: None)(g)
    g = [row[::-1] for row in g]
    BACKS.get(sprite_id, lambda g: None)(g)
    letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
    legend, codes = {}, {}
    for row in g:
        for px in row:
            if px != '.' and px not in codes:
                codes[px] = letters[len(codes)]
                legend[codes[px]] = '#' + px
    rows = [''.join(codes.get(px, '.') for px in row) for row in g]
    print(json.dumps({'rows': rows, 'legend': legend}))


if __name__ == '__main__':
    main(sys.argv[1])
