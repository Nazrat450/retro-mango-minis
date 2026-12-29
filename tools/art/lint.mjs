// Sprite linter: catches the pixel-art and style problems we have hit before.
// Inspired by pxl's `lint` (orphans, jaggies, colour counts) plus our own lessons
// (4 filaments, eyes, skin-slot misuse, floating feet, accidental faces).
//
//   node tools/art/lint.mjs [sprite-id ...]      (default: every base sprite)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = path.join(root, 'public', 'sprites', 'base');
const ids = process.argv.slice(2);
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && (!ids.length || ids.includes(f.replace('.json', ''))));

// Parts that are meant to be single pixels / tiny accents.
const TINY_OK = /eye|gem|rivet|buckle|clasp|sigil|star|shine|rune|tip|stud|button|ring|trim|edge|cuff|lace/i;

let total = 0;
for (const f of files) {
  const s = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const issues = [];
  const warn = (sev, msg) => issues.push({ sev, msg });
  const byKey = new Map(s.parts.map((p) => [p.key, p]));
  const slotOf = (k) => byKey.get(k)?.slot ?? 0;
  const W = s.width, H = s.height;

  // 1. Four filaments, max.
  if (!s.slots) warn('error', 'no 4-slot plan (`slots` + part `slot`)');
  else {
    if (s.slots.length > 4) warn('error', `${s.slots.length} slots - the printer holds 4`);
    for (const t of s.themes || []) if ((t.slots || []).length > 4) warn('error', `theme ${t.id} has ${t.slots.length} colors`);
  }

  // 2. Eyes: white outside on a light slot, dark iris, white must not match skin.
  const skinSlot = s.parts.find((p) => p.role === 'skin')?.slot;
  const ew = s.parts.find((p) => p.id === 'eye_white'), ec = s.parts.find((p) => p.id === 'eye_color');
  if (!ew || !ec) warn('error', 'missing eye_white / eye_color parts');
  else {
    if (ew.slot === skinSlot) warn('error', 'eye whites are on the skin slot -> black-dot eyes');
    if (ec.slot !== 0) warn('warn', 'iris not on the dark slot (reference style is white outside + dark inside)');
    for (const side of ['front']) {
      const rows = s[side];
      let pairs = 0;
      for (let y = 0; y < H; y++) for (let x = 0; x < W - 1; x++) {
        if ((rows[y][x] === ew.key && rows[y][x + 1] === ec.key) || (rows[y][x] === ec.key && rows[y][x + 1] === ew.key)) pairs++;
      }
      if (pairs < 2) warn('warn', `front has ${pairs} white+iris eye pairs (expected 2)`);
    }
  }

  // 3. Big areas on the skin slot read as bare skin (tunic/belt lesson).
  const area = {};
  for (const side of ['front', 'back']) for (const row of s[side]) for (const ch of row) if (ch !== '.') area[ch] = (area[ch] || 0) + 1;
  for (const p of s.parts) {
    if (p.role === 'skin' || p.slot !== skinSlot) continue;
    if ((area[p.key] || 0) > 60 && !/staff|bow|haft|shield_back|boots|shoes|quiver|bedroll|pouch|strap|belt|grip|hilt/i.test(p.id))
      warn('warn', `"${p.label}" (${area[p.key]} px) shares the skin color - may read as bare skin`);
  }

  // 4. Feet must not melt into the dark outline/base.
  {
    const rows = s.front;
    let bottom = -1;
    for (let y = H - 1; y >= 0 && bottom < 0; y--) if (/[^.]/.test(rows[y])) bottom = y;
    const feet = new Set();
    for (let y = bottom - 3; y <= bottom; y++) for (let x = 0; x < W; x++) { const k = rows[y]?.[x]; if (k && k !== '.' && k !== '#') feet.add(k); }
    const visible = [...feet].filter((k) => slotOf(k) !== 0 && !/staff|bow|haft|blade|string|hilt|crystal|cape|cloak|robe|trim/i.test(byKey.get(k)?.id || ''));
    if (!visible.length) warn('warn', 'feet/boots are all on the dark slot - the mini looks like it floats');
  }

  // 5. Orphan pixels: a single pixel of a part with no same-part neighbour (pxl: orphans).
  for (const side of ['front', 'back']) {
    const rows = s[side];
    const orphans = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const k = rows[y][x];
      if (k === '.' || k === '#') continue;
      const p = byKey.get(k);
      if (!p || TINY_OK.test(p.id) || TINY_OK.test(p.label || '')) continue;
      let same = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) if (rows[y + dy]?.[x + dx] === k) same++;
      if (!same) orphans.push(`${x},${y}`);
    }
    if (orphans.length > 3) warn('warn', `${side}: ${orphans.length} orphan pixels (${orphans.slice(0, 8).join(' ')})`);
  }

  // 6. Jaggies in 1 px dark lines: an L-shaped doubled corner inside a diagonal run.
  for (const side of ['front', 'back']) {
    const rows = s[side];
    const is = (x, y) => rows[y]?.[x] === '#';
    const solid = (x, y) => rows[y]?.[x] && rows[y][x] !== '.' ;
    let jag = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      if (!is(x, y)) continue;
      // interior line pixel whose neighbours are coloured on both sides
      const l = is(x - 1, y), r = is(x + 1, y), u = is(x, y - 1), d = is(x, y + 1);
      const corner = (l || r) && (u || d) && !(l && r) && !(u && d);
      if (!corner) continue;
      const dl = is(x - 1, y + 1) || is(x + 1, y + 1) || is(x - 1, y - 1) || is(x + 1, y - 1);
      if (dl && solid(x - 1, y) && solid(x + 1, y) && solid(x, y - 1) && solid(x, y + 1)) jag++;
    }
    if (jag > 6) warn('info', `${side}: ${jag} possible jaggies in interior dark lines`);
  }

  // 7. Accidental faces on the back of the head: two light dots on one row in the head.
  {
    const rows = s.back;
    let top = 0;
    while (top < H && !/[^.]/.test(rows[top])) top++;
    const lightKeys = new Set(s.parts.filter((p) => p.slot === 3 || p.slot === skinSlot).map((p) => p.key));
    for (let y = top + 2; y < top + 12 && y < H; y++) {
      const row = rows[y];
      const lights = [];
      for (let x = 8; x < W - 8; x++) if (lightKeys.has(row[x]) && !lightKeys.has(row[x - 1]) && !lightKeys.has(row[x + 1])) lights.push(x);
      const sym = lights.some((a) => lights.some((b) => b - a >= 3 && b - a <= 6 && Math.abs((a + b) / 2 - (W - 1) / 2) <= 1.5));
      if (sym) warn('warn', `back row ${y}: two isolated light dots - reads like eyes on the back of the head`);
    }
  }

  // 8. Front/back silhouettes (capes behind legs are fine; report the count).
  {
    let n = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((s.front[y][x] !== '.') !== (s.back[y][W - 1 - x] !== '.')) n++;
    if (n > 60) warn('info', `${n} px differ between front and mirrored back silhouettes`);
  }

  // 9. Near-duplicate filament colors inside a theme.
  for (const t of s.themes || []) {
    const sl = t.slots || [];
    if (new Set(sl).size < sl.length) warn('info', `theme ${t.id} repeats a filament`);
  }

  total += issues.filter((i) => i.sev !== 'info').length;
  console.log(`\n${s.id}: ${issues.length ? '' : 'clean'}`);
  for (const i of issues) console.log(`  [${i.sev}] ${i.msg}`);
}
console.log(total ? `\n${total} warning(s)/error(s)` : '\nAll sprites pass the lint.');
