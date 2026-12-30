// Photo Mode: pose minis in a D&D diorama and take a picture.
//
// Style guide ("candlelit tabletop diorama"):
// - Real scale: 1 m = 22 mm, so a Medium mini (~40 mm) is a person. Tables are 75 cm, doors 2.1 m, trees 10 m.
// - No flat untextured primitives: props get a painted canvas texture plus a normal map made from it,
//   bevelled / lathed shapes, soft shadows and ambient occlusion.
// - Rooms are cut-away sets (back and side walls, open front) so the camera always has a clear stage.
// - Outdoor sets use a physical sky that also lights the scene, with backdrop layers fading into haze.
// - Warm practical lights (fire, torches, candles, lava, crystals) bloom; each set has its own colour grade
//   and vignette; drifting particles (dust, embers, snow, fireflies) keep it alive.
// - Minis stand on any top surface (tables, crates, rocks, docks) and land with a bounce and a puff of dust.
import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { EffectComposer } from '../vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../vendor/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from '../vendor/jsm/postprocessing/ShaderPass.js';
import { GTAOPass } from '../vendor/jsm/postprocessing/GTAOPass.js';
import { Sky } from '../vendor/jsm/objects/Sky.js';
import { Reflector } from '../vendor/jsm/objects/Reflector.js';
import { RoomEnvironment } from '../vendor/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from '../vendor/jsm/geometries/RoundedBoxGeometry.js';
import { ico } from './ui.js';
import { mergeGeometries } from '../vendor/jsm/utils/BufferGeometryUtils.js';

const M = 22;                 // mm per metre: a 40 mm Medium mini is ~1.8 m tall
const STAGE = 9 * M;          // minis can be dragged within +-9 m of the centre

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- painted textures + normal maps
const shade = (hex, k) => { const c = new THREE.Color(hex); c.multiplyScalar(k); return `#${c.getHexString()}`; };
const TEXCACHE = new Map();

function normalFrom(canvas, strength) {
  const s = canvas.width;
  const src = canvas.getContext('2d').getImageData(0, 0, s, s).data;
  const out = document.createElement('canvas');
  out.width = out.height = s;
  const og = out.getContext('2d');
  const img = og.createImageData(s, s);
  const L = (x, y) => { const i = (((y + s) % s) * s + ((x + s) % s)) * 4; return (src[i] * 0.3 + src[i + 1] * 0.59 + src[i + 2] * 0.11) / 255; };
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const dx = (L(x + 1, y) - L(x - 1, y)) * strength;
    const dy = (L(x, y + 1) - L(x, y - 1)) * strength;
    const len = Math.hypot(dx, dy, 1);
    const i = (y * s + x) * 4;
    img.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
    img.data[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
    img.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  og.putImageData(img, 0, 0);
  return out;
}

// painters: (g, size, rand) => draws a tileable 256px swatch
const PAINT = {
  planks: (base) => (g, s, r) => {
    const rows = 6, h = s / rows;
    for (let i = 0; i < rows; i++) {
      g.fillStyle = shade(base, 0.8 + r() * 0.35);
      g.fillRect(0, i * h, s, h);
      for (let k = 0; k < 14; k++) { g.fillStyle = shade(base, 0.7 + r() * 0.2); g.fillRect(r() * s, i * h + r() * h, 30 + r() * 60, 1); }
      g.fillStyle = shade(base, 0.35);
      g.fillRect(0, i * h, s, 2);
      g.fillRect(Math.floor(r() * s), i * h, 2, h);
      g.fillStyle = shade(base, 0.5);
      g.fillRect(Math.floor(r() * s), i * h + h / 2, 3, 3);
    }
  },
  grain: (base) => (g, s, r) => {
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    for (let k = 0; k < 90; k++) { g.fillStyle = shade(base, 0.7 + r() * 0.5); g.fillRect(0, r() * s, s, 1 + r() * 2); }
  },
  blocks: (base, n = 4) => (g, s, r) => {
    g.fillStyle = shade(base, 0.4); g.fillRect(0, 0, s, s);
    const h = s / n, w = s / (n / 2);
    for (let y = 0; y < n; y++) for (let x = -1; x < n / 2 + 1; x++) {
      const off = y % 2 ? w / 2 : 0;
      g.fillStyle = shade(base, 0.72 + r() * 0.4);
      g.fillRect(x * w + off + 3, y * h + 3, w - 6, h - 6);
      for (let k = 0; k < 12; k++) { g.fillStyle = shade(base, 0.6 + r() * 0.5); g.fillRect(x * w + off + 4 + r() * (w - 12), y * h + 4 + r() * (h - 12), 3, 3); }
    }
  },
  cobble: (base) => (g, s, r) => {
    g.fillStyle = shade(base, 0.35); g.fillRect(0, 0, s, s);
    for (let i = 0; i < 90; i++) {
      g.fillStyle = shade(base, 0.7 + r() * 0.45);
      g.beginPath(); g.ellipse(r() * s, r() * s, 9 + r() * 11, 7 + r() * 9, r() * 3, 0, Math.PI * 2); g.fill();
    }
  },
  noise: (base, spread = 0.35, dots = 1600, size = 3) => (g, s, r) => {
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    for (let i = 0; i < dots; i++) { g.fillStyle = shade(base, 1 - spread / 2 + r() * spread); g.fillRect(r() * s, r() * s, size, size); }
  },
  grass: () => (g, s, r) => {
    g.fillStyle = '#3f7a32'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = ['#356c2b', '#4c8a3a', '#5a9a40', '#2e5f26', '#6aa848'][Math.floor(r() * 5)];
      g.fillRect(r() * s, r() * s, 2, 3 + r() * 5);
    }
  },
  sand: (base) => (g, s, r) => {
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 6) { g.fillStyle = shade(base, 0.9 + r() * 0.12); g.fillRect(0, y + Math.sin(y) * 2, s, 2); }
    for (let i = 0; i < 900; i++) { g.fillStyle = shade(base, 0.85 + r() * 0.3); g.fillRect(r() * s, r() * s, 2, 2); }
  },
  rock: (base) => (g, s, r) => {
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 1400; i++) { g.fillStyle = shade(base, 0.7 + r() * 0.55); g.fillRect(r() * s, r() * s, 2 + r() * 4, 2 + r() * 4); }
    g.strokeStyle = shade(base, 0.4); g.lineWidth = 2;
    for (let i = 0; i < 14; i++) { g.beginPath(); let x = r() * s, y = r() * s; g.moveTo(x, y); for (let k = 0; k < 5; k++) { x += (r() - 0.5) * 40; y += (r() - 0.5) * 40; g.lineTo(x, y); } g.stroke(); }
  },
  bark: (base) => (g, s, r) => {
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 70; i++) { g.fillStyle = shade(base, 0.55 + r() * 0.6); g.fillRect(r() * s, 0, 2 + r() * 5, s); }
  },
  leaves: (base) => (g, s, r) => {
    g.fillStyle = shade(base, 0.6); g.fillRect(0, 0, s, s);
    for (let i = 0; i < 500; i++) { g.fillStyle = shade(base, 0.7 + r() * 0.6); g.beginPath(); g.ellipse(r() * s, r() * s, 5 + r() * 6, 3 + r() * 4, r() * 3, 0, Math.PI * 2); g.fill(); }
  },
  plaster: (base) => (g, s, r) => {
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 700; i++) { g.fillStyle = shade(base, 0.88 + r() * 0.2); g.fillRect(r() * s, r() * s, 6 + r() * 10, 4 + r() * 8); }
  },
  books: () => (g, s, r) => {
    g.fillStyle = '#2a1a12'; g.fillRect(0, 0, s, s);
    const rows = 4, h = s / rows;
    for (let y = 0; y < rows; y++) {
      let x = 0;
      while (x < s) {
        const w = 6 + r() * 12, bh = h * (0.7 + r() * 0.25);
        g.fillStyle = ['#7a1f2a', '#1f4a8a', '#2c5e3a', '#c9a046', '#5d3592', '#8a5a34', '#3a3a44'][Math.floor(r() * 7)];
        g.fillRect(x, y * h + (h - bh) - 6, w - 1, bh);
        g.fillStyle = '#d4a63a'; g.fillRect(x + 1, y * h + (h - bh), w - 3, 2);
        x += w;
      }
      g.fillStyle = '#4a2c1c'; g.fillRect(0, y * h + h - 6, s, 6);
    }
  },
  lava: () => (g, s, r) => {
    g.fillStyle = '#ff5a12'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 70; i++) { g.fillStyle = ['#2a120a', '#3a1a0e', '#ffb03a'][i % 3]; g.beginPath(); g.ellipse(r() * s, r() * s, 8 + r() * 22, 5 + r() * 14, r() * 3, 0, Math.PI * 2); g.fill(); }
  },
  rug: (a, b) => (g, s) => {
    g.fillStyle = a; g.fillRect(0, 0, s, s);
    g.strokeStyle = b; g.lineWidth = 10; g.strokeRect(16, 16, s - 32, s - 32);
    g.lineWidth = 4; g.strokeRect(40, 40, s - 80, s - 80);
    g.fillStyle = b;
    for (let i = 0; i < 4; i++) { g.save(); g.translate(s / 2, s / 2); g.rotate(i * Math.PI / 2); g.fillRect(-12, -70, 24, 24); g.restore(); }
  },
  rune: () => (g, s) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, s, s);
    g.strokeStyle = '#a07aff'; g.lineWidth = 5;
    for (const r of [120, 100, 60]) { g.beginPath(); g.arc(s / 2, s / 2, r, 0, Math.PI * 2); g.stroke(); }
    for (let i = 0; i < 6; i++) {
      g.beginPath();
      g.moveTo(s / 2 + Math.cos(i * 1.047) * 100, s / 2 + Math.sin(i * 1.047) * 100);
      g.lineTo(s / 2 + Math.cos(i * 1.047 + 2.094) * 100, s / 2 + Math.sin(i * 1.047 + 2.094) * 100);
      g.stroke();
    }
  },
};

function texture(key, painter, strength = 3) {
  if (!TEXCACHE.has(key)) {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    let seed = 7;
    for (const ch of key) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    painter(c.getContext('2d'), 256, rng(seed));
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    const normalMap = new THREE.CanvasTexture(normalFrom(c, strength));
    for (const t of [map, normalMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; }
    TEXCACHE.set(key, { map, normalMap });
  }
  return TEXCACHE.get(key);
}

// materials are shared between props and kept across sets: fewer shader/texture switches, and
// static meshes with the same material can be merged into one draw call
const MATCACHE = new Map();
const cached = (key, make) => {
  if (!MATCACHE.has(key)) { const m = make(); m.userData.keep = true; MATCACHE.set(key, m); }
  return MATCACHE.get(key);
};

function texMat(key, painter, opts = {}) {
  return cached(`t|${key}|${JSON.stringify(opts)}`, () => makeTexMat(key, painter, opts));
}

function makeTexMat(key, painter, { repeat = [1, 1], rough = 0.88, metal = 0, strength = 3, emissive = null, emissiveIntensity = 1, normalScale = 0.9 } = {}) {
  const t = texture(key, painter, strength);
  const map = t.map.clone(), normalMap = t.normalMap.clone();
  for (const x of [map, normalMap]) { x.repeat.set(repeat[0], repeat[1]); x.needsUpdate = true; }
  const m = new THREE.MeshStandardMaterial({ map, normalMap, roughness: rough, metalness: metal });
  m.normalScale.set(normalScale, normalScale);
  if (emissive) { m.emissive = new THREE.Color(emissive); m.emissiveMap = map; m.emissiveIntensity = emissiveIntensity; }
  return m;
}

const flat = (color, { rough = 0.8, metal = 0, emissive = null, ei = 1, fog = true } = {}) => cached(`f|${color}|${rough}|${metal}|${emissive}|${ei}|${fog}`, () => {
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...(emissive ? { emissive, emissiveIntensity: ei } : {}) });
  m.fog = fog;
  return m;
});

const DOT = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,255,255,0.6)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();

// ---------------------------------------------------------------- set-building kit (all sizes in metres)
class Kit {
  constructor(world, r) {
    this.world = world;
    this.r = r;
    this.lights = [];       // flickering practical lights
    this.surfaces = [];     // meshes minis can stand on
    this.anim = [];         // per-frame callbacks (t, dt)
    this.emitters = [];     // small particle sources (torch embers)
    this.dyn = new Set();   // meshes that move, so must not be merged
    this.reflectSize = 512;
  }

  // bake every static mesh into one geometry per material (+ shadow / surface flags): a set of
  // hundreds of props becomes a few dozen draw calls
  merge() {
    this.world.updateMatrixWorld(true);
    const groups = new Map();
    const isSurface = new Set(this.surfaces);
    this.world.traverse((o) => {
      // surfaces stay separate so placement raycasts only test the props near the cursor
      if (!o.isMesh || o.isInstancedMesh || o.isReflector || this.dyn.has(o) || isSurface.has(o) || !o.material?.isMeshStandardMaterial || o.material.transparent) return;
      const key = `${o.material.uuid}|${o.castShadow}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(o);
    });
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      const geos = list.map((o) => {
        let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
        for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
        g.morphAttributes = {};
        g.applyMatrix4(o.matrixWorld);
        return g;
      });
      const merged = mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      if (!merged) continue;
      const m = new THREE.Mesh(merged, list[0].material);
      m.castShadow = list[0].castShadow;
      m.receiveShadow = true;
      for (const o of list) { o.removeFromParent(); o.geometry.dispose(); }
      this.world.add(m);
    }
    // drop groups left empty by the merge
    const empty = [];
    this.world.traverse((o) => { if (o.isGroup && o !== this.world && !o.children.length) empty.push(o); });
    empty.forEach((o) => o.removeFromParent());
  }

  mesh(geo, mat, x, y, z, { surface = false, shadow = true, parent = this.world } = {}) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x * M, y * M, z * M);
    m.castShadow = shadow;
    m.receiveShadow = true;
    parent.add(m);
    if (surface) this.surfaces.push(m);
    return m;
  }

  // bevelled box, bottom at y
  box(w, h, d, mat, x, y, z, opts = {}) {
    const g = new RoundedBoxGeometry(w * M, h * M, d * M, 2, Math.min(w, h, d) * M * (opts.bevel ?? 0.08));
    return this.mesh(g, mat, x, y + h / 2, z, { surface: true, ...opts });
  }

  cyl(r1, r2, h, mat, x, y, z, seg = 14, opts = {}) {
    return this.mesh(new THREE.CylinderGeometry(r1 * M, r2 * M, h * M, seg), mat, x, y + h / 2, z, { surface: true, ...opts });
  }

  cone(r, h, mat, x, y, z, seg = 8, opts = {}) {
    return this.mesh(new THREE.ConeGeometry(r * M, h * M, seg), mat, x, y + h / 2, z, opts);
  }

  ball(r, mat, x, y, z, detail = 1, opts = {}) {
    return this.mesh(new THREE.IcosahedronGeometry(r * M, detail), mat, x, y, z, opts);
  }

  plane(w, d, mat, x, y, z, opts = {}) {
    const m = this.mesh(new THREE.PlaneGeometry(w * M, d * M), mat, x, y, z, { shadow: false, ...opts });
    m.rotation.x = -Math.PI / 2;
    return m;
  }

  // a log lying on its side, rotated rotY around the vertical
  log(r, len, mat, x, z, rotY = 0) {
    const g = new THREE.Group();
    g.position.set(x * M, r * M, z * M);
    g.rotation.y = rotY;
    this.world.add(g);
    const m = this.mesh(new THREE.CylinderGeometry(r * M, r * M, len * M, 12), mat, 0, 0, 0, { surface: true, parent: g });
    m.rotation.z = Math.PI / 2;
    return m;
  }

  light(color, intensity, range, x, y, z, flicker = 0.12, shadow = false) {
    intensity *= 0.2;   // tuned for the 22 mm-per-metre scale
    const l = new THREE.PointLight(color, intensity, range * M, 1.6);
    l.position.set(x * M, y * M, z * M);
    l.userData.base = intensity;
    l.userData.flicker = flicker;
    if (shadow) { l.castShadow = true; l.shadow.mapSize.set(512, 512); l.shadow.bias = -0.002; }
    this.world.add(l);
    this.lights.push(l);
    return l;
  }

  flame(x, y, z, size = 0.18, color = '#ff9a3a') {
    const core = this.mesh(new THREE.ConeGeometry(size * 0.45 * M, size * 1.6 * M, 8), flat('#fff1b0', { emissive: '#ffcf6b', ei: 3 }), x, y + size * 0.8, z, { shadow: false });
    const outer = this.mesh(new THREE.ConeGeometry(size * 0.7 * M, size * 2.2 * M, 8), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }), x, y + size, z, { shadow: false });
    this.dyn.add(core).add(outer);
    this.anim.push((t) => {
      const k = 1 + Math.sin(t * 0.02 + x * 7) * 0.12 + Math.sin(t * 0.047 + z) * 0.08;
      core.scale.set(1, k, 1);
      outer.scale.set(1, k * 1.05, 1);
    });
  }

  // a soft beam of light (fake volumetric) hanging from (x,y,z) along dir
  shaft(x, y, z, dir, length, radius, color = '#fff2cc', opacity = 0.18) {
    const geo = new THREE.CylinderGeometry(radius * 0.35 * M, radius * M, length * M, 24, 1, true);
    geo.translate(0, -length * M / 2, 0);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { color: { value: new THREE.Color(color) }, opacity: { value: opacity }, len: { value: length * M } },
      vertexShader: 'varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = position.y; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform vec3 color; uniform float opacity; uniform float len; varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float along = clamp(1.0 + vY/len, 0.0, 1.0); float rim = pow(abs(dot(vN, vV)), 1.5); gl_FragColor = vec4(color, opacity * along * along * rim); }',
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x * M, y * M, z * M);
    // the cylinder hangs along -Y; tip it so -Y points along dir
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(...dir).normalize());
    this.world.add(m);
    const ph = this.r() * 10;
    this.anim.push((t) => { mat.uniforms.opacity.value = opacity * (0.8 + 0.2 * Math.sin(t * 0.0008 + ph)); });
    return m;
  }

  water(w, d, x, y, z, color = '#5fa8d8') {
    if (!this.reflectSize) {
      // low quality: a glossy surface lit by the environment instead of a second render of the scene
      return this.plane(w, d, new THREE.MeshStandardMaterial({ color, roughness: 0.12, metalness: 0.55 }), x, y, z);
    }
    const mirror = new Reflector(new THREE.PlaneGeometry(w * M, d * M), { clipBias: 0.003, textureWidth: this.reflectSize, textureHeight: this.reflectSize, color: new THREE.Color(color) });
    mirror.rotation.x = -Math.PI / 2;
    mirror.position.set(x * M, y * M, z * M);
    this.world.add(mirror);
    const tint = this.plane(w, d, new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.3, roughness: 0.08, metalness: 0.1, depthWrite: false }), x, y + 0.02, z);
    this.anim.push((t) => { tint.material.opacity = 0.28 + Math.sin(t * 0.002) * 0.04; });
    return mirror;
  }

  // ---- props (real sizes)
  table(x, z, rot = 0, top = '#8a5a34') {
    const g = new THREE.Group(); g.position.set(x * M, 0, z * M); g.rotation.y = rot; this.world.add(g);
    const wood = texMat('grain' + top, PAINT.grain(top), { repeat: [2, 1] });
    this.box(1.8, 0.08, 0.95, wood, 0, 0.7, 0, { parent: g });
    for (const [lx, lz] of [[-0.75, -0.35], [0.75, -0.35], [-0.75, 0.35], [0.75, 0.35]]) this.box(0.1, 0.7, 0.1, wood, lx, 0, lz, { parent: g, surface: false });
    const mug = flat('#c9a35a', { rough: 0.5, metal: 0.3 });
    for (let i = 0; i < 2 + Math.floor(this.r() * 3); i++) this.cyl(0.05, 0.045, 0.14, mug, -0.7 + this.r() * 0.3 + (i % 2) * 1.1, 0.78, -0.3 + this.r() * 0.6, 10, { parent: g, surface: false });
    return g;
  }

  stool(x, z) {
    const wood = texMat('grain#6b4424', PAINT.grain('#6b4424'));
    this.cyl(0.22, 0.22, 0.06, wood, x, 0.42, z);
    for (let i = 0; i < 3; i++) { const a = i * 2.09; this.cyl(0.03, 0.035, 0.42, wood, x + Math.cos(a) * 0.14, 0, z + Math.sin(a) * 0.14, 6, { surface: false }); }
  }

  barrel(x, z, y = 0) {
    const pts = [];
    for (let i = 0; i <= 10; i++) { const k = i / 10; pts.push(new THREE.Vector2((0.3 + Math.sin(k * Math.PI) * 0.06) * M, k * 0.9 * M)); }
    this.mesh(new THREE.LatheGeometry(pts, 16), texMat('staves', PAINT.planks('#7a4a26'), { repeat: [3, 1] }), x, y, z);
    for (const h of [0.15, 0.75]) this.mesh(new THREE.TorusGeometry((0.32 + Math.sin(h / 0.9 * Math.PI) * 0.05) * M, 0.018 * M, 6, 18), flat('#3a3a40', { metal: 0.6, rough: 0.4 }), x, y + h, z, { shadow: false }).rotation.x = Math.PI / 2;
    this.cyl(0.3, 0.3, 0.02, texMat('grain#6b4424', PAINT.grain('#6b4424')), x, y + 0.88, z, 16);
  }

  crate(x, z, s = 0.8, y = 0) {
    const m = this.box(s, s, s, texMat('crate', PAINT.planks('#9a6a3a')), x, y, z);
    m.rotation.y = this.r() * 0.6;
    return m;
  }

  chest(x, z, rot = 0, gold = true) {
    const g = new THREE.Group(); g.position.set(x * M, 0, z * M); g.rotation.y = rot; this.world.add(g);
    const wood = texMat('chest', PAINT.planks('#6b3e1e'));
    this.box(1, 0.5, 0.6, wood, 0, 0, 0, { parent: g });
    const lid = this.mesh(new THREE.CylinderGeometry(0.3 * M, 0.3 * M, 1 * M, 12, 1, false, 0, Math.PI), wood, 0, 0.5, 0, { parent: g, surface: true });
    lid.rotation.z = Math.PI / 2;
    this.box(1.02, 0.08, 0.62, flat('#c9a046', { metal: 0.8, rough: 0.35 }), 0, 0.46, 0, { parent: g, surface: false });
    if (gold) this.ball(0.1, flat('#ffd36a', { metal: 1, rough: 0.25, emissive: '#7a5a10', ei: 0.4 }), 0.6, 0.1, 0.3, 0, { parent: g });
  }

  coins(x, z, radius, n = 160) {
    const geo = new THREE.CylinderGeometry(0.05 * M, 0.05 * M, 0.015 * M, 10);
    const inst = new THREE.InstancedMesh(geo, flat('#e6c04a', { metal: 1, rough: 0.28, emissive: '#5a3a00', ei: 0.35 }), n);
    const o = new THREE.Object3D();
    for (let i = 0; i < n; i++) {
      const a = this.r() * Math.PI * 2, d = Math.sqrt(this.r()) * radius;
      const h = Math.sqrt(Math.max(0, 1 - (d / radius) ** 2)) * radius * 0.45;
      o.position.set((x + Math.cos(a) * d) * M, (h + 0.01) * M, (z + Math.sin(a) * d) * M);
      o.rotation.set(this.r() * 0.8, this.r() * 3, this.r() * 0.8);
      o.updateMatrix();
      inst.setMatrixAt(i, o.matrix);
    }
    inst.castShadow = true; inst.receiveShadow = true;
    this.world.add(inst);
    const mound = this.mesh(new THREE.SphereGeometry(radius * M, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), flat('#c99a2a', { metal: 0.9, rough: 0.35, emissive: '#4a2e00', ei: 0.3 }), x, 0, z, { surface: true });
    mound.scale.y = 0.45;
  }

  candle(x, y, z) {
    this.cyl(0.03, 0.035, 0.18, flat('#efe6cf'), x, y, z, 8, { surface: false });
    this.flame(x, y + 0.18, z, 0.05);
  }

  torch(x, z, h = 2.1, wall = false, lit = true) {
    if (wall) this.box(0.08, 0.5, 0.08, flat('#3b2a1e'), x, h - 0.45, z, { surface: false });
    else this.cyl(0.05, 0.07, h, texMat('bark#4a3624', PAINT.bark('#4a3624')), x, 0, z, 8, { surface: false });
    this.cyl(0.11, 0.06, 0.16, flat('#2a2a30', { metal: 0.7, rough: 0.4 }), x, h, z, 8, { surface: false });
    this.flame(x, h + 0.14, z, 0.2);
    if (lit) this.light('#ff9a46', 9000, 11, x, h + 0.5, z, 0.18);
    this.emitters.push({ type: 'embers', pos: [x, h + 0.3, z], area: [0.3, 0.3], rate: 1 });
  }

  pillar(x, z, h, mat) {
    this.cyl(0.42, 0.48, h, mat, x, 0, z, 12, { surface: false });
    this.box(1.1, 0.3, 1.1, mat, x, 0, z);
    this.box(1.1, 0.3, 1.1, mat, x, h - 0.3, z, { surface: false });
  }

  rock(x, z, s, mat, y = 0) {
    const geo = new THREE.DodecahedronGeometry(s * M, 0);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) * (0.8 + this.r() * 0.4), pos.getY(i) * (0.55 + this.r() * 0.3), pos.getZ(i) * (0.8 + this.r() * 0.4));
    geo.computeVertexNormals();
    const m = this.mesh(geo, mat, x, y + s * 0.3, z, { surface: true });
    m.rotation.y = this.r() * 6;
    return m;
  }

  tree(x, z, h = 10, leaf = '#3d7f3a', kind = 'oak', shadow = true) {
    const bark = texMat('bark#5a3b22', PAINT.bark('#5a3b22'), { repeat: [2, 3] });
    const leaves = texMat('leaves' + leaf, PAINT.leaves(leaf), { repeat: [2, 2], rough: 0.9 });
    if (kind === 'pine') {
      this.cyl(0.25, 0.4, h * 0.35, bark, x, 0, z, 8, { surface: false, shadow });
      for (let i = 0; i < 4; i++) this.cone((2.6 - i * 0.5) * h / 10, h * 0.32, leaves, x, h * (0.22 + i * 0.17), z, 9, { shadow });
    } else {
      this.cyl(0.32, 0.5, h * 0.6, bark, x, 0, z, 8, { surface: false, shadow });
      for (let i = 0; i < 6; i++) {
        const a = this.r() * 6.28, d = this.r() * 1.6;
        this.ball((1.6 + this.r() * 1.2) * h / 10, leaves, x + Math.cos(a) * d, h * (0.62 + this.r() * 0.3), z + Math.sin(a) * d, 1, { shadow });
      }
    }
  }

  palm(x, z, h = 7) {
    const t = this.cyl(0.16, 0.28, h, texMat('bark#8a6a42', PAINT.bark('#8a6a42'), { repeat: [1, 4] }), x, 0, z, 8, { surface: false });
    t.rotation.z = (this.r() - 0.5) * 0.15;
    const leaf = texMat('leaves#3f8a3a', PAINT.leaves('#3f8a3a'));
    for (let i = 0; i < 7; i++) {
      const g = new THREE.Group();
      g.position.set(x * M, h * M, z * M);
      g.rotation.y = i * 0.9;
      this.world.add(g);
      const l = this.box(3, 0.06, 0.7, leaf, 1.4, -0.4, 0, { parent: g, surface: false });
      l.rotation.z = -0.4;
    }
    for (let i = 0; i < 3; i++) this.ball(0.16, flat('#6b4a2a'), x + Math.cos(i * 2) * 0.25, h - 0.2, z + Math.sin(i * 2) * 0.25, 0);
  }

  deadTree(x, z, h = 7) {
    const bark = texMat('bark#3a2e2a', PAINT.bark('#3a2e2a'), { repeat: [1, 3] });
    this.cyl(0.15, 0.35, h, bark, x, 0, z, 7, { surface: false });
    for (let k = 0; k < 4; k++) {
      const g = new THREE.Group();
      g.position.set(x * M, h * (0.45 + k * 0.12) * M, z * M);
      g.rotation.set(0, k * 1.7 + this.r(), (k % 2 ? 1 : -1) * (0.7 + this.r() * 0.4));
      this.world.add(g);
      this.cyl(0.04, 0.11, h * 0.4, bark, 0, 0, 0, 6, { parent: g, surface: false });
    }
  }

  wall(w, h, mat, x, z, rotY = 0, d = 0.6) {
    const m = this.box(w, h, d, mat, x, 0, z, { bevel: 0.02, surface: false });
    m.rotation.y = rotY;
    return m;
  }

  // shapes spread along an arc behind the stage, for parallax depth
  backdrop(fn, n, r0, r1, arc = [Math.PI * 0.9, Math.PI * 2.1]) {
    for (let i = 0; i < n; i++) {
      const a = arc[0] + (i / Math.max(1, n - 1)) * (arc[1] - arc[0]) + (this.r() - 0.5) * 0.15;
      const d = r0 + this.r() * (r1 - r0);
      fn(Math.cos(a) * d, Math.sin(a) * d, i);
    }
  }

  mountains(n, r0, r1, color, snow = null, h = [30, 70], arc = [0, Math.PI * 2]) {
    const mat = texMat('rock' + color, PAINT.rock(color), { repeat: [3, 3] });
    const cap = snow ? flat(snow, { rough: 0.6 }) : null;
    this.backdrop((x, z) => {
      const hh = h[0] + this.r() * (h[1] - h[0]);
      const m = this.cone(hh * 0.8, hh, mat, x, 0, z, 7, { shadow: false });
      m.rotation.y = this.r() * 6;
      if (cap) this.cone(hh * 0.8 * 0.32, hh * 0.32, cap, x, hh * 0.685, z, 7, { shadow: false }).rotation.y = m.rotation.y;
    }, n, r0, r1, arc);
  }

  stars(n = 900) {
    const geo = new THREE.BufferGeometry();
    const p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = this.r() * Math.PI * 2, e = 0.08 + this.r() * 1.3;
      p.set([Math.cos(a) * Math.cos(e) * 5000, Math.sin(e) * 5000, Math.sin(a) * Math.cos(e) * 5000], i * 3);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.world.add(new THREE.Points(geo, new THREE.PointsMaterial({ size: 16, map: DOT, transparent: true, depthWrite: false, color: '#dfe8ff', fog: false })));
  }

  mist(n, area, color = '#cfd8ea', y = 0.4, opacity = 0.12) {
    for (let i = 0; i < n; i++) {
      const m = this.plane(6 + this.r() * 6, 3 + this.r() * 3, new THREE.MeshBasicMaterial({ color, map: DOT, transparent: true, opacity, depthWrite: false }), (this.r() - 0.5) * area, y + this.r() * 0.6, (this.r() - 0.5) * area * 0.7);
      const sp = 0.0003 + this.r() * 0.0004, ph = this.r() * 10, x0 = m.position.x;
      this.anim.push((t) => { m.position.x = x0 + Math.sin(t * sp + ph) * 1.5 * M; m.material.opacity = opacity * (0.7 + 0.3 * Math.sin(t * 0.0007 + ph)); });
    }
  }
}

// ---------------------------------------------------------------- locations
// interior sets use a solid background + room reflections; outdoor sets a physical sky.
export const LOCATIONS = [
  {
    id: 'tavern', name: 'Tavern', interior: true, bg: '#120b08', fog: ['#1a0f0a', 0.0007],
    hemi: ['#ffd9a8', '#2a1a10', 0.45], env: 0.25, bloom: 0.8, exposure: 1.1,
    grade: { tint: [1.08, 0.98, 0.86], contrast: 1.08, saturation: 1.05, vignette: 0.55 },
    particles: [{ type: 'dust', area: [16, 5, 10], center: [0, 2, -1], count: 220 }],
    build(k) {
      k.plane(22, 16, texMat('tavfloor', PAINT.planks('#7a4e2c'), { repeat: [10, 7] }), 0, 0, 0, { surface: true });
      const plaster = texMat('plaster', PAINT.plaster('#cdb894'), { repeat: [6, 2] });
      const beam = texMat('grain#3b2414', PAINT.grain('#3b2414'), { repeat: [1, 4] });
      k.wall(22, 6, plaster, 0, -8, 0);
      k.wall(16, 6, plaster, -11, 0, Math.PI / 2);
      k.wall(16, 6, plaster, 11, 0, Math.PI / 2);
      for (const x of [-10, -5, 5, 10]) k.box(0.35, 6, 0.35, beam, x, 0, -7.6, { surface: false });
      k.box(22, 0.35, 0.4, beam, 0, 3.2, -7.6, { surface: false });
      for (const z of [-6, -2, 2, 6]) { k.box(0.35, 6, 0.35, beam, -10.6, 0, z, { surface: false }); k.box(0.35, 6, 0.35, beam, 10.6, 0, z, { surface: false }); }
      // fireplace
      const stone = texMat('fire-stone', PAINT.blocks('#8a8580'), { repeat: [3, 2] });
      k.box(4, 3.2, 1.2, stone, 0, 0, -7.3, { surface: false });
      k.box(2.4, 1.5, 0.3, flat('#120806'), 0, 0.2, -6.65, { surface: false });
      k.box(4.6, 0.3, 1.5, stone, 0, 3.2, -7.2);
      const logs = texMat('bark#4a3624', PAINT.bark('#4a3624'));
      for (let i = 0; i < 3; i++) k.log(0.1, 1.1, logs, -0.3 + i * 0.3, -6.5, 0.2 - i * 0.2);
      k.flame(-0.3, 0.25, -6.45, 0.42); k.flame(0.25, 0.25, -6.4, 0.34); k.flame(0, 0.25, -6.5, 0.5);
      k.light('#ff8a3a', 60000, 22, 0, 1.2, -5.6, 0.22);
      k.emitters.push({ type: 'embers', pos: [0, 0.6, -6.4], area: [1, 0.4], rate: 4 });
      // bar + shelves
      k.box(5, 1.05, 0.7, texMat('grain#5a3519', PAINT.grain('#5a3519'), { repeat: [4, 1] }), -7, 0, -4.5, { surface: false });
      k.box(5.2, 0.08, 0.9, texMat('grain#8a5a34', PAINT.grain('#8a5a34')), -7, 1.05, -4.5);
      k.box(4.8, 2.6, 0.5, texMat('shelf', PAINT.books()), -7, 1.1, -7.4, { surface: false });
      for (const x of [-8.6, -7.6, -6.4, -5.5]) k.cyl(0.06, 0.08, 0.3, flat(['#2c5e3a', '#7a1f2a', '#1f4a8a'][Math.floor(k.r() * 3)], { rough: 0.15, metal: 0.2 }), x, 1.13, -4.5, 8, { surface: false });
      k.barrel(8.8, -6.6); k.barrel(9.6, -6.4); k.barrel(9.2, -6.5, 0.9);
      k.crate(8.5, 2, 0.9); k.crate(9.5, 2.6, 0.7); k.crate(8.9, 2.3, 0.6, 0.9);
      for (const [x, z, r] of [[-4, 1, 0.2], [4.5, 0.5, -0.3], [-2.5, -3.5, 0.1], [3.5, -3.8, -0.1]]) {
        k.table(x, z, r);
        k.stool(x - 1.2, z + 0.7); k.stool(x + 1.2, z - 0.6); k.stool(x + 0.3, z + 0.9);
        k.candle(x + 0.15, 0.78, z);
        if (z > 0) k.light('#ffb066', 3500, 7, x + 0.15, 1.3, z, 0.15);
      }
      k.plane(5, 3.2, texMat('rug', PAINT.rug('#7a1f2a', '#d4a63a'), { rough: 1 }), 0, 0.01, -2.2);
      // window with moonlight
      k.box(1.6, 2, 0.2, flat('#a8c8ff', { emissive: '#7fa6e8', ei: 1.4 }), 6, 2.2, -7.65, { surface: false });
      k.shaft(6, 4.2, -7.4, [-0.3, -1, 1.1], 8, 1.4, '#9fc0ff', 0.12);
    },
  },
  {
    id: 'dungeon', name: 'Dungeon', interior: true, bg: '#07070b', fog: ['#0b0b12', 0.0011],
    hemi: ['#8fa2ff', '#140f14', 0.35], env: 0.2, bloom: 0.9, exposure: 1.15,
    grade: { tint: [0.92, 0.98, 1.1], contrast: 1.12, saturation: 0.9, vignette: 0.65 },
    particles: [{ type: 'dust', area: [14, 5, 10], center: [0, 2, -1], count: 180 }],
    build(k) {
      k.plane(22, 16, texMat('dun-floor', PAINT.blocks('#5d5a63', 4), { repeat: [8, 6] }), 0, 0, 0, { surface: true });
      const wallm = texMat('dun-wall', PAINT.blocks('#4b4852', 6), { repeat: [6, 2] });
      k.wall(22, 7, wallm, 0, -8, 0, 1);
      k.wall(16, 7, wallm, -11, 0, Math.PI / 2, 1);
      k.wall(16, 7, wallm, 11, 0, Math.PI / 2, 1);
      const pil = texMat('dun-pillar', PAINT.blocks('#5a5660', 8), { repeat: [2, 3] });
      for (const z of [-5, -1, 3]) { k.pillar(-6.5, z, 6, pil); k.pillar(6.5, z, 6, pil); }
      const iron = flat('#2c2c32', { metal: 0.8, rough: 0.5 });
      k.box(4.4, 3.8, 0.3, flat('#06060a'), 0, 0, -7.55, { surface: false });
      for (let i = 0; i < 9; i++) k.cyl(0.05, 0.05, 3.4, iron, -1.6 + i * 0.4, 0, -7.3, 6, { surface: false });
      k.box(3.8, 0.18, 0.18, iron, 0, 3.3, -7.3, { surface: false });
      k.box(3.8, 0.18, 0.18, iron, 0, 1.6, -7.3, { surface: false });
      for (const [x, z] of [[-10.4, -4], [-10.4, 3], [10.4, -4], [10.4, 3], [-3, -7.4], [3, -7.4]]) k.torch(x, z, 2.4, true, Math.abs(z) > 5 || z > 0);
      k.chest(4, -5.5, -0.4);
      k.coins(4.4, -4.2, 0.6, 60);
      const rubble = texMat('rock#4a474f', PAINT.rock('#4a474f'));
      for (let i = 0; i < 8; i++) k.rock(-9 + k.r() * 18, -7 + k.r() * 4, 0.25 + k.r() * 0.4, rubble);
      const bone = flat('#e8e2d0');
      for (let i = 0; i < 5; i++) k.log(0.035, 0.45, bone, -3 + k.r() * 1.5, -5 + k.r() * 1.5, k.r() * 3);
      k.ball(0.13, bone, -2.5, 0.13, -4.2);
      // grate in the ceiling letting moonlight in
      k.shaft(-2, 7, -2, [0.15, -1, 0.1], 8, 1.1, '#a8c0ff', 0.13);
      k.box(1.4, 0.1, 1.4, iron, -2, 6.95, -2, { surface: false });
      k.light('#9ab8ff', 6000, 10, -2, 1.5, -1.8, 0);
    },
  },
  {
    id: 'forest', name: 'Forest Glade', sky: { elevation: 32, azimuth: 160, turbidity: 6, rayleigh: 1.6 }, fog: ['#b4cad6', 0.00022],
    hemi: ['#eaf4ff', '#3a5a2a', 0.6], sun: ['#fff1c9', 3.2, [60, 120, 40]], env: 0.6, bloom: 0.4, exposure: 0.95,
    grade: { tint: [1.0, 1.03, 0.96], contrast: 1.06, saturation: 1.1, vignette: 0.35 },
    particles: [{ type: 'pollen', area: [18, 4, 14], center: [0, 1.5, 0], count: 200 }],
    build(k) {
      k.plane(160, 160, texMat('grass', PAINT.grass(), { repeat: [80, 80], strength: 2 }), 0, 0, 0, { surface: true });
      k.plane(30, 4.2, texMat('mud', PAINT.noise('#5a4a32'), { repeat: [10, 1] }), 0, 0.01, -9);
      k.water(30, 3, 0, 0.03, -9, '#4f9cc8');
      k.log(0.4, 5, texMat('bark#5a3b22', PAINT.bark('#5a3b22')), 3.5, 2.5, 0.4);
      for (let i = 0; i < 16; i++) {
        const a = Math.PI + 0.1 + (i / 15) * (Math.PI - 0.2), d = 12 + k.r() * 6;
        k.tree(Math.cos(a) * d, Math.sin(a) * d * 0.8 - 2, 9 + k.r() * 6, ['#2f6b34', '#3d7f3a', '#4a8a3a'][i % 3], i % 3 === 0 ? 'pine' : 'oak');
      }
      k.tree(-14, 6, 12); k.tree(15, 5, 11, '#4a8a3a');
      const stone = texMat('rock#7d7a72', PAINT.rock('#7d7a72'));
      for (let i = 0; i < 10; i++) k.rock(-10 + k.r() * 20, -6 + k.r() * 8, 0.3 + k.r() * 0.6, stone);
      k.rock(-5, -2, 1.2, stone);
      for (let i = 0; i < 14; i++) {
        const x = -9 + k.r() * 18, z = -5 + k.r() * 10;
        k.cyl(0.03, 0.04, 0.2, flat('#efe6cf'), x, 0, z, 6, { surface: false });
        k.mesh(new THREE.SphereGeometry(0.12 * M, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), flat(['#c0392b', '#d4a63a'][i % 2]), x, 0.19, z);
      }
      const flowerC = ['#e8d14a', '#e86a8a', '#f2f2f2', '#8a7aff'].map((c) => flat(c));
      for (let i = 0; i < 70; i++) k.ball(0.05, flowerC[i % 4], -12 + k.r() * 24, 0.05, -7 + k.r() * 14, 0, { shadow: false });
      k.backdrop((x, z) => k.tree(x, z, 14 + k.r() * 6, '#2a5e30', 'pine', false), 30, 34, 60);
      k.mountains(14, 140, 220, '#6d7a86', '#eef2f6', [40, 80]);
      for (const [x, z] of [[-4, -3], [2, -6], [7, -2]]) k.shaft(x, 14, z, [0.35, -1, 0.25], 16, 2.2, '#fff6d0', 0.06);
    },
  },
  {
    id: 'castle', name: 'Castle Courtyard', sky: { elevation: 45, azimuth: 200, turbidity: 4, rayleigh: 1.2 }, fog: ['#c2d4e2', 0.00018],
    hemi: ['#ffffff', '#5a5550', 0.6], sun: ['#fff4dc', 3.2, [-80, 140, 60]], env: 0.7, bloom: 0.3, exposure: 0.95,
    grade: { tint: [1.02, 1.0, 0.98], contrast: 1.08, saturation: 1.05, vignette: 0.35 },
    particles: [{ type: 'dust', area: [18, 4, 12], center: [0, 1.5, 0], count: 90 }],
    build(k) {
      k.plane(120, 120, texMat('cobble', PAINT.cobble('#8a8580'), { repeat: [40, 40] }), 0, 0, 0, { surface: true });
      const stone = texMat('castle-wall', PAINT.blocks('#9a958c', 6), { repeat: [8, 3] });
      k.wall(28, 9, stone, 0, -11, 0, 1.6);
      k.wall(22, 9, stone, -14, 0, Math.PI / 2, 1.6);
      k.wall(22, 9, stone, 14, 0, Math.PI / 2, 1.6);
      for (let i = 0; i < 14; i++) k.box(1.1, 1.2, 1.7, stone, -13 + i * 2, 9, -11, { surface: false });
      for (let i = 0; i < 10; i++) { k.box(1.7, 1.2, 1.1, stone, -14, 9, -10 + i * 2, { surface: false }); k.box(1.7, 1.2, 1.1, stone, 14, 9, -10 + i * 2, { surface: false }); }
      const tower = texMat('castle-tower', PAINT.blocks('#8d8880', 8), { repeat: [4, 4] });
      for (const [x, z] of [[-14, -11], [14, -11]]) {
        k.cyl(3, 3.2, 14, tower, x, 0, z, 16, { surface: false });
        k.cone(3.8, 6, flat('#2a4a8a', { rough: 0.7 }), x, 14, z, 16);
      }
      // gate (2.1 m doors would be tiny here: castle gates are ~5 m)
      k.box(4.6, 5.6, 1.8, flat('#1d1814'), 0, 0, -10.3, { surface: false });
      for (let i = 0; i < 7; i++) k.cyl(0.07, 0.07, 5.4, flat('#2c2c32', { metal: 0.8 }), -1.8 + i * 0.6, 0, -9.35, 6, { surface: false });
      for (const [x, c] of [[-7, '#9b1f2a'], [7, '#2156b3'], [-10.5, '#d4a63a'], [10.5, '#9b1f2a']]) k.box(1.6, 3.6, 0.08, texMat('banner' + c, PAINT.rug(c, '#d4a63a'), { rough: 1 }), x, 4, -10.15, { surface: false });
      // well
      k.cyl(1.2, 1.3, 0.9, texMat('well', PAINT.blocks('#7d7870', 4), { repeat: [4, 1] }), 6, 0, 4, 18);
      k.cyl(0.95, 0.95, 0.04, flat('#244a6a', { rough: 0.15, metal: 0.3 }), 6, 0.82, 4, 18, { surface: false });
      for (const x of [-1, 1]) k.box(0.15, 2.4, 0.15, texMat('grain#5a3519', PAINT.grain('#5a3519')), 6 + x * 1.05, 0.9, 4, { surface: false });
      k.box(2.6, 0.4, 2.6, flat('#7a2a20'), 6, 3.3, 4, { surface: false }).rotation.y = Math.PI / 4;
      // training dummy, crates, barrels, a cart
      k.cyl(0.08, 0.1, 1.8, flat('#6b4424'), -6, 0, 3, 8, { surface: false });
      k.cyl(0.32, 0.28, 0.8, flat('#c9a46a', { rough: 1 }), -6, 1.0, 3, 10, { surface: false });
      k.ball(0.22, flat('#c9a46a', { rough: 1 }), -6, 2.05, 3);
      for (let i = 0; i < 3; i++) k.crate(9 + i * 0.3, -6 + i * 1.1, 0.8);
      k.crate(9.3, -5.2, 0.6, 0.8);
      k.barrel(10.5, -3); k.barrel(11.1, -2);
      const cart = texMat('cart', PAINT.planks('#8a5a34'));
      k.box(2.4, 0.15, 1.3, cart, -8, 0.7, -4);
      for (const [dx, dz] of [[-0.8, -0.75], [0.8, -0.75], [-0.8, 0.75], [0.8, 0.75]]) k.mesh(new THREE.TorusGeometry(0.4 * M, 0.06 * M, 6, 16), flat('#4a2e1a'), -8 + dx, 0.45, -4 + dz);
      k.box(2.4, 0.5, 0.08, cart, -8, 0.85, -4.62, { surface: false }); k.box(2.4, 0.5, 0.08, cart, -8, 0.85, -3.38, { surface: false });
      for (let i = 0; i < 3; i++) k.ball(0.28, flat('#c9a046', { rough: 1 }), -8.6 + i * 0.6, 1.1, -4, 0);
      k.mountains(12, 160, 240, '#7a8794', '#f2f4f6', [50, 90]);
    },
  },
  {
    id: 'graveyard', name: 'Graveyard', bg: '#060912', fog: ['#0f1626', 0.0009],
    hemi: ['#8fa8ff', '#10141c', 0.4], sun: ['#9db4ff', 1.4, [-60, 90, -100]], env: 0.25, bloom: 0.9, exposure: 1.2,
    grade: { tint: [0.88, 0.97, 1.15], contrast: 1.12, saturation: 0.85, vignette: 0.65 },
    particles: [{ type: 'wisps', area: [18, 3, 14], center: [0, 1.2, -1], count: 40 }],
    build(k) {
      k.stars();
      k.ball(5, flat('#f2f0dc', { emissive: '#dfe8ff', ei: 2.4, fog: false }), -40, 60, -150, 2, { shadow: false });
      k.plane(120, 120, texMat('grave-grass', PAINT.noise('#2e3a2a', 0.45), { repeat: [40, 40] }), 0, 0, 0, { surface: true });
      const stone = texMat('tomb', PAINT.rock('#7b7d86'));
      for (let i = 0; i < 18; i++) {
        const x = -10 + (i % 6) * 4 + k.r(), z = -8 + Math.floor(i / 6) * 3.2 + k.r() * 0.6;
        if (Math.abs(x) < 3 && z > -3) continue;
        const t = k.box(0.7, 0.9 + k.r() * 0.4, 0.18, stone, x, 0, z);
        t.rotation.z = (k.r() - 0.5) * 0.25;
        k.box(0.9, 0.08, 1.8, texMat('grave-dirt', PAINT.noise('#3a3026', 0.4)), x, 0, z + 1.05);
        if (i % 4 === 0) { k.box(0.18, 1.5, 0.18, stone, x + 1.4, 0, z, { surface: false }); k.box(0.8, 0.18, 0.18, stone, x + 1.4, 1.05, z, { surface: false }); }
      }
      // mausoleum
      const marble = texMat('crypt', PAINT.blocks('#8a8c94', 4), { repeat: [3, 2] });
      k.box(7, 4.5, 5, marble, 0, 0, -13);
      k.mesh(new THREE.ConeGeometry(4.8 * M, 2.2 * M, 4), marble, 0, 5.6, -13).rotation.y = Math.PI / 4;
      for (const x of [-2.6, -0.9, 0.9, 2.6]) k.cyl(0.3, 0.32, 4.5, marble, x, 0, -10.3, 12, { surface: false });
      k.box(2, 3, 0.2, flat('#0a0a10'), 0, 0, -10.45, { surface: false });
      k.light('#7fd0ff', 5000, 9, 0, 2, -9.5, 0.3);
      // fence, dead trees, lanterns
      const iron = flat('#1c1c22', { metal: 0.7 });
      for (let i = 0; i < 30; i++) k.cone(0.05, 1.5, iron, -14.5 + i, 0, 9, 4, { surface: false });
      k.box(30, 0.08, 0.08, iron, 0, 1.15, 9, { surface: false });
      for (const [x, z] of [[-12, -4], [12, -6], [-9, -12], [10, -12]]) k.deadTree(x, z, 7 + k.r() * 3);
      k.backdrop((x, z) => k.deadTree(x, z, 8 + k.r() * 5), 18, 26, 45);
      for (const [x, z] of [[-4, 0], [5, -2]]) {
        k.cyl(0.05, 0.07, 2.2, iron, x, 0, z, 6, { surface: false });
        k.box(0.35, 0.45, 0.35, flat('#c9e8ff', { emissive: '#7fd0ff', ei: 2 }), x, 2.2, z, { surface: false });
        k.light('#9ad6ff', 4000, 8, x, 2.4, z, 0.3);
      }
      k.mist(16, 24, '#b8c8e8', 0.3, 0.14);
    },
  },
  {
    id: 'lair', name: "Dragon's Lair", interior: true, bg: '#0d0605', fog: ['#1a0a06', 0.0007],
    hemi: ['#ff9a6a', '#1a0a06', 0.35], env: 0.3, bloom: 0.75, exposure: 1.0,
    grade: { tint: [1.08, 0.96, 0.88], contrast: 1.1, saturation: 1.0, vignette: 0.6 },
    particles: [{ type: 'embers', area: [18, 1, 12], center: [0, 0.3, -2], count: 260 }],
    build(k) {
      const rockm = texMat('lair-rock', PAINT.rock('#3a2a26'), { repeat: [14, 14] });
      k.plane(30, 22, rockm, 0, 0, 0, { surface: true });
      const wallRock = texMat('lair-wall', PAINT.rock('#2e2220'), { repeat: [3, 3] });
      k.backdrop((x, z) => { const m = k.rock(x, z, 2.5 + k.r() * 2.5, wallRock); m.scale.y = 2.4 + k.r(); }, 22, 12, 15, [Math.PI * 0.95, Math.PI * 2.05]);
      for (let i = 0; i < 10; i++) { const m = k.cone(0.7 + k.r() * 0.6, 3 + k.r() * 4, wallRock, -11 + k.r() * 22, 0, -8.5 - k.r() * 3, 6); m.rotation.z = (k.r() - 0.5) * 0.25; }
      const lava = texMat('lava', PAINT.lava(), { repeat: [3, 1], emissive: '#ff4a0a', emissiveIntensity: 1.3, rough: 0.6 });
      const river = k.plane(30, 2.2, lava, 0, 0.03, -7.2);
      k.dyn.add(river);
      k.anim.push((t) => { river.material.map.offset.x = t * 0.00004; });
      for (const x of [-8, 0, 8]) k.light('#ff6a2a', 30000, 16, x, 1, -6.5, 0.2);
      k.emitters.push({ type: 'embers', pos: [0, 0.2, -7.2], area: [26, 2], rate: 6 });
      k.coins(-3, -3.5, 2.2, 260); k.coins(3.5, -4.2, 1.6, 180);
      k.chest(0.2, -4.8, 0.2); k.chest(-6, -2.5, 0.9);
      const gold = flat('#e6c04a', { metal: 1, rough: 0.3 });
      for (let i = 0; i < 4; i++) k.cyl(0.07, 0.1, 0.3, gold, -2 + k.r() * 6, 0, -2.5 + k.r() * 1.5, 10, { surface: false });
      k.ball(0.25, flat('#ff3030', { emissive: '#ff1010', ei: 1.6, metal: 0.3 }), 0.4, 0.25, -3.8);
      // skeleton of a past adventurer + a dragon skull
      k.ball(0.14, flat('#e8e2d0'), 5.5, 0.14, -1);
      const bone = flat('#d8d0bc');
      const skull = k.ball(1.1, bone, -8, 0.7, -5, 1);
      skull.scale.set(1.6, 0.75, 1);
      for (const dz of [-0.5, 0.5]) k.cone(0.15, 1.2, bone, -9.2, 1.0, -5 + dz, 6).rotation.z = 1.2;
      for (let i = 0; i < 6; i++) k.rock(-8 + k.r() * 16, 1 + k.r() * 5, 0.4 + k.r() * 0.6, rockm);
    },
  },
  {
    id: 'snow', name: 'Snowy Peak', sky: { elevation: 12, azimuth: 120, turbidity: 3, rayleigh: 2.2 }, fog: ['#dce6f0', 0.00025],
    hemi: ['#ffffff', '#9ab0c8', 0.55], sun: ['#ffe6cc', 2.4, [120, 60, 80]], env: 0.6, bloom: 0.25, exposure: 0.75,
    grade: { tint: [0.95, 1.0, 1.08], contrast: 1.06, saturation: 0.95, vignette: 0.35 },
    particles: [{ type: 'snow', area: [26, 12, 20], center: [0, 6, 0], count: 700 }],
    build(k) {
      k.plane(160, 160, texMat('snow', PAINT.noise('#eef3f8', 0.1, 900, 4), { repeat: [50, 50], strength: 1.5, rough: 0.7 }), 0, 0, 0, { surface: true });
      k.water(8, 5, 6, 0.04, -4, '#a8d4ee');
      for (let i = 0; i < 14; i++) {
        const a = Math.PI + 0.1 + (i / 13) * (Math.PI - 0.2), d = 11 + k.r() * 6;
        k.tree(Math.cos(a) * d, Math.sin(a) * d * 0.8, 9 + k.r() * 5, '#dfe8ee', 'pine');
      }
      const ice = texMat('ice-rock', PAINT.rock('#9ab8d0'), { rough: 0.4 });
      for (let i = 0; i < 10; i++) k.rock(-10 + k.r() * 20, -7 + k.r() * 10, 0.3 + k.r() * 0.8, ice);
      k.rock(-5, -3, 1.6, ice);
      // abandoned camp: tent + fire
      const canvasM = texMat('tent', PAINT.noise('#8a6a4a', 0.2), { rough: 1 });
      k.mesh(new THREE.ConeGeometry(1.6 * M, 2 * M, 4), canvasM, -6, 1, 3).rotation.y = Math.PI / 4;
      for (let i = 0; i < 6; i++) k.rock(3 + Math.cos(i) * 0.6, 4 + Math.sin(i) * 0.6, 0.15, ice);
      k.flame(3, 0.05, 4, 0.3);
      k.light('#ff9a46', 12000, 10, 3, 0.8, 4, 0.2);
      k.emitters.push({ type: 'embers', pos: [3, 0.4, 4], area: [0.5, 0.5], rate: 2 });
      k.backdrop((x, z) => k.tree(x, z, 12 + k.r() * 5, '#e8eef2', 'pine', false), 26, 30, 55);
      k.mountains(16, 110, 200, '#8aa0b4', '#ffffff', [50, 110]);
    },
  },
  {
    id: 'desert', name: 'Desert Ruins', sky: { elevation: 55, azimuth: 230, turbidity: 9, rayleigh: 0.8 }, fog: ['#f0d6a8', 0.0002],
    hemi: ['#fff2dc', '#c8a06a', 0.6], sun: ['#ffe2b0', 3.4, [100, 150, 40]], env: 0.6, bloom: 0.3, exposure: 0.9,
    grade: { tint: [1.1, 1.0, 0.86], contrast: 1.08, saturation: 1.06, vignette: 0.4 },
    particles: [{ type: 'sand', area: [24, 2, 16], center: [0, 0.6, 0], count: 260 }],
    build(k) {
      k.plane(160, 160, texMat('sand', PAINT.sand('#d9b779'), { repeat: [50, 50], strength: 2 }), 0, 0, 0, { surface: true });
      const sandstone = texMat('sandstone', PAINT.blocks('#d8c49a', 4), { repeat: [1, 3] });
      for (let i = 0; i < 7; i++) {
        const x = -9 + i * 3, z = -7 + (i % 2) * 0.8, h = i === 2 || i === 4 ? 6 : 2 + k.r() * 3;
        k.cyl(0.55, 0.6, h, sandstone, x, 0, z, 14, { surface: false });
        k.box(1.4, 0.35, 1.4, sandstone, x, h, z);
      }
      k.box(7.6, 0.6, 1.4, sandstone, -0.5, 6.35, -7.4, { surface: false });
      k.log(0.6, 4, sandstone, -6, 2, 0.6);
      for (let s = 0; s < 3; s++) k.box(6 - s * 1.6, 0.4, 4 - s * 1.2, sandstone, 5, s * 0.4, -2);
      k.box(0.9, 5, 0.9, texMat('obelisk', PAINT.blocks('#c8ad7c', 8), { repeat: [1, 3] }), 5, 1.2, -2.9, { surface: false });
      k.cone(0.65, 0.8, flat('#d4a63a', { metal: 0.8, rough: 0.3 }), 5, 6.2, -2.9, 4);
      k.water(5, 3.5, -6, 0.04, -2, '#3f9ec8');
      k.palm(-8.5, -3.5, 7); k.palm(-3.6, -0.8, 6);
      const cactus = flat('#4f8a3a');
      for (let i = 0; i < 4; i++) { const x = 9 + k.r() * 3, z = 1 + i * 1.5; k.cyl(0.22, 0.26, 2.2, cactus, x, 0, z, 10, { surface: false }); k.cyl(0.14, 0.14, 0.8, cactus, x + 0.4, 1.1, z, 8, { surface: false }); }
      k.backdrop((x, z) => { const m = k.mesh(new THREE.SphereGeometry(30 * M, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), texMat('dune', PAINT.sand('#d0a868'), { repeat: [8, 4] }), x, 0, z, { shadow: false }); m.scale.set(1.6, 0.3, 1); }, 10, 70, 130, [0, Math.PI * 2]);
    },
  },
  {
    id: 'beach', name: 'Pirate Cove', sky: { elevation: 9, azimuth: 300, turbidity: 6, rayleigh: 2.2 }, fog: ['#e8c8a8', 0.00012],
    hemi: ['#ffe0c0', '#6a5a4a', 0.55], sun: ['#ffbf80', 2.8, [-120, 35, 70]], env: 0.55, bloom: 0.3, exposure: 0.7,
    grade: { tint: [1.12, 0.98, 0.9], contrast: 1.08, saturation: 1.12, vignette: 0.4 },
    particles: [{ type: 'pollen', area: [20, 3, 10], center: [0, 1.5, 2], count: 80 }],
    build(k) {
      k.plane(80, 40, texMat('beach-sand', PAINT.sand('#e8d4a0'), { repeat: [30, 16], strength: 2 }), 0, 0, 10, { surface: true });
      k.water(500, 300, 0, 0.05, -160, '#2f8fc4');
      // dock out into the water
      const plank = texMat('dock', PAINT.planks('#8a6a42'), { repeat: [1, 6] });
      k.box(3, 0.25, 14, plank, 6, 0.55, -6);
      const post = texMat('bark#6b4a2a', PAINT.bark('#6b4a2a'));
      for (let i = 0; i < 6; i++) for (const x of [4.7, 7.3]) k.cyl(0.14, 0.14, 1.3, post, x, -0.4, 0 - i * 2.4, 8, { surface: false });
      // rowing boat moored at the dock
      const hull = k.mesh(new THREE.SphereGeometry(1.2 * M, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), texMat('hull', PAINT.planks('#5a3519'), { repeat: [3, 2] }), 2.8, 0.5, -9);
      hull.scale.set(1, 0.5, 2.4);
      k.box(1.8, 0.1, 0.3, texMat('grain#6b4424', PAINT.grain('#6b4424')), 2.8, 0.45, -9);
      // ship on the horizon
      const ship = new THREE.Group(); ship.position.set(-30 * M, 0, -60 * M); ship.rotation.y = 0.6; k.world.add(ship);
      const shipHull = k.mesh(new THREE.SphereGeometry(5 * M, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), texMat('hull', PAINT.planks('#4a2e18'), { repeat: [4, 2] }), 0, 1.5, 0, { parent: ship, shadow: false });
      shipHull.scale.set(1, 0.6, 3);
      for (const [z, h] of [[-6, 16], [3, 20]]) {
        k.cyl(0.25, 0.3, h, flat('#3a2414'), 0, 1, z, 8, { parent: ship, shadow: false });
        k.box(0.2, h * 0.5, 8, flat('#efe6cf', { rough: 1 }), 0.4, h * 0.35, z, { parent: ship, shadow: false, surface: false });
      }
      k.palm(-8, -0.5, 7.5); k.palm(-11, 3, 6.5); k.palm(11, 4, 7);
      k.chest(-4, 3, 0.5);
      k.coins(-4.3, 4.3, 0.7, 70);
      k.barrel(8.5, 4); k.barrel(9.2, 4.7); k.crate(9, 6, 0.8);
      k.log(0.3, 3, texMat('bark#8a7a5a', PAINT.bark('#8a7a5a')), -1, 6, 1.2);
      const stone = texMat('rock#6d6a70', PAINT.rock('#6d6a70'));
      for (let i = 0; i < 6; i++) k.rock(-14 + k.r() * 5, -1 + k.r() * 6, 0.5 + k.r(), stone);
      k.backdrop((x, z) => { const m = k.cone(30 + k.r() * 20, 25 + k.r() * 20, texMat('isle', PAINT.leaves('#3a6a3a'), { repeat: [4, 4] }), x, -2, z, 7, { shadow: false }); m.rotation.y = k.r() * 6; }, 3, 160, 240, [Math.PI * 1.15, Math.PI * 1.45]);
    },
  },
  {
    id: 'library', name: "Wizard's Library", interior: true, bg: '#0e0a16', fog: ['#160f22', 0.0007],
    hemi: ['#c9b0ff', '#1a1224', 0.45], env: 0.3, bloom: 1.0, exposure: 1.1,
    grade: { tint: [1.02, 0.94, 1.14], contrast: 1.08, saturation: 1.08, vignette: 0.55 },
    particles: [{ type: 'sparkle', area: [16, 6, 10], center: [0, 3, -1], count: 220 }],
    build(k) {
      k.plane(22, 16, texMat('lib-floor', PAINT.planks('#4a2f3a'), { repeat: [10, 7] }), 0, 0, 0, { surface: true });
      const stone = texMat('lib-wall', PAINT.blocks('#5a5068', 6), { repeat: [6, 2] });
      k.wall(22, 8, stone, 0, -8, 0);
      k.wall(16, 8, stone, -11, 0, Math.PI / 2);
      k.wall(16, 8, stone, 11, 0, Math.PI / 2);
      const books = texMat('books', PAINT.books(), { repeat: [2, 2] });
      const frame = texMat('grain#4a2c1c', PAINT.grain('#4a2c1c'));
      for (let i = 0; i < 5; i++) { const x = -8 + i * 4; k.box(3.6, 5, 0.9, frame, x, 0, -7.3, { surface: false }); k.box(3.3, 4.6, 0.1, books, x, 0.2, -6.84, { surface: false }); }
      for (const z of [-4, 0, 4]) { k.box(0.9, 4.2, 3, frame, -10.4, 0, z, { surface: false }); k.box(0.1, 3.8, 2.7, books, -9.94, 0.2, z, { surface: false }); }
      // ladder
      for (const dx of [-0.25, 0.25]) k.box(0.06, 4.6, 0.06, frame, 6 + dx, 0, -6.6, { surface: false }).rotation.x = -0.12;
      for (let i = 0; i < 10; i++) k.box(0.5, 0.04, 0.05, frame, 6, 0.3 + i * 0.44, -6.6 + i * 0.05, { surface: false });
      // desk with an open tome and candles
      const desk = texMat('grain#5a3519', PAINT.grain('#5a3519'));
      k.box(2.4, 0.76, 1.1, desk, 3.5, 0, -3, { surface: false });
      k.box(2.6, 0.08, 1.3, desk, 3.5, 0.76, -3);
      k.box(0.7, 0.05, 0.5, flat('#efe6cf'), 3.3, 0.84, -3, { surface: false });
      for (const dx of [-0.95, 1]) k.candle(3.5 + dx, 0.84, -3.3);
      k.light('#ffc070', 4500, 7, 3.5, 1.4, -3.2, 0.12);
      k.ball(0.18, flat('#bfe4ff', { emissive: '#5ab0ff', ei: 1.5, rough: 0.05 }), 4.3, 1.02, -2.7, 2);
      // summoning circle
      const rune = texture('rune', PAINT.rune()).map;
      const circle = k.plane(5, 5, new THREE.MeshBasicMaterial({ map: rune, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), -3, 0.02, -1);
      k.anim.push((t) => { circle.rotation.z = t * 0.0002; circle.material.opacity = 0.7 + Math.sin(t * 0.003) * 0.3; });
      k.light('#9a7aff', 9000, 9, -3, 0.6, -1, 0.25);
      // floating orbs and books
      for (let i = 0; i < 5; i++) {
        const c = ['#7fd0ff', '#c08aff', '#ffd27a'][i % 3];
        const x = -8 + k.r() * 16, z = -6 + k.r() * 6, y = 3 + k.r() * 2;
        const orb = k.ball(0.2, flat(c, { emissive: c, ei: 3 }), x, y, z, 2, { shadow: false });
        k.dyn.add(orb);
        const ph = k.r() * 10;
        k.anim.push((t) => { orb.position.y = y * M + Math.sin(t * 0.0015 + ph) * 0.25 * M; });
      }
      for (let i = 0; i < 4; i++) {
        const b = k.box(0.4, 0.1, 0.3, flat(['#7a1f2a', '#1f4a8a', '#2c5e3a', '#c9a046'][i]), -6 + i * 3.6, 2.6 + k.r(), -4 + k.r() * 2, { surface: false });
        const ph = k.r() * 10, y0 = b.position.y;
        k.dyn.add(b);
        k.anim.push((t) => { b.position.y = y0 + Math.sin(t * 0.0012 + ph) * 0.3 * M; b.rotation.y = t * 0.0004 + ph; });
      }
      k.plane(6, 4, texMat('rug-lib', PAINT.rug('#2a1a5a', '#c9a046'), { rough: 1 }), 3, 0.01, 2);
      k.box(1.4, 2.2, 0.2, flat('#a8c8ff', { emissive: '#8aa6ff', ei: 1.3 }), 10.65, 3, 0, { surface: false }).rotation.y = Math.PI / 2;
      k.shaft(10.4, 4.6, 0, [-1, -0.8, 0.2], 8, 1.4, '#a8b8ff', 0.1);
    },
  },
  {
    id: 'swamp', name: 'Swamp', sky: { elevation: 8, azimuth: 90, turbidity: 14, rayleigh: 3 }, fog: ['#5a6a50', 0.0009],
    hemi: ['#d8e6a0', '#20281c', 0.5], sun: ['#d8e6a0', 1.6, [80, 60, -60]], env: 0.4, bloom: 0.8, exposure: 1.0,
    grade: { tint: [0.96, 1.06, 0.9], contrast: 1.1, saturation: 0.92, vignette: 0.55 },
    particles: [{ type: 'fireflies', area: [18, 3, 14], center: [0, 1.3, -1], count: 70 }],
    build(k) {
      k.water(120, 120, 0, 0.05, 0, '#3a4a32');
      const mud = texMat('swamp-mud', PAINT.noise('#4a4a30', 0.4), { repeat: [4, 4] });
      for (const [x, z, r] of [[0, 1, 6], [-7, -4, 3.5], [7, -5, 3], [-2, -9, 4]]) {
        const isle = k.mesh(new THREE.CylinderGeometry(r * M, r * 1.15 * M, 0.3 * M, 20), mud, x, 0.1, z, { surface: true });
        isle.scale.z = 0.7;
      }
      for (let i = 0; i < 8; i++) { const a = Math.PI + (i / 7) * Math.PI; k.deadTree(Math.cos(a) * (10 + k.r() * 4), Math.sin(a) * (8 + k.r() * 4), 8 + k.r() * 4); }
      k.backdrop((x, z) => k.deadTree(x, z, 9 + k.r() * 6), 20, 22, 40);
      // witch's hut on stilts
      const wood = texMat('hut', PAINT.planks('#5a4a32'), { repeat: [3, 2] });
      for (const [dx, dz] of [[-1.5, -1.2], [1.5, -1.2], [-1.5, 1.2], [1.5, 1.2]]) k.cyl(0.12, 0.14, 1.6, texMat('bark#3a3226', PAINT.bark('#3a3226')), -2 + dx, 0, -10 + dz, 6, { surface: false });
      k.box(4, 0.2, 3, wood, -2, 1.6, -10);
      k.box(3.4, 2.4, 2.4, wood, -2, 1.8, -10.2, { surface: false });
      k.cone(3.3, 1.8, texMat('thatch', PAINT.bark('#8a7a4a'), { repeat: [6, 2] }), -2, 4.2, -10, 4).rotation.y = Math.PI / 4;
      k.box(0.6, 0.6, 0.1, flat('#ffcf6b', { emissive: '#ffb040', ei: 2 }), -1.2, 2.6, -8.97, { surface: false });
      k.light('#ffb040', 5000, 8, -1.2, 2.6, -8.4, 0.15);
      // cauldron
      k.mesh(new THREE.SphereGeometry(0.5 * M, 14, 8, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.65), flat('#202024', { metal: 0.6, rough: 0.5 }), 3, 0.6, -1);
      k.cyl(0.42, 0.42, 0.02, flat('#7aff6a', { emissive: '#4aff3a', ei: 1.8 }), 3, 0.85, -1, 16, { surface: false });
      k.light('#6aff5a', 4000, 6, 3, 1.4, -1, 0.2);
      k.emitters.push({ type: 'bubbles', pos: [3, 0.9, -1], area: [0.6, 0.6], rate: 2 });
      const reed = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.02 * M, 0.03 * M, 1.4 * M, 4), flat('#6a7a3a'), 200);
      const o = new THREE.Object3D();
      for (let i = 0; i < 200; i++) { o.position.set((-14 + k.r() * 28) * M, 0.7 * M, (-12 + k.r() * 16) * M); o.rotation.set((k.r() - 0.5) * 0.3, 0, (k.r() - 0.5) * 0.3); o.updateMatrix(); reed.setMatrixAt(i, o.matrix); }
      reed.castShadow = true;
      k.world.add(reed);
      const pad = flat('#4f7a3a');
      for (let i = 0; i < 26; i++) k.mesh(new THREE.CircleGeometry(0.35 * M, 10, 0.4, Math.PI * 1.8), pad, -12 + k.r() * 24, 0.08, -10 + k.r() * 18, { shadow: false }).rotation.x = -Math.PI / 2;
      k.mist(14, 26, '#c8d8b0', 0.2, 0.16);
    },
  },
  {
    id: 'cave', name: 'Crystal Cave', interior: true, bg: '#05050c', fog: ['#0a0a18', 0.001],
    hemi: ['#7a8aff', '#0a0a14', 0.4], env: 0.2, bloom: 0.55, exposure: 1.05,
    grade: { tint: [0.95, 0.98, 1.15], contrast: 1.1, saturation: 1.15, vignette: 0.65 },
    particles: [{ type: 'sparkle', area: [18, 5, 12], center: [0, 2, -2], count: 120 }],
    build(k) {
      const rockm = texMat('cave-rock', PAINT.rock('#34313c'), { repeat: [14, 14] });
      k.plane(30, 22, rockm, 0, 0, 0, { surface: true });
      const wallRock = texMat('cave-wall', PAINT.rock('#2a2832'), { repeat: [3, 3] });
      k.backdrop((x, z) => { const m = k.rock(x, z, 2.5 + k.r() * 3, wallRock); m.scale.y = 2.6 + k.r(); }, 24, 12, 15, [Math.PI * 0.95, Math.PI * 2.05]);
      for (let i = 0; i < 12; i++) { const m = k.cone(0.5 + k.r() * 0.5, 2 + k.r() * 4, wallRock, -11 + k.r() * 22, 0, -6 - k.r() * 5, 6); m.rotation.z = (k.r() - 0.5) * 0.2; }
      k.water(6, 4, 5, 0.04, -3.5, '#2a4a8a');
      const colors = ['#5ad7ff', '#c37aff', '#7aff9a'];
      for (let c = 0; c < 6; c++) {
        const col = colors[c % 3];
        const mat = flat(col, { emissive: col, ei: 0.9, rough: 0.2, metal: 0.1 });
        const cx = -9 + c * 3.4 + k.r(), cz = -6 - k.r() * 3;
        for (let i = 0; i < 5; i++) {
          const m = k.mesh(new THREE.OctahedronGeometry((0.35 + k.r() * 0.45) * M, 0), mat, cx + (k.r() - 0.5) * 1.4, 0.5 + k.r() * 0.6, cz + (k.r() - 0.5) * 1.2);
          m.scale.y = 2.2 + k.r() * 1.5; m.rotation.z = (k.r() - 0.5) * 0.7;
        }
        if (c % 2 === 0) k.light(col, 16000, 12, cx + 1.7, 1.4, cz + 1, 0.08);
      }
      for (let i = 0; i < 10; i++) {
        const x = -8 + k.r() * 16, z = -3 + k.r() * 6, h = 0.3 + k.r() * 0.9;
        k.cyl(0.05, 0.07, h, flat('#d8d0c0'), x, 0, z, 6, { surface: false });
        k.mesh(new THREE.SphereGeometry((0.2 + h * 0.3) * M, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), flat('#4af0c0', { emissive: '#2ad0a0', ei: 0.5 }), x, h, z, { shadow: false, surface: true });
      }
      for (let i = 0; i < 6; i++) k.rock(-8 + k.r() * 16, -1 + k.r() * 5, 0.4 + k.r() * 0.6, rockm);
      k.shaft(2, 9, -4, [0.2, -1, 0.1], 10, 1.4, '#c0d8ff', 0.09);
    },
  },
];

// ---------------------------------------------------------------- particles
const PARTICLE = {
  dust: { color: '#ffe8c0', size: 1.6, opacity: 0.45, vel: [0.002, 0.003, 0.002], blend: THREE.AdditiveBlending },
  embers: { color: '#ff8a2a', size: 2.4, opacity: 0.95, vel: [0.004, 0.02, 0.004], rise: true, blend: THREE.AdditiveBlending },
  bubbles: { color: '#9aff8a', size: 2.6, opacity: 0.9, vel: [0.002, 0.012, 0.002], rise: true, blend: THREE.AdditiveBlending },
  snow: { color: '#ffffff', size: 3, opacity: 0.9, vel: [0.006, -0.03, 0.004], fall: true, blend: THREE.NormalBlending },
  pollen: { color: '#fff4b0', size: 2, opacity: 0.7, vel: [0.004, 0.002, 0.003], blend: THREE.AdditiveBlending },
  fireflies: { color: '#d8ff6a', size: 4, opacity: 1, vel: [0.008, 0.004, 0.008], blink: true, blend: THREE.AdditiveBlending },
  sparkle: { color: '#bfe4ff', size: 2.6, opacity: 1, vel: [0.002, 0.004, 0.002], blink: true, blend: THREE.AdditiveBlending },
  wisps: { color: '#8ad8ff', size: 6, opacity: 0.9, vel: [0.006, 0.003, 0.006], blink: true, blend: THREE.AdditiveBlending },
  sand: { color: '#f0d8a0', size: 1.8, opacity: 0.55, vel: [0.04, 0.002, 0.004], blend: THREE.NormalBlending },
};

class Particles {
  constructor(spec) {
    const p = PARTICLE[spec.type];
    this.p = p;
    this.spec = spec;
    const n = spec.count;
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.phase = new Float32Array(n);
    for (let i = 0; i < n; i++) this.spawn(i, true);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.mat = new THREE.PointsMaterial({ color: p.color, size: p.size, map: DOT, transparent: true, opacity: p.opacity, depthWrite: false, blending: p.blend });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
  }

  spawn(i, initial = false) {
    const { area, center } = this.spec;
    const a = this.pos;
    a[i * 3] = (center[0] + (Math.random() - 0.5) * area[0]) * M;
    a[i * 3 + 1] = (center[1] + (Math.random() - 0.5) * area[1]) * M;
    a[i * 3 + 2] = (center[2] + (Math.random() - 0.5) * area[2]) * M;
    if (this.p.rise && !initial) a[i * 3 + 1] = (center[1] - area[1] / 2) * M;
    if (this.p.fall && !initial) a[i * 3 + 1] = (center[1] + area[1] / 2) * M;
    const v = this.p.vel;
    this.vel[i * 3] = (Math.random() - 0.5) * 2 * v[0] * M;
    this.vel[i * 3 + 1] = (this.p.rise ? (0.5 + Math.random()) * v[1] : this.p.fall ? (0.6 + Math.random() * 0.6) * v[1] : (Math.random() - 0.5) * 2 * v[1]) * M;
    this.vel[i * 3 + 2] = (Math.random() - 0.5) * 2 * v[2] * M;
    this.phase[i] = Math.random() * 100;
  }

  update(t, dt) {
    const { area, center } = this.spec;
    const k = dt / 16.7;
    for (let i = 0; i < this.phase.length; i++) {
      const j = i * 3;
      this.pos[j] += this.vel[j] * k + Math.sin(t * 0.001 + this.phase[i]) * 0.02 * M * k;
      this.pos[j + 1] += this.vel[j + 1] * k;
      this.pos[j + 2] += this.vel[j + 2] * k + Math.cos(t * 0.0013 + this.phase[i]) * 0.02 * M * k;
      const y = this.pos[j + 1] / M - center[1];
      if (Math.abs(this.pos[j] / M - center[0]) > area[0] / 2 + 0.5 || Math.abs(y) > area[1] / 2 + 0.5 || Math.abs(this.pos[j + 2] / M - center[2]) > area[2] / 2 + 0.5) this.spawn(i);
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    if (this.p.blink) this.mat.opacity = this.p.opacity * (0.55 + 0.45 * Math.sin(t * 0.004));
  }
}

// one-shot bursts (dust puff on landing, sparkle poof on removal)
class Burst {
  constructor(scene, x, y, z, { count = 26, color = '#e8dcc0', speed = 0.06, up = 0.02, size = 3, life = 700, gravity = 0.0012, floor = 0, blend = THREE.NormalBlending } = {}) {
    this.life = life;
    this.t = 0;
    this.n = count;
    this.floor = floor;
    this.pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.3;
      const s = speed * (0.6 + Math.random() * 0.8) * M;
      this.pos.set([x, y, z], i * 3);
      this.vel.set([Math.cos(a) * s, (up + Math.random() * up) * M, Math.sin(a) * s], i * 3);
    }
    this.gravity = gravity * M;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.mat = new THREE.PointsMaterial({ color, size, map: DOT, transparent: true, opacity: 0.9, depthWrite: false, blending: blend });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.scene = scene;
  }

  update(dt) {
    this.t += dt;
    const k = dt / 16.7;
    for (let i = 0; i < this.n; i++) {
      const j = i * 3;
      this.vel[j] *= 0.94; this.vel[j + 2] *= 0.94;
      this.vel[j + 1] -= this.gravity * k;
      this.pos[j] += this.vel[j] * k;
      this.pos[j + 1] = Math.max(this.floor, this.pos[j + 1] + this.vel[j + 1] * k);
      this.pos[j + 2] += this.vel[j + 2] * k;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.mat.opacity = Math.max(0, 0.9 * (1 - this.t / this.life));
    if (this.t < this.life) return true;
    this.scene.remove(this.points);
    this.points.geometry.dispose();
    this.mat.dispose();
    return false;
  }
}

// colour grade + vignette + a touch of film grain
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, tint: { value: new THREE.Vector3(1, 1, 1) }, contrast: { value: 1 }, saturation: { value: 1 }, vignette: { value: 0.4 }, time: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec3 tint; uniform float contrast; uniform float saturation; uniform float vignette; uniform float time; varying vec2 vUv;
    float rand(vec2 c){ return fract(sin(dot(c, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = c.rgb * tint;
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(l), col, saturation);
      col = (col - 0.18) * contrast + 0.18;
      float v = smoothstep(0.95, 0.25, length(vUv - 0.5) * 1.25);
      col *= mix(1.0, v, vignette);
      col += (rand(vUv * 300.0 + time) - 0.5) * 0.012;
      gl_FragColor = vec4(max(col, 0.0), c.a);
    }`,
};

const ease = {
  outBounce: (x) => { const n = 7.5625, d = 2.75; if (x < 1 / d) return n * x * x; if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75; if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375; return n * (x -= 2.625 / d) * x + 0.984375; },
  outBack: (x) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); },
  outCubic: (x) => 1 - Math.pow(1 - x, 3),
  inBack: (x) => 2.70158 * x * x * x - 1.70158 * x * x,
  linear: (x) => x,
};

// ---------------------------------------------------------------- photo mode
export class PhotoMode {
  /** opts.makeMini(id) -> assembled mini; opts.sprites() -> sprite list; opts.drawThumb(canvas, sprite) */
  constructor(root, opts) {
    this.root = root;
    this.opts = opts;
    this.figures = [];
    this.selected = null;
    this.tweens = [];
    this.bursts = [];
    this.particles = [];
    this.locationId = 'tavern';
    this.open = false;
    root.innerHTML = `
      <header class="photo-top">
        <div class="photo-title"><h2>Photo Mode</h2><small>Pose minis in a scene and take a picture</small></div>
        <div class="photo-cams seg-group" role="group" aria-label="Camera">
          <span class="seg-label">Camera</span>
          <button data-cam="hero" title="Wide shot of the whole scene">${ico('scan')}Wide</button>
          <button data-cam="low" title="Low hero angle, close to the minis">${ico('arrow-down-to-line')}Low</button>
          <button data-cam="top" title="Looking straight down">${ico('arrow-up-to-line')}Top</button>
          <button data-cam="spin" title="Slowly circle the scene (click again to stop)">${ico('orbit')}Orbit</button>
        </div>
        <button class="btn small icon-text" id="photo-q" title="Render quality: lower it if Photo Mode feels slow (it also drops automatically)"></button>
        <button class="btn mango icon-text" id="photo-snap" title="Save a PNG of the scene">${ico('camera')}<span>Take photo</span></button>
        <button class="btn icon-text" id="photo-close" title="Close Photo Mode (Esc)">${ico('x')}<span>Close</span></button>
      </header>
      <nav class="photo-locs" id="photo-locs" aria-label="Location"><span class="seg-label">Scene</span>${LOCATIONS.map((l) => `<button class="chip" data-loc="${l.id}">${l.name}</button>`).join('')}</nav>
      <div class="photo-body">
        <aside class="photo-side">
          <div class="search">
            ${ico('search', 'search-ico')}
            <input id="photo-search" type="search" placeholder="Find a mini" autocomplete="off" aria-label="Find a mini" />
          </div>
          <div class="chip-row wrap photo-types" id="photo-types"></div>
          <div class="photo-count" id="photo-count"></div>
          <div class="photo-list" id="photo-list"></div>
          <p class="hint photo-tip">Drag a mini onto the floor, a table or a rock, or tap it to drop it in.</p>
        </aside>
        <div class="photo-stage" id="photo-stage">
          <div class="photo-flash" id="photo-flash"></div>
          <div class="photo-loading" id="photo-loading">Building the set…</div>
          <div class="photo-help"><span>Drag a mini to move it; it climbs onto tables and rocks</span><span><kbd>Q</kbd><kbd>E</kbd> turn</span><span><kbd>D</kbd> copy</span><span><kbd>Del</kbd> remove</span><span>Drag empty space to look around</span></div>
          <div class="photo-sel hidden" id="photo-sel">
            <b id="photo-sel-name"></b>
            <button class="btn small icon" data-act="left" title="Turn left (Q)" aria-label="Turn left">${ico('rotate-ccw')}</button>
            <button class="btn small icon" data-act="right" title="Turn right (E)" aria-label="Turn right">${ico('rotate-cw')}</button>
            <button class="btn small icon-text" data-act="dup" title="Add another copy of this mini (D)">${ico('copy')}<span>Copy</span></button>
            <button class="btn small icon-text" data-act="del" title="Take it out of the scene (Del)">${ico('trash-2')}<span>Remove</span></button>
          </div>
        </div>
      </div>`;
    this.stage = root.querySelector('#photo-stage');
    this._initThree();
    this._bind();
  }

  _initThree() {
    const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer = r;
    this.stage.prepend(r.domElement);
    this.pmrem = new THREE.PMREMGenerator(r);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 1, 2, 14000);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.minDistance = 2.2 * M;
    this.world = new THREE.Group();
    this.actors = new THREE.Group();
    this.scene.add(this.world, this.actors);
    this.hemi = new THREE.HemisphereLight('#ffffff', '#30283a', 0.6);
    this.sun = new THREE.DirectionalLight('#ffffff', 2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -16 * M, right: 16 * M, top: 16 * M, bottom: -16 * M, near: 10, far: 120 * M });
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.8;
    this.sun.shadow.radius = 4;
    this.scene.add(this.hemi, this.sun, this.sun.target);
    // selection ring
    this.ring = new THREE.Mesh(new THREE.RingGeometry(1, 1.14, 64), new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.9, depthWrite: false, fog: false }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.renderOrder = 5;
    this.ring.visible = false;
    this.scene.add(this.ring);
    this.sky = new Sky();
    this.sky.scale.setScalar(12000);
    this.sky.visible = false;
    this.scene.add(this.sky);
    // render -> ambient occlusion -> bloom -> colour grade -> tone map + sRGB
    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    try {
      this.gtao = new GTAOPass(this.scene, this.camera, 512, 512);
      this.gtao.updateGtaoMaterial({ radius: 0.6 * M, distanceExponent: 1, thickness: 0.8 * M, scale: 1 });
      this.gtao.blendIntensity = 0.8;
      this.composer.addPass(this.gtao);
    } catch (e) { console.warn('ambient occlusion unavailable', e); }
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.8, 0.5, 0.85);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
    // quality: 2 high (ambient occlusion), 1 medium, 0 low (no bloom, smaller shadows)
    this.quality = this._software() ? 0 : matchMedia('(pointer: coarse)').matches || navigator.hardwareConcurrency <= 4 ? 1 : 2;
    this._applyQuality();
    this.ray = new THREE.Raycaster();
    this.ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    new ResizeObserver(() => this._resize()).observe(this.stage);
  }

  // no GPU (software rasteriser): start on low
  _software() {
    try {
      const gl = this.renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
      return /swiftshader|basic render|llvmpipe|software/i.test(name);
    } catch { return false; }
  }

  _applyQuality() {
    const q = this.quality;
    const dpr = window.devicePixelRatio || 1;
    // low and medium render below native resolution and upscale; big win on weak GPUs
    const pr = [0.5, Math.min(dpr, 1) * 0.8, Math.min(dpr, 1.5)][q];
    this.renderer.setPixelRatio(pr);
    this.composer.setPixelRatio(pr);
    if (this.gtao) this.gtao.enabled = q === 2;
    this.bloom.enabled = q >= 1;
    // low: skip post-processing entirely and drop shadows
    this.direct = q === 0;
    if (this.renderer.shadowMap.enabled !== q > 0) {
      this.renderer.shadowMap.enabled = q > 0;
      this.scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => { m.needsUpdate = true; }); });
    }
    const size = q === 0 ? 1024 : 2048;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    const b = this.root.querySelector('#photo-q');
    if (b) b.innerHTML = `${ico('gauge')}<span>Quality: ${['low', 'medium', 'high'][q]}</span>`;
    if (this.kit && this.kit.reflectSize !== [0, 256, 512][q]) this.setLocation(this.locationId, true);   // swap mirror water
    this._perf = { n: 0, sum: 0 };
    this._resize();
  }

  // drop a quality level when frames are consistently slow (measured after the set settles)
  _watchPerf(dt) {
    const p = this._perf;
    if (!p || this.quality === 0 || document.hidden) return;
    p.n++;
    if (p.n < 30) return;
    p.sum += dt;
    if (p.n < 120) return;
    if (p.sum / 90 > 26) { this.quality--; this._applyQuality(); } else this._perf = null;
  }

  _render() {
    if (this.direct) this.renderer.render(this.scene, this.camera);
    else this.composer.render();
  }

  _resize() {
    const w = this.stage.clientWidth, h = this.stage.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setLocation(id, keepCamera = false) {
    const loc = LOCATIONS.find((l) => l.id === id) || LOCATIONS[0];
    this.locationId = loc.id;
    this.root.querySelectorAll('[data-loc]').forEach((b) => b.classList.toggle('active', b.dataset.loc === loc.id));
    this.world.traverse((o) => {
      o.geometry?.dispose();
      if (o.material) [].concat(o.material).forEach((m) => { if (!m.userData.keep) m.dispose(); });
      if (o.isReflector) o.dispose();
    });
    this.world.clear();
    this.particles = [];
    const kit = new Kit(this.world, rng(loc.id.length * 977 + loc.id.charCodeAt(0)));
    kit.reflectSize = [0, 256, 512][this.quality];
    // background + image based lighting
    this.envRT?.dispose();
    if (loc.sky) {
      const u = this.sky.material.uniforms;
      u.turbidity.value = loc.sky.turbidity;
      u.rayleigh.value = loc.sky.rayleigh;
      u.mieCoefficient.value = 0.005;
      u.mieDirectionalG.value = 0.8;
      u.sunPosition.value.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - loc.sky.elevation), THREE.MathUtils.degToRad(loc.sky.azimuth));
      const skyScene = new THREE.Scene();
      this.sky.visible = true;
      skyScene.add(this.sky);
      this.envRT = this.pmrem.fromScene(skyScene, 0.02);
      this.scene.add(this.sky);
      this.scene.background = null;
    } else {
      this.sky.visible = false;
      this.envRT = this.pmrem.fromScene(new RoomEnvironment(), 0.04);
      this.scene.background = new THREE.Color(loc.bg);
    }
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = loc.env;
    this.scene.fog = new THREE.FogExp2(loc.fog[0], loc.fog[1]);
    this.hemi.color.set(loc.hemi[0]);
    this.hemi.groundColor.set(loc.hemi[1]);
    this.hemi.intensity = loc.hemi[2];
    if (loc.sun) {
      this.sun.color.set(loc.sun[0]);
      this.sun.intensity = loc.sun[1];
      this.sun.position.set(...loc.sun[2].map((v) => v * 0.25 * M));
    } else {
      // interiors: a faint key light from the open side so minis never go black
      this.sun.color.set('#ffe2c0');
      this.sun.intensity = 0.45;
      this.sun.position.set(4 * M, 20 * M, 14 * M);
    }
    this.renderer.toneMappingExposure = loc.exposure;
    this.bloom.strength = loc.bloom;
    const g = loc.grade;
    this.grade.uniforms.tint.value.set(...g.tint);
    this.grade.uniforms.contrast.value = g.contrast;
    this.grade.uniforms.saturation.value = g.saturation;
    this.grade.uniforms.vignette.value = g.vignette;
    loc.build(kit);
    kit.merge();
    this.kit = kit;
    this._perf = { n: 0, sum: 0 };
    this.surfaces = kit.surfaces;
    for (const spec of loc.particles || []) this._addParticles(spec);
    for (const e of kit.emitters) this._addParticles({ type: e.type, area: [e.area[0], 1.6, e.area[1]], center: [e.pos[0], e.pos[1] + 0.8, e.pos[2]], count: 16 * e.rate });
    // camera bounds: rooms are cut-away sets, keep the camera on the open side
    const c = this.controls;
    this.interior = !!loc.interior;
    if (loc.interior) Object.assign(c, { minAzimuthAngle: -0.75, maxAzimuthAngle: 0.75, maxPolarAngle: Math.PI * 0.47, maxDistance: 16 * M });
    else Object.assign(c, { minAzimuthAngle: -Infinity, maxAzimuthAngle: Infinity, maxPolarAngle: Math.PI * 0.49, maxDistance: 30 * M });
    // re-seat minis on whatever is under them in the new set
    for (const f of this.figures) f.position.y = this.surfaceY(f.position.x, f.position.z);
    if (!keepCamera) this.camShot('hero', false);
  }

  _addParticles(spec) {
    const p = new Particles(spec);
    this.world.add(p.points);
    this.particles.push(p);
  }

  _switch(id) {
    if (id === this.locationId && this.kit) return;
    const loading = this.root.querySelector('#photo-loading');
    loading.classList.add('on');
    // let the overlay paint before the (blocking) set build
    setTimeout(() => { this.setLocation(id); loading.classList.remove('on'); }, 30);
  }

  // height of the highest walkable surface under (x, z)
  surfaceY(x, z) {
    this.ray.set(new THREE.Vector3(x, 60 * M, z), new THREE.Vector3(0, -1, 0));
    const hit = this.ray.intersectObjects(this.surfaces, false)[0];
    return hit ? hit.point.y : 0;
  }

  camShot(kind, animate = true) {
    if (kind === 'spin') {
      this.controls.autoRotate = !this.controls.autoRotate;
      this.controls.autoRotateSpeed = 0.6;
      this.root.querySelector('[data-cam="spin"]').classList.toggle('on', this.controls.autoRotate);
      return;
    }
    const shots = {
      hero: [new THREE.Vector3(0, 4.2 * M, 14 * M), new THREE.Vector3(0, 1.1 * M, -1 * M)],
      low: [new THREE.Vector3(2.4 * M, 0.7 * M, 6.5 * M), new THREE.Vector3(0, 1.3 * M, 0)],
      top: [new THREE.Vector3(0, 17 * M, 5 * M), new THREE.Vector3(0, 0, -0.5 * M)],
    };
    const [pos, tgt] = shots[kind];
    if (this.selected && kind !== 'top') { tgt.x += this.selected.position.x; tgt.z += this.selected.position.z; pos.x += this.selected.position.x; pos.z += this.selected.position.z; tgt.y += this.selected.position.y; pos.y += this.selected.position.y; }
    if (!animate) { this.camera.position.copy(pos); this.controls.target.copy(tgt); return; }
    const p0 = this.camera.position.clone(), t0 = this.controls.target.clone();
    this.tween(900, ease.outCubic, (k) => { this.camera.position.lerpVectors(p0, pos, k); this.controls.target.lerpVectors(t0, tgt, k); });
  }

  tween(dur, fn, update, done) {
    this.tweens.push({ t: 0, dur, fn, update, done });
  }

  // ---- figures: holder (position + facing) > pivot (squash / tilt) > model
  addFigure(spriteId, x = 0, z = 0, rotY = 0, drop = true) {
    const mini = this.opts.makeMini(spriteId);
    if (!mini) return null;
    const holder = new THREE.Group();
    const pivot = new THREE.Group();
    const model = new THREE.Group();
    model.rotation.x = -Math.PI / 2;
    const geo = (m) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
      g.setIndex(new THREE.BufferAttribute(m.indices, 1));
      g.computeVertexNormals();
      return g;
    };
    for (const p of mini.previewParts()) {
      const m = new THREE.Mesh(geo(p.mesh), new THREE.MeshStandardMaterial({ color: mini.partColor(p.partIndex).hex, roughness: 0.7, flatShading: true }));
      m.castShadow = m.receiveShadow = true;
      model.add(m);
    }
    if (mini.base) {
      const b = new THREE.Mesh(geo(mini.base), new THREE.MeshStandardMaterial({ color: mini.baseColor.hex, roughness: 0.75, flatShading: true }));
      b.castShadow = b.receiveShadow = true;
      model.add(b);
    }
    const bb = new THREE.Box3().setFromObject(model);
    model.position.x -= (bb.min.x + bb.max.x) / 2;
    model.position.z -= (bb.min.z + bb.max.z) / 2;
    model.position.y -= bb.min.y;
    pivot.add(model);
    holder.add(pivot);
    const y = this.surfaceY(x, z);
    holder.position.set(x, y, z);
    holder.rotation.y = rotY;
    holder.userData = { spriteId, radius: Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) / 2 + 3, pivot };
    this.actors.add(holder);
    this.figures.push(holder);
    this.select(holder);
    if (drop) this._dropIn(holder, y);
    return holder;
  }

  // falls in from above with a spin, bounces, squashes and kicks up dust
  _dropIn(f, y) {
    const pivot = f.userData.pivot;
    const h = 7 * M, r0 = f.rotation.y - Math.PI * 2;
    f.position.y = y + h;
    pivot.scale.set(0.7, 1.3, 0.7);
    this.tween(750, ease.outBounce, (k) => {
      f.position.y = y + (1 - k) * h;
      f.rotation.y = r0 + Math.PI * 2 * Math.min(1, k * 1.6);
      const s = Math.min(1, k * 1.4);
      pivot.scale.set(0.7 + 0.3 * s, 1.3 - 0.3 * s, 0.7 + 0.3 * s);
    }, () => this._land(f));
  }

  _land(f, small = false) {
    const pivot = f.userData.pivot;
    this.tween(300, ease.linear, (k) => {
      const s = Math.sin(k * Math.PI) * (1 - k * 0.5);
      pivot.scale.set(1 + s * 0.14, 1 - s * 0.2, 1 + s * 0.14);
    }, () => pivot.scale.set(1, 1, 1));
    this.bursts.push(new Burst(this.scene, f.position.x, f.position.y + 1, f.position.z, { count: small ? 16 : 32, speed: small ? 0.045 : 0.08, size: small ? 2.6 : 3.6, floor: f.position.y }));
  }

  select(fig) {
    this.selected = fig;
    const sel = this.root.querySelector('#photo-sel');
    sel.classList.toggle('hidden', !fig);
    if (fig) {
      const s = this.opts.sprites().find((x) => x.id === fig.userData.spriteId);
      this.root.querySelector('#photo-sel-name').textContent = s ? s.name : '';
      // a happy little hop when picked
      const pivot = fig.userData.pivot;
      this.tween(260, ease.linear, (k) => { pivot.position.y = Math.sin(k * Math.PI) * 0.35 * M; });
    }
  }

  remove(fig) {
    if (!fig) return;
    this.figures = this.figures.filter((f) => f !== fig);
    this.select(null);
    const pivot = fig.userData.pivot;
    this.bursts.push(new Burst(this.scene, fig.position.x, fig.position.y + 18, fig.position.z, { count: 40, color: '#ffd27a', speed: 0.1, up: 0.06, size: 3.6, gravity: 0.0005, blend: THREE.AdditiveBlending, floor: fig.position.y }));
    const r0 = fig.rotation.y;
    this.tween(360, ease.inBack, (k) => { pivot.scale.setScalar(Math.max(0.001, 1 - k)); fig.rotation.y = r0 + k * Math.PI * 3; }, () => {
      fig.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
      this.actors.remove(fig);
    });
  }

  act(a) {
    const f = this.selected;
    if (!f) return;
    if (a === 'left' || a === 'right') {
      const r0 = f.rotation.y, r1 = r0 + (a === 'left' ? 1 : -1) * Math.PI / 8;
      this.tween(280, ease.outBack, (k) => { f.rotation.y = r0 + (r1 - r0) * k; });
    }
    if (a === 'del') this.remove(f);
    if (a === 'dup') {
      const x = THREE.MathUtils.clamp(f.position.x + 1.2 * M, -STAGE, STAGE), z = THREE.MathUtils.clamp(f.position.z + 0.6 * M, -STAGE, STAGE);
      const n = this.addFigure(f.userData.spriteId, x, z, f.rotation.y, false);
      if (!n) return;
      // pops out of the original and hops sideways
      const p = n.userData.pivot, from = f.position.clone(), to = n.position.clone();
      p.scale.setScalar(0.01);
      this.tween(420, ease.outCubic, (k) => {
        n.position.lerpVectors(from, to, k);
        n.position.y += Math.sin(k * Math.PI) * 1.2 * M;
        p.scale.setScalar(Math.max(0.01, ease.outBack(k)));
      }, () => this._land(n, true));
    }
  }

  _pointer(ev) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1), this.camera);
  }

  // where a mini under the cursor should stand: the first upward-facing surface hit,
  // or whatever is below the point when the cursor is on the side of something
  _placeAt(ev) {
    this._pointer(ev);
    const hit = this.ray.intersectObjects(this.surfaces, false)[0];
    if (hit) {
      const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
      if (n.y > 0.55) return hit.point;
      return new THREE.Vector3(hit.point.x, this.surfaceY(hit.point.x, hit.point.z), hit.point.z);
    }
    const g = this.ray.ray.intersectPlane(this.ground, new THREE.Vector3());
    return g ? new THREE.Vector3(g.x, this.surfaceY(g.x, g.z), g.z) : null;
  }

  _figureAt(ev) {
    this._pointer(ev);
    const hits = this.ray.intersectObjects(this.figures, true);
    if (!hits.length) return null;
    let o = hits[0].object;
    while (o && !this.figures.includes(o)) o = o.parent;
    return o;
  }

  _bind() {
    const el = this.renderer.domElement;
    let drag = null;
    el.addEventListener('pointerdown', (ev) => {
      const fig = this._figureAt(ev);
      if (fig !== this.selected) this.select(fig);
      if (!fig) return;
      const p = this._placeAt(ev);
      drag = { fig, dx: p ? fig.position.x - p.x : 0, dz: p ? fig.position.z - p.z : 0, lift: 0, target: fig.position.clone() };
      this.controls.enabled = false;
      el.setPointerCapture(ev.pointerId);
      const d = drag;
      this.tween(180, ease.outBack, (k) => { d.lift = k * 1.4 * M; });
    });
    // pointer events can fire several times a frame: only the latest one is raycast, once per frame
    el.addEventListener('pointermove', (ev) => { if (drag) drag.ev = { clientX: ev.clientX, clientY: ev.clientY }; });
    this._dragMove = () => {
      if (!drag?.ev) return;
      const ev = drag.ev;
      drag.ev = null;
      const p = this._placeAt(ev);
      if (!p) return;
      const x = THREE.MathUtils.clamp(p.x + drag.dx, -STAGE, STAGE), z = THREE.MathUtils.clamp(p.z + drag.dz, -STAGE, STAGE);
      drag.target.set(x, this.surfaceY(x, z), z);
    };
    const end = () => {
      if (!drag) return;
      this._dragMove();
      const { fig, target } = drag;
      drag = null;
      this.controls.enabled = true;
      fig.position.x = target.x;
      fig.position.z = target.z;
      const pivot = fig.userData.pivot, y0 = fig.position.y, rx = pivot.rotation.x, rz = pivot.rotation.z;
      this.tween(340, ease.outBounce, (k) => {
        fig.position.y = y0 + (target.y - y0) * k;
        pivot.rotation.x = rx * (1 - k);
        pivot.rotation.z = rz * (1 - k);
      }, () => this._land(fig, true));
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    this._drag = () => drag;
    el.addEventListener('dragover', (ev) => ev.preventDefault());
    el.addEventListener('drop', (ev) => {
      ev.preventDefault();
      const id = ev.dataTransfer.getData('text/mini');
      if (!id) return;
      const p = this._placeAt(ev) || new THREE.Vector3();
      this.addFigure(id, THREE.MathUtils.clamp(p.x, -STAGE, STAGE), THREE.MathUtils.clamp(p.z, -STAGE, STAGE), 0);
    });
    this.root.querySelector('#photo-locs').addEventListener('click', (ev) => { const b = ev.target.closest('[data-loc]'); if (b) this._switch(b.dataset.loc); });
    this.root.querySelector('.photo-cams').addEventListener('click', (ev) => { const b = ev.target.closest('[data-cam]'); if (b) this.camShot(b.dataset.cam); });
    this.root.querySelector('#photo-sel').addEventListener('click', (ev) => { const b = ev.target.closest('[data-act]'); if (b) this.act(b.dataset.act); });
    this.root.querySelector('#photo-snap').addEventListener('click', () => this.snap());
    this.root.querySelector('#photo-q').addEventListener('click', () => { this.quality = (this.quality + 2) % 3; this._applyQuality(); this._perf = null; });
    this.root.querySelector('#photo-close').addEventListener('click', () => this.close());
    this.root.querySelector('#photo-search').addEventListener('input', () => this.renderList());
    this.root.querySelector('#photo-types').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-ptype]');
      if (!b) return;
      this.typeFilter = b.dataset.ptype || null;
      this.renderList();
      this.root.querySelector('#photo-list').scrollTop = 0;
    });
    const list = this.root.querySelector('#photo-list');
    list.addEventListener('dragstart', (ev) => { const it = ev.target.closest('[data-mini]'); if (it) ev.dataTransfer.setData('text/mini', it.dataset.mini); });
    list.addEventListener('click', (ev) => {
      const it = ev.target.closest('[data-mini]');
      if (!it) return;
      const n = this.figures.length;
      this.addFigure(it.dataset.mini, ((n % 5) - 2) * 1.5 * M, (Math.floor(n / 5) * 1.5 + 1) * M);
    });
    window.addEventListener('keydown', (ev) => {
      if (!this.open || ev.target.matches('input, textarea, select')) return;
      const k = ev.key.toLowerCase();
      if (k === 'escape') this.close();
      else if (k === 'q') this.act('left');
      else if (k === 'e') this.act('right');
      else if (k === 'd') this.act('dup');
      else if (k === 'delete' || k === 'backspace') this.act('del');
    });
    this._thumbs = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        this._thumbs.unobserve(e.target);
        const s = this.opts.sprites().find((x) => x.id === e.target.dataset.id);
        if (s) { this.opts.drawThumb(e.target, s); e.target.classList.add('drawn'); }
      }
    }, { rootMargin: '300px' });
  }

  renderList() {
    const q = this.root.querySelector('#photo-search').value.trim().toLowerCase();
    const list = this.root.querySelector('#photo-list');
    const type = this.typeFilter || null;
    const cat = this.opts.categoryOf || ((x) => x.category || 'Heroes');
    // type chips with counts for the current search
    const counts = new Map();
    const hits = this.opts.sprites().filter((s) => !q || [s.name, s.race, s.class, s.category].join(' ').toLowerCase().includes(q));
    for (const s of hits) counts.set(cat(s), (counts.get(cat(s)) || 0) + 1);
    const types = [...counts.keys()].sort((a, b) => (a === 'Heroes' ? -1 : b === 'Heroes' ? 1 : a.localeCompare(b)));
    this.root.querySelector('#photo-types').innerHTML = `<button class="chip ${type ? '' : 'active'}" data-ptype="">All<i>${hits.length}</i></button>`
      + types.map((t) => `<button class="chip ${type === t ? 'active' : ''}" data-ptype="${t}">${t}<i>${counts.get(t)}</i></button>`).join('');
    const shown = hits.filter((s) => !type || cat(s) === type);
    this.root.querySelector('#photo-count').innerHTML = `<b>${shown.length}</b> ${shown.length === 1 ? 'mini' : 'minis'}`;
    list.innerHTML = shown.length ? '' : '<div class="empty-state"><b>No minis match</b><p class="hint">Try another word or type.</p></div>';
    const frag = document.createDocumentFragment();
    for (const s of shown) {
      const it = document.createElement('div');
      it.className = 'photo-item';
      it.draggable = true;
      it.dataset.mini = s.id;
      const c = document.createElement('canvas');
      c.dataset.id = s.id;
      this._thumbs.observe(c);
      it.appendChild(c);
      it.title = `Drag into the scene, or tap to add ${s.name}`;
      it.insertAdjacentHTML('beforeend', `<span>${s.name.replace(/[&<>"]/g, '')}</span>`);
      frag.appendChild(it);
    }
    list.appendChild(frag);
  }

  show(startWith) {
    this.open = true;
    this.root.classList.remove('hidden');
    document.body.classList.add('lib-open');
    this._resize();
    if (!this.kit) this.setLocation(this.locationId);
    this.renderList();
    if (startWith && !this.figures.length) this.addFigure(startWith, 0, 1 * M);
    let last = performance.now();
    const loop = (t) => {
      if (!this.open) return;
      const raw = t - last, dt = Math.min(50, raw);
      last = t;
      this._watchPerf(raw);
      this.controls.update();
      const c = this.controls.target;
      c.x = THREE.MathUtils.clamp(c.x, -10 * M, 10 * M);
      c.z = THREE.MathUtils.clamp(c.z, -10 * M, 10 * M);
      c.y = THREE.MathUtils.clamp(c.y, 0, 6 * M);
      const cam = this.camera.position;
      cam.y = Math.max(cam.y, 0.3 * M);
      if (this.interior) {
        // stay inside the cut-away room
        cam.x = THREE.MathUtils.clamp(cam.x, -10 * M, 10 * M);
        cam.y = Math.min(cam.y, 9 * M);
        cam.z = Math.max(cam.z, -7 * M);
      }
      this.tweens = this.tweens.filter((tw) => { tw.t += dt; const k = Math.min(1, tw.t / tw.dur); tw.update(tw.fn(k)); if (k >= 1) { tw.done?.(); return false; } return true; });
      this.bursts = this.bursts.filter((b) => b.update(dt));
      this._dragMove?.();
      const d = this._drag?.();
      if (d) {
        // follow the cursor with a little lag, lift and lean into the motion
        const f = d.fig, pivot = f.userData.pivot;
        const vx = d.target.x - f.position.x, vz = d.target.z - f.position.z;
        f.position.x += vx * 0.3;
        f.position.z += vz * 0.3;
        f.position.y += (d.target.y + d.lift + Math.sin(t * 0.012) * 0.15 * M - f.position.y) * 0.3;
        const cy = Math.cos(f.rotation.y), sy = Math.sin(f.rotation.y);
        const lx = vx * cy - vz * sy, lz = vx * sy + vz * cy;
        pivot.rotation.z += (THREE.MathUtils.clamp(-lx * 0.01, -0.35, 0.35) - pivot.rotation.z) * 0.25;
        pivot.rotation.x += (THREE.MathUtils.clamp(lz * 0.01, -0.35, 0.35) - pivot.rotation.x) * 0.25;
      }
      for (const l of this.kit.lights) {
        const fl = l.userData.flicker;
        l.intensity = l.userData.base * (1 - fl + fl * (Math.sin(t * 0.011 + l.position.x) * 0.5 + Math.sin(t * 0.027 + l.position.z) * 0.5 + 1));
      }
      for (const fn of this.kit.anim) fn(t, dt);
      for (const p of this.particles) p.update(t, dt);
      if (this.selected && this.figures.includes(this.selected)) {
        const s = this.selected, r = s.userData.radius * (1 + Math.sin(t * 0.006) * 0.05);
        this.ring.visible = true;
        this.ring.position.set(s.position.x, (d && d.fig === s ? d.target.y : s.position.y) + 0.5, s.position.z);
        this.ring.scale.set(r, r, 1);
        this.ring.rotation.z = t * 0.001;
        this.ring.material.opacity = 0.65 + Math.sin(t * 0.006) * 0.25;
      } else this.ring.visible = false;
      this.grade.uniforms.time.value = (t * 0.001) % 100;
      this._render();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  close() {
    this.open = false;
    this.root.classList.add('hidden');
    document.body.classList.remove('lib-open');
  }

  snap() {
    const ringWas = this.ring.visible;
    this.ring.visible = false;
    this._render();
    const url = this.renderer.domElement.toDataURL('image/png');
    this.ring.visible = ringWas;
    const flash = this.root.querySelector('#photo-flash');
    flash.classList.remove('go');
    void flash.offsetWidth;
    flash.classList.add('go');
    const a = document.createElement('a');
    a.href = url;
    a.download = `retro-mango-${this.locationId}.png`;
    a.click();
  }
}
