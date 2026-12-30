"""Turn a generated PixelLab character into a 4-filament bestiary sprite, automatically.

  py -3 tools/art/auto_import.py <id> [--views south,north | east,west] [--slots f1,f2,f3] [--dark 32] [--prefer hex=slot ...]

- Picks the 3 filaments (slot 0 is always charcoal for outline + shadow) that reproduce the
  generated colours best: hue-weighted Lab distance over every pixel, every combination of the
  app's filaments, with lightness spread between the picks so neighbouring parts stay readable.
- Front = first view; back = second view laid into the mirrored front silhouette (the printed
  silhouette must match). Side views (east,west) suit quadrupeds: west is the true mirror of east.
- Cleans up: drops specks and small detached bits, flags big detached pieces.
- Writes aseprite/work/<id>.pixels.json (frame 1 front, frame 2 back), a preview, and
  aseprite/pixellab/<id>/entry.json (filament slots, part labels, themes, QA metrics).
"""
import itertools, json, os, re, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)
from pixellab_import import quantize, lab, luma, hx  # noqa: E402

CHARCOAL = 'charcoal'
SKINS = {'porcelain', 'peach', 'tan', 'umber', 'deep-brown'}
THEMES = [  # slot 1..3 sorted dark -> light
    ('stone', 'Stone Statue', ['stone-gray', 'ash-gray', 'snow-white']),
    ('gilded', 'Gilded', ['bronze', 'gold', 'bone-white']),
    ('infernal', 'Infernal', ['wine', 'scarlet', 'amber']),
    ('frost', 'Frostbound', ['navy', 'sky-blue', 'snow-white']),
]


def filaments():
    src = open(os.path.join(ROOT, 'public', 'js', 'core', 'palette.js'), encoding='utf-8').read()
    return [dict(id=i, name=n, hex=h) for i, n, h in re.findall(r"id: '([a-z-]+)', name: '([^']*)', hex: '#([0-9a-f]{6})'", src)]


def colour_counts(images):
    cnt = {}
    for im in images:
        for r, g, b, a in im.getdata():
            if a >= 128:
                cnt[(r, g, b)] = cnt.get((r, g, b), 0) + 1
    return cnt


def pick_palette(cnt, fils, dark=32, lw=0.4, need=None):
    by_id = {f['id']: f for f in fils}
    cands = [f for f in fils if luma(hx(f['hex'])) >= 40]
    cols = [c for c in cnt if luma(c) >= dark]
    if not cols:
        return [CHARCOAL] + [c['id'] for c in cands[:3]]
    w = np.array([cnt[c] for c in cols], float)
    CL = np.array([lab(c) for c in cols])
    FL = np.array([lab(hx(f['hex'])) for f in cands])
    KL = np.array(lab(hx(by_id[CHARCOAL]['hex'])))

    def dist(a, b):
        return (lw * (a[..., 0] - b[..., 0])) ** 2 + (a[..., 1] - b[..., 1]) ** 2 + (a[..., 2] - b[..., 2]) ** 2
    D = dist(CL[:, None, :], FL[None, :, :])               # colours x filaments
    DK = dist(CL, KL[None, :])
    combos = np.array(list(itertools.combinations(range(len(cands)), 3)))
    if need:                                              # e.g. heroes must keep a skin filament
        want = [i for i, f in enumerate(cands) if f['id'] in need]
        combos = combos[np.isin(combos, want).any(1)]
    best = []
    for chunk in np.array_split(combos, max(1, len(combos) // 3000)):
        M = np.minimum(np.minimum(D[:, chunk[:, 0]], D[:, chunk[:, 1]]), D[:, chunk[:, 2]])
        M = np.minimum(M, DK[:, None])
        cost = w @ M
        for i in np.argsort(cost)[:40]:
            best.append((cost[i], tuple(chunk[i])))
    best.sort()
    total = w.sum()
    scored = []
    for cost, combo in best[:200]:
        Ls = sorted(FL[list(combo), 0])
        gap = min(Ls[1] - Ls[0], Ls[2] - Ls[1])
        cols4 = np.stack([DK] + [D[:, j] for j in combo], 1)
        share = np.bincount(cols4.argmin(1), weights=w, minlength=4)[1:] / total
        pen = 1.0
        if gap < 8:
            pen *= 1.6
        if share.min() < 0.02:
            pen *= 1.4
        scored.append((cost * pen, combo))
    scored.sort()
    combo = sorted(scored[0][1], key=lambda j: FL[j, 0])  # dark -> light
    return [CHARCOAL] + [cands[j]['id'] for j in combo]


def components(grid):
    H, W = len(grid), len(grid[0])
    seen, comps = set(), []
    for y in range(H):
        for x in range(W):
            if grid[y][x] != '.' and (x, y) not in seen:
                stack, comp = [(x, y)], []
                seen.add((x, y))
                while stack:
                    cx, cy = stack.pop()
                    comp.append((cx, cy))
                    for dx in (-1, 0, 1):
                        for dy in (-1, 0, 1):
                            nx, ny = cx + dx, cy + dy
                            if 0 <= nx < W and 0 <= ny < H and grid[ny][nx] != '.' and (nx, ny) not in seen:
                                seen.add((nx, ny))
                                stack.append((nx, ny))
                comps.append(comp)
    return sorted(comps, key=len, reverse=True)


def convert(sid, views=('south', 'north'), slots=None, dark=32, lw=0.4, src=None, prefer=None, lift=False, need=None):
    src = src or os.path.join(ROOT, 'aseprite', 'pixellab', sid)
    A = Image.open(os.path.join(src, f'{views[0]}.png')).convert('RGBA')
    B = Image.open(os.path.join(src, f'{views[1]}.png')).convert('RGBA')
    fils = filaments()
    by_id = {f['id']: f for f in fils}
    slots = slots or pick_palette(colour_counts([A, B]), fils, dark, lw, need)
    hexes = [by_id[s]['hex'] for s in slots]
    # lift: only pixels darker than `dark` become outline; every other shade must pick slot 1-3
    # (for black-scaled creatures that would otherwise print as one recessed silhouette)
    qhex = ['ff00ff'] + hexes[1:] if lift else hexes
    F = quantize(A, qhex, dark, prefer or {}, lw)
    N = quantize(B, qhex, dark, prefer or {}, lw)
    if views[0] == 'south':                            # front-facing: keep both eyes readable
        from eye_keep import eye_specks, keep_eyes, _hex_lum
        lum = dict(zip('#abc', [_hex_lum(h) for h in hexes]))
        keep_eyes(F, eye_specks(A), lambda v: lum.get(v, -1))
    # drop specks / small detached bits on the front (the silhouette that gets printed)
    comps = components(F)
    keep = max(12, len(comps[0]) // 10)                # ground shadows / specks are dropped, real parts flagged
    detached = sum(len(c) for c in comps[1:] if len(c) >= keep)
    for c in comps[1:]:
        if len(c) < keep:
            for x, y in c:
                F[y][x] = '.'
    ys = [y for y, r in enumerate(F) if any(c != '.' for c in r)]
    xs = [x for r in F for x, c in enumerate(r) if c != '.']
    x0, y0, x1, y1 = min(xs), min(ys), max(xs), max(ys)
    W, H = x1 - x0 + 3, y1 - y0 + 3
    off_y = H - 1 - (y1 - y0) - 1                      # feet on the second-to-last row
    front = [['.'] * W for _ in range(H)]
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            front[y - y0 + off_y][x - x0 + 1] = F[y][x]
    mirror = [row[::-1] for row in front]
    best = None
    for dx in range(-14, 15):
        for dy in range(-5, 6):
            score = 0
            for y in range(H):
                for x in range(W):
                    if mirror[y][x] != '.':
                        sx, sy = x + x0 - 1 + dx, y - off_y + y0 + dy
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
            edge = any(not (0 <= x + ex < W and 0 <= y + ey < H) or mirror[y + ey][x + ex] == '.'
                       for ex, ey in ((1, 0), (-1, 0), (0, 1), (0, -1)))
            if edge and mirror[y][x] == '#':
                back[y][x] = '#'
    # QA
    tot = sum(c != '.' for r in front for c in r)
    share = {k: sum(c == k for r in front for c in r) / tot for k in '#abc'}
    back_cover = best[0] / max(1, tot)
    qa = {'dark': round(share['#'], 3), 'min_slot': round(min(share['a'], share['b'], share['c']), 3),
          'detached_px': detached, 'back_cover': round(back_cover, 3), 'w': W, 'h': H}
    qa['flags'] = [f for f, bad in (('too dark', share['#'] > 0.62), ('slot unused', qa['min_slot'] < 0.01),
                                    ('detached piece', detached > 0), ('back misaligned', back_cover < 0.75)) if bad]
    # outputs
    legend = dict(zip('#abc', hexes))
    rows = lambda g: [','.join(legend[c] if c != '.' else '.' for c in r) for r in g]
    with open(os.path.join(ROOT, 'aseprite', 'work', f'{sid}.pixels.json'), 'w') as f:
        json.dump({'frames': [rows(front), rows(back)], 'height': H, 'width': W}, f)
    S = 6
    prev = Image.new('RGBA', ((W * 2 + 3) * S, H * S), (58, 54, 70, 255))
    for k, g in enumerate((front, back)):
        for y in range(H):
            for x in range(W):
                if g[y][x] != '.':
                    X = (x + k * (W + 3)) * S
                    prev.paste(hx(legend[g[y][x]]) + (255,), (X, y * S, X + S, y * S + S))
    prev.save(os.path.join(src, 'preview.png'))
    return slots, qa


def entry_for(meta, slots, qa):
    fils = {f['id']: f for f in filaments()}
    L = [lab(hx(fils[s]['hex']))[0] for s in slots[1:]]
    order = sorted(range(3), key=lambda i: L[i])        # slot indices 1..3 dark -> light
    themes = [{'id': 'classic', 'name': 'Classic', 'slots': slots}]
    for tid, name, ramp in THEMES:
        ts = [CHARCOAL, None, None, None]
        for rank, i in enumerate(order):
            ts[i + 1] = ramp[rank]
        themes.append({'id': tid, 'name': name, 'slots': ts})
    e = {k: meta[k] for k in ('id', 'name', 'category', 'size') if k in meta}
    for k in ('race', 'class', 'tags', 'order'):
        if meta.get(k):
            e[k] = meta[k]
    e['slots'] = slots
    e['parts'] = ['Outline & shading'] + [fils[s]['name'] for s in slots[1:]]
    e['themes'] = themes
    e['qa'] = qa
    return e


if __name__ == '__main__':
    a = sys.argv[1:]
    sid = a[0]
    views = tuple(a[a.index('--views') + 1].split(',')) if '--views' in a else ('south', 'north')
    slots = ([CHARCOAL] + a[a.index('--slots') + 1].split(',')) if '--slots' in a else None
    dark = float(a[a.index('--dark') + 1]) if '--dark' in a else 32
    prefer = {}
    if '--prefer' in a:
        for item in a[a.index('--prefer') + 1:]:
            if '=' not in item:
                break
            k, v = item.split('=')
            prefer[k.lower().lstrip('#')] = int(v)
    s, qa = convert(sid, views, slots, dark, prefer=prefer)
    print(json.dumps({'slots': s, 'qa': qa}))
