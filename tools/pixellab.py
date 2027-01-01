"""Tiny PixelLab v2 client (https://api.pixellab.ai/v2). Token is read from .pixellab-token
(project root, gitignored) or the PIXELLAB_TOKEN env var - never commit it.

  python tools/pixellab.py balance
  python tools/pixellab.py character <out_dir> "<description>" [--size 48] [--view side] [--seed N]
      -> creates a v3 character (front generated, then rotated to 8 directions) and saves
         <out_dir>/<direction>.png for every rotation plus <out_dir>/character.json
  python tools/pixellab.py image <out_dir> "<description>" [--size 16] [--direction south] [--seed N]
      -> one small image (create-image-pixen, 1 generation) saved as <out_dir>/*.png - base decorations
  python tools/pixellab.py get <character_id> <out_dir>   (re-download a finished character)
"""
import base64, json, os, sys, time, urllib.request, urllib.error

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
API = 'https://api.pixellab.ai/v2'


def token():
    t = os.environ.get('PIXELLAB_TOKEN')
    if not t:
        with open(os.path.join(ROOT, '.pixellab-token')) as f:
            t = f.read().strip()
    return t


def call(method, path, body=None):
    req = urllib.request.Request(API + path, method=method,
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={'Authorization': f'Bearer {token()}', 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        raise SystemExit(f'HTTP {e.code} {path}: {e.read().decode()[:800]}')


def save_images(obj, out_dir, prefix=''):
    """Walk a response and save every base64 image found, named after its key path."""
    saved = []

    def walk(o, name):
        if isinstance(o, dict):
            if o.get('type') == 'base64' and 'base64' in o:
                path = os.path.join(out_dir, f'{name or "image"}.png')
                with open(path, 'wb') as f:
                    f.write(base64.b64decode(o['base64']))
                saved.append(path)
                return
            for k, v in o.items():
                walk(v, f'{name}-{k}' if name else k)
        elif isinstance(o, list):
            for i, v in enumerate(o):
                walk(v, f'{name}-{i}')
    walk(obj, prefix)
    return saved


def download(obj, out_dir):
    """Fetch the rotation PNGs listed in last_response.storage_urls."""
    # GET /characters/{id} lists them as rotation_urls instead
    urls = (obj.get('last_response') or {}).get('storage_urls') or obj.get('rotation_urls') or {}
    saved = []
    for name, url in urls.items():
        path = os.path.join(out_dir, f'{name}.png')
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 retro-mango-minis'})
        with urllib.request.urlopen(req, timeout=120) as r, open(path, 'wb') as f:
            f.write(r.read())
        saved.append(path)
    return saved


def wait_job(resp, out_dir):
    job = resp.get('background_job_id') or resp.get('job_id')
    if not job:
        return resp
    for _ in range(120):
        time.sleep(5)
        st = call('GET', f'/background-jobs/{job}')
        status = st.get('status')
        print('job', job, status, flush=True)
        if status in ('completed', 'succeeded', 'done', 'success'):
            return st
        if status in ('failed', 'error', 'cancelled'):
            raise SystemExit(f'job failed: {json.dumps(st)[:800]}')
    raise SystemExit('job timed out')


def main():
    a = sys.argv[1:]
    if a[0] == 'balance':
        print(json.dumps(call('GET', '/balance')))
    elif a[0] == 'character':
        out_dir, desc = a[1], a[2]
        size = int(a[a.index('--size') + 1]) if '--size' in a else 48
        width = int(a[a.index('--width') + 1]) if '--width' in a else size
        view = a[a.index('--view') + 1] if '--view' in a else 'side'
        body = {'description': desc, 'image_size': {'width': width, 'height': size}, 'view': view,
                'outline': 'single color black outline', 'detail': 'medium detail', 'no_background': True}
        if '--seed' in a:
            body['seed'] = int(a[a.index('--seed') + 1])
        os.makedirs(out_dir, exist_ok=True)
        resp = call('POST', '/create-character-v3', body)
        with open(os.path.join(out_dir, 'create.json'), 'w') as f:
            json.dump({k: v for k, v in resp.items() if k != 'images'}, f, indent=1, default=str)
        done = wait_job(resp, out_dir)
        with open(os.path.join(out_dir, 'character.json'), 'w') as f:
            json.dump(done, f, indent=1, default=lambda o: str(o)[:200])
        print('\n'.join(save_images(done, out_dir) + download(done, out_dir)))
    elif a[0] == 'image':
        # small single images (base decorations): create-image-pixen, square below 32 px, 1 generation
        out_dir, desc = a[1], a[2]
        size = int(a[a.index('--size') + 1]) if '--size' in a else 16
        body = {'description': desc, 'image_size': {'width': size, 'height': size}, 'no_background': True,
                'outline': 'single color black outline', 'view': 'side',
                'direction': a[a.index('--direction') + 1] if '--direction' in a else 'south'}
        if '--seed' in a:
            body['seed'] = int(a[a.index('--seed') + 1])
        os.makedirs(out_dir, exist_ok=True)
        done = wait_job(call('POST', '/create-image-pixen', body), out_dir)
        with open(os.path.join(out_dir, 'image.json'), 'w') as f:
            json.dump(done, f, indent=1, default=lambda o: str(o)[:200])
        print('\n'.join(save_images(done, out_dir)))
    elif a[0] == 'get':
        cid, out_dir = a[1], a[2]
        os.makedirs(out_dir, exist_ok=True)
        resp = call('GET', f'/characters/{cid}')
        with open(os.path.join(out_dir, 'character.json'), 'w') as f:
            json.dump(resp, f, indent=1, default=lambda o: str(o)[:200])
        print('\n'.join(save_images(resp, out_dir) + download(resp, out_dir)))


if __name__ == '__main__':
    main()
