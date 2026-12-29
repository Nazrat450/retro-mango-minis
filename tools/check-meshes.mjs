// Verifies every base sprite builds into watertight, 2-manifold meshes in all
// modes, and writes sample exports. Usage: node tools/check-meshes.mjs [outDir]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assembleMini, defaultColors, planFilaments, export3mf, exportStl, exportStlZip } from '../public/js/core/mini.js';
import { meshVoxels } from '../public/js/core/mesher.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = process.argv[2] || path.join(root, 'logs', 'check');
fs.mkdirSync(outDir, { recursive: true });
const template = JSON.parse(fs.readFileSync(path.join(root, 'public/templates/kobra3-project-settings.json'), 'utf8'));

function checkManifold(mesh, label) {
  const edges = new Map();
  const ix = mesh.indices;
  for (let t = 0; t < ix.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = ix[t + k], b = ix[t + ((k + 1) % 3)];
      const key = `${a},${b}`;
      edges.set(key, (edges.get(key) || 0) + 1);
    }
  }
  let bad = 0;
  for (const [key, n] of edges) {
    const [a, b] = key.split(',');
    if (n !== 1 || edges.get(`${b},${a}`) !== 1) bad++;
  }
  // signed volume must be positive (outward normals)
  const p = mesh.positions;
  let vol = 0;
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
    vol += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6;
  }
  const ok = bad === 0 && vol > 0;
  if (!ok) console.log(`  FAIL ${label}: ${bad} bad edges, volume ${vol.toFixed(2)}`);
  return { ok, vol };
}

const dir = path.join(root, 'public/sprites/base');
const sprites = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
let failures = 0;
for (const sprite of sprites) {
  for (const separate of [false, true]) {
    for (const style of ['stepped', 'smooth']) {
      for (const magnet of [false, true]) {
        const mini = assembleMini({ sprite, colors: defaultColors(sprite), separate, base: { style, magnet }, build: { size: sprite.size || 'medium' } });
        const tag = `${sprite.id} sep=${separate} ${style} magnet=${magnet}`;
        const all = checkManifold(meshVoxels(mini.vox, (p) => mini.vox.used.has(p)), `${tag} figure`);
        const base = checkManifold(mini.base, `${tag} base`);
        let partsOk = true;
        for (const idx of mini.vox.used) partsOk = checkManifold(meshVoxels(mini.vox, (p) => p === idx), `${tag} part ${sprite.parts[idx].id}`).ok && partsOk;
        if (!all.ok || !base.ok || !partsOk) failures++;
      }
    }
  }
  const mini = assembleMini({ sprite, colors: defaultColors(sprite), separate: false, base: { style: 'stepped' }, build: { size: sprite.size || 'medium' } });
  const plan = planFilaments(mini.usedHexes(), { maxSlots: 4 });
  const d = mini.vox.dims;
  console.log(`${sprite.id}: ${d.widthMm.toFixed(1)} x ${d.depthMm.toFixed(1)} x ${(d.heightMm + mini.baseTop).toFixed(1)} mm (figure ${d.heightMm.toFixed(1)} mm), ${mini.usedHexes().length} colors -> ${plan.filaments.length} slots, overhang px: ${mini.vox.overhangs.length}, patched px: ${mini.vox.patchedPixels}`);
  fs.writeFileSync(path.join(outDir, `${sprite.id}.3mf`), export3mf([mini], plan, { template }));
  fs.writeFileSync(path.join(outDir, `${sprite.id}.stl`), exportStl(mini));
  const sep = assembleMini({ sprite, colors: defaultColors(sprite), separate: true, base: { style: 'stepped' }, build: { size: sprite.size || 'medium' } });
  fs.writeFileSync(path.join(outDir, `${sprite.id}-separate.3mf`), export3mf([sep], planFilaments(sep.usedHexes(), { maxSlots: 4 }), { template }));
  fs.writeFileSync(path.join(outDir, `${sprite.id}-stls.zip`), exportStlZip([sep], planFilaments(sep.usedHexes(), { maxSlots: 4 })));
}
console.log(failures ? `\n${failures} configurations FAILED` : '\nAll meshes watertight and manifold.');
process.exit(failures ? 1 : 0);
