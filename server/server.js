// Retro Mango Minis local server: serves the web app and stores custom sprites.
// Zero dependencies - just Node.js.
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const BASE_DIR = path.join(PUBLIC, 'sprites', 'base');
const CUSTOM_DIR = path.join(PUBLIC, 'sprites', 'custom');
const PID_FILE = path.join(ROOT, '.server.pid');
const EXPORT_DIR = path.join(ROOT, 'exports');
const CONFIG_FILE = path.join(ROOT, 'config.json');
const { execFile, spawn } = require('child_process');

const DESIGNS_FILE = path.join(ROOT, 'data', 'designs.json');
function readDesigns() {
  try { return JSON.parse(fs.readFileSync(DESIGNS_FILE, 'utf8')); } catch { return []; }
}
function writeDesigns(list) {
  fs.mkdirSync(path.dirname(DESIGNS_FILE), { recursive: true });
  fs.writeFileSync(DESIGNS_FILE, JSON.stringify(list, null, 1));
}

function readConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch { return {}; }
}

// Find Anycubic Slicer Next: config.json -> uninstall registry entry -> common folders.
let slicerCache;
function findSlicer() {
  if (slicerCache !== undefined) return Promise.resolve(slicerCache);
  const cfg = readConfig();
  if (cfg.slicerPath && fs.existsSync(cfg.slicerPath)) return Promise.resolve((slicerCache = cfg.slicerPath));
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve((slicerCache = null));
    const ps = "Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like '*AnycubicSlicer*' } | Select-Object -First 1 -ExpandProperty DisplayIcon";
    execFile('powershell', ['-NoProfile', '-Command', ps], { timeout: 8000 }, (err, stdout) => {
      const candidates = [
        String(stdout || '').trim().split(',')[0].replace(/"/g, ''),
        'C:\\Program Files\\AnycubicSlicerNext\\AnycubicSlicerNext.exe',
        'C:\\Program Files\\Anycubic Slicer Next\\AnycubicSlicerNext.exe',
        'D:\\AnycubicSlicerNext\\AnycubicSlicerNext.exe',
        'E:\\AnycubicSlicerNext\\AnycubicSlicerNext.exe',
      ];
      resolve((slicerCache = candidates.find((c) => c && c.toLowerCase().endsWith('.exe') && fs.existsSync(c)) || null));
    });
  });
}

function readBinary(req, limit = 200 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('File too large')); req.destroy(); }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
const PORT = Number(process.env.PORT) || 5317;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readJsonDir(dir, source) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      try {
        const sprite = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        sprite.source = source;
        return sprite;
      } catch (e) {
        console.warn(`Skipping bad sprite ${f}: ${e.message}`);
        return null;
      }
    })
    .filter(Boolean);
}

const safeId = (id) => String(id || '').toLowerCase().replace(/[^a-z0-9-_]/g, '-').replace(/-+/g, '-').slice(0, 60);

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 5 * 1024 * 1024) { reject(new Error('Body too large')); req.destroy(); }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleApi(req, res, url) {
  if (url.pathname === '/api/sprites' && req.method === 'GET') {
    const sprites = [...readJsonDir(BASE_DIR, 'base'), ...readJsonDir(CUSTOM_DIR, 'custom')];
    return send(res, 200, sprites);
  }
  if (url.pathname === '/api/sprites' && req.method === 'POST') {
    const sprite = JSON.parse(await readBody(req));
    const id = safeId(sprite.id || sprite.name);
    if (!id) return send(res, 400, { error: 'Sprite needs a name' });
    if (fs.existsSync(path.join(BASE_DIR, `${id}.json`))) {
      return send(res, 409, { error: 'That id belongs to a base sprite - pick another name' });
    }
    sprite.id = id;
    delete sprite.source;
    fs.mkdirSync(CUSTOM_DIR, { recursive: true });
    fs.writeFileSync(path.join(CUSTOM_DIR, `${id}.json`), JSON.stringify(sprite, null, 1));
    return send(res, 200, { ok: true, id });
  }
  const del = url.pathname.match(/^\/api\/sprites\/([a-z0-9-_]+)$/);
  if (del && req.method === 'DELETE') {
    const file = path.join(CUSTOM_DIR, `${del[1]}.json`);
    if (!fs.existsSync(file)) return send(res, 404, { error: 'Not found (base sprites cannot be deleted)' });
    fs.unlinkSync(file);
    return send(res, 200, { ok: true });
  }
  if (url.pathname === '/api/designs' && req.method === 'GET') {
    return send(res, 200, readDesigns());
  }
  if (url.pathname === '/api/designs' && req.method === 'POST') {
    const d = JSON.parse(await readBody(req));
    if (!d.spriteId || !Array.isArray(d.slots)) return send(res, 400, { error: 'Missing spriteId/slots' });
    const all = readDesigns();
    const design = {
      id: `d${Date.now().toString(36)}`,
      spriteId: String(d.spriteId).slice(0, 80),
      name: String(d.name || 'My design').slice(0, 40),
      slots: d.slots.slice(0, 16).map(String),
      assign: d.assign && typeof d.assign === 'object' ? d.assign : {},
      created: new Date().toISOString(),
    };
    all.push(design);
    writeDesigns(all);
    return send(res, 200, design);
  }
  const delDesign = url.pathname.match(/^\/api\/designs\/([a-z0-9]+)$/);
  if (delDesign && req.method === 'DELETE') {
    const all = readDesigns();
    writeDesigns(all.filter((d) => d.id !== delDesign[1]));
    return send(res, 200, { ok: true });
  }
  if (url.pathname === '/api/slicer' && req.method === 'GET') {
    const exe = await findSlicer();
    return send(res, 200, { found: !!exe, path: exe, exportDir: EXPORT_DIR });
  }
  if (url.pathname === '/api/open-in-slicer' && req.method === 'POST') {
    const exe = await findSlicer();
    const name = (url.searchParams.get('name') || 'mini').replace(/[^a-zA-Z0-9-_ ]/g, '').trim().slice(0, 60) || 'mini';
    const data = await readBinary(req);
    if (data.length < 4 || data[0] !== 0x50 || data[1] !== 0x4b) return send(res, 400, { error: 'Not a 3MF file' });
    fs.mkdirSync(EXPORT_DIR, { recursive: true });
    const d = new Date();
    const p2 = (n) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}.${p2(d.getMinutes())}.${p2(d.getSeconds())}`;
    const file = path.join(EXPORT_DIR, `${name} ${stamp}.3mf`);
    fs.writeFileSync(file, data);
    if (!exe) return send(res, 200, { ok: false, saved: file, error: 'Anycubic Slicer Next was not found. Set "slicerPath" in config.json.' });
    const child = spawn(exe, [file], { detached: true, stdio: 'ignore', cwd: path.dirname(exe) });
    child.on('error', (e) => console.error('Slicer launch failed:', e.message));
    child.unref();
    return send(res, 200, { ok: true, saved: file, slicer: exe });
  }
  if (url.pathname === '/api/open-folder' && req.method === 'POST') {
    fs.mkdirSync(EXPORT_DIR, { recursive: true });
    if (process.platform === 'win32') spawn('explorer', [EXPORT_DIR], { detached: true, stdio: 'ignore' }).unref();
    return send(res, 200, { ok: true });
  }
  if (url.pathname === '/api/shutdown' && req.method === 'POST') {
    send(res, 200, { ok: true });
    setTimeout(shutdown, 100);
    return;
  }
  send(res, 404, { error: 'Unknown endpoint' });
}

function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) return send(res, 403, 'Forbidden', 'text/plain');
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found', 'text/plain');
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    serveStatic(req, res, url);
  } catch (e) {
    console.error(e);
    send(res, 500, { error: e.message });
  }
});

function shutdown() {
  try { if (fs.readFileSync(PID_FILE, 'utf8').trim() === String(process.pid)) fs.unlinkSync(PID_FILE); } catch {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log(`Port ${PORT} is already in use - Retro Mango Minis is probably already running.`);
    process.exit(2);
  }
  throw e;
});

server.listen(PORT, '127.0.0.1', () => {
  fs.writeFileSync(PID_FILE, String(process.pid));
  console.log(`Retro Mango Minis running at http://localhost:${PORT}`);
});
