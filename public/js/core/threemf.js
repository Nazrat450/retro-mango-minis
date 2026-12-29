// 3MF writer in the Bambu/Orca project flavour that Anycubic Slicer Next uses.
// Each color becomes a part with its filament slot ("extruder") pre-assigned,
// and (optionally) the project settings carry the filament colors, so the
// file opens ready to slice with the right spool in every slot.
import { makeZip } from './zip.js';
import { meshBounds, translateMesh } from './mesher.js';
import { hexToRgb } from './palette.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (n) => {
  const s = n.toFixed(4);
  return s.indexOf('.') >= 0 ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
};
const uuid = (a, b) => {
  const h = (n, len) => (n >>> 0).toString(16).padStart(len, '0').slice(-len);
  const r = () => Math.floor(Math.random() * 0x10000);
  return `${h(a, 8)}-${h(r(), 4)}-4${h(r(), 3)}-${h(0x8000 | (r() & 0x3fff), 4)}-${h(b, 4)}${h(r() * 0x10000 + r(), 8)}`;
};

function meshXml(id, mesh, indent = '  ') {
  const p = mesh.positions, ix = mesh.indices;
  const parts = [`${indent}<object id="${id}" p:UUID="${uuid(id, 1)}" type="model">\n${indent} <mesh>\n${indent}  <vertices>\n`];
  const vtx = [];
  for (let i = 0; i < p.length; i += 3) vtx.push(`${indent}   <vertex x="${num(p[i])}" y="${num(p[i + 1])}" z="${num(p[i + 2])}"/>`);
  parts.push(vtx.join('\n'), `\n${indent}  </vertices>\n${indent}  <triangles>\n`);
  const tri = [];
  for (let i = 0; i < ix.length; i += 3) tri.push(`${indent}   <triangle v1="${ix[i]}" v2="${ix[i + 1]}" v3="${ix[i + 2]}"/>`);
  parts.push(tri.join('\n'), `\n${indent}  </triangles>\n${indent} </mesh>\n${indent}</object>\n`);
  return parts.join('');
}

const luminance = (hex) => {
  const [r, g, b] = hexToRgb(hex).map((c) => c / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

// Rough purge-volume estimate (mm³): dark -> light needs the most flushing.
function flushVolume(fromHex, toHex) {
  if (fromHex === toHex) return 0;
  const [r1, g1, b1] = hexToRgb(fromHex);
  const [r2, g2, b2] = hexToRgb(toHex);
  const hueDiff = (Math.abs(r1 - r2) + Math.abs(g1 - g2) + Math.abs(b1 - b2)) / (3 * 255);
  const lift = Math.max(0, luminance(toHex) - luminance(fromHex));
  return Math.round(Math.min(800, 140 + 520 * lift + 160 * hueDiff));
}

// Resize every per-filament array in the template to `filaments.length`.
function projectSettings(template, filaments) {
  const ps = JSON.parse(JSON.stringify(template));
  const n = filaments.length;
  const tplN = (ps.filament_colour || []).length || 1;
  const skip = new Set(['printable_area', 'bed_exclude_area', 'flush_volumes_matrix', 'flush_volumes_vector', 'different_settings_to_system', 'inherits_group', 'wiping_volumes_extruders', 'thumbnails', 'head_wrap_detect_zone', 'extruder_colour', 'extruder_offset', 'nozzle_diameter']);
  for (const [k, v] of Object.entries(ps)) {
    if (skip.has(k) || !Array.isArray(v) || v.length !== tplN) continue;
    ps[k] = Array.from({ length: n }, (_, i) => v[Math.min(i, v.length - 1)]);
  }
  ps.filament_colour = filaments.map((f) => f.hex.toUpperCase());
  if (ps.default_filament_colour) ps.default_filament_colour = filaments.map(() => '');
  const flush = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) flush.push(String(flushVolume(filaments[i].hex, filaments[j].hex)));
  ps.flush_volumes_matrix = flush;
  ps.flush_volumes_vector = Array.from({ length: n * 2 }, () => '140');
  const grow = (arr) => (Array.isArray(arr) && arr.length >= 2 ? [arr[0], ...Array.from({ length: n }, (_, i) => arr[1 + Math.min(i, arr.length - 3)] ?? ''), arr[arr.length - 1]] : arr);
  ps.different_settings_to_system = grow(ps.different_settings_to_system);
  ps.inherits_group = grow(ps.inherits_group);
  return ps;
}

// Lay objects out in rows around the bed centre.
function layout(objects, bed = [255, 255], gap = 6) {
  const boxes = objects.map((o) => {
    const b = o.bounds;
    return { w: b.max[0] - b.min[0], d: b.max[1] - b.min[1] };
  });
  const maxRow = bed[0] - 20;
  const rows = [];
  let row = { items: [], w: 0, d: 0 };
  boxes.forEach((b, i) => {
    if (row.items.length && row.w + gap + b.w > maxRow) { rows.push(row); row = { items: [], w: 0, d: 0 }; }
    row.items.push(i);
    row.w += (row.items.length > 1 ? gap : 0) + b.w;
    row.d = Math.max(row.d, b.d);
  });
  rows.push(row);
  const totalD = rows.reduce((s, r) => s + r.d, 0) + gap * (rows.length - 1);
  const pos = [];
  let y = bed[1] / 2 + totalD / 2;
  for (const r of rows) {
    let x = bed[0] / 2 - r.w / 2;
    y -= r.d / 2;
    for (const i of r.items) {
      pos[i] = [x + boxes[i].w / 2, y];
      x += boxes[i].w + gap;
    }
    y -= r.d / 2 + gap;
  }
  return pos;
}

/**
 * objects:   [{ name, parts: [{ name, mesh, slot }] }]   (slot = 1-based filament)
 * filaments: [{ hex, name }] indexed by slot-1
 * options:   { template, thumbnailPng, title }
 */
export function build3mf(objects, filaments, options = {}) {
  const { template = null, thumbnailPng = null, title = 'Retro Mango Minis', pauses = [] } = options;
  const bed = template?.printable_area ? [255, 255] : [255, 255];
  let nextId = 1;
  const prepared = objects.map((o) => {
    // Normalise: centre in XY, sit on Z=0.
    const all = { positions: new Float32Array(o.parts.reduce((s, p) => s + p.mesh.positions.length, 0)) };
    let off = 0;
    for (const p of o.parts) { all.positions.set(p.mesh.positions, off); off += p.mesh.positions.length; }
    const b = meshBounds(all);
    const cx = (b.min[0] + b.max[0]) / 2, cy = (b.min[1] + b.max[1]) / 2, cz = b.min[2];
    const parts = o.parts.filter((p) => p.mesh.indices.length).map((p) => ({ ...p, mesh: translateMesh(p.mesh, -cx, -cy, -cz), id: nextId++ }));
    const bounds = { min: [b.min[0] - cx, b.min[1] - cy, 0], max: [b.max[0] - cx, b.max[1] - cy, b.max[2] - cz] };
    return { ...o, parts, bounds };
  });
  prepared.forEach((o) => { o.id = nextId++; });
  const positions = layout(prepared, bed);

  const files = [];
  const date = new Date().toISOString().slice(0, 10);
  const ns = 'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p"';

  files.push({
    name: '[Content_Types].xml',
    data: `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
 <Default Extension="png" ContentType="image/png"/>
 <Default Extension="gcode" ContentType="text/x.gcode"/>
</Types>`,
  });
  files.push({
    name: '_rels/.rels',
    data: `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>${thumbnailPng ? `
 <Relationship Target="/Metadata/plate_1.png" Id="rel-2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail"/>
 <Relationship Target="/Metadata/plate_1.png" Id="rel-4" Type="http://schemas.bambulab.com/package/2021/cover-thumbnail-middle"/>
 <Relationship Target="/Metadata/plate_1.png" Id="rel-5" Type="http://schemas.bambulab.com/package/2021/cover-thumbnail-small"/>` : ''}
</Relationships>`,
  });

  const rels = [];
  const resources = [];
  const build = [];
  const assemble = [];
  prepared.forEach((o, k) => {
    const path = `/3D/Objects/object_${o.id}.model`;
    rels.push(` <Relationship Target="${path}" Id="rel-${k + 1}" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>`);
    files.push({
      name: path.slice(1),
      data: `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" ${ns}>\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <resources>\n${o.parts.map((p) => meshXml(p.id, p.mesh)).join('')} </resources>\n <build/>\n</model>\n`,
    });
    const comps = o.parts.map((p, j) => `    <component p:path="${path}" objectid="${p.id}" p:UUID="${uuid(o.id, j + 2)}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>`).join('\n');
    resources.push(`  <object id="${o.id}" p:UUID="${uuid(o.id, 0)}" type="model">\n   <components>\n${comps}\n   </components>\n  </object>`);
    const [x, y] = positions[k];
    const tf = `1 0 0 0 1 0 0 0 1 ${num(x)} ${num(y)} 0`;
    build.push(`  <item objectid="${o.id}" p:UUID="${uuid(o.id, 99)}" transform="${tf}" printable="1"/>`);
    assemble.push(`   <assemble_item object_id="${o.id}" instance_id="0" transform="${tf}" offset="0 0 0" />`);
  });

  files.push({
    name: '3D/3dmodel.model',
    data: `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" ${ns}>
 <metadata name="Application">BambuStudio-1.4.1.0</metadata>
 <metadata name="BambuStudio:3mfVersion">1</metadata>
 <metadata name="CreationDate">${date}</metadata>
 <metadata name="ModificationDate">${date}</metadata>
 <metadata name="Title">${esc(title)}</metadata>
 <metadata name="Designer">Retro Mango Minis</metadata>${thumbnailPng ? `
 <metadata name="Thumbnail_Middle">/Metadata/plate_1.png</metadata>
 <metadata name="Thumbnail_Small">/Metadata/plate_1.png</metadata>` : ''}
 <resources>
${resources.join('\n')}
 </resources>
 <build p:UUID="${uuid(0, 7)}">
${build.join('\n')}
 </build>
</model>
`,
  });
  files.push({
    name: '3D/_rels/3dmodel.model.rels',
    data: `<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n${rels.join('\n')}\n</Relationships>\n`,
  });

  let identify = 100;
  const cfgObjects = prepared.map((o) => {
    const parts = o.parts.map((p) => `    <part id="${p.id}" subtype="normal_part">
      <metadata key="name" value="${esc(p.name)}"/>
      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>
      <metadata key="extruder" value="${p.slot}"/>
      <mesh_stat edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>
    </part>`).join('\n');
    return `  <object id="${o.id}">
    <metadata key="name" value="${esc(o.name)}"/>
    <metadata key="extruder" value="${o.parts[0]?.slot || 1}"/>
${parts}
  </object>`;
  });
  const instances = prepared.map((o) => `    <model_instance>
      <metadata key="object_id" value="${o.id}"/>
      <metadata key="instance_id" value="0"/>
      <metadata key="identify_id" value="${identify++}"/>
    </model_instance>`).join('\n');
  files.push({
    name: 'Metadata/model_settings.config',
    data: `<?xml version="1.0" encoding="UTF-8"?>
<config>
${cfgObjects.join('\n')}
  <plate>
    <metadata key="plater_id" value="1"/>
    <metadata key="plater_name" value=""/>
    <metadata key="locked" value="false"/>${thumbnailPng ? `
    <metadata key="thumbnail_file" value="Metadata/plate_1.png"/>` : ''}
${instances}
  </plate>
  <assemble>
${assemble.join('\n')}
  </assemble>
</config>
`,
  });
  if (template) {
    files.push({ name: 'Metadata/project_settings.config', data: JSON.stringify(projectSettings(template, filaments), null, 4) });
  }
  if (pauses.length) {
    // Pause-at-height (Orca/Bambu "custom G-code per layer"): the slicer opens with the pause
    // already on the layer slider; it runs before the layer at top_z is printed.
    const pauseGcode = template?.machine_pause_gcode || 'M600';
    files.push({
      name: 'Metadata/custom_gcode_per_layer.xml',
      data: `<?xml version="1.0" encoding="utf-8"?>
<custom_gcodes_per_layer>
<plate>
<plate_info id="1"/>
${pauses.map((z) => `<layer top_z="${num(z)}" type="1" extruder="1" color="" extra="Insert the magnets" gcode="${esc(pauseGcode)}"/>`).join('\n')}
<mode value="MultiAsSingle"/>
</plate>
</custom_gcodes_per_layer>
`,
    });
  }
  files.push({
    name: 'Metadata/slice_info.config',
    data: `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <header>
    <header_item key="X-ACNext-Client-Type" value="slicer"/>
    <header_item key="X-ACNext-Client-Version" value="1.4.1.0"/>
  </header>
</config>
`,
  });
  if (thumbnailPng) files.push({ name: 'Metadata/plate_1.png', data: thumbnailPng });
  return makeZip(files);
}
