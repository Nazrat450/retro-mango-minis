// Aseprite bridge for the sprite library.
//
//   node tools/aseprite.mjs export [id]   sprite JSON -> aseprite/<id>.aseprite (+ preview PNG)
//   node tools/aseprite.mjs import <id>   aseprite/<id>.aseprite -> merges edited pixels back into the JSON
//
// Set ASEPRITE=path\to\Aseprite.exe if it is not in the default Steam folder.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveColor } from '../public/js/core/palette.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const spriteDirs = [path.join(root, 'public/sprites/base'), path.join(root, 'public/sprites/custom')];
const outDir = path.join(root, 'aseprite');
const previewDir = path.join(outDir, 'previews');
const candidates = [
  process.env.ASEPRITE,
  'E:\\SteamLibrary\\steamapps\\common\\Aseprite\\Aseprite.exe',
  'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Aseprite\\Aseprite.exe',
  'C:\\Program Files\\Aseprite\\Aseprite.exe',
].filter(Boolean);
const exe = candidates.find((c) => fs.existsSync(c));
if (!exe) { console.error('Aseprite not found. Set ASEPRITE=path\\to\\Aseprite.exe'); process.exit(1); }

const findJson = (id) => spriteDirs.map((d) => path.join(d, `${id}.json`)).find((f) => fs.existsSync(f));
const lua = (name) => path.join(root, 'tools', 'aseprite', name);

function run(script, params) {
  const args = ['-b'];
  for (const [k, v] of Object.entries(params)) args.push('--script-param', `${k}=${v}`);
  args.push('--script', lua(script));
  execFileSync(exe, args, { stdio: 'inherit' });
}

function exportOne(file) {
  const sprite = JSON.parse(fs.readFileSync(file, 'utf8'));
  sprite.previewHex = Object.fromEntries(sprite.parts.map((p) => [p.id, resolveColor(p.color).hex]));
  fs.mkdirSync(previewDir, { recursive: true });
  const tmp = path.join(outDir, `.${sprite.id}.tmp.json`);
  fs.writeFileSync(tmp, JSON.stringify(sprite));
  run('json-to-aseprite.lua', {
    in: tmp,
    out: path.join(outDir, `${sprite.id}.aseprite`),
    png: path.join(previewDir, `${sprite.id}.png`),
    scale: process.env.SCALE || 8,
  });
  fs.unlinkSync(tmp);
  console.log(`exported ${sprite.id} -> aseprite/${sprite.id}.aseprite`);
}

const [cmd, id] = process.argv.slice(2);
if (cmd === 'export') {
  const files = id ? [findJson(id)] : spriteDirs.flatMap((d) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => path.join(d, f)) : []));
  for (const f of files) if (f) exportOne(f);
} else if (cmd === 'import' && id) {
  const file = findJson(id);
  if (!file) { console.error(`No sprite JSON for ${id}`); process.exit(1); }
  const tmp = path.join(outDir, `.${id}.rows.json`);
  run('aseprite-to-json.lua', { in: path.join(outDir, `${id}.aseprite`), out: tmp });
  const rows = JSON.parse(fs.readFileSync(tmp, 'utf8'));
  fs.unlinkSync(tmp);
  const sprite = JSON.parse(fs.readFileSync(file, 'utf8'));
  Object.assign(sprite, { width: rows.width, height: rows.height, front: rows.front, back: rows.back });
  fs.writeFileSync(file, JSON.stringify(sprite, null, 1));
  console.log(`imported aseprite/${id}.aseprite -> ${path.relative(root, file)}`);
} else if (cmd === 'dump' && id) {
  // Hand-drawn work file (aseprite/work/<id>.aseprite) -> aseprite/work/<id>.pixels.json
  const src = path.join(outDir, 'work', `${id}.aseprite`);
  run('dump-frames.lua', { in: src, out: path.join(outDir, 'work', `${id}.pixels.json`) });
  console.log(`dumped ${path.relative(root, src)}`);
} else {
  console.log('usage: node tools/aseprite.mjs export [id] | import <id> | dump <id>');
}
