"""Blockout render -> finished sprite canvases.

Reads tools/blender/out/<id>.json (front/back grids of part keys from
tools/blender/blockout.py), then:
  1. dark outline around the whole silhouette,
  2. dark separation line wherever a nearer part overlaps a farther one
     (front-to-back `priority`), so arms, weapons and shields read clearly,
  3. detailed eyes (brows + white outside + dark iris inside) on the front,
  4. shared top-left shading.
"""
import json
import os

from canvas import Canvas, light_from_top_left

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..', 'blender', 'out'))


def load(sprite_id, w=32, h=48):
    with open(os.path.join(OUT, f'{sprite_id}.json')) as f:
        data = json.load(f)
    sides = {}
    for side in ('front', 'back'):
        c = Canvas(w, h)
        for y, row in enumerate(data[side][:h]):
            for x, ch in enumerate(row[:w]):
                c.g[y][x] = ch
        sides[side] = c
    return sides['front'], sides['back']


def outline(c, priority, no_line=()):
    """Silhouette ring + overlap lines. `priority`: keys, nearest first."""
    rank = {k: i for i, k in enumerate(priority)}
    src = [row[:] for row in c.g]
    filled = lambda x, y: 0 <= x < c.w and 0 <= y < c.h and src[y][x] != '.'
    # overlap lines: a pixel of a farther part touching a nearer part becomes dark
    for y in range(c.h):
        for x in range(c.w):
            a = src[y][x]
            if a == '.':
                continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if not filled(nx, ny):
                    continue
                b = src[ny][nx]
                if b == a or (a, b) in no_line or (b, a) in no_line:
                    continue
                if rank.get(b, 99) < rank.get(a, 99):
                    c.g[y][x] = '#'
                    break
    # outer ring
    ring = []
    for y in range(c.h):
        for x in range(c.w):
            if src[y][x] != '.':
                continue
            if any(filled(x + dx, y + dy) for dx in (-1, 0, 1) for dy in (-1, 0, 1)):
                ring.append((x, y))
    c.px(ring, '#')
    return c


def eyes(c, skin='s', hair='h', head_rows=(0, 18)):
    """Place brows + eyes in the face found in the head rows."""
    pts = [(x, y) for y in range(*head_rows) for x in range(c.w) if c.g[y][x] == skin]
    if not pts:
        return c
    top = min(p[1] for p in pts)
    rows = {}
    for x, y in pts:
        rows.setdefault(y, []).append(x)
    # eye row: the first face row at least 6 px wide, at least one row below the forehead
    ey = top + 1
    while ey in rows and len(rows[ey]) < 6:
        ey += 1
    xs = sorted(rows.get(ey, []))
    if len(xs) < 6:
        return c
    l, r = xs[0], xs[-1]
    cx = (l + r) / 2
    left = int(cx - 2.5)
    right = int(cx + 1.5)
    c.px([(left, ey), (right + 1, ey)], 'W')          # whites outside
    c.px([(left + 1, ey), (right, ey)], 'E')          # dark irises inside
    # brows: one pixel over each iris, only where the forehead is skin
    for bx in (left + 1, right):
        if c.g[ey - 1][bx] == skin and c.g[ey - 1][bx - 1] == skin and c.g[ey - 1][bx + 1] == skin:
            c.g[ey - 1][bx] = hair
    return c


def finish(front, back, priority, shade_front, shade_back, no_line=()):
    outline(front, priority, no_line)
    outline(back, priority, no_line)
    eyes(front)
    light_from_top_left(front, shade_front)
    light_from_top_left(back, shade_back)
    return front, back
