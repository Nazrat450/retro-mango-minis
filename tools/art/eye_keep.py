"""Keep eyes readable after the 4-filament conversion.

PixelLab draws eyes as a light sclera / glint next to a dark iris. When none of the 4 filaments is light, the
light pixels fall onto the skin colour and the eye disappears (a dark dot on dark skin, or nothing at all).
This finds the paired eye whites in the source front image and makes sure each one prints in a colour that
differs from the face around it: the lightest filament, or the outline colour when the face already is it.

  py -3 tools/art/eye_keep.py [id ...]     fix existing aseprite/work/<id>.pixels.json (skips locked minis)
"""
import json, os, sys
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def _luma(p):
    return 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]


def eye_specks(im):
    """Source pixels of light eye specks that come in left/right pairs in the head area."""
    w, h = im.size
    px = im.load()
    solid = lambda x, y: 0 <= x < w and 0 <= y < h and px[x, y][3] >= 128
    bb = im.getbbox()
    if not bb:
        return []
    head_bottom = bb[1] + (bb[3] - bb[1]) * 0.55
    light = lambda x, y: solid(x, y) and _luma(px[x, y]) >= 175
    seen, specks = set(), []
    for y in range(bb[1], int(head_bottom)):
        for x in range(bb[0], bb[2]):
            if (x, y) in seen or not light(x, y):
                continue
            comp, stack = [], [(x, y)]
            seen.add((x, y))
            while stack:
                cx, cy = stack.pop()
                comp.append((cx, cy))
                for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                    if (nx, ny) not in seen and light(nx, ny):
                        seen.add((nx, ny))
                        stack.append((nx, ny))
            if len(comp) > 4:
                continue
            ring = {(cx + dx, cy + dy) for cx, cy in comp for dx in (-1, 0, 1) for dy in (-1, 0, 1)} - set(comp)
            if any(not solid(*p) for p in ring):
                continue                                   # touches the silhouette edge: a rim highlight, not an eye
            if not any(_luma(px[p]) < 90 for p in ring):
                continue                                   # an eye white always sits next to a dark iris / lid
            xs = [p[0] for p in comp]
            ys = [p[1] for p in comp]
            if max(ys) - min(ys) >= 2 and max(ys) - min(ys) > max(xs) - min(xs):
                continue                                   # a tall streak: horn / blade glint, not an eye
            cx = sum(xs) / len(xs)
            cy = sum(ys) / len(ys)
            specks.append((cx, cy, comp))
    # eyes: one left/right pair, centred on the silhouette at that height, at eye height
    def centre(y, mx):
        # centre of the solid run through the midpoint (ignores staffs and weapons beside the head)
        y, l = round(y), round(mx)
        if not solid(l, y):
            return None
        r = l
        while solid(l - 1, y):
            l -= 1
        while solid(r + 1, y):
            r += 1
        return (l + r) / 2
    eye_y = bb[1] + (bb[3] - bb[1]) * 0.22
    best = None
    for i, (ax, ay, a) in enumerate(specks):
        for bx, by, b in specks[i + 1:]:
            sep = abs(ax - bx)
            if abs(ay - by) > 1 or not 3 <= sep <= 12 or abs(len(a) - len(b)) > 2:
                continue
            c = centre((ay + by) / 2, (ax + bx) / 2)
            if c is None or abs((ax + bx) / 2 - c) > 1.6:
                continue
            score = abs((ay + by) / 2 - eye_y)
            if best is None or score < best[0]:
                best = (score, a + b)
    return sorted(best[1]) if best else []


def keep_eyes(grid, cells, lum):
    """grid: rows of values ('.' = empty); cells: grid (x, y) of eye whites; lum(value) -> lightness.
    Recolour eye whites that merged into the face. Returns how many pixels changed."""
    H, W = len(grid), len(grid[0])
    cells = [(x, y) for x, y in cells if 0 <= x < W and 0 <= y < H and grid[y][x] != '.']
    if not cells:
        return 0
    eye = set(cells)
    vals = [v for r in grid for v in r if v != '.']
    outline = min(set(vals), key=lum)
    lightest = max(set(vals), key=lum)
    changed = 0
    for x, y in cells:
        around = [grid[y + dy][x + dx] for dx in (-1, 0, 1) for dy in (-1, 0, 1)
                  if (dx or dy) and 0 <= x + dx < W and 0 <= y + dy < H and (x + dx, y + dy) not in eye]
        face = [v for v in around if v not in ('.', outline)]
        if not face:
            continue
        face_v = max(set(face), key=face.count)
        now = abs(lum(grid[y][x]) - lum(face_v))
        if now >= 55:
            continue                                       # already stands out from the face
        target = max((lightest, outline), key=lambda v: abs(lum(v) - lum(face_v)))
        if target != grid[y][x] and abs(lum(target) - lum(face_v)) >= now + 15:
            grid[y][x] = target
            changed += 1
    return changed


def _hex_lum(h):
    return _luma((int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)))


def fix_existing(sid):
    d = os.path.join(ROOT, 'aseprite', 'pixellab', sid)
    p = os.path.join(ROOT, 'aseprite', 'work', f'{sid}.pixels.json')
    if not (os.path.exists(os.path.join(d, 'south.png')) and os.path.exists(p)) or os.path.exists(os.path.join(d, 'locked')):
        return 0
    meta = os.path.join(d, 'entry.json')
    views = json.load(open(meta)).get('views') if os.path.exists(meta) else None
    front_view = (views or ['south'])[0] if isinstance(views, list) else 'south'
    im = Image.open(os.path.join(d, f'{front_view}.png')).convert('RGBA')
    specks = eye_specks(im)
    if not specks:
        return 0
    data = json.load(open(p))
    G = [r.split(',') for r in data['frames'][0]]
    H = len(G)
    # the converter crops the kept silhouette to a 1px margin with the feet on the second-to-last row:
    # line the source silhouette up with the grid's by their bounding boxes (largest part only)
    px = im.load()
    w, h = im.size
    solid = {(x, y) for y in range(h) for x in range(w) if px[x, y][3] >= 128}
    comps, seen = [], set()
    for s in solid:
        if s in seen:
            continue
        comp, stack = [], [s]
        seen.add(s)
        while stack:
            cx, cy = stack.pop()
            comp.append((cx, cy))
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    n = (cx + dx, cy + dy)
                    if n in solid and n not in seen:
                        seen.add(n)
                        stack.append(n)
        comps.append(comp)
    comps.sort(key=len, reverse=True)
    keep = max(12, len(comps[0]) // 10)
    pts = [q for c in comps if c is comps[0] or len(c) >= keep for q in c]
    x0 = min(q[0] for q in pts)
    y0, y1 = min(q[1] for q in pts), max(q[1] for q in pts)
    off_y = H - 1 - (y1 - y0) - 1
    cells = [(x - x0 + 1, y - y0 + off_y) for x, y in specks]
    n = keep_eyes(G, cells, lambda v: _hex_lum(v) if v != '.' else -1)
    if n:
        data['frames'][0] = [','.join(r) for r in G]
        json.dump(data, open(p, 'w'))
    return n


if __name__ == '__main__':
    ids = sys.argv[1:] or sorted(f[:-12] for f in os.listdir(os.path.join(ROOT, 'aseprite', 'work')) if f.endswith('.pixels.json'))
    fixed = []
    for i in ids:
        n = fix_existing(i)
        if n:
            fixed.append((i, n))
    for i, n in fixed:
        print(f'{i}: {n} px')
    print(f'{len(fixed)} minis had eyes restored')
