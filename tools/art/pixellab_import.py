"""Turn a PixelLab character (south = front, north = back) into a 4-filament sprite drawing.

  py -3 tools/art/pixellab_import.py <id> <slot0,slot1,slot2,slot3 hexes> [--dark 58] [--prefer hex=slot ...]

- Every generated colour is mapped to one of the 4 filament colours: anything darker than
  --dark (luma) goes to slot 0 (outline / shadow - this is what gives the pixels depth), the rest
  to the perceptually nearest filament.
- The back is aligned to the mirrored front silhouette (front is authoritative for printing):
  inside that silhouette the north view's colours are used where they exist, the mirrored
  front fills any gaps.
- Output: aseprite/pixellab/<id>/sprite.json with {width, height, front: rows, back: rows, legend}
  and preview PNGs (front|back at 8x). Letters: '#' slot0, 'a' slot1, 'b' slot2, 'c' slot3.
"""
import json, os, sys
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')


def hx(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def lab(rgb):
    def f(c):
        c = c / 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = (f(c) for c in rgb)
    x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047
    y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883
    t = lambda v: v ** (1 / 3) if v > 0.008856 else 7.787 * v + 16 / 116
    return (116 * t(y) - 16, 500 * (t(x) - t(y)), 200 * (t(y) - t(z)))


def luma(rgb):
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]


def quantize(im, slots, dark, prefer, lw=0.4):
    # lw < 1 lets hue/chroma decide over lightness, so a shaded green stays green
    labs = [lab(hx(s)) for s in slots]
    letters = '#abc'
    w, h = im.size
    px = im.load()
    out = [['.'] * w for _ in range(h)]
    cache = {}
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 128:
                continue
            key = (r, g, b)
            if key not in cache:
                hexs = '%02x%02x%02x' % key
                if hexs in prefer:
                    cache[key] = letters[prefer[hexs]]
                elif luma(key) < dark:
                    cache[key] = '#'
                else:
                    L = lab(key)
                    d = [(lw * (L[0] - s[0])) ** 2 + (L[1] - s[1]) ** 2 + (L[2] - s[2]) ** 2 for s in labs]
                    cache[key] = letters[d.index(min(d))]
            out[y][x] = cache[key]
    return out


def bbox(grid):
    ys = [y for y, r in enumerate(grid) if any(c != '.' for c in r)]
    xs = [x for r in grid for x, c in enumerate(r) if c != '.']
    return min(xs), min(ys), max(xs), max(ys)


def main():
    a = sys.argv[1:]
    sid, slots = a[0], a[1].split(',')
    dark = float(a[a.index('--dark') + 1]) if '--dark' in a else 58
    def pins(flag):
        out = {}
        if flag in a:
            for item in a[a.index(flag) + 1:]:
                if '=' not in item:
                    break
                k, v = item.split('=')
                out[k.lower().lstrip('#')] = int(v)
        return out
    prefer = pins('--prefer')
    prefer_back = {**prefer, **pins('--prefer-back')}   # extra pins for the north (back) view only
    src = os.path.join(ROOT, 'aseprite', 'pixellab', sid)
    south = Image.open(os.path.join(src, 'south.png')).convert('RGBA')
    north = Image.open(os.path.join(src, 'north.png')).convert('RGBA')
    lw = float(a[a.index('--lw') + 1]) if '--lw' in a else 0.4
    F = quantize(south, slots, dark, prefer, lw)
    N = quantize(north, slots, dark, prefer_back, lw)
    x0, y0, x1, y1 = bbox(F)
    W, H = x1 - x0 + 3, max(48, y1 - y0 + 3)
    off_y = H - 1 - (y1 - y0) - 1           # feet on the second-to-last row
    front = [['.'] * W for _ in range(H)]
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            front[y - y0 + off_y][x - x0 + 1] = F[y][x]
    # back: mirrored front silhouette, coloured from the north view at the best-overlap offset
    mirror = [row[::-1] for row in front]
    best = None
    for dx in range(-12, 13):
        for dy in range(-4, 5):
            score = 0
            for y in range(H):
                for x in range(W):
                    if mirror[y][x] == '.':
                        continue
                    sx, sy = x + x0 - 1 + dx - 0, y - off_y + y0 + dy
                    # map mirrored-front coords into north image coords
                    if 0 <= sy < len(N) and 0 <= sx < len(N[0]) and N[sy][sx] != '.':
                        score += 1
            if best is None or score > best[0]:
                best = (score, dx, dy)
    _, dx, dy = best
    back = [['.'] * W for _ in range(H)]
    for y in range(H):
        for x in range(W):
            if mirror[y][x] == '.':
                continue
            sx, sy = x + x0 - 1 + dx, y - off_y + y0 + dy
            n = N[sy][sx] if 0 <= sy < len(N) and 0 <= sx < len(N[0]) else '.'
            back[y][x] = n if n != '.' else mirror[y][x]
            # keep the outline closed: wherever the front has outline on the silhouette edge, so does the back
            edge = any(not (0 <= x + ex < W and 0 <= y + ey < H) or mirror[y + ey][x + ex] == '.'
                       for ex, ey in ((1, 0), (-1, 0), (0, 1), (0, -1)))
            if edge and mirror[y][x] == '#':
                back[y][x] = '#'
    legend = {'#': '#' + slots[0].lstrip('#'), 'a': '#' + slots[1].lstrip('#'), 'b': '#' + slots[2].lstrip('#'), 'c': '#' + slots[3].lstrip('#')}
    res = {'width': W, 'height': H, 'front': [''.join(r) for r in front], 'back': [''.join(r) for r in back], 'legend': legend, 'align': best}
    with open(os.path.join(src, 'sprite.json'), 'w') as f:
        json.dump(res, f)
    # preview: front | back at 8x on grey
    S = 8
    prev = Image.new('RGBA', ((W * 2 + 3) * S, H * S), (90, 90, 96, 255))
    for k, grid in enumerate((front, back)):
        for y in range(H):
            for x in range(W):
                c = grid[y][x]
                if c != '.':
                    col = hx(legend[c])
                    for yy in range(S):
                        for xx in range(S):
                            prev.putpixel(((x + k * (W + 3)) * S + xx, y * S + yy), col + (255,))
    prev.save(os.path.join(src, 'preview.png'))
    # 1x PNGs in the exact filament colours, for import_image_as_layer in the Aseprite MCP
    for name, grid in (('front', front), ('back', back)):
        img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        for y in range(H):
            for x in range(W):
                if grid[y][x] != '.':
                    img.putpixel((x, y), hx(legend[grid[y][x]]) + (255,))
        img.save(os.path.join(src, f'{name}-1x.png'))
    print(json.dumps({'width': W, 'height': H, 'align': best}))


if __name__ == '__main__':
    main()
