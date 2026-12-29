"""Tiny pixel canvas used to author the base sprites as text.

Every sprite is a grid of part keys ('.' = empty). Symmetric bodies are written
as left halves and mirrored; asymmetric gear is overlaid with put().
"""
import json
import os


class Canvas:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.g = [['.'] * w for _ in range(h)]

    def put(self, y, x, txt):
        """Write txt at (x, y). Spaces are transparent."""
        for i, ch in enumerate(txt):
            if ch != ' ' and 0 <= x + i < self.w and 0 <= y < self.h:
                self.g[y][x + i] = ch
        return self

    def block(self, y, x, lines):
        for j, line in enumerate(lines):
            self.put(y + j, x, line)
        return self

    def halves(self, y, lines):
        """Rows given as left halves (w/2 chars), mirrored onto the right."""
        half = self.w // 2
        for j, line in enumerate(lines):
            assert len(line) == half, f'row {y + j}: half is {len(line)} chars, need {half}: {line!r}'
            self.put(y + j, 0, line + line[::-1])
        return self

    def span(self, y, x0, x1, fill, edge='#'):
        """Horizontal run x0..x1 inclusive with outline pixels at both ends."""
        for x in range(x0, x1 + 1):
            ch = edge if (x == x0 or x == x1) and edge else fill
            if 0 <= x < self.w and 0 <= y < self.h:
                self.g[y][x] = ch
        return self

    def px(self, pts, ch):
        for x, y in pts:
            if 0 <= x < self.w and 0 <= y < self.h:
                self.g[y][x] = ch
        return self

    def stamp(self, pts, ch, outline='#'):
        """Draw pixels and wrap them in outline wherever the canvas is empty."""
        self.px(pts, ch)
        for x, y in pts:
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < self.w and 0 <= ny < self.h and self.g[ny][nx] == '.':
                        self.g[ny][nx] = outline
        return self

    def line(self, x0, y0, x1, y1, ch, width=1):
        """Bresenham line; width>1 thickens it to the right/below."""
        pts = []
        dx, dy = abs(x1 - x0), -abs(y1 - y0)
        sx, sy = (1 if x0 < x1 else -1), (1 if y0 < y1 else -1)
        err = dx + dy
        while True:
            for w in range(width):
                pts.append((x0 + w, y0) if dx >= -dy else (x0 + w, y0))
            if x0 == x1 and y0 == y1:
                break
            e2 = 2 * err
            if e2 >= dy:
                err += dy
                x0 += sx
            if e2 <= dx:
                err += dx
                y0 += sy
        self.px(pts, ch)
        return pts

    def poly(self, pts, ch):
        """Fill a polygon (list of (x, y)) with scanlines at pixel centres."""
        ys = [p[1] for p in pts]
        out = []
        for y in range(min(ys), max(ys) + 1):
            cy = y + 0.5
            xs = []
            for i in range(len(pts)):
                (x0, y0), (x1, y1) = pts[i], pts[(i + 1) % len(pts)]
                if (y0 <= cy < y1) or (y1 <= cy < y0):
                    xs.append(x0 + (cy - y0) * (x1 - x0) / (y1 - y0))
            xs.sort()
            for a, b in zip(xs[0::2], xs[1::2]):
                for x in range(int(round(a)), int(round(b))):
                    out.append((x, y))
        self.px(out, ch)
        return out

    def overlay(self, gear, ring='#'):
        """Composite another canvas on top, with a 1 px outline ring around it
        (cutting into whatever is underneath) so the item reads clearly."""
        cells = {(x, y) for y in range(gear.h) for x in range(gear.w) if gear.g[y][x] != '.'}
        for x, y in cells:
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    n = (x + dx, y + dy)
                    if n not in cells and 0 <= n[0] < self.w and 0 <= n[1] < self.h:
                        self.g[n[1]][n[0]] = ring
        for x, y in cells:
            self.g[y][x] = gear.g[y][x]
        return self

    def shade(self, key, dark, light=None, min_w=3):
        """Top-left lighting for one material: a 1 px shadow edge on the right
        side of every run at least `min_w` wide, and ONE short shine dash near
        the top-left of each sizeable shape (a specular, not a dotted rim)."""
        g = [row[:] for row in self.g]
        same = lambda x, y: 0 <= x < self.w and 0 <= y < self.h and g[y][x] == key
        for y in range(self.h):
            for x in range(self.w):
                if g[y][x] == key and not same(x + 1, y) and all(same(x - i, y) for i in range(1, min_w)):
                    self.g[y][x] = dark
        if not light:
            return self
        seen = set()
        for y in range(self.h):
            for x in range(self.w):
                if not same(x, y) or (x, y) in seen:
                    continue
                comp, stack = [], [(x, y)]
                seen.add((x, y))
                while stack:
                    cx, cy = stack.pop()
                    comp.append((cx, cy))
                    for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                        if same(nx, ny) and (nx, ny) not in seen:
                            seen.add((nx, ny))
                            stack.append((nx, ny))
                if len(comp) < 40:
                    continue
                cells = set(comp)
                # first row (from the top) where the shape is at least 4 px wide
                for ty in sorted({p[1] for p in comp}):
                    row = sorted(p[0] for p in comp if p[1] == ty)
                    if len(row) >= 4:
                        hx, hy = row[0] + 1, ty + 1
                        if (hx, hy) in cells and (hx + 1, hy) in cells and self.g[hy][hx] == key:
                            self.g[hy][hx] = light
                            self.g[hy][hx + 1] = light
                        break
        return self

    def ellipse_pts(self, cx, cy, rx, ry):
        pts = []
        for y in range(int(cy - ry - 1), int(cy + ry + 2)):
            for x in range(int(cx - rx - 1), int(cx + rx + 2)):
                if ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1.0:
                    pts.append((x, y))
        return pts

    def plate(self, pts, ch, ring='#'):
        """Add one solid 'plate' on top, wrapped in a 1 px dark gap (plate-by-plate construction)."""
        g = Canvas(self.w, self.h)
        g.px(pts, ch)
        return self.overlay(g, ring)

    def flipped(self):
        c = Canvas(self.w, self.h)
        for y in range(self.h):
            c.g[y] = self.g[y][::-1]
        return c

    def mirror_from(self, other):
        """Copy another canvas flipped horizontally."""
        for y in range(self.h):
            self.g[y] = other.g[y][::-1]
        return self

    def replace(self, a, b, y0=0, y1=None):
        for y in range(y0, self.h if y1 is None else y1):
            self.g[y] = [b if c == a else c for c in self.g[y]]
        return self

    def rows(self):
        return [''.join(r) for r in self.g]


SHADE_PARTS = [
    {'id': 'shading', 'key': 'D', 'label': 'Shading', 'slot': 0, 'group': 'Shading'},
    {'id': 'shine', 'key': 'L', 'label': 'Highlights', 'slot': 3, 'group': 'Shading'},
]


def light_from_top_left(c, materials):
    """materials: list of (key, use_highlight). Same light direction on every sprite."""
    for key, hi in materials:
        c.shade(key, 'D', 'L' if hi else None)
    return c


def apply_slots(sprite):
    """4-slot colour plan -> concrete part colours + per-theme colour maps."""
    if 'slots' not in sprite:
        return sprite
    slots = sprite['slots']
    for p in sprite['parts']:
        p['color'] = slots[p['slot']]
    sprite['baseColor'] = slots[sprite.get('baseSlot', 0)]
    for t in sprite.get('themes', []):
        ts = t.get('slots', slots)
        assign = t.get('assign', {})
        t['colors'] = {p['id']: ts[assign.get(p['id'], p['slot'])] for p in sprite['parts']}
        t['colors']['base'] = ts[assign.get('base', sprite.get('baseSlot', 0))]
    return sprite


def save(sprite, front, back, out_dir):
    sprite = apply_slots(dict(sprite))
    sprite['width'] = front.w
    sprite['height'] = front.h
    sprite['front'] = front.rows()
    sprite['back'] = back.rows()
    keys = {p['key'] for p in sprite['parts']}
    for side, rows in (('front', sprite['front']), ('back', sprite['back'])):
        for y, row in enumerate(rows):
            for x, ch in enumerate(row):
                if ch != '.' and ch not in keys:
                    raise ValueError(f"{sprite['id']} {side} ({x},{y}): unknown key {ch!r}")
    path = os.path.join(out_dir, f"{sprite['id']}.json")
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(sprite, f, indent=1)
    return path


def from_aseprite(sprite_id, palette):
    """Front/back canvases from a hand-drawn Aseprite work file
    (aseprite/work/<id>.aseprite, frame 1 = front, frame 2 = back), dumped
    with `node tools/aseprite.mjs dump <id>`. `palette` maps hex -> part key;
    every colour in the drawing must be listed (unknown colours raise)."""
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'aseprite', 'work', f'{sprite_id}.pixels.json')
    with open(path) as f:
        data = json.load(f)
    pal = {k.lower().lstrip('#'): v for k, v in palette.items()}
    out = []
    for frame in data['frames'][:2]:
        c = Canvas(data['width'], data['height'])
        for y, row in enumerate(frame):
            for x, px in enumerate(row.split(',')):
                if px == '.':
                    continue
                if px not in pal:
                    raise ValueError(f'{sprite_id}: colour #{px} at ({x},{y}) has no part in the palette')
                c.g[y][x] = pal[px]
        out.append(c)
    return out[0], out[1]


def filament_parts(labels):
    """Parts for a PixelLab-made sprite drawn in exactly the 4 filament colours:
    labels = [slot0 label, slot1 label, slot2 label, slot3 label]. Keys '#', 'a', 'b', 'c'."""
    ids = ['outline', 'filament_1', 'filament_2', 'filament_3']
    keys = ['#', 'a', 'b', 'c']
    return [{'id': ids[i], 'key': keys[i], 'label': labels[i], 'slot': i} for i in range(4)]


def filament_palette(slot_hexes):
    """PALETTE for from_aseprite: the 4 filament hexes -> '#', 'a', 'b', 'c'."""
    return {('#' + h.lstrip('#')).lower(): k for h, k in zip(slot_hexes, '#abc')}
