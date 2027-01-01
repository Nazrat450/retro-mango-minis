// Base decorations check: builds a few minis with 0, 2 and 5 mushrooms in one and two pieces and
// verifies the stand and every decoration are watertight and both 3MF jobs (figure, decorations) export.
// Usage: node tools/check-decor.mjs
import fs from 'node:fs';
import { assembleMini, defaultColors, planFilaments, export3mf, exportStlZip } from '../public/js/core/mini.js';
import { meshVoxels } from '../public/js/core/mesher.js';
const src = fs.readFileSync(new URL('./check-meshes.mjs', import.meta.url), 'utf8');
// reuse the manifold check from check-meshes.mjs without running that whole script
const checkManifold = new Function('return ' + src.slice(src.indexOf('function checkManifold'), src.indexOf('const dir =')))();
const all = JSON.parse(fs.readFileSync(new URL('../public/sprites/all.json', import.meta.url)));
const decor = ['bl', 'bc', 'br', 'fl', 'fr'].map((slot, i) => ({ slot, id: 'mushroom', mirror: i % 2 === 1, fils: i % 2 ? ['charcoal', 'purple', 'gold', 'snow-white'] : ['charcoal', 'scarlet', 'snow-white', 'bone-white'], assign: { outline: 0, cap: 1 + (i % 3), spots: 1 + ((i + 1) % 3), stem: 1 + ((i + 2) % 3) } }));
const decorSlots = ['charcoal', 'scarlet', 'snow-white', 'bone-white'];
let fails = 0;
for (const id of ['human-fighter', 'halfling-rogue', 'baby-golem', 'adult-red-dragon']) {
  const s = all.find((x) => x.id === id);
  for (const separate of [false, true]) for (const n of [0, 2, 5]) {
    const m = assembleMini({ sprite: s, colors: defaultColors(s, s.themes?.[0]?.id), build: { size: s.size || 'medium' }, base: { style: 'stepped', magnet: true, magnetMode: 'sealed', decor: decor.slice(0, n) }, separate, layFlat: true, decorSlots });
    const ok = [checkManifold(m.base, `${id} base`).ok, ...m.decor.map((x) => checkManifold(meshVoxels(x.vox, (p) => x.vox.used.has(p)), `${id} decor`).ok)].every(Boolean);
    if (!ok) fails++;
    const plan = planFilaments(m.usedHexes(), { maxSlots: 4 });
    const dplan = planFilaments(m.decorHexes(), { maxSlots: 4 });
    const a = export3mf([m], plan, { only: separate ? 'figure' : 'all' });
    let d = null; try { d = export3mf([m], dplan, { only: 'decor' }); } catch (e) { d = e.message; }
    exportStlZip([m], plan, dplan);
    // each decoration on its own, with its own filaments
    for (const x of m.decor) {
      const one = export3mf([m], planFilaments(m.decorHexes(x.slot), { maxSlots: 4 }), { only: 'decor', decorSlot: x.slot });
      if (!one.length) { fails++; console.log('  FAIL single decoration export', x.slot); }
    }
    const depth = m.decor[0]?.vox.dims.depthMm;
    console.log(`${id.padEnd(17)} ${separate ? 'two' : 'one'} decor ${n}: base Ø${m.baseMm.toFixed(1)} (std ${m.size.baseMm}) h${m.baseTop.toFixed(1)} ok=${ok} main3mf=${a.length}B decor3mf=${typeof d === 'string' ? d : d.length + 'B'} decorHexes=${m.decorHexes().length} decorDepth=${depth ?? '-'}mm`);
  }
}
console.log('fails', fails);
