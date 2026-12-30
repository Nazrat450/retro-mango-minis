"""Batch pipeline for the bestiary (PixelLab monsters + heroes -> Retro Mango Minis).

  py -3 tools/bestiary_run.py gen [--workers 6] [--limit N] [--ids a,b] [--reserve 4]
  py -3 tools/bestiary_run.py import [--ids a,b] [--force] [--slots f1,f2,f3] [--dark 32] [--lift]
  py -3 tools/bestiary_run.py sheet <out.png> [--ids a,b | --from N --count 24]
  py -3 tools/bestiary_run.py approve
  py -3 tools/bestiary_run.py reject <id> [<id> ...] [--why "reason"]
  py -3 tools/bestiary_run.py regen <id> [<id> ...]      (forget a generation so `gen` makes a new one)
  py -3 tools/bestiary_run.py status

Generations land in aseprite/pixellab/<id>/ (gitignored), imports in aseprite/work/<id>.pixels.json,
approved sprites in tools/art/bestiary.json (read by tools/art/build.py).
"""
import json, os, shutil, sys, time, threading
from concurrent.futures import ThreadPoolExecutor, as_completed

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..'))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, 'art'))
import pixellab  # noqa: E402
from bestiary_list import entries  # noqa: E402

GEN = os.path.join(ROOT, 'aseprite', 'pixellab')
WORK = os.path.join(ROOT, 'aseprite', 'work')
BESTIARY = os.path.join(HERE, 'art', 'bestiary.json')
REJECTS = os.path.join(HERE, 'art', 'bestiary_rejects.json')
REVIEWED = os.path.join(HERE, 'art', 'bestiary_reviewed.json')   # ids looked at on a review sheet
LOG = os.path.join(GEN, 'bestiary-run.log')

HERO_STYLE = ('pixel art character with realistic heroic adult proportions, small head about one sixth of the body '
              'height, long legs, NOT chibi, standing facing the viewer, arms clearly shaped with shoulders elbows and '
              'hands, eyes with white sclera and dark pupils, bold black outline, black shading in the shadows for '
              'depth, readable colours')
SMALL_HERO_STYLE = ('pixel art character, short but well proportioned, standing facing the viewer, arms clearly shaped '
                    'with hands, eyes with white sclera and dark pupils, bold black outline, black shading in the '
                    'shadows for depth, readable colours')
MONSTER_STYLE = ('pixel art fantasy creature, full body, clear readable silhouette, limbs clearly shaped, standing on '
                 'the ground, bold black outline, black shading in the shadows for depth, readable colours')
# canvas (height, width) per Monster Manual size, multiples of 4; <= 90 px costs 2 generations, 128 px costs 3
CANVAS = {'tiny': (32, 32), 'small': (44, 40), 'medium': (56, 40), 'large': (80, 72), 'huge': (88, 88), 'gargantuan': (128, 128)}
SIDE_CANVAS = {'tiny': (32, 32), 'small': (44, 44), 'medium': (56, 56), 'large': (80, 80), 'huge': (88, 88), 'gargantuan': (128, 128)}

lock = threading.Lock()


def log(msg):
    line = time.strftime('%H:%M:%S ') + msg
    with lock:
        print(line, flush=True)
        with open(LOG, 'a', encoding='utf-8') as f:
            f.write(line + '\n')


def load(path, default):
    return json.load(open(path, encoding='utf-8')) if os.path.exists(path) else default


def views(e):
    return ('east', 'west') if e['view'] == 'side' else ('south', 'north')


def generated(e):
    d = os.path.join(GEN, e['id'])
    return all(os.path.exists(os.path.join(d, f'{v}.png')) for v in views(e))


def prompt(e):
    if e['kind'] == 'hero':
        return f"{e['desc']}. {SMALL_HERO_STYLE if e['size'] == 'small' else HERO_STYLE}"
    if e['kind'] == 'npc':
        return f"{e['desc']}. {HERO_STYLE}"
    return f"{e['desc']}. {MONSTER_STYLE}"


def generate(e):
    d = os.path.join(GEN, e['id'])
    os.makedirs(d, exist_ok=True)
    h, w = (SIDE_CANVAS if e['view'] == 'side' else CANVAS)[e['size']]
    if e['kind'] == 'hero' and e['race'] == 'Dwarf':
        h, w = 52, 44
    body = {'description': prompt(e), 'image_size': {'width': w, 'height': h}, 'view': 'side',
            'template_id': e.get('template', 'mannequin'), 'name': e['name'],
            'outline': 'single color black outline', 'detail': 'medium detail', 'no_background': True}
    for attempt in range(8):
        try:
            resp = pixellab.call('POST', '/create-character-v3', body)
            break
        except SystemExit as ex:
            msg = str(ex)
            if '429' in msg or ' 5' in msg[:9]:
                time.sleep(20 + attempt * 15)
                continue
            raise
    else:
        raise SystemExit('gave up after retries')
    with open(os.path.join(d, 'create.json'), 'w') as f:
        json.dump({k: v for k, v in resp.items() if k != 'images'}, f, indent=1, default=str)
    job = resp.get('background_job_id') or resp.get('job_id')
    done = resp
    if job:
        for _ in range(240):
            time.sleep(6)
            try:
                st = pixellab.call('GET', f'/background-jobs/{job}')
            except SystemExit:
                continue
            if st.get('status') in ('completed', 'succeeded', 'done', 'success'):
                done = st
                break
            if st.get('status') in ('failed', 'error', 'cancelled'):
                raise SystemExit(f"job failed: {json.dumps(st)[:300]}")
        else:
            raise SystemExit('job timed out')
    with open(os.path.join(d, 'character.json'), 'w') as f:
        json.dump(done, f, indent=1, default=lambda o: str(o)[:200])
    pixellab.download(done, d)
    if not generated(e):
        cid = resp.get('character_id')
        if cid:
            pixellab.download(pixellab.call('GET', f'/characters/{cid}'), d)
    return generated(e)


def balance():
    b = pixellab.call('GET', '/balance')
    return b['subscription']['generations'] if b.get('subscription') else 0


def cmd_gen(a):
    workers = int(a[a.index('--workers') + 1]) if '--workers' in a else 6
    limit = int(a[a.index('--limit') + 1]) if '--limit' in a else 10 ** 6
    reserve = float(a[a.index('--reserve') + 1]) if '--reserve' in a else 4
    ids = set(a[a.index('--ids') + 1].split(',')) if '--ids' in a else None
    rejects = load(REJECTS, {})
    todo = [e for e in entries() if not generated(e) and (ids is None or e['id'] in ids)
            and rejects.get(e['id'], {}).get('final') is not True][:limit]
    left = balance()
    log(f'gen: {len(todo)} to do, {left} generations left, {workers} workers')
    cost = lambda e: 3 if e['size'] == 'gargantuan' else 2
    done = 0
    with ThreadPoolExecutor(workers) as pool:
        futs = {}
        for e in todo:
            if left - cost(e) < reserve:
                log('gen: stopping, generation reserve reached')
                break
            left -= cost(e)
            futs[pool.submit(generate, e)] = e
        for f in as_completed(futs):
            e = futs[f]
            try:
                ok = f.result()
                done += ok
                log(f"gen: {'ok ' if ok else 'MISSING '}{e['id']}")
            except BaseException as ex:  # noqa: BLE001 - keep the batch going
                log(f"gen: FAIL {e['id']}: {str(ex)[:200]}")
    log(f'gen: finished {done}/{len(futs)}; balance {balance()}')


def cmd_import(a):
    from auto_import import convert, entry_for
    ids = set(a[a.index('--ids') + 1].split(',')) if '--ids' in a else None
    force = '--force' in a
    slots = (['charcoal'] + a[a.index('--slots') + 1].split(',')) if '--slots' in a else None
    dark = float(a[a.index('--dark') + 1]) if '--dark' in a else 32
    n = 0
    for e in entries():
        d = os.path.join(GEN, e['id'])
        if (ids and e['id'] not in ids) or not generated(e):
            continue
        if os.path.exists(os.path.join(d, 'entry.json')) and not force:
            continue
        if os.path.exists(os.path.join(d, 'locked')):           # hand-fixed: keep its pixels
            continue
        try:
            from auto_import import SKINS
            need = SKINS if e['kind'] in ('hero', 'npc') and not e.get('anyskin') else None
            slots_used, qa = convert(e['id'], views(e), slots, dark, lift='--lift' in a, need=need)
        except Exception as ex:  # noqa: BLE001
            log(f"import: FAIL {e['id']}: {ex}")
            continue
        meta = dict(e)
        meta['tags'] = [t for t in (e.get('category'), e.get('race'), e.get('class'), e['size'].title()) if t]
        if e['kind'] == 'hero':
            meta.pop('category', None)
        ent = entry_for(meta, slots_used, qa)
        json.dump(ent, open(os.path.join(d, 'entry.json'), 'w'), indent=1)
        n += 1
        if qa['flags']:
            log(f"import: {e['id']} flags {qa['flags']}")
    log(f'import: {n} imported')


def cmd_sheet(a):
    from PIL import Image, ImageDraw
    out = a[0]
    es = [e for e in entries() if os.path.exists(os.path.join(GEN, e['id'], 'entry.json'))]
    if '--ids' in a:
        want = a[a.index('--ids') + 1].split(',')
        es = [e for e in es if e['id'] in want]
    else:
        start = int(a[a.index('--from') + 1]) if '--from' in a else 0
        count = int(a[a.index('--count') + 1]) if '--count' in a else 24
        es = es[start:start + count]
    tiles = []
    for e in es:
        p = Image.open(os.path.join(GEN, e['id'], 'preview.png'))
        scale = min(1.0, 300 / p.height, 420 / p.width)
        p = p.resize((max(1, int(p.width * scale)), max(1, int(p.height * scale))), Image.NEAREST)
        ent = load(os.path.join(GEN, e['id'], 'entry.json'), {})
        tiles.append((e['id'], p, ent.get('qa', {}).get('flags', [])))
    cols = 4
    cw, ch = 440, 330
    rows = (len(tiles) + cols - 1) // cols
    sheet = Image.new('RGBA', (cols * cw, max(1, rows) * ch), (40, 36, 48, 255))
    dr = ImageDraw.Draw(sheet)
    for i, (sid, p, flags) in enumerate(tiles):
        x, y = (i % cols) * cw, (i // cols) * ch
        sheet.alpha_composite(p, (x + 10, y + 22 + (300 - p.height)))
        dr.text((x + 10, y + 4), f'{sid} {"!" + ",".join(flags) if flags else ""}', fill=(255, 200, 120, 255))
    sheet.save(out)
    print(f'{out}: {len(tiles)} sprites')


def cmd_approve(a):
    rejects = load(REJECTS, {})
    reviewed = set(load(REVIEWED, []))
    out = []
    for e in entries():
        p = os.path.join(GEN, e['id'], 'entry.json')
        r = rejects.get(e['id'], {})
        if e['id'] in reviewed and os.path.exists(p) and not (r.get('open') or r.get('final')) and os.path.exists(os.path.join(WORK, f"{e['id']}.pixels.json")):
            ent = load(p, {})
            ent.pop('qa', None)
            out.append(ent)
    json.dump(out, open(BESTIARY, 'w', encoding='utf-8'), indent=1)
    log(f'approve: {len(out)} sprites in bestiary.json ({len(rejects)} rejected)')


def cmd_reject(a):
    why = a[a.index('--why') + 1] if '--why' in a else ''
    ids = [x for x in a if not x.startswith('--') and x != why]
    rejects = load(REJECTS, {})
    for i in ids:
        r = rejects.get(i, {'tries': 0})
        r['tries'] = r.get('tries', 0) + 1
        r['why'] = why
        r['final'] = r['tries'] >= 3        # give up after three bad generations
        r['open'] = True                    # excluded until a new generation is judged
        rejects[i] = r
    json.dump(rejects, open(REJECTS, 'w'), indent=1)
    print(f'rejected {ids}')


def cmd_regen(a):
    rejects = load(REJECTS, {})
    for i in a:
        d = os.path.join(GEN, i)
        if os.path.isdir(d):
            keep = os.path.join(GEN, f'{i}-try{rejects.get(i, {}).get("tries", 0)}')
            shutil.rmtree(keep, ignore_errors=True)
            os.rename(d, keep)
        w = os.path.join(WORK, f'{i}.pixels.json')
        if os.path.exists(w):
            os.remove(w)
        if i in rejects:
            rejects[i]['open'] = False        # the next generation gets judged afresh; tries are kept
    json.dump(rejects, open(REJECTS, 'w'), indent=1)
    reviewed = [x for x in load(REVIEWED, []) if x not in a]   # must be looked at again
    json.dump(reviewed, open(REVIEWED, 'w'))
    print(f'cleared {a}')


def cmd_status(a):
    es = entries()
    rejects = {k: v for k, v in load(REJECTS, {}).items() if v.get('open') or v.get('final')}
    gen = sum(generated(e) for e in es)
    imp = sum(os.path.exists(os.path.join(GEN, e['id'], 'entry.json')) for e in es)
    appr = len(load(BESTIARY, []))
    print(json.dumps({'entries': len(es), 'generated': gen, 'imported': imp, 'approved': appr,
                      'rejected': len(rejects), 'balance': balance()}))


if __name__ == '__main__':
    cmd, rest = sys.argv[1], sys.argv[2:]
    {'gen': cmd_gen, 'import': cmd_import, 'sheet': cmd_sheet, 'approve': cmd_approve,
     'reject': cmd_reject, 'regen': cmd_regen, 'status': cmd_status}[cmd](rest)
