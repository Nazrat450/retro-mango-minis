// Sprite Workshop: draw or remix sprites (front + back), see them in 3D live,
// and save them into your library (public/sprites/custom).
import { Viewer } from './viewer.js';
import { FILAMENTS, resolveColor, hexToRgb, colorDistance } from './core/palette.js';
import { SIZES } from './core/sizes.js';
import { assembleMini, defaultColors, slotPlan } from './core/mini.js';
import { lab, deltaE } from './spools.js';
import { ico } from './ui.js';

const $ = (s, el = document) => el.querySelector(s);
const KEYS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVXYZ0123456789@$%&*+=?';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

let ws = null; // single open workshop

function blankSprite() {
  const w = 32, h = 48;
  return {
    id: '', name: 'New Hero', race: 'Human', class: 'Adventurer', size: 'medium', tags: ['Custom'], baseColor: 'charcoal',
    width: w, height: h,
    slots: ['charcoal', 'tan', 'forest', 'snow-white'],
    baseSlot: 0,
    parts: [
      { id: 'outline', key: '#', label: 'Outline', slot: 0 },
      { id: 'skin', key: 's', label: 'Skin', slot: 1, role: 'skin', group: 'Face' },
      { id: 'eye_white', key: 'W', label: 'Eye whites', slot: 3, role: 'eyes', group: 'Face' },
      { id: 'eye_color', key: 'E', label: 'Eye color', slot: 0, role: 'eyes', group: 'Face' },
      { id: 'hair', key: 'h', label: 'Hair', slot: 0, group: 'Face' },
      { id: 'clothes', key: 'o', label: 'Clothes', slot: 2 },
      { id: 'boots', key: 'f', label: 'Boots', slot: 0 },
    ],
    front: Array.from({ length: h }, () => '.'.repeat(w)),
    back: Array.from({ length: h }, () => '.'.repeat(w)),
    themes: [],
  };
}

function toGrid(rows, w, h) {
  return Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => (rows?.[y]?.[x] ?? '.')));
}

export function openWorkshop({ sprite, sprites, onSaved, onDeleted, store, local }) {
  if (ws) ws.close();
  const src = sprite ? JSON.parse(JSON.stringify(sprite)) : blankSprite();
  const isCustom = sprite?.source === 'custom';
  if (sprite && !isCustom) {
    src.id = `${sprite.id}-remix`;
    src.name = `${sprite.name} (remix)`;
  }
  delete src.source;
  ws = new Workshop(src, { sprites, onSaved, onDeleted, isCustom, store, local });
}

class Workshop {
  constructor(sprite, opts) {
    this.opts = opts;
    this.s = sprite;
    this.colorView = sprite.parts.some((p) => p.src) ? 'original' : 'filament';
    if (!sprite.slots || sprite.parts.some((p) => p.slot === undefined)) {
      const plan = slotPlan(sprite, 4);
      sprite.slots = plan.slots;
      sprite.parts.forEach((p) => { p.slot = plan.assign[p.id] ?? 0; });
      sprite.baseSlot = plan.assign.base ?? 0;
    }
    this.syncColors();
    this.grids = { front: toGrid(sprite.front, sprite.width, sprite.height), back: toGrid(sprite.back?.length ? sprite.back : null, sprite.width, sprite.height),
      // depth per pixel ('.' = auto: follow the part's lift; '0'-'4' = steps out from the base)
      frontLift: toGrid(sprite.frontLift, sprite.width, sprite.height), backLift: toGrid(sprite.backLift, sprite.width, sprite.height) };
    this.mode = 'colour';   // 'colour' paints parts, 'depth' paints how far pixels stand out
    this.depth = '2';       // depth brush
    if (!sprite.back?.length) this.copySilhouette();
    this.side = 'front';
    this.tool = 'pencil';
    this.part = sprite.parts.find((p) => p.id !== 'outline')?.key || '#';
    this.zoom = 14;
    // on a phone, start zoomed so the whole canvas fits the screen width
    if (window.matchMedia('(max-width: 760px)').matches) this.zoom = Math.max(4, Math.min(14, Math.floor((window.innerWidth - 24) / sprite.width)));
    this.mirrorDraw = false;
    this.mirrorAxis = null;    // column the mirror line sits on (x.5 = between two columns); null = centre
    this.settingAxis = false;  // next click on the canvas places the mirror line
    this.sel = null;           // selection box {x0, y0, x1, y1} (inclusive)
    this.float = null;         // a lifted copy being dragged {x, y, w, h, px: [[dx, dy, key]]}
    this.clip = null;          // Ctrl+C buffer
    this.brush = 1;            // brush size in pixels (1-3)
    this.shapeFill = false;    // shapes: outline or filled
    this.shape = null;         // a live shape {kind, x0, y0, x1, y1} that can still be moved and resized
    this.shadeDir = -1;        // shading brush: -1 darker, +1 lighter
    this.outlineOpts = { style: 'outside', both: true, flat: true };   // Auto outline settings
    this.onion = true;
    this.grid = true;
    this.undoStack = [];
    this.redoStack = [];
    this.root = $('#workshop');
    this.render();
    this.root.classList.remove('hidden');
    this._key = (e) => this.onKey(e);
    window.addEventListener('keydown', this._key);
    this.viewer = new Viewer($('#ws-preview', this.root), { compact: true });
    this.viewer.setTable(false);
    this.refresh(true);
  }

  // ------------------------------------------------------------ model
  // Parts point at one of the 4 filament slots; keep their concrete colours in step.
  syncColors() {
    for (const p of this.s.parts) p.color = this.s.slots[p.slot ?? 0] || 'charcoal';
    this.s.baseColor = this.s.slots[this.s.baseSlot ?? 0];
    for (const t of this.s.themes || []) {
      const ts = t.slots || this.s.slots;
      t.colors = Object.fromEntries(this.s.parts.map((p) => [p.id, ts[t.assign?.[p.id] ?? p.slot ?? 0]]));
      t.colors.base = ts[this.s.baseSlot ?? 0];
    }
  }
  get w() { return this.s.width; }
  get h() { return this.s.height; }
  partByKey(k) { return this.s.parts.find((p) => p.key === k); }

  snapshot() {
    this.undoStack.push(JSON.stringify({ g: this.grids, p: this.s.parts, w: this.s.width, h: this.s.height, sl: this.s.slots }));
    if (this.undoStack.length > 100) this.undoStack.shift();
    this.redoStack.length = 0;
  }
  restore(json) {
    const st = JSON.parse(json);
    this.grids = st.g; this.s.parts = st.p; this.s.width = st.w; this.s.height = st.h; if (st.sl) this.s.slots = st.sl;
    this.renderParts();
    this.refresh(true);
  }
  undo() { if (!this.undoStack.length) return; this.redoStack.push(JSON.stringify({ g: this.grids, p: this.s.parts, w: this.s.width, h: this.s.height, sl: this.s.slots })); this.restore(this.undoStack.pop()); }
  redo() { if (!this.redoStack.length) return; this.undoStack.push(JSON.stringify({ g: this.grids, p: this.s.parts, w: this.s.width, h: this.s.height, sl: this.s.slots })); this.restore(this.redoStack.pop()); }

  toSprite() {
    this.syncColors();
    const rows = (g) => g.map((r) => r.join(''));
    const themes = this.s.themes?.length ? this.s.themes : [{ id: 'default', name: 'Default', slots: this.s.slots.slice() }];
    const out = { ...this.s, themes, front: rows(this.grids.front), back: rows(this.grids.back) };
    // depth maps are saved only when something is set by hand
    for (const side of ['frontLift', 'backLift']) {
      const g = this.grids[side];
      if (g && g.some((r) => r.some((c) => c !== '.'))) out[side] = rows(g);
      else delete out[side];
    }
    return out;
  }

  // effective depth of a pixel: hand-painted value, else the part's lift (outline sits at 0)
  depthAt(x, y, side = this.side) {
    const v = this.grids[`${side}Lift`]?.[y]?.[x];
    if (v && v !== '.') return +v;
    const k = this.grids[side][y][x];
    if (k === '.' || k === '#') return 0;
    const p = this.partByKey(k);
    return (side === 'front' ? p?.liftFront : p?.liftBack) | 0;
  }
  setMode(mode) {
    this.mode = mode;
    if (mode === 'depth' && this.tool === 'select') this.setTool('pencil');
    this.renderToolbar();
    this.draw();
  }

  // colour a part is drawn in: its imported colour in Original view, else its filament
  shownHex(p) {
    return this.colorView === 'original' && p.src ? p.src : resolveColor(p.color).hex;
  }

  renderColorView() {
    const el = $('#ws-colors', this.root);
    if (!el) return;
    const v = this.colorView === 'original' ? 'original' : String(this.s.slots.length > 4 ? 8 : 4);
    el.querySelectorAll('[data-v]').forEach((b) => b.classList.toggle('active', b.dataset.v === v));
    $('#ws-colors-hint', this.root).textContent = this.colorView === 'original'
      ? `Showing the picture's own ${this.s.parts.filter((p) => p.src).length} colours. It prints with the ${this.s.slots.length} filaments below.`
      : `Showing how it prints with ${this.s.slots.length} filaments. Original shows the picture's colours again.`;
  }

  /** Pick k filaments for the imported colours: the darkest stays the outline (T1), the rest are chosen to be
   *  as different from each other as possible (so a small red mouth can win over a third shade of blue),
   *  then refined by weighted k-means in Lab. Every part moves to its nearest filament. */
  reduceColors(k) {
    const counts = {};
    for (const side of ['front', 'back']) for (const row of this.grids[side]) for (const ch of row) counts[ch] = (counts[ch] || 0) + 1;
    const parts = this.s.parts.filter((p) => p.src && (counts[p.key] || p.id === 'outline'));
    if (parts.length < 2) {
      // drawn by hand: just grow / shrink the filament list
      while (this.s.slots.length < k) this.s.slots.push(['tan', 'forest', 'snow-white', 'crimson', 'royal-blue', 'gold', 'ash-gray'][this.s.slots.length - 1] || 'snow-white');
      this.s.slots.length = Math.min(this.s.slots.length, k);
      for (const p of this.s.parts) if ((p.slot ?? 0) >= k) p.slot = k - 1;
      this.syncColors();
      return;
    }
    const outline = parts.find((p) => p.id === 'outline') || parts.reduce((a, b) => (lab(a.src)[0] < lab(b.src)[0] ? a : b));
    const pts = parts.map((p) => ({ p, c: lab(p.src), w: counts[p.key] || 1 }));
    const dist = (a, b) => Math.hypot((a[0] - b[0]) * 0.6, a[1] - b[1], a[2] - b[2]);
    const centres = [lab(outline.src)];
    const rest = pts.filter((q) => q.p !== outline);
    if (rest.length) centres.push(rest.reduce((a, b) => (b.w > a.w ? b : a)).c);
    while (centres.length < k && centres.length < pts.length) {
      let best = null, bs = -1;
      for (const q of rest) {
        const d = Math.min(...centres.map((c) => dist(q.c, c)));
        const score = Math.pow(q.w, 0.25) * d;
        if (score > bs) { bs = score; best = q; }
      }
      if (!best || bs <= 0) break;
      centres.push(best.c);
    }
    let assign = [];
    for (let it = 0; it < 8; it++) {
      assign = pts.map((q) => (q.p === outline ? 0 : centres.reduce((bi, c, i) => (i && dist(q.c, c) < dist(q.c, centres[bi]) ? i : bi), 1 < centres.length ? 1 : 0)));
      for (let i = 1; i < centres.length; i++) {
        const mem = pts.filter((_, n) => assign[n] === i);
        const W = mem.reduce((t, q) => t + q.w, 0);
        if (W) centres[i] = [0, 1, 2].map((d) => mem.reduce((t, q) => t + q.c[d] * q.w, 0) / W);
      }
    }
    // each filament is the closest real colour of its group, snapped to a named filament when it is close
    this.s.slots = centres.map((c, i) => {
      const mem = pts.filter((_, n) => assign[n] === i);
      const rep = (mem.length ? mem : pts).reduce((a, b) => (dist(b.c, c) < dist(a.c, c) ? b : a)).p.src;
      const nm = FILAMENTS.find((f) => deltaE(f.hex, rep) < 8);
      return nm ? nm.id : rep;
    });
    pts.forEach((q, n) => { q.p.slot = assign[n]; });
    for (const p of this.s.parts) if (!p.src && (p.slot ?? 0) >= this.s.slots.length) p.slot = 0;
    this.s.baseSlot = 0;
    this.syncColors();
  }

  /** A back made from the front, no AI: mirror it (so hands and feet face the right way), outline the edge,
   *  then remove front-only details - small specks (eyes, mouth, buttons) and big areas enclosed inside the
   *  body (a belly / chest plate) take the colour around them, and lines that only separated details go. */
  autoBack() {
    const W = this.w, H = this.h, O = '#';
    const f = this.grids.front;
    const B = Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => f[y][W - 1 - x]));
    const solid = (x, y) => x >= 0 && y >= 0 && x < W && y < H && B[y][x] !== '.';
    // areas are judged by filament (all the shades of the skin count as one area); outline-filament pixels are lines
    const slotOf = new Map(this.s.parts.map((p) => [p.key, p.key === O ? 0 : p.slot ?? 0]));
    const grp = (v) => (v === O ? 0 : slotOf.get(v) ?? 0);
    const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const N8 = [...N4, [1, 1], [1, -1], [-1, 1], [-1, -1]];
    let total = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (solid(x, y)) total++;
    if (!total) return;
    // distance (in px, 4-steps) to the outside, for "enclosed" tests
    const depth = Array.from({ length: H }, () => Array(W).fill(0));
    let frontier = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (solid(x, y) && N4.some(([dx, dy]) => !solid(x + dx, y + dy))) { depth[y][x] = 1; frontier.push([x, y]); }
    }
    for (let d = 2; frontier.length; d++) {
      const next = [];
      for (const [x, y] of frontier) for (const [dx, dy] of N4) {
        const nx = x + dx, ny = y + dy;
        if (solid(nx, ny) && !depth[ny][nx]) { depth[ny][nx] = d; next.push([nx, ny]); }
      }
      frontier = next;
    }
    const small = Math.max(6, Math.round(total * 0.015));
    // the body colour(s): what most of the rim just inside the outline is made of. Enclosed areas of the body
    // colour (a face inside a hood) stay; enclosed areas of other colours (a belly, a chest plate) are front-only
    const rim = new Map();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (solid(x, y) && depth[y][x] >= 2 && depth[y][x] <= 3 && grp(B[y][x]) !== 0) rim.set(grp(B[y][x]), (rim.get(grp(B[y][x])) || 0) + 1);
    }
    const rimTotal = [...rim.values()].reduce((a, b) => a + b, 0) || 1;
    const top = [...rim.entries()].sort((a, b) => b[1] - a[1]);
    const body = new Set(top.filter(([, n], i) => i === 0 || n / rimTotal > 0.3).map(([g]) => g));
    for (let pass = 0; pass < 3; pass++) {
      // regions of one colour (outline excluded)
      const seen = Array.from({ length: H }, () => Array(W).fill(false));
      let changed = false;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (seen[y][x] || !solid(x, y) || grp(B[y][x]) === 0) continue;
        const k = grp(B[y][x]), reg = [], stack = [[x, y]];
        seen[y][x] = true;
        while (stack.length) {
          const [cx, cy] = stack.pop();
          reg.push([cx, cy]);
          for (const [dx, dy] of N4) {
            const nx = cx + dx, ny = cy + dy;
            if (solid(nx, ny) && !seen[ny][nx] && grp(B[ny][nx]) === k) { seen[ny][nx] = true; stack.push([nx, ny]); }
          }
        }
        const enclosed = reg.every(([rx, ry]) => depth[ry][rx] > 2);
        if (reg.length > small && !(enclosed && !body.has(k) && reg.length < total * 0.4)) continue;
        // colour around the region (ignoring outline lines, looking one step past them)
        const tally = new Map();
        const inReg = new Set(reg.map(([rx, ry]) => ry * W + rx));
        for (const [rx, ry] of reg) for (const [dx, dy] of N8) for (const step of [1, 2]) {
          const nx = rx + dx * step, ny = ry + dy * step;
          if (!solid(nx, ny) || inReg.has(ny * W + nx)) continue;
          const v = B[ny][nx];
          if (grp(v) !== 0 && grp(v) !== k) { tally.set(v, (tally.get(v) || 0) + 1); break; }
          if (grp(v) !== 0) break;
        }
        if (!tally.size) continue;
        const around = [...tally.entries()].sort((a, b) => b[1] - a[1])[0][0];
        for (const [rx, ry] of reg) B[ry][rx] = around;
        changed = true;
      }
      // inner lines that now sit inside one colour were front details: fill them in
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (grp(B[y][x]) !== 0 || depth[y][x] <= 1) continue;
        const nb = N4.map(([dx, dy]) => (solid(x + dx, y + dy) ? B[y + dy][x + dx] : '.')).filter((v) => v !== '.' && grp(v) !== 0);
        if (nb.length >= 3 && nb.every((v) => grp(v) === grp(nb[0]))) { B[y][x] = nb[0]; changed = true; }
      }
      if (!changed) break;
    }
    // the silhouette edge is always outlined
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (solid(x, y) && depth[y][x] === 1) B[y][x] = O;
    this.grids.back = B;
    this.grids.backLift = toGrid(null, W, H);
  }

  /** A black outline around the silhouette, flat (depth 0) so it sits below the colours.
   *  outside: a 1 px ring round the shape (the canvas grows a pixel if the shape touches its edge);
   *  edge: the outermost pixels of the shape become outline. */
  autoOutline() {
    const { style, both, flat } = this.outlineOpts;
    const sides = both ? ['front', 'back'] : [this.side];
    this.snapshot();
    if (style === 'outside') {
      // room for the ring: grow by a pixel on any side the shape touches
      const touch = { l: false, r: false, t: false, b: false };
      for (const sd of sides) {
        const g = this.grids[sd];
        for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
          if (g[y][x] === '.') continue;
          // the back is stored as seen from behind, so its left / right are swapped
          const lx = sd === 'back' ? this.w - 1 - x : x;
          if (lx === 0) touch.l = true;
          if (lx === this.w - 1) touch.r = true;
          if (y === 0) touch.t = true;
          if (y === this.h - 1) touch.b = true;
        }
      }
      const padL = touch.l ? 1 : 0, padR = touch.r ? 1 : 0, padT = touch.t ? 1 : 0, padB = touch.b ? 1 : 0;
      if (padL || padR || padT || padB) {
        const W = Math.min(96, this.w + padL + padR), H = Math.min(128, this.h + padT + padB);
        for (const layer of ['front', 'back', 'frontLift', 'backLift']) {
          const g = this.grids[layer], back = layer.startsWith('back');
          const ox = back ? padR : padL;
          this.grids[layer] = Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => g?.[y - padT]?.[x - ox] ?? '.'));
        }
        this.s.width = W;
        this.s.height = H;
      }
    }
    const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let added = 0;
    for (const sd of sides) {
      const g = this.grids[sd], d = this.grids[`${sd}Lift`];
      const solid = (x, y) => x >= 0 && y >= 0 && x < this.w && y < this.h && g[y][x] !== '.';
      const mark = [];
      for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
        if (style === 'outside') {
          if (!solid(x, y) && N4.some(([dx, dy]) => solid(x + dx, y + dy))) mark.push([x, y]);
        } else if (solid(x, y) && N4.some(([dx, dy]) => !solid(x + dx, y + dy))) mark.push([x, y]);
      }
      for (const [x, y] of mark) { if (g[y][x] !== '#') added++; g[y][x] = '#'; }
      if (flat) for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (g[y][x] === '#') d[y][x] = '0';
    }
    this.refresh(true);
    noteToast(added ? `Outline added (${added} px)${flat ? ', kept flat' : ''}` : 'Already outlined - nothing to add');
  }

  copySilhouette() {
    const f = this.grids.front, b = this.grids.back;
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const mx = this.w - 1 - x;
      if (f[y][x] !== '.' && b[y][mx] === '.') b[y][mx] = '#';
    }
  }

  // ------------------------------------------------------------ UI
  render() {
    const s = this.s;
    this.root.innerHTML = `
      <div class="ws-top">
        <h2>Sprite Workshop</h2>
        <input id="ws-name" class="ws-name" value="${esc(s.name)}" aria-label="Sprite name" title="Name of this sprite" />
        <span class="spacer"></span>
        <button class="btn small icon-text" id="ws-download" title="Download the sprite file (JSON) to keep or share">${ico('download')}<span>JSON</span></button>
        <button class="btn small icon-text" id="ws-png" title="Download a PNG of the front and back side by side">${ico('image')}<span>PNG</span></button>
        ${this.opts.isCustom ? `<button class="btn small icon-text" id="ws-delete" title="Delete this design">${ico('trash-2')}<span>Delete</span></button>` : ''}
        <button class="btn mango small icon-text" id="ws-save" title="${this.opts.local ? 'Saves in this browser only; the shared library stays as it is' : 'Save into your local library'}">${ico('save')}<span>${this.opts.local ? 'Save to My designs' : 'Save to library'}</span></button>
        <button class="btn small icon-text" id="ws-close" title="Close the Workshop (Esc)">${ico('x')}<span>Close</span></button>
      </div>
      <div class="ws-body">
        <div class="ws-col">
          <div class="ws-2">
            <label class="ws-field">Race<input id="ws-race" value="${esc(s.race || '')}" list="ws-races" /></label>
            <label class="ws-field">Class<input id="ws-class" value="${esc(s.class || '')}" /></label>
          </div>
          <datalist id="ws-races"><option>Human</option><option>Elf</option><option>Dwarf</option><option>Halfling</option><option>Gnome</option><option>Orc</option><option>Tiefling</option><option>Dragonborn</option></datalist>
          <div class="ws-2">
            <label class="ws-field">Drawn as<select id="ws-size">${SIZES.map((z) => `<option value="${z.id}" ${z.id === (s.size || 'medium') ? 'selected' : ''}>${z.label}</option>`).join('')}</select></label>
            <label class="ws-field" title="Canvas size in pixels (width × height)">Canvas<span class="ws-dims"><input id="ws-w" type="number" min="8" max="96" value="${s.width}" aria-label="Width" />×<input id="ws-h" type="number" min="8" max="128" value="${s.height}" aria-label="Height" /></span></label>
          </div>
          <h3>Colours</h3>
          <div class="seg small" id="ws-colors" style="margin:0 0 6px">
            <button data-v="original" title="Show the imported picture's own colours">Original</button>
            <button data-v="8" title="Print with 8 filaments (two multi-colour units)">8</button>
            <button data-v="4" title="Print with 4 filaments (one multi-colour unit)">4</button>
          </div>
          <p class="hint" id="ws-colors-hint"></p>
          <h3 title="The filament colours this sprite prints with">Filaments</h3>
          <div class="ws-slots" id="ws-slots"></div>
          <h3 title="Click a part to paint with it">Parts</h3>
          <div id="ws-parts"></div>
          <button class="btn small block icon-text" id="ws-add-part" title="Add a new part to paint with">${ico('plus')}<span>Add part</span></button>
          <div id="ws-part-edit"></div>
          <h3>Import</h3>
          <p class="hint">Pixel-art PNG up to 96 × 128. Every colour becomes a part and the darkest is the outline. A front import also makes a back.</p>
          <div class="btn-row">
            <button class="btn small icon-text" data-import="front" title="Import the front from a PNG">${ico('upload')}<span>Front PNG</span></button>
            <button class="btn small icon-text" data-import="back" title="Import the back from a PNG">${ico('upload')}<span>Back PNG</span></button>
          </div>
          <input type="file" id="ws-file" accept="image/png,image/gif,image/webp" class="hidden" />
        </div>
        <div class="ws-center">
          <div class="ws-toolbar">
            <div class="seg small" id="ws-mode" title="Paint colours, or paint how far each pixel pops out (D switches)"><button data-v="colour">${ico('palette')}Colour</button><button data-v="depth">${ico('layers')}Depth</button></div>
            <div class="seg small" id="ws-side" title="Which side you are drawing (Tab switches)"><button data-v="front">Front</button><button data-v="back">Back</button></div>
            <span class="sep"></span>
            <div class="ws-group" role="group" aria-label="Drawing tools">
              <button class="ws-tool icon" data-tool="pencil" title="Pencil (B)" aria-label="Pencil">${ico('pencil')}</button>
              <button class="ws-tool icon" data-tool="eraser" title="Eraser (E) - right-click also erases" aria-label="Eraser">${ico('eraser')}</button>
              <button class="ws-tool icon" data-tool="fill" title="Fill (G)" aria-label="Fill">${ico('paint-bucket')}</button>
              <button class="ws-tool icon" data-tool="line" title="Line (L)" aria-label="Line">${ico('slash')}</button>
              <button class="ws-tool icon" data-tool="rect" title="Rectangle (R) - drag to draw, Shift for a square; drag the handles to resize" aria-label="Rectangle">${ico('square')}</button>
              <button class="ws-tool icon" data-tool="ellipse" title="Ellipse (C) - drag to draw, Shift for a circle; drag the handles to resize" aria-label="Ellipse">${ico('circle')}</button>
              <button class="ws-tool icon" data-tool="shade" title="Shade (H) - paint the next darker or lighter colour this sprite uses" aria-label="Shade">${ico('sun-dim')}</button>
              <button class="ws-tool icon" data-tool="picker" title="Eyedropper (I) - Alt+click picks with any tool" aria-label="Eyedropper">${ico('pipette')}</button>
              <button class="ws-tool icon" data-tool="select" title="Select (S) - drag a box, then drag inside it to move a copy" aria-label="Select">${ico('square-dashed')}</button>
            </div>
            <span class="ws-selbar hidden" id="ws-selbar">
              <button class="ws-tool icon-text" id="ws-flip" title="Flip the selection left/right (H)">${ico('flip-horizontal-2')}<span>Flip</span></button>
              <button class="ws-tool icon-text" id="ws-copy" title="Copy (Ctrl+C)">${ico('copy')}<span>Copy</span></button>
              <button class="ws-tool icon-text" id="ws-paste" title="Paste (Ctrl+V), also onto the other side">${ico('clipboard-paste')}<span>Paste</span></button>
              <button class="ws-tool icon-text" id="ws-drop" title="Put the copy down (Enter)">${ico('check')}<span>Drop</span></button>
            </span>
            <span class="ws-opts" id="ws-opts">
              <span class="seg small ws-size" id="ws-size" title="Brush size">
                <button data-size="1" title="1 px brush">1</button><button data-size="2" title="2 px brush">2</button><button data-size="3" title="3 px brush">3</button>
              </span>
              <span class="seg small ws-shapefill hidden" id="ws-shapefill" title="Shape style">
                <button data-fill="0" title="Outline only">${ico('square')}Outline</button><button data-fill="1" title="Filled shape">${ico('square', 'filled')}Filled</button>
              </span>
              <span class="seg small ws-shadedir hidden" id="ws-shadedir" title="Shading direction">
                <button data-shade="-1" title="Darker (one shade down)">${ico('moon')}Darker</button><button data-shade="1" title="Lighter (one shade up)">${ico('sun')}Lighter</button>
              </span>
              <button class="ws-tool icon-text hidden" id="ws-shape-ok" title="Place the shape (Enter)">${ico('check')}<span>Place</span></button>
            </span>
            <span class="ws-brush" id="ws-brush" title="The colour you are painting with"></span>
            <span class="ws-depthbar hidden" id="ws-depthbar" role="group" aria-label="Depth brush">
              <button class="ws-tool" data-depth="." title="Auto: follow the part's setting (eraser does this too)">Auto</button>
              <button class="ws-tool" data-depth="0" title="0: flat, level with the recessed outline"><i class="lvl l0"></i>0</button>
              <button class="ws-tool" data-depth="1" title="1: one step out"><i class="lvl l1"></i>1</button>
              <button class="ws-tool" data-depth="2" title="2: two steps out"><i class="lvl l2"></i>2</button>
              <button class="ws-tool" data-depth="3" title="3: three steps out"><i class="lvl l3"></i>3</button>
              <button class="ws-tool" data-depth="4" title="4: four steps out"><i class="lvl l4"></i>4</button>
              <span class="sep"></span>
              <button class="ws-tool icon-text" id="ws-depth-flat" title="Set every pixel on this side to 0, then raise what should pop">${ico('layers')}<span>All flat</span></button>
              <button class="ws-tool icon-text" id="ws-depth-auto" title="Clear hand-painted depth on this side (back to each part's setting)">${ico('rotate-ccw')}<span>All auto</span></button>
            </span>
            <span class="sep"></span>
            <div class="ws-group" role="group" aria-label="Mirror and view">
              <button class="ws-tool icon" id="ws-mirror" title="Mirror draw (M) - paints both sides of the mirror line" aria-label="Mirror draw">${ico('flip-horizontal-2')}</button>
              <button class="ws-tool icon" id="ws-axis" title="Set mirror line - then click the canvas (Shift+click works too; right-click resets)" aria-label="Set mirror line - then click the canvas">${ico('separator-vertical')}</button>
              <button class="ws-tool icon" id="ws-onion" title="Ghost (O) - show the other side faintly behind" aria-label="Ghost">${ico('ghost')}</button>
              <button class="ws-tool icon" id="ws-gridbtn" title="Pixel grid" aria-label="Pixel grid">${ico('grid-3x3')}</button>
            </div>
            <span class="sep"></span>
            <div class="ws-group" role="group" aria-label="Back helpers">
              <button class="ws-tool icon" id="ws-silhouette" title="Match silhouette - make the back outline match the front" aria-label="Match silhouette - make the back outline match the front">${ico('copy')}</button>
              <button class="ws-tool icon" id="ws-copyfront" title="Back = front - start the back as a mirrored copy of the front" aria-label="Back = front - start the back as a mirrored copy of the front">${ico('flip-horizontal-2')}</button>
              <button class="ws-tool icon-text" id="ws-autooutline" title="Add a black outline around the silhouette that stays flat (not raised)">${ico('frame')}<span>Auto outline</span></button>
              <details class="ws-menu" id="ws-outline-menu">
                <summary class="ws-tool icon" title="Auto outline options" aria-label="Auto outline options">${ico('chevron-down')}</summary>
                <div class="ws-menu-body">
                  <b>Auto outline</b>
                  <label class="check small"><input type="radio" name="ol-style" value="outside" checked /> Around the outside <span class="muted">(adds a ring)</span></label>
                  <label class="check small"><input type="radio" name="ol-style" value="edge" /> On the edge <span class="muted">(outermost pixels turn black)</span></label>
                  <label class="check small"><input type="checkbox" id="ol-both" checked /> Front and back</label>
                  <label class="check small"><input type="checkbox" id="ol-flat" checked /> Keep the outline flat</label>
                </div>
              </details>
              <button class="ws-tool icon-text" id="ws-autoback" title="Make a back from the front: mirrored, outlined, without eyes, mouth and front details">${ico('wand-sparkles')}<span>Auto back</span></button>
            </div>
            <span class="sep"></span>
            <div class="ws-group" role="group" aria-label="Nudge">
              <button class="ws-tool icon" data-shift="-1,0" title="Move everything 1 px left" aria-label="Move left">${ico('arrow-left')}</button>
              <button class="ws-tool icon" data-shift="1,0" title="Move everything 1 px right" aria-label="Move right">${ico('arrow-right')}</button>
              <button class="ws-tool icon" data-shift="0,-1" title="Move everything 1 px up" aria-label="Move up">${ico('arrow-up')}</button>
              <button class="ws-tool icon" data-shift="0,1" title="Move everything 1 px down" aria-label="Move down">${ico('arrow-down')}</button>
            </div>
            <span class="sep"></span>
            <div class="ws-group" role="group" aria-label="History and zoom">
              <button class="ws-tool icon" id="ws-undo" title="Undo (Ctrl+Z)" aria-label="Undo">${ico('undo-2')}</button>
              <button class="ws-tool icon" id="ws-redo" title="Redo (Ctrl+Y)" aria-label="Redo">${ico('redo-2')}</button>
              <button class="ws-tool icon" id="ws-zoomout" title="Zoom out" aria-label="Zoom out">${ico('zoom-out')}</button>
              <button class="ws-tool icon" id="ws-zoomin" title="Zoom in" aria-label="Zoom in">${ico('zoom-in')}</button>
            </div>
          </div>
          <div class="ws-canvas-wrap"><canvas id="ws-canvas"></canvas></div>
          <div class="ws-status"><span id="ws-pos">–</span><span id="ws-info"></span></div>
        </div>
        <div class="ws-col">
          <h3 class="first">Live 3D</h3>
          <div class="ws-preview" id="ws-preview"></div>
          <div class="viewdots" style="position:static;transform:none;margin:8px auto 0;width:max-content" id="ws-views">
            <button data-view="front">Front</button><button data-view="right">Side</button><button data-view="back">Back</button>
          </div>
          <div id="ws-checks"></div>
          <h3>Tips</h3>
          <ul class="hint" style="padding-left:16px;margin:0">
            <li>Keep the outline part (#) around the silhouette; the build fills a 45° dark web under anything that would print in mid-air.</li>
            <li>Eyes look best as 2 px: eye-white outside, eye-color inside.</li>
            <li>Depth mode (D) paints how far pixels pop out: fill a shield with 2 or 3 to stand it proud.</li>
            <li>The back is drawn as seen from behind.</li>
          </ul>
        </div>
      </div>`;
    this.canvas = $('#ws-canvas', this.root);
    this.ctx = this.canvas.getContext('2d');
    this.renderParts();
    this.renderToolbar();
    this.bind();
    this.draw();
  }

  setTool(tool) {
    if (tool !== 'select') { this.commitFloat(); this.sel = null; }
    if (tool !== this.tool) this.commitShape();
    // remember the drawing tool so the eyedropper can hand back to it
    if (this.tool !== 'picker' && this.tool !== 'eraser') this.lastTool = this.tool;
    this.tool = tool;
    this.renderToolbar();
  }

  renderToolbar() {
    this.root.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === this.tool));
    if (this.canvas) this.canvas.classList.toggle('picking', this.tool === 'picker');
    if (this.canvas) this.canvas.classList.toggle('placing', this.settingAxis);
    $('#ws-selbar', this.root)?.classList.toggle('hidden', this.tool !== 'select' || this.mode === 'depth');
    const shapeTool = this.tool === 'rect' || this.tool === 'ellipse';
    $('#ws-size', this.root)?.classList.toggle('hidden', !['pencil', 'eraser', 'line', 'shade'].includes(this.tool) && !(shapeTool && !this.shapeFill));
    $('#ws-shapefill', this.root)?.classList.toggle('hidden', !shapeTool);
    $('#ws-shadedir', this.root)?.classList.toggle('hidden', this.tool !== 'shade');
    $('#ws-shape-ok', this.root)?.classList.toggle('hidden', !this.shape);
    this.root.querySelectorAll('[data-size]').forEach((b) => b.classList.toggle('active', +b.dataset.size === this.brush));
    this.root.querySelectorAll('[data-fill]').forEach((b) => b.classList.toggle('active', (b.dataset.fill === '1') === this.shapeFill));
    this.root.querySelectorAll('[data-shade]').forEach((b) => b.classList.toggle('active', +b.dataset.shade === this.shadeDir));
    this.root.querySelectorAll('#ws-mode [data-v]').forEach((b) => b.classList.toggle('active', b.dataset.v === this.mode));
    $('#ws-depthbar', this.root)?.classList.toggle('hidden', this.mode !== 'depth');
    $('#ws-brush', this.root)?.classList.toggle('hidden', this.mode === 'depth');
    this.root.querySelectorAll('[data-depth]').forEach((b) => b.classList.toggle('on', b.dataset.depth === this.depth));
    this.root.querySelector('[data-tool="select"]')?.toggleAttribute('disabled', this.mode === 'depth');
    $('#ws-axis', this.root)?.classList.toggle('on', this.settingAxis || this.mirrorAxis !== null);
    const bp = this.partByKey(this.part);
    const brush = $('#ws-brush', this.root);
    if (brush) brush.innerHTML = bp ? `<i style="background:${this.shownHex(bp)}"></i>${esc(bp.label || bp.id)}` : '';
    this.root.querySelectorAll('#ws-side button').forEach((b) => b.classList.toggle('active', b.dataset.v === this.side));
    $('#ws-mirror', this.root).classList.toggle('on', this.mirrorDraw);
    $('#ws-onion', this.root).classList.toggle('on', this.onion);
    $('#ws-gridbtn', this.root).classList.toggle('on', this.grid);
  }

  renderSlots() {
    const el = $('#ws-slots', this.root);
    if (!el) return;
    el.innerHTML = this.s.slots.map((ref, i) => `
      <label class="ws-slot"><span class="sw" style="background:${resolveColor(ref).hex}"></span><b>T${i + 1}</b>
        <select data-slot="${i}">${FILAMENTS.map((f) => `<option value="${f.id}" ${resolveColor(ref).hex === f.hex ? 'selected' : ''}>${f.name}</option>`).join('')}
        ${FILAMENTS.some((f) => f.hex === resolveColor(ref).hex) ? '' : `<option value="${esc(ref)}" selected>${esc(resolveColor(ref).name)}</option>`}</select></label>`).join('');
  }

  renderParts() {
    this.syncColors();
    this.renderSlots();
    this.renderColorView();
    const counts = {};
    for (const side of ['front', 'back']) for (const row of this.grids[side]) for (const ch of row) counts[ch] = (counts[ch] || 0) + 1;
    $('#ws-parts', this.root).innerHTML = this.s.parts.map((p) => `
      <div class="ws-part ${p.key === this.part ? 'on' : ''}" data-key="${esc(p.key)}">
        <span class="sw" style="background:${this.shownHex(p)}"></span>
        <span>${esc(p.label || p.id)} <small class="muted">${counts[p.key] || 0}px</small></span>
        <span class="key">${esc(p.key)}</span>
      </div>`).join('');
    const p = this.partByKey(this.part);
    if (!p) { $('#ws-part-edit', this.root).innerHTML = ''; return; }
    $('#ws-part-edit', this.root).innerHTML = `
      <div class="ws-part-edit">
        <label class="ws-field">Name<input id="wp-label" value="${esc(p.label || p.id)}" ${p.id === 'outline' ? 'disabled' : ''} /></label>
        <div class="ws-field">Filament
          <div class="slotpick">${this.s.slots.map((ref, i) => `<button class="${(p.slot ?? 0) === i ? 'on' : ''}" data-part-slot="${i}"><i style="background:${resolveColor(ref).hex}"></i>T${i + 1}</button>`).join('')}</div>
        </div>
        <div class="ws-2">
          <label class="ws-field">Front lift<select id="wp-lift">${[0, 1, 2].map((n) => `<option ${n === (p.liftFront | 0) ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
          <label class="ws-field">Group<input id="wp-group" value="${esc(p.group || '')}" /></label>
        </div>
        ${p.id === 'outline' ? '' : '<button class="btn small" id="wp-delete">Delete part</button>'}
      </div>`;
  }

  bind() {
    const r = this.root;
    $('#ws-close', r).onclick = () => this.close();
    $('#ws-save', r).onclick = () => this.save();
    $('#ws-download', r).onclick = () => this.download();
    $('#ws-png', r).onclick = () => this.exportPng();
    const del = $('#ws-delete', r);
    if (del) del.onclick = () => this.remove();
    $('#ws-name', r).oninput = (e) => { this.s.name = e.target.value; };
    $('#ws-race', r).oninput = (e) => { this.s.race = e.target.value; };
    $('#ws-class', r).oninput = (e) => { this.s.class = e.target.value; };
    $('#ws-size', r).onchange = (e) => { this.s.size = e.target.value; this.refresh(); };
    const resize = () => this.resize(+$('#ws-w', r).value, +$('#ws-h', r).value);
    $('#ws-w', r).onchange = resize;
    $('#ws-h', r).onchange = resize;
    $('#ws-side', r).onclick = (e) => { const b = e.target.closest('[data-v]'); if (b) { this.commitShape(); this.commitFloat(); this.sel = null; this.side = b.dataset.v; this.renderToolbar(); this.draw(); } };
    r.querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => { this.setTool(b.dataset.tool); }));
    $('#ws-mirror', r).onclick = () => { this.mirrorDraw = !this.mirrorDraw; this.renderToolbar(); this.draw(); };
    $('#ws-axis', r).onclick = () => { this.settingAxis = !this.settingAxis; this.renderToolbar(); this.draw(); if (this.settingAxis) noteToast('Click the canvas where the mirror line should go'); };
    $('#ws-axis', r).oncontextmenu = (e) => { e.preventDefault(); this.mirrorAxis = null; this.settingAxis = false; this.renderToolbar(); this.draw(); noteToast('Mirror line back in the centre'); };
    $('#ws-flip', r).onclick = () => this.flipSel();
    $('#ws-autooutline', r).onclick = () => { this.commitShape(); this.commitFloat(); this.autoOutline(); };
    $('#ws-outline-menu', r).onchange = (e) => {
      if (e.target.name === 'ol-style') this.outlineOpts.style = e.target.value;
      if (e.target.id === 'ol-both') this.outlineOpts.both = e.target.checked;
      if (e.target.id === 'ol-flat') this.outlineOpts.flat = e.target.checked;
    };
    $('#ws-size', r).onclick = (e) => { const b = e.target.closest('[data-size]'); if (b) { this.brush = +b.dataset.size; this.renderToolbar(); this.draw(); } };
    $('#ws-shapefill', r).onclick = (e) => { const b = e.target.closest('[data-fill]'); if (b) { this.shapeFill = b.dataset.fill === '1'; this.renderToolbar(); this.draw(); } };
    $('#ws-shadedir', r).onclick = (e) => { const b = e.target.closest('[data-shade]'); if (b) { this.shadeDir = +b.dataset.shade; this.renderToolbar(); } };
    $('#ws-shape-ok', r).onclick = () => this.commitShape();
    $('#ws-mode', r).onclick = (e) => { const b = e.target.closest('[data-v]'); if (b) this.setMode(b.dataset.v); };
    $('#ws-depthbar', r).onclick = (e) => {
      const b = e.target.closest('[data-depth]');
      if (b) { this.depth = b.dataset.depth; if (this.tool === 'eraser' || this.tool === 'picker') this.setTool(this.lastTool || 'pencil'); this.renderToolbar(); }
    };
    const setAll = (v) => {
      this.snapshot();
      const art = this.grids[this.side], d = this.grids[`${this.side}Lift`];
      for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) d[y][x] = v === '.' || art[y][x] === '.' ? '.' : v;
      this.refresh();
    };
    $('#ws-depth-flat', r).onclick = () => setAll('0');
    $('#ws-depth-auto', r).onclick = () => setAll('.');
    $('#ws-copy', r).onclick = () => this.copySel();
    $('#ws-paste', r).onclick = () => this.pasteClip();
    $('#ws-drop', r).onclick = () => this.commitFloat();
    $('#ws-onion', r).onclick = () => { this.onion = !this.onion; this.renderToolbar(); this.draw(); };
    $('#ws-gridbtn', r).onclick = () => { this.grid = !this.grid; this.renderToolbar(); this.draw(); };
    $('#ws-silhouette', r).onclick = () => { this.snapshot(); this.copySilhouette(); this.refresh(); };
    $('#ws-autoback', r).onclick = () => { this.snapshot(); this.autoBack(); this.side = 'back'; this.renderToolbar(); this.refresh(); };
    $('#ws-colors', r).onclick = (e) => {
      const b = e.target.closest('[data-v]');
      if (!b) return;
      if (b.dataset.v === 'original') {
        if (!this.s.parts.some((pp) => pp.src)) { alertToast('Original colours come from an imported PNG'); return; }
        this.colorView = 'original';
      } else {
        this.snapshot();
        this.reduceColors(+b.dataset.v);
        this.colorView = 'filament';
      }
      this.renderColorView();
      this.refresh();
    };
    $('#ws-copyfront', r).onclick = () => {
      this.snapshot();
      this.grids.back = this.grids.front.map((row) => row.slice().reverse());
      this.side = 'back';
      this.renderToolbar();
      this.refresh();
    };
    r.querySelectorAll('[data-shift]').forEach((b) => (b.onclick = () => { const [dx, dy] = b.dataset.shift.split(',').map(Number); this.shift(dx, dy); }));
    $('#ws-undo', r).onclick = () => this.undo();
    $('#ws-redo', r).onclick = () => this.redo();
    $('#ws-zoomin', r).onclick = () => { this.zoom = Math.min(32, this.zoom + 2); this.draw(); };
    $('#ws-zoomout', r).onclick = () => { this.zoom = Math.max(4, this.zoom - 2); this.draw(); };
    $('#ws-views', r).onclick = (e) => { const b = e.target.closest('[data-view]'); if (b) this.viewer.view(b.dataset.view); };

    $('#ws-parts', r).onclick = (e) => { const el = e.target.closest('[data-key]'); if (el) { this.part = el.dataset.key; if (this.tool === 'eraser' || this.tool === 'picker') this.tool = 'pencil'; this.renderParts(); this.renderToolbar(); } };
    $('#ws-add-part', r).onclick = () => this.addPart();
    $('#ws-part-edit', r).oninput = (e) => this.editPart(e);
    $('#ws-part-edit', r).onchange = (e) => this.editPart(e);
    $('#ws-part-edit', r).onclick = (e) => {
      if (e.target.id === 'wp-delete') this.deletePart();
      const b = e.target.closest('[data-part-slot]');
      if (b) { const p = this.partByKey(this.part); if (p) { this.snapshot(); p.slot = +b.dataset.partSlot; this.renderParts(); this.refresh(); } }
    };
    $('#ws-slots', r).onchange = (e) => {
      const sel = e.target.closest('[data-slot]');
      if (!sel) return;
      this.snapshot();
      this.s.slots[+sel.dataset.slot] = sel.value;
      this.renderParts();
      this.refresh();
    };

    let importSide = 'front';
    r.querySelectorAll('[data-import]').forEach((b) => (b.onclick = () => { importSide = b.dataset.import; $('#ws-file', r).click(); }));
    $('#ws-file', r).onchange = (e) => { const f = e.target.files[0]; if (f) this.importPng(f, importSide); e.target.value = ''; };

    // painting
    let painting = false, start = null, before = null;
    const cell = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      return [Math.floor((e.clientX - rect.left) / this.zoom), Math.floor((e.clientY - rect.top) / this.zoom)];
    };
    // eyedropper: take the colour under the cursor (on an empty pixel with Ghost on, from the other side behind it)
    const pick = (x, y) => {
      if (this.mode === 'depth') {
        if (this.grids[this.side][y][x] === '.') return false;
        this.depth = String(this.depthAt(x, y));
        if (this.tool === 'picker') this.tool = this.lastTool || 'pencil';
        this.renderToolbar();
        return true;
      }
      let k = this.grids[this.side][y][x];
      if (k === '.' && this.onion) k = this.grids[this.side === 'front' ? 'back' : 'front'][y][this.w - 1 - x];
      if (k === '.') return false;
      this.part = k;
      if (this.tool === 'picker') this.tool = this.lastTool || 'pencil';
      this.renderParts();
      this.renderToolbar();
      return true;
    };
    let selecting = null, dragging = null, shaping = null;
    this.canvas.onpointerdown = (e) => {
      const [x, y] = cell(e);
      // place the mirror line (after Set mirror line, or Shift+click): on a column or between two
      if (this.settingAxis || (e.shiftKey && this.tool !== 'select')) {
        const rect = this.canvas.getBoundingClientRect();
        const fx = (e.clientX - rect.left) / this.zoom;
        this.mirrorAxis = Math.max(0, Math.min(this.w - 1, Math.round(fx * 2) / 2 - 0.5));
        this.settingAxis = false;
        this.mirrorDraw = true;
        this.renderToolbar();
        this.draw();
        return;
      }
      if (this.tool === 'rect' || this.tool === 'ellipse') {
        this.canvas.setPointerCapture(e.pointerId);
        const rect = this.canvas.getBoundingClientRect();
        const fx = (e.clientX - rect.left) / this.zoom, fy = (e.clientY - rect.top) / this.zoom;
        if (this.shape) {
          const tol = Math.max(0.6, 8 / this.zoom);
          const hd = this.shapeHandles().find((q) => Math.abs(q.x - fx) <= tol && Math.abs(q.y - fy) <= tol);
          const b = this.shapeBox();
          if (hd) { this.shape = { ...this.shape, ...b }; shaping = { mode: 'resize', i: hd.i, j: hd.j }; return; }
          if (fx >= b.x0 && fx <= b.x1 + 1 && fy >= b.y0 && fy <= b.y1 + 1) { shaping = { mode: 'move', ox: x, oy: y, start: { ...b } }; return; }
          this.commitShape();
        }
        const cx = Math.max(0, Math.min(this.w - 1, x)), cy = Math.max(0, Math.min(this.h - 1, y));
        this.shape = { kind: this.tool, x0: cx, y0: cy, x1: cx, y1: cy, ch: e.button === 2 || this.tool === 'eraser' ? '.' : this.part };
        shaping = { mode: 'draw', sx: cx, sy: cy };
        this.renderToolbar();
        this.draw();
        return;
      }
      if (this.tool === 'select') {
        this.canvas.setPointerCapture(e.pointerId);
        if (this.inSel(x, y)) {
          if (!this.float) this.float = this.liftCopy();      // drag a copy; the original stays where it is
          if (this.float) dragging = { ox: x - this.float.x, oy: y - this.float.y };
          return;
        }
        this.commitFloat();
        selecting = [Math.max(0, Math.min(this.w - 1, x)), Math.max(0, Math.min(this.h - 1, y))];
        this.sel = { x0: selecting[0], y0: selecting[1], x1: selecting[0], y1: selecting[1] };
        this.draw();
        return;
      }
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
      // Alt+click or middle click picks with any tool; the Eyedropper tool picks on a normal click
      if (e.altKey || e.button === 1 || this.tool === 'picker') { e.preventDefault(); pick(x, y); return; }
      const erase = e.button === 2 || this.tool === 'eraser';
      this.snapshot();
      if (this.tool === 'fill') { this.fill(x, y, erase ? '.' : this.part); this.refresh(); return; }
      painting = true;
      this._shaded = new Set();
      start = [x, y];
      before = this.layer().map((row) => row.slice());
      this.canvas.setPointerCapture(e.pointerId);
      this.paintAt(x, y, erase ? '.' : this.part);
      this._erase = erase;
      this.draw();
    };
    this.canvas.onpointermove = (e) => {
      const [x, y] = cell(e);
      $('#ws-pos', r).textContent = x >= 0 && y >= 0 && x < this.w && y < this.h ? `x ${x}  y ${y}  ${this.partByKey(this.grids[this.side][y][x])?.label || 'empty'}` : '–';
      if (shaping && this.shape) {
        const cx = Math.max(0, Math.min(this.w - 1, x)), cy = Math.max(0, Math.min(this.h - 1, y));
        const sh = this.shape;
        if (shaping.mode === 'draw') {
          let ex = cx, ey = cy;
          if (e.shiftKey) {                                  // perfect square / circle
            const d = Math.max(Math.abs(ex - shaping.sx), Math.abs(ey - shaping.sy));
            ex = shaping.sx + Math.sign(ex - shaping.sx || 1) * d;
            ey = shaping.sy + Math.sign(ey - shaping.sy || 1) * d;
          }
          Object.assign(sh, { x0: shaping.sx, y0: shaping.sy, x1: ex, y1: ey });
        } else if (shaping.mode === 'move') {
          const b = shaping.start, w = b.x1 - b.x0, h = b.y1 - b.y0;
          const nx = Math.max(-w, Math.min(this.w - 1, b.x0 + x - shaping.ox)), ny = Math.max(-h, Math.min(this.h - 1, b.y0 + y - shaping.oy));
          Object.assign(sh, { x0: nx, y0: ny, x1: nx + w, y1: ny + h });
        } else {
          if (shaping.i === 0) sh.x0 = Math.min(cx, sh.x1);
          if (shaping.i === 2) sh.x1 = Math.max(cx, sh.x0);
          if (shaping.j === 0) sh.y0 = Math.min(cy, sh.y1);
          if (shaping.j === 2) sh.y1 = Math.max(cy, sh.y0);
        }
        this.draw();
        return;
      }
      if (selecting) {
        const cx = Math.max(0, Math.min(this.w - 1, x)), cy = Math.max(0, Math.min(this.h - 1, y));
        this.sel = { x0: Math.min(selecting[0], cx), y0: Math.min(selecting[1], cy), x1: Math.max(selecting[0], cx), y1: Math.max(selecting[1], cy) };
        this.draw();
        return;
      }
      if (dragging && this.float) {
        this.float.x = x - dragging.ox;
        this.float.y = y - dragging.oy;
        this.draw();
        return;
      }
      if (!painting) return;
      const ch = this._erase ? '.' : this.part;
      if (this.tool === 'line') {
        if (this.mode === 'depth') this.grids[`${this.side}Lift`] = before.map((row) => row.slice());
        else this.grids[this.side] = before.map((row) => row.slice());
        this.line(start[0], start[1], x, y, ch);
      } else {
        this.line(this._last?.[0] ?? x, this._last?.[1] ?? y, x, y, ch);
      }
      this._last = [x, y];
      this.draw();
    };
    this.canvas.onpointerup = () => {
      shaping = null;
      selecting = null;
      dragging = null;
      if (painting) { painting = false; this._last = null; this.refresh(); }
    };
    this.canvas.oncontextmenu = (e) => e.preventDefault();
  }

  // ------------------------------------------------------------ editing ops
  // ---- selection: box select, lift a copy, drag it, flip it, put it down
  inSel(x, y) {
    const b = this.float ? { x0: this.float.x, y0: this.float.y, x1: this.float.x + this.float.w - 1, y1: this.float.y + this.float.h - 1 } : this.sel;
    return !!b && x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;
  }
  liftCopy() {
    const b = this.sel;
    if (!b) return null;
    const g = this.grids[this.side], px = [];
    for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) if (g[y]?.[x] && g[y][x] !== '.') px.push([x - b.x0, y - b.y0, g[y][x]]);
    return { x: b.x0, y: b.y0, w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1, px };
  }
  commitFloat() {
    const f = this.float;
    if (!f) return;
    this.snapshot();
    const g = this.grids[this.side];
    for (const [dx, dy, k] of f.px) {
      const x = f.x + dx, y = f.y + dy;
      if (x >= 0 && y >= 0 && x < this.w && y < this.h) g[y][x] = k;
    }
    this.sel = { x0: Math.max(0, f.x), y0: Math.max(0, f.y), x1: Math.min(this.w - 1, f.x + f.w - 1), y1: Math.min(this.h - 1, f.y + f.h - 1) };
    this.float = null;
    this.refresh();
  }
  flipSel() {
    if (!this.float) this.float = this.liftCopy();
    if (!this.float) return;
    const f = this.float;
    f.px = f.px.map(([dx, dy, k]) => [f.w - 1 - dx, dy, k]);
    this.draw();
  }
  copySel() {
    const c = this.float || this.liftCopy();
    if (c) { this.clip = { w: c.w, h: c.h, px: c.px.map((q) => q.slice()) }; noteToast('Copied - Ctrl+V pastes it (on either side)'); }
  }
  pasteClip() {
    if (!this.clip) return;
    this.commitFloat();
    const at = this.sel || { x0: 1, y0: 1 };
    this.float = { x: at.x0, y: at.y0, w: this.clip.w, h: this.clip.h, px: this.clip.px.map((q) => q.slice()) };
    this.setTool('select');
    this.draw();
  }
  clearSel() {
    this.float = null;
    this.sel = null;
    this.draw();
  }

  // ---- shapes: drawn by dragging, then moved / resized with handles until placed
  shapeBox(sh = this.shape) {
    return { x0: Math.min(sh.x0, sh.x1), y0: Math.min(sh.y0, sh.y1), x1: Math.max(sh.x0, sh.x1), y1: Math.max(sh.y0, sh.y1) };
  }
  shapePixels(sh = this.shape) {
    const b = this.shapeBox(sh), out = [];
    const W = b.x1 - b.x0 + 1, H = b.y1 - b.y0 + 1, t = Math.max(1, this.brush | 0);
    const inside = (x, y) => {
      if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) return false;
      if (sh.kind === 'rect') return true;
      const cx = (b.x0 + b.x1 + 1) / 2, cy = (b.y0 + b.y1 + 1) / 2, rx = W / 2, ry = H / 2;
      return ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1.0001;
    };
    for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) {
      if (!inside(x, y)) continue;
      if (this.shapeFill) { out.push([x, y]); continue; }
      // outline: within `t` pixels of the edge
      let edge = false;
      for (let d = 1; d <= t && !edge; d++) edge = !inside(x + d, y) || !inside(x - d, y) || !inside(x, y + d) || !inside(x, y - d);
      if (edge) out.push([x, y]);
    }
    return out;
  }
  shapeHandles() {
    const b = this.shapeBox();
    const xs = [b.x0, (b.x0 + b.x1 + 1) / 2, b.x1 + 1], ys = [b.y0, (b.y0 + b.y1 + 1) / 2, b.y1 + 1];
    const out = [];
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) if (i !== 1 || j !== 1) out.push({ i, j, x: xs[i], y: ys[j] });
    return out;
  }
  commitShape() {
    if (!this.shape) return;
    this.snapshot();
    const saved = this.brush;
    this.brush = 1;                                   // the outline thickness is already in the pixels
    for (const [x, y] of this.shapePixels()) this.paintPx(x, y, this.shape.ch);
    this.brush = saved;
    this.shape = null;
    this.renderToolbar();
    this.refresh();
  }

  // the mirrored column for mirror draw (around the mirror line)
  mirrorX(x) {
    const axis = this.mirrorAxis ?? (this.w - 1) / 2;
    return Math.round(2 * axis - x);
  }
  // the layer the brush writes to: the art, or the depth map in depth mode
  layer() { return this.mode === 'depth' ? this.grids[`${this.side}Lift`] : this.grids[this.side]; }
  // paint with the current brush size (a square of brush x brush pixels)
  paintAt(x, y, ch) {
    const n = this.brush | 0 || 1;
    if (n === 1) return this.paintPx(x, y, ch);
    const o = Math.floor((n - 1) / 2);
    for (let dy = 0; dy < n; dy++) for (let dx = 0; dx < n; dx++) this.paintPx(x - o + dx, y - o + dy, ch);
  }
  // the next darker / lighter colour that this sprite already uses (for the shading brush)
  shadeKey(k) {
    if (k === '.') return k;
    const lum = (p) => lab(this.shownHex(p))[0];
    const cur = this.partByKey(k);
    if (!cur) return k;
    const L = lum(cur);
    const used = new Set();
    for (const side of ['front', 'back']) for (const row of this.grids[side]) for (const c of row) used.add(c);
    let best = null;
    for (const p of this.s.parts) {
      if (p.key === k || !used.has(p.key)) continue;
      const d = (lum(p) - L) * this.shadeDir;
      if (d > 1 && (!best || d < best.d)) best = { d, key: p.key };
    }
    return best ? best.key : k;
  }
  paintPx(x, y, ch) {
    if (this.tool === 'shade' && this.mode !== 'depth' && ch !== '.') {
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
      const g = this.grids[this.side];
      if (this._shaded?.has(y * this.w + x)) return;      // once per stroke, so dragging doesn't run to black
      this._shaded?.add(y * this.w + x);
      g[y][x] = this.shadeKey(g[y][x]);
      if (this.mirrorDraw) { const mx = this.mirrorX(x); if (mx >= 0 && mx < this.w && !this._shaded?.has(y * this.w + mx)) { this._shaded?.add(y * this.w + mx); g[y][mx] = this.shadeKey(g[y][mx]); } }
      return;
    }
    if (this.mode === 'depth') {
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
      const art = this.grids[this.side], d = this.layer(), v = ch === '.' ? '.' : this.depth;
      if (art[y][x] !== '.') d[y][x] = v;
      if (this.mirrorDraw) { const mx = this.mirrorX(x); if (mx >= 0 && mx < this.w && art[y][mx] !== '.') d[y][mx] = v; }
      return;
    }
    const g = this.grids[this.side];
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    g[y][x] = ch;
    if (this.mirrorDraw) { const mx = this.mirrorX(x); if (mx >= 0 && mx < this.w) g[y][mx] = ch; }
  }
  line(x0, y0, x1, y1, ch) {
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.paintAt(x0, y0, ch);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  fill(x, y, ch) {
    if (this.mode === 'depth') {
      // depth fill: the whole same-colour area under the click (click the shield to raise it)
      const art = this.grids[this.side], d = this.layer(), v = ch === '.' ? '.' : this.depth, k = art[y][x];
      if (k === '.') return;
      const seen = new Set(), stack = [[x, y]];
      while (stack.length) {
        const [cx, cy] = stack.pop();
        const id = cy * this.w + cx;
        if (cx < 0 || cy < 0 || cx >= this.w || cy >= this.h || seen.has(id) || art[cy][cx] !== k) continue;
        seen.add(id);
        d[cy][cx] = v;
        if (this.mirrorDraw) { const mx = this.mirrorX(cx); if (mx >= 0 && mx < this.w && art[cy][mx] !== '.') d[cy][mx] = v; }
        stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
      }
      return;
    }
    const g = this.grids[this.side];
    const target = g[y][x];
    if (target === ch) return;
    const stack = [[x, y]];
    while (stack.length) {
      const [cx, cy] = stack.pop();
      if (cx < 0 || cy < 0 || cx >= this.w || cy >= this.h || g[cy][cx] !== target) continue;
      g[cy][cx] = ch;
      if (this.mirrorDraw) { const mx = this.mirrorX(cx); if (mx >= 0 && mx < this.w) g[cy][mx] = ch; }
      stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
  }
  shift(dx, dy) {
    this.snapshot();
    for (const side of ['front', 'back', 'frontLift', 'backLift']) {
      const ddx = side.startsWith('back') ? -dx : dx;
      const g = this.grids[side];
      this.grids[side] = Array.from({ length: this.h }, (_, y) => Array.from({ length: this.w }, (_, x) => g?.[y - dy]?.[x - ddx] ?? '.'));
    }
    this.refresh();
  }
  resize(w, h) {
    w = Math.max(8, Math.min(96, w | 0));
    h = Math.max(8, Math.min(128, h | 0));
    if (w === this.w && h === this.h) return;
    this.snapshot();
    const ox = Math.floor((w - this.w) / 2), oy = h - this.h; // keep feet on the bottom, centred
    for (const side of ['front', 'back', 'frontLift', 'backLift']) {
      const g = this.grids[side];
      this.grids[side] = Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => g?.[y - oy]?.[x - ox] ?? '.'));
    }
    this.s.width = w;
    this.s.height = h;
    this.refresh();
  }
  nextKey() { return [...KEYS].find((k) => !this.s.parts.some((p) => p.key === k)); }
  addPart(slot = 2, label = null) {
    const key = this.nextKey();
    if (!key) return null;
    this.snapshot();
    let n = this.s.parts.length;
    let id;
    do { id = `part_${n++}`; } while (this.s.parts.some((p) => p.id === id));
    const p = { id, key, label: label || `Part ${n}`, slot };
    this.s.parts.push(p);
    this.part = key;
    this.renderParts();
    return p;
  }
  editPart(e) {
    const p = this.partByKey(this.part);
    if (!p) return;
    if (e.target.id === 'wp-label') { p.label = e.target.value; const slug = e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''); if (slug && !this.s.parts.some((q) => q !== p && q.id === slug)) p.id = slug; }

    if (e.target.id === 'wp-lift') { p.liftFront = +e.target.value; if (!p.liftFront) delete p.liftFront; }
    if (e.target.id === 'wp-group') p.group = e.target.value || undefined;
    if (e.type === 'change') { this.renderParts(); this.refresh(); }
    else this.draw();
  }
  deletePart() {
    const p = this.partByKey(this.part);
    if (!p || p.id === 'outline') return;
    this.snapshot();
    for (const side of ['front', 'back']) for (const row of this.grids[side]) for (let x = 0; x < row.length; x++) if (row[x] === p.key) row[x] = '#';
    this.s.parts = this.s.parts.filter((q) => q !== p);
    this.part = '#';
    this.renderParts();
    this.refresh();
  }

  async importPng(file, side) {
    const img = await createImageBitmap(file);
    if (img.width > 96 || img.height > 128) { alertToast('That image is too big - max 96 × 128 px'); return; }
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const data = g.getImageData(0, 0, img.width, img.height).data;
    this.snapshot();
    if (img.width !== this.w || img.height !== this.h) {
      this.s.width = img.width; this.s.height = img.height;
      this.grids.front = toGrid(null, img.width, img.height);
      this.grids.back = toGrid(null, img.width, img.height);
    }
    this.grids[`${side}Lift`] = toGrid(null, img.width, img.height);   // a new picture starts on auto depth
    // Unique colours -> parts. Every colour keeps its own part (and remembers it as `src`) so the picture can
    // be shown as it is; the filaments it prints with are picked from them afterwards (4 or 8).
    const colors = new Map();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const hex = `#${[data[i], data[i + 1], data[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      colors.set(hex, (colors.get(hex) || 0) + 1);
    }
    if (!colors.size) { alertToast('That picture is empty (fully transparent)'); return; }
    const darkest = [...colors.keys()].sort((a, b) => lab(a)[0] - lab(b)[0])[0];
    // only a near-black colour is the picture's outline; otherwise the outline stays charcoal (for Auto outline)
    const hasOutline = lab(darkest)[0] < 28;
    const outline = this.s.parts.find((p) => p.id === 'outline');
    if (outline) outline.src = hasOutline ? darkest : '#232325';
    const keyFor = new Map(hasOutline ? [[darkest, '#']] : []);
    for (const hex of [...colors.keys()].sort((a, b) => colors.get(b) - colors.get(a))) {
      if (keyFor.has(hex)) continue;
      // near-identical shades (anti-aliasing noise) share a part
      let match = this.s.parts.find((p) => p.src && p.id !== 'outline' && deltaE(p.src, hex) < 3)
        || (outline && hasOutline && deltaE(darkest, hex) < 3 ? outline : null);
      if (!match) {
        const nm = FILAMENTS.find((f) => deltaE(f.hex, hex) < 10);
        match = this.addPart(0, nm ? nm.name : `Colour ${hex.toUpperCase()}`);
        if (!match) { alertToast('That picture has too many colours - the rest were merged'); break; }
        match.src = hex;
      }
      keyFor.set(hex, match.key);
    }
    const nearestKey = (hex) => {
      let best = '#', bd = Infinity;
      for (const [h, k] of keyFor) { const d = deltaE(h, hex); if (d < bd) { bd = d; best = k; } }
      return best;
    };
    const grid = this.grids[side];
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * 4;
      let ch = '.';
      if (data[i + 3] >= 128) {
        const hex = `#${[data[i], data[i + 1], data[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
        ch = keyFor.get(hex) || nearestKey(hex);
      }
      grid[y][x] = ch;
    }
    // starter parts of a new sprite that the picture didn't use
    const used = new Set();
    for (const sd of ['front', 'back']) for (const row of this.grids[sd]) for (const ch of row) used.add(ch);
    this.s.parts = this.s.parts.filter((p) => p.id === 'outline' || p.src || used.has(p.key));
    this.reduceColors(this.s.slots.length > 4 ? 8 : 4);
    const madeBack = side === 'front' && this.grids.back.every((row) => row.every((c2) => c2 === '.' || c2 === '#'));
    if (madeBack) this.autoBack();
    this.colorView = 'original';
    this.renderColorView();
    // show the generated back first, so it can be touched up straight away
    this.side = madeBack ? 'back' : side;
    if (madeBack) noteToast('Back made automatically - touch it up with the pencil, or press Auto back to redo it. Ghost shows the front behind it.');
    this.renderParts();
    this.renderToolbar();
    this.refresh(true);
  }

  // ------------------------------------------------------------ drawing
  draw() {
    const z = this.zoom, w = this.w, h = this.h;
    this.canvas.width = w * z;
    this.canvas.height = h * z;
    const g = this.ctx;
    // checker background
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      g.fillStyle = (x + y) % 2 ? '#1d1a23' : '#221e29';
      g.fillRect(x * z, y * z, z, z);
    }
    g.fillStyle = 'rgba(255,166,43,0.08)';
    g.fillRect(Math.floor(w / 2) * z - 1, 0, 2, h * z);
    const hexOf = new Map(this.s.parts.map((p) => [p.key, this.shownHex(p)]));
    if (this.onion) {
      const other = this.grids[this.side === 'front' ? 'back' : 'front'];
      g.globalAlpha = 0.18;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const k = other[y][w - 1 - x];
        if (k !== '.' && this.grids[this.side][y][x] === '.') { g.fillStyle = hexOf.get(k) || '#f0f'; g.fillRect(x * z, y * z, z, z); }
      }
      g.globalAlpha = 1;
    }
    const grid = this.grids[this.side];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = grid[y][x];
      if (k === '.') continue;
      g.fillStyle = hexOf.get(k) || '#ff00ff';
      g.fillRect(x * z, y * z, z, z);
    }
    // depth view: dark = flat, warm = popping out, numbers where painted by hand
    if (this.mode === 'depth') {
      const lift = this.grids[`${this.side}Lift`];
      const tint = ['rgba(5,10,14,0.62)', 'rgba(5,10,14,0.25)', 'rgba(255,176,46,0.22)', 'rgba(255,176,46,0.42)', 'rgba(255,176,46,0.6)'];
      g.font = `700 ${Math.max(8, Math.floor(z * 0.55))}px Inter, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (grid[y][x] === '.') continue;
        const lv = Math.min(4, this.depthAt(x, y));
        g.fillStyle = tint[lv];
        g.fillRect(x * z, y * z, z, z);
        if (z >= 12 && lift?.[y]?.[x] && lift[y][x] !== '.') {
          g.fillStyle = lv >= 2 ? '#2b1700' : '#f7f0e4';
          g.fillText(lift[y][x], x * z + z / 2, y * z + z / 2 + 0.5);
        }
      }
    }
    // a live shape: its pixels, its box and 8 handles
    if (this.shape) {
      g.fillStyle = this.mode === 'depth' ? 'rgba(255,176,46,0.7)' : (hexOf.get(this.shape.ch) || '#ff00ff');
      for (const [x, y] of this.shapePixels()) g.fillRect(x * z, y * z, z, z);
      const b = this.shapeBox();
      g.save();
      g.setLineDash([4, 3]);
      g.strokeStyle = '#3dd6b5';
      g.lineWidth = 1.5;
      g.strokeRect(b.x0 * z + 0.5, b.y0 * z + 0.5, (b.x1 - b.x0 + 1) * z - 1, (b.y1 - b.y0 + 1) * z - 1);
      g.setLineDash([]);
      const hs = Math.max(7, Math.min(12, z * 0.7));
      for (const hd of this.shapeHandles()) {
        g.fillStyle = '#0c1318';
        g.fillRect(hd.x * z - hs / 2, hd.y * z - hs / 2, hs, hs);
        g.strokeStyle = '#3dd6b5';
        g.lineWidth = 2;
        g.strokeRect(hd.x * z - hs / 2, hd.y * z - hs / 2, hs, hs);
      }
      g.restore();
    }
    // the lifted copy, the selection box and the mirror line
    if (this.float) {
      for (const [dx, dy, k] of this.float.px) {
        g.fillStyle = hexOf.get(k) || '#ff00ff';
        g.fillRect((this.float.x + dx) * z, (this.float.y + dy) * z, z, z);
      }
    }
    const box = this.float ? { x0: this.float.x, y0: this.float.y, x1: this.float.x + this.float.w - 1, y1: this.float.y + this.float.h - 1 } : this.sel;
    if (box) {
      g.save();
      g.lineWidth = 2;
      g.setLineDash([5, 4]);
      g.strokeStyle = '#000';
      g.strokeRect(box.x0 * z + 1, box.y0 * z + 1, (box.x1 - box.x0 + 1) * z - 2, (box.y1 - box.y0 + 1) * z - 2);
      g.lineDashOffset = 5;
      g.strokeStyle = this.float ? '#ffb02e' : '#fff';
      g.strokeRect(box.x0 * z + 1, box.y0 * z + 1, (box.x1 - box.x0 + 1) * z - 2, (box.y1 - box.y0 + 1) * z - 2);
      g.restore();
    }
    if (this.mirrorDraw || this.settingAxis) {
      const ax = ((this.mirrorAxis ?? (w - 1) / 2) + 0.5) * z;
      g.fillStyle = 'rgba(61, 214, 181, 0.85)';
      g.fillRect(ax - 1, 0, 2, h * z);
    }
    if (this.grid && z >= 8) {
      g.strokeStyle = 'rgba(255,255,255,0.06)';
      g.lineWidth = 1;
      g.beginPath();
      for (let x = 0; x <= w; x++) { g.moveTo(x * z + 0.5, 0); g.lineTo(x * z + 0.5, h * z); }
      for (let y = 0; y <= h; y++) { g.moveTo(0, y * z + 0.5); g.lineTo(w * z, y * z + 0.5); }
      g.stroke();
    }
  }

  refresh(reframe = false) {
    this.draw();
    this.renderParts();
    clearTimeout(this._t);
    this._t = setTimeout(() => {
      const sprite = this.toSprite();
      try {
        const colors = defaultColors(sprite);
        if (this.colorView === 'original') for (const pp of this.s.parts) if (pp.src) colors[pp.id] = pp.src;
        // show back depth too when some is painted (the app prints it with Back raised)
        const mini = assembleMini({ sprite, colors, build: { size: sprite.size || 'medium', backLifts: !!sprite.backLift }, base: { style: 'stepped' } });
        this.viewer.setMini(mini, { keepCamera: !reframe });
        const checks = [];
        if (!mini) checks.push('Draw something to see it in 3D.');
        else {
          const d = mini.vox.dims;
          checks.push(`✓ ${d.widthMm.toFixed(1)} × ${d.heightMm.toFixed(1)} mm figure, ${mini.usedHexes().length} colors`);
          if (mini.vox.patchedPixels) checks.push(`${mini.vox.patchedPixels} outline px added so it prints without supports`);
          let mismatch = 0;
          for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
            if ((this.grids.front[y][x] !== '.') !== (this.grids.back[y][this.w - 1 - x] !== '.')) mismatch++;
          }
          if (mismatch) checks.push(`⚠ Front and back silhouettes differ by ${mismatch} px (Match silhouette fixes it)`);
        }
        $('#ws-checks', this.root).innerHTML = checks.map((c) => `<p class="${c.startsWith('⚠') ? 'ws-warn' : 'hint'}">${esc(c)}</p>`).join('');
        $('#ws-info', this.root).textContent = `${this.w} × ${this.h} px · ${this.side}`;
      } catch (e) {
        console.error(e);
      }
    }, reframe ? 0 : 120);
  }

  // ------------------------------------------------------------ io
  async save() {
    const sprite = this.toSprite();
    sprite.id = sprite.id && this.opts.isCustom ? sprite.id : (sprite.name || 'my-sprite').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const j = await this.opts.store.save(sprite);
    if (!j.ok) { alertToast(j.error || 'Save failed'); return; }
    sprite.id = j.id;
    this.close();
    this.opts.onSaved?.(sprite);
  }
  async remove() {
    if (!this.opts.isCustom) return;
    const ok = await this.opts.store.remove(this.s.id);
    if (!ok) { alertToast('Delete failed'); return; }
    this.close();
    this.opts.onDeleted?.();
  }
  download() {
    const sprite = this.toSprite();
    const blob = new Blob([JSON.stringify(sprite, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(sprite.name || 'sprite').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
  }
  exportPng() {
    const sc = 1;
    const c = document.createElement('canvas');
    c.width = (this.w * 2 + 1) * sc; c.height = this.h * sc;
    const g = c.getContext('2d');
    const hexOf = new Map(this.s.parts.map((p) => [p.key, resolveColor(p.color).hex]));
    ['front', 'back'].forEach((side, i) => {
      const grid = this.grids[side];
      for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
        const k = grid[y][x];
        if (k === '.') continue;
        g.fillStyle = hexOf.get(k);
        g.fillRect((x + i * (this.w + 1)) * sc, y * sc, sc, sc);
      }
    });
    c.toBlob((blob) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${(this.s.name || 'sprite').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-front-back.png`;
      a.click();
    });
  }

  onKey(e) {
    if (e.target?.matches?.('input, select, textarea')) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); this.redo(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'c' && (this.sel || this.float)) { e.preventDefault(); this.copySel(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'v' && this.clip) { e.preventDefault(); this.pasteClip(); return; }
    if (e.key === 'Escape') {
      // Esc first drops a pending mirror-line click, then the selection; only then closes the workshop
      if (this.settingAxis) { this.settingAxis = false; this.renderToolbar(); this.draw(); return; }
      if (this.shape) { this.shape = null; this.renderToolbar(); this.draw(); return; }
      if (this.float || this.sel) { this.clearSel(); return; }
      this.close();
      return;
    }
    if (e.key === 'Enter' && this.shape) { e.preventDefault(); this.commitShape(); return; }
    if (e.key === 'Enter' && this.float) { e.preventDefault(); this.commitFloat(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.sel && !this.float) {
      e.preventDefault();
      this.snapshot();
      const b = this.sel;
      for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) this.grids[this.side][y][x] = '.';
      this.refresh();
      return;
    }
    if (k === 'h' && (this.float || this.sel)) { this.flipSel(); return; }
    if (k === '[' || k === ']') { this.brush = Math.max(1, Math.min(3, this.brush + (k === ']' ? 1 : -1))); this.renderToolbar(); this.draw(); return; }
    if (e.ctrlKey || e.metaKey) return;
    const tools = { b: 'pencil', e: 'eraser', g: 'fill', l: 'line', i: 'picker', s: 'select', r: 'rect', c: 'ellipse', h: 'shade' };
    if (tools[k]) this.setTool(tools[k]);
    if (k === 'm') { this.mirrorDraw = !this.mirrorDraw; this.renderToolbar(); }
    if (k === 'd' && !this.float && !this.sel) { this.setMode(this.mode === 'depth' ? 'colour' : 'depth'); return; }
    if (this.mode === 'depth' && /^[0-4]$/.test(e.key)) { this.depth = e.key; this.renderToolbar(); return; }
    if (k === 'o') { this.onion = !this.onion; this.renderToolbar(); this.draw(); }
    if (k === 'tab') { e.preventDefault(); this.commitFloat(); this.sel = null; this.side = this.side === 'front' ? 'back' : 'front'; this.renderToolbar(); this.draw(); }
  }

  close() {
    window.removeEventListener('keydown', this._key);
    this.viewer?.dispose();
    this.root.classList.add('hidden');
    this.root.innerHTML = '';
    if (ws === this) ws = null;
  }
}

function noteToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.remove('error');
  t.classList.add('show');
  clearTimeout(noteToast.t);
  noteToast.t = setTimeout(() => t.classList.remove('show'), 6500);
}

function alertToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show', 'error');
  setTimeout(() => t.classList.remove('show', 'error'), 4000);
}
