"""Form shading with the dark filament (the reference look: black gives the pixels depth).

Light comes from the top-left. For every coloured region pixel, if its right neighbour or the pixel
below is outside the region (outline / empty / another part) while the pixel on the opposite side
is the same region, it becomes a shadow pixel. That gives every arm, leg, plate and fold a dark far
side and underside without ever splitting a part in two (only edges are darkened, and only where the
region is at least 2 px thick).

usage: python tools/art/shade.py <id> [frame=1] [--skip hex,hex] [--no-bottom]
Reads aseprite/work/<id>.pixels.json (node tools/aseprite.mjs dump <id>) and prints
{"rows": [...], "legend": {...}} for draw_rows. Shadow pixels use SHADOW (map it to a slot-0 part).
"""
import json, os, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
SHADOW = '23232c'


def dark(hexs):
    r, g, b = int(hexs[0:2], 16), int(hexs[2:4], 16), int(hexs[4:6], 16)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 70


def shade(grid, skip=(), bottom=True):
    h, w = len(grid), len(grid[0])
    out = [row[:] for row in grid]
    at = lambda x, y: grid[y][x] if 0 <= x < w and 0 <= y < h else '.'
    for y in range(h):
        for x in range(w):
            c = grid[y][x]
            if c == '.' or dark(c) or c in skip:
                continue
            right_edge = at(x + 1, y) != c and at(x - 1, y) == c
            bottom_edge = bottom and at(x, y + 1) != c and at(x, y - 1) == c and at(x - 1, y) == c
            if right_edge or bottom_edge:
                out[y][x] = SHADOW
    return out


def to_rows(grid):
    letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
    codes, legend = {}, {}
    for row in grid:
        for px in row:
            if px != '.' and px not in codes:
                codes[px] = letters[len(codes)]
                legend[codes[px]] = '#' + px
    return [''.join(codes.get(px, '.') for px in row) for row in grid], legend


if __name__ == '__main__':
    args = sys.argv[1:]
    sprite_id = args[0]
    frame = int(args[1]) if len(args) > 1 and args[1].isdigit() else 1
    skip = set()
    if '--skip' in args:
        skip = {s.lower().lstrip('#') for s in args[args.index('--skip') + 1].split(',')}
    with open(os.path.join(ROOT, 'aseprite', 'work', f'{sprite_id}.pixels.json')) as f:
        data = json.load(f)
    grid = [row.split(',') for row in data['frames'][frame - 1]]
    rows, legend = to_rows(shade(grid, skip, bottom='--no-bottom' not in args))
    print(json.dumps({'rows': rows, 'legend': legend}))
