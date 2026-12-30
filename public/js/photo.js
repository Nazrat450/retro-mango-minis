// Photo Mode: pose several minis in a small D&D diorama and take a picture.
// Locations are built from primitives + painted canvas textures (no downloads, works offline).
import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';

const GROUND = 520; // mm, square diorama
const HALF = GROUND / 2 - 20;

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

// ---------------------------------------------------------------- painted textures
function paint(draw, repeat = 6, size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  draw(g, size, rng(size * 7 + repeat));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  return t;
}
const shade = (hex, k) => {
  const c = new THREE.Color(hex);
  c.multiplyScalar(k);
  return `#${c.getHexString()}`;
};
const TEX = {
  planks: (base) => paint((g, s, r) => {
    const h = s / 8;
    for (let i = 0; i < 8; i++) {
      g.fillStyle = shade(base, 0.85 + r() * 0.3);
      g.fillRect(0, i * h, s, h);
      g.fillStyle = shade(base, 0.55);
      g.fillRect(0, i * h, s, 3);
      const x = Math.floor(r() * s);
      g.fillRect(x, i * h, 3, h);
    }
  }),
  stones: (base, n = 4) => paint((g, s, r) => {
    g.fillStyle = shade(base, 0.5);
    g.fillRect(0, 0, s, s);
    const w = s / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      g.fillStyle = shade(base, 0.8 + r() * 0.35);
      const off = y % 2 ? w / 2 : 0;
      g.fillRect(((x * w + off) % s) + 3, y * w + 3, w - 6, w - 6);
    }
  }),
  speckle: (base, spread = 0.3, dots = 900) => paint((g, s, r) => {
    g.fillStyle = base;
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < dots; i++) {
      g.fillStyle = shade(base, 1 - spread / 2 + r() * spread);
      g.fillRect(Math.floor(r() * s), Math.floor(r() * s), 4, 4);
    }
  }),
  cobble: (base) => paint((g, s, r) => {
    g.fillStyle = shade(base, 0.45);
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 70; i++) {
      g.fillStyle = shade(base, 0.75 + r() * 0.4);
      g.beginPath();
      g.ellipse(r() * s, r() * s, 10 + r() * 12, 8 + r() * 10, r() * 3, 0, Math.PI * 2);
      g.fill();
    }
  }),
};

// ---------------------------------------------------------------- prop helpers
function mat(color, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.02, flatShading: true, ...extra });
}
function add(group, geo, color, x, y, z, extra) {
  const m = new THREE.Mesh(geo, color instanceof THREE.Material ? color : mat(color, extra));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  group.add(m);
  return m;
}
const box = (g, w, h, d, c, x, z, y = h / 2, e) => add(g, new THREE.BoxGeometry(w, h, d), c, x, y, z, e);
const cyl = (g, r1, r2, h, c, x, z, y = h / 2, seg = 10, e) => add(g, new THREE.CylinderGeometry(r1, r2, h, seg), c, x, y, z, e);
const cone = (g, r, h, c, x, z, y = h / 2, seg = 8, e) => add(g, new THREE.ConeGeometry(r, h, seg), c, x, y, z, e);
const ball = (g, r, c, x, z, y = r, e) => add(g, new THREE.IcosahedronGeometry(r, 0), c, x, y, z, e);
const glow = (color, intensity = 1) => ({ emissive: color, emissiveIntensity: intensity });

// Props around the back and sides (z <= 0) so the middle and the camera side stay free for minis.
function around(r, n, fn, jitter = 0.15, radius = [170, 240]) {
  for (let i = 0; i < n; i++) {
    const a = Math.PI + (n > 1 ? i / (n - 1) : 0.5) * Math.PI + (r() - 0.5) * jitter;
    const d = radius[0] + r() * (radius[1] - radius[0]);
    fn(Math.cos(a) * d, Math.sin(a) * d, i);
  }
}
function tree(g, x, z, r, trunk = '#5a3b22', leaves = '#2f6b34', h = 90) {
  cyl(g, 5, 7, h * 0.45, trunk, x, z);
  cone(g, 30 + r() * 10, h * 0.6, leaves, x, z, h * 0.6);
  cone(g, 22 + r() * 8, h * 0.45, shade(leaves, 1.12), x, z, h * 0.9);
}
function rock(g, x, z, r, c = '#6d6a70', s = 14) {
  const m = ball(g, s * (0.7 + r() * 0.8), c, x, z, s * 0.4);
  m.scale.y = 0.6 + r() * 0.4;
  m.rotation.set(r() * 3, r() * 3, r() * 3);
}
function torch(g, x, z, lights, color = '#ff9a3c', y = 70) {
  cyl(g, 2, 2.5, y, '#3b2a1e', x, z);
  ball(g, 5, '#ffcf6b', x, z, y + 4, glow('#ff8a2a', 2));
  const l = new THREE.PointLight(color, 1800, 260, 1.8);
  l.position.set(x, y + 12, z);
  g.add(l);
  lights.push(l);
}

// ---------------------------------------------------------------- locations
export const LOCATIONS = [
  {
    id: 'tavern', name: 'Tavern', sky: '#2a1a12', fog: [300, 760], ground: () => TEX.planks('#8a5a34'), sun: ['#ffd9a8', 1.1], ambient: 0.55,
    build(g, r, lights) {
      for (const [x, z] of [[-150, -110], [150, -100], [-200, 60], [200, 70]]) {
        cyl(g, 34, 34, 4, '#7a4a28', x, z, 40);
        cyl(g, 5, 7, 38, '#5a3519', x, z);
        for (let i = 0; i < 3; i++) cyl(g, 4, 4, 9, '#c9a35a', x - 12 + i * 12, z - 6 + r() * 12, 46, 8);
      }
      for (let i = 0; i < 6; i++) {
        const x = -230 + i * 18;
        cyl(g, 14, 14, 34, '#6b4424', x, -225, 17, 12);
      }
      box(g, 120, 90, 24, '#5b5652', 0, -240, 45);
      box(g, 54, 40, 16, '#1d1412', 0, -228, 22);
      ball(g, 12, '#ff7a2a', 0, -224, 10, glow('#ff6a1a', 2.5));
      const fire = new THREE.PointLight('#ff8a3a', 3200, 320, 1.7);
      fire.position.set(0, 30, -200);
      g.add(fire);
      lights.push(fire);
      torch(g, 220, -60, lights);
      torch(g, -220, 40, lights);
    },
  },
  {
    id: 'dungeon', name: 'Dungeon', sky: '#0e0c12', fog: [220, 620], ground: () => TEX.stones('#5d5a63', 6), sun: ['#8fa2ff', 0.6], ambient: 0.6,
    build(g, r, lights) {
      around(r, 8, (x, z) => {
        cyl(g, 16, 18, 150, '#4b4852', x, z);
        box(g, 40, 10, 40, '#3c3a42', x, z, 150);
      }, 0.05, [210, 215]);
      around(r, 4, (x, z) => torch(g, x * 0.78, z * 0.78, lights), 0.4, [190, 190]);
      for (let i = 0; i < 6; i++) rock(g, -200 + r() * 400, -60 - r() * 160, r, '#4a474f', 8);
      box(g, 60, 26, 30, '#5d3a20', 120, -150, 13);
      box(g, 60, 8, 30, '#c9a046', 120, -150, 30, glow('#a07010', 0.4));
    },
  },
  {
    id: 'forest', name: 'Forest Glade', sky: '#6fa8d8', fog: [320, 900], ground: () => TEX.speckle('#4f8a3a', 0.35), sun: ['#fff1c9', 2.2], ambient: 0.9,
    build(g, r) {
      around(r, 14, (x, z) => tree(g, x, z, r, '#5a3b22', ['#2f6b34', '#3d7f3a', '#2a5e30'][Math.floor(r() * 3)], 120 + r() * 80), 0.2, [200, 250]);
      for (let i = 0; i < 10; i++) rock(g, -220 + r() * 440, -220 + r() * 300, r, '#7d7a72', 6 + r() * 8);
      for (let i = 0; i < 24; i++) ball(g, 3, ['#e8d14a', '#e86a8a', '#f2f2f2'][i % 3], -200 + r() * 400, -200 + r() * 400, 3);
    },
  },
  {
    id: 'castle', name: 'Castle Courtyard', sky: '#8db3d9', fog: [380, 900], ground: () => TEX.cobble('#8a8580'), sun: ['#fff4dc', 2], ambient: 0.85,
    build(g, r) {
      box(g, GROUND, 110, 24, '#8d8880', 0, -GROUND / 2 + 12, 55);
      box(g, 24, 110, GROUND, '#8d8880', -GROUND / 2 + 12, 0, 55);
      for (let i = 0; i < 12; i++) box(g, 22, 16, 24, '#7d7870', -GROUND / 2 + 20 + i * 44, -GROUND / 2 + 12, 118);
      for (let i = 0; i < 12; i++) box(g, 24, 16, 22, '#7d7870', -GROUND / 2 + 12, -GROUND / 2 + 20 + i * 44, 118);
      for (const [x, c] of [[-120, '#9b1f2a'], [40, '#2156b3'], [160, '#9b1f2a']]) box(g, 30, 60, 2, c, x, -GROUND / 2 + 26, 70);
      cyl(g, 30, 34, 26, '#77736c', 140, 120);
      cyl(g, 26, 26, 4, '#4f8fc0', 140, 120, 26, 16, { roughness: 0.2, metalness: 0.1 });
      for (let i = 0; i < 4; i++) cyl(g, 10, 12, 22, '#6b4424', 200, -40 + i * 26, 11, 10);
    },
  },
  {
    id: 'graveyard', name: 'Graveyard', sky: '#1a2233', fog: [180, 560], ground: () => TEX.speckle('#3e4a38', 0.4), sun: ['#9db4ff', 1.1], ambient: 0.55,
    build(g, r, lights) {
      for (let i = 0; i < 16; i++) {
        const x = -220 + (i % 8) * 60 + r() * 10;
        const z = i < 8 ? -200 : -140 + r() * 20;
        box(g, 26, 34 + r() * 16, 8, '#7b7d86', x, z).rotation.z = (r() - 0.5) * 0.3;
      }
      around(r, 5, (x, z) => {
        cyl(g, 4, 7, 110, '#3a2e2a', x, z);
        for (let k = 0; k < 3; k++) cyl(g, 1.5, 3, 50, '#3a2e2a', x, z, 70 + k * 12).rotation.z = (k - 1) * 0.9;
      }, 0.3, [230, 250]);
      ball(g, 22, '#f2f0dc', -160, -250, 260, glow('#dfe8ff', 1.4));
      const lamp = new THREE.PointLight('#7fd0ff', 900, 220, 1.6);
      lamp.position.set(0, 40, 0);
      g.add(lamp);
      lights.push(lamp);
    },
  },
  {
    id: 'lair', name: "Dragon's Lair", sky: '#1a0b08', fog: [200, 600], ground: () => TEX.speckle('#3a2a26', 0.45), sun: ['#ff9a6a', 1.1], ambient: 0.7,
    build(g, r, lights) {
      for (let i = 0; i < 5; i++) {
        const x = -200 + r() * 400, z = -(150 + r() * 70);
        cyl(g, 30 + r() * 20, 30 + r() * 20, 2, '#ff5a1a', x, z, 1, 14, glow('#ff4a0a', 2.2));
      }
      for (let i = 0; i < 3; i++) {
        const x = -150 + i * 150, z = -200;
        cone(g, 40, 30, '#d4a63a', x, z, 15, 10, { metalness: 0.6, roughness: 0.3 });
        for (let k = 0; k < 8; k++) cyl(g, 4, 4, 1.5, '#e6c04a', x - 40 + r() * 80, z + 30 + r() * 40, 1, 10, { metalness: 0.6 });
      }
      around(r, 9, (x, z) => { const m = cone(g, 18 + r() * 14, 90 + r() * 80, '#4a3732', x, z); m.rotation.z = (r() - 0.5) * 0.3; }, 0.3, [220, 250]);
      const heat = new THREE.PointLight('#ff6a2a', 3000, 420, 1.5);
      heat.position.set(0, 50, -180);
      g.add(heat);
      lights.push(heat);
    },
  },
  {
    id: 'snow', name: 'Snowy Peak', sky: '#bcd2e8', fog: [260, 760], ground: () => TEX.speckle('#e9eef4', 0.12), sun: ['#ffffff', 1.8], ambient: 1,
    build(g, r) {
      around(r, 12, (x, z) => tree(g, x, z, r, '#4a3624', '#e8eef2', 110 + r() * 60), 0.2, [200, 250]);
      for (let i = 0; i < 8; i++) rock(g, -220 + r() * 440, -220 + r() * 300, r, '#a8c4d8', 8 + r() * 10);
      cone(g, 160, 240, '#dfe8f0', -120, -420, 120, 6);
      cone(g, 120, 200, '#cfdbe6', 150, -430, 100, 6);
    },
  },
  {
    id: 'desert', name: 'Desert Ruins', sky: '#f0c98a', fog: [300, 860], ground: () => TEX.speckle('#d9b779', 0.18), sun: ['#ffe2b0', 2.3], ambient: 0.9,
    build(g, r) {
      for (let i = 0; i < 7; i++) {
        const x = -210 + i * 70, z = -190 + (i % 2) * 30;
        cyl(g, 14, 16, 40 + r() * 90, '#d8c49a', x, z);
      }
      box(g, 160, 14, 30, '#cbb487', 40, -205, 120);
      for (let i = 0; i < 4; i++) { const m = box(g, 30, 20, 30, '#c8ad7c', -200 + r() * 400, -120 - r() * 60); m.rotation.y = r(); }
      for (let i = 0; i < 4; i++) {
        const x = 180 + r() * 50, z = -60 + i * 50;
        cyl(g, 6, 7, 60, '#4f8a3a', x, z);
        cyl(g, 4, 4, 22, '#4f8a3a', x + 10, z, 40);
      }
    },
  },
  {
    id: 'beach', name: 'Pirate Cove', sky: '#7cc4ec', fog: [340, 900], ground: () => TEX.speckle('#e8d4a0', 0.14), sun: ['#fff6dc', 2.3], ambient: 1,
    build(g, r) {
      const water = new THREE.Mesh(new THREE.PlaneGeometry(GROUND * 2, 300), mat('#2f8fc4', { roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.9 }));
      water.rotation.x = -Math.PI / 2;
      water.position.set(0, 0.6, -330);
      g.add(water);
      for (const [x, z] of [[-200, -100], [210, -60], [-230, 40]]) {
        const t = cyl(g, 5, 8, 150, '#8a6a42', x, z);
        t.rotation.z = (r() - 0.5) * 0.3;
        for (let k = 0; k < 5; k++) { const l = box(g, 60, 3, 14, '#3f8a3a', x + Math.cos(k * 1.26) * 26, z + Math.sin(k * 1.26) * 26, 150); l.rotation.y = -k * 1.26; l.rotation.z = 0.35; }
      }
      box(g, 50, 30, 30, '#6b4424', 150, 150, 15);
      box(g, 50, 8, 30, '#d4a63a', 150, 150, 32, { metalness: 0.5 });
    },
  },
  {
    id: 'library', name: "Wizard's Library", sky: '#1b1328', fog: [260, 700], ground: () => TEX.planks('#4a2f4f'), sun: ['#c9b0ff', 0.9], ambient: 0.65,
    build(g, r, lights) {
      for (let i = 0; i < 6; i++) {
        const x = -220 + i * 88;
        box(g, 80, 150, 26, '#4a2c1c', x, -230, 75);
        for (let s = 0; s < 4; s++) for (let b = 0; b < 7; b++) box(g, 8, 26, 18, ['#9b1f2a', '#2156b3', '#2c5e3a', '#d4a63a', '#5d3592'][(b + s + i) % 5], x - 30 + b * 10, -224, 18 + s * 36);
      }
      for (let i = 0; i < 5; i++) {
        const c = ['#7fd0ff', '#c08aff', '#ffd27a'][i % 3];
        ball(g, 8, c, -180 + r() * 360, -160 + r() * 200, 90 + r() * 50, glow(c, 2.5));
        const l = new THREE.PointLight(c, 700, 200, 1.7);
        l.position.set(-180 + r() * 360, 110, -60 + r() * 220);
        g.add(l);
        lights.push(l);
      }
      cyl(g, 60, 60, 2, '#3a2a5a', 0, 40, 1, 24, glow('#7a5aff', 0.6));
    },
  },
  {
    id: 'swamp', name: 'Swamp', sky: '#4b5a44', fog: [160, 520], ground: () => TEX.speckle('#4a5532', 0.4), sun: ['#d8e6a0', 1.1], ambient: 0.6,
    build(g, r) {
      for (let i = 0; i < 6; i++) cyl(g, 40 + r() * 30, 40 + r() * 30, 1, '#2f4a3a', -200 + r() * 400, -(130 + r() * 90), 0.6, 16, { roughness: 0.2 });
      around(r, 9, (x, z) => {
        cyl(g, 6, 10, 100 + r() * 50, '#3a3226', x, z);
        cone(g, 34, 40, '#4a5a2a', x, z, 120 + r() * 30);
      }, 0.3, [210, 250]);
      for (let i = 0; i < 30; i++) cyl(g, 1, 1, 26, '#6a7a3a', -230 + r() * 460, -230 + r() * 460, 13, 4);
    },
  },
  {
    id: 'cave', name: 'Crystal Cave', sky: '#0a0a14', fog: [180, 560], ground: () => TEX.speckle('#34313c', 0.45), sun: ['#7a8aff', 0.7], ambient: 0.55,
    build(g, r, lights) {
      around(r, 12, (x, z) => { const m = cone(g, 20 + r() * 18, 120 + r() * 100, '#2f2c38', x, z); m.rotation.z = (r() - 0.5) * 0.2; }, 0.3, [220, 255]);
      for (let i = 0; i < 9; i++) {
        const c = ['#5ad7ff', '#c37aff', '#7aff9a'][i % 3];
        const x = -210 + r() * 420, z = -(120 + r() * 110);
        const m = cone(g, 8, 40 + r() * 30, c, x, z, 20, 5, glow(c, 1.6));
        m.rotation.z = (r() - 0.5) * 0.6;
        if (i % 3 === 0) {
          const l = new THREE.PointLight(c, 900, 220, 1.7);
          l.position.set(x, 40, z);
          g.add(l);
          lights.push(l);
        }
      }
      for (let i = 0; i < 6; i++) {
        const x = -150 + r() * 300, z = -150 + r() * 300;
        cyl(g, 2, 2, 14, '#d8d0c0', x, z, 7);
        ball(g, 8, '#4af0c0', x, z, 16, glow('#2ad0a0', 1.4)).scale.y = 0.5;
      }
    },
  },
];

// ---------------------------------------------------------------- photo mode
export class PhotoMode {
  /**
   * opts.makeMini(spriteId) -> assembled mini (from core/mini.js) or null
   * opts.sprites() -> list of sprites; opts.drawThumb(canvas, sprite); opts.categoryOf(sprite)
   */
  constructor(root, opts) {
    this.root = root;
    this.opts = opts;
    this.figures = [];
    this.selected = null;
    this.lights = [];
    this.locationId = 'tavern';
    this.open = false;
    root.innerHTML = `
      <header class="photo-top">
        <h2>Photo Mode</h2>
        <div class="photo-locs" id="photo-locs">${LOCATIONS.map((l) => `<button class="chip" data-loc="${l.id}">${l.name}</button>`).join('')}</div>
        <button class="btn mango" id="photo-snap">📸 Take photo</button>
        <button class="btn" id="photo-close" title="Close (Esc)">✕ Close</button>
      </header>
      <div class="photo-body">
        <aside class="photo-side">
          <input id="photo-search" type="search" placeholder="Find a mini…" />
          <p class="hint">Drag a mini into the scene, or tap ＋.</p>
          <div class="photo-list" id="photo-list"></div>
        </aside>
        <div class="photo-stage" id="photo-stage">
          <div class="photo-help">Drag a mini to move it · <b>Q</b>/<b>E</b> rotate · <b>D</b> duplicate · <b>Del</b> remove · drag empty space to orbit</div>
          <div class="photo-sel hidden" id="photo-sel">
            <b id="photo-sel-name"></b>
            <button class="btn small" data-act="left" title="Rotate left (Q)">⟲</button>
            <button class="btn small" data-act="right" title="Rotate right (E)">⟳</button>
            <button class="btn small" data-act="dup" title="Duplicate (D)">⧉</button>
            <button class="btn small" data-act="del" title="Remove (Del)">🗑</button>
          </div>
        </div>
      </div>`;
    this.stage = root.querySelector('#photo-stage');
    this._initThree();
    this._bind();
  }

  _initThree() {
    const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer = r;
    this.stage.prepend(r.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(38, 1, 1, 3000);
    this.camera.position.set(0, 175, 380);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.target.set(0, 25, 0);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.48;
    this.controls.minDistance = 40;
    this.controls.maxDistance = 900;
    this.world = new THREE.Group();     // location (rebuilt per location)
    this.actors = new THREE.Group();    // minis
    this.scene.add(this.world, this.actors);
    this.hemi = new THREE.HemisphereLight('#ffffff', '#30283a', 0.8);
    this.sun = new THREE.DirectionalLight('#ffffff', 2);
    this.sun.position.set(160, 320, 200);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -320, right: 320, top: 320, bottom: -320, near: 10, far: 1200 });
    this.sun.shadow.bias = -0.0006;
    this.scene.add(this.hemi, this.sun);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(1, 1.12, 48), new THREE.MeshBasicMaterial({ color: '#ffa62b', transparent: true, opacity: 0.9, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    this.scene.add(this.ring);
    this.ray = new THREE.Raycaster();
    this.ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    new ResizeObserver(() => this._resize()).observe(this.stage);
  }

  _resize() {
    const w = this.stage.clientWidth, h = this.stage.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setLocation(id) {
    const loc = LOCATIONS.find((l) => l.id === id) || LOCATIONS[0];
    this.locationId = loc.id;
    this.root.querySelectorAll('[data-loc]').forEach((b) => b.classList.toggle('active', b.dataset.loc === loc.id));
    this.world.traverse((o) => { o.geometry?.dispose(); if (o.material) [].concat(o.material).forEach((m) => { m.map?.dispose(); m.dispose(); }); });
    this.world.clear();
    this.lights = [];
    this.scene.background = new THREE.Color(loc.sky);
    this.scene.fog = new THREE.Fog(loc.sky, loc.fog[0] + 320, loc.fog[1] + 420); // fog starts beyond the minis
    this.sun.color.set(loc.sun[0]);
    this.sun.intensity = loc.sun[1];
    this.hemi.intensity = loc.ambient;
    this.hemi.groundColor.set(loc.sky);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(GROUND * 3, GROUND * 3), new THREE.MeshStandardMaterial({ color: '#ffffff', map: loc.ground(), roughness: 0.95 }));
    floor.material.map.repeat.set(18, 18);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.world.add(floor);
    loc.build(this.world, rng(loc.id.length * 977), this.lights);
    this.lights.forEach((l) => { l.userData.base = l.intensity; });
  }

  // ---- figures
  addFigure(spriteId, x = 0, z = 0, rotY = 0) {
    const mini = this.opts.makeMini(spriteId);
    if (!mini) return null;
    const holder = new THREE.Group();
    const model = new THREE.Group();
    model.rotation.x = -Math.PI / 2;           // printer Z-up -> three Y-up
    const geo = (m) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
      g.setIndex(new THREE.BufferAttribute(m.indices, 1));
      g.computeVertexNormals();
      return g;
    };
    for (const p of mini.previewParts()) {
      const m = new THREE.Mesh(geo(p.mesh), new THREE.MeshStandardMaterial({ color: mini.partColor(p.partIndex).hex, roughness: 0.78, flatShading: true }));
      m.castShadow = m.receiveShadow = true;
      model.add(m);
    }
    if (mini.base) {
      const b = new THREE.Mesh(geo(mini.base), new THREE.MeshStandardMaterial({ color: mini.baseColor.hex, roughness: 0.8, flatShading: true }));
      b.castShadow = b.receiveShadow = true;
      model.add(b);
    }
    // centre the model on the holder
    const bb = new THREE.Box3().setFromObject(model);
    model.position.x -= (bb.min.x + bb.max.x) / 2;
    model.position.z -= (bb.min.z + bb.max.z) / 2;
    holder.add(model);
    holder.position.set(x, 0, z);
    holder.rotation.y = rotY;
    holder.userData = { spriteId, radius: Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) / 2 + 3 };
    this.actors.add(holder);
    this.figures.push(holder);
    this.select(holder);
    return holder;
  }

  select(fig) {
    this.selected = fig;
    const sel = this.root.querySelector('#photo-sel');
    sel.classList.toggle('hidden', !fig);
    if (fig) {
      const s = this.opts.sprites().find((x) => x.id === fig.userData.spriteId);
      this.root.querySelector('#photo-sel-name').textContent = s ? s.name : '';
    }
  }

  remove(fig) {
    if (!fig) return;
    fig.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    this.actors.remove(fig);
    this.figures = this.figures.filter((f) => f !== fig);
    this.select(null);
  }

  act(a) {
    const f = this.selected;
    if (!f) return;
    if (a === 'left') f.rotation.y += Math.PI / 8;
    if (a === 'right') f.rotation.y -= Math.PI / 8;
    if (a === 'del') this.remove(f);
    if (a === 'dup') this.addFigure(f.userData.spriteId, Math.min(HALF, f.position.x + 30), f.position.z + 20, f.rotation.y);
  }

  _groundAt(ev) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector2(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(v, this.camera);
    return { ndc: v, point: this.ray.ray.intersectPlane(this.ground, new THREE.Vector3()) };
  }

  _figureAt(ev) {
    this._groundAt(ev);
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
      this.select(fig);
      if (!fig) return;
      const { point } = this._groundAt(ev);
      drag = { fig, dx: point ? fig.position.x - point.x : 0, dz: point ? fig.position.z - point.z : 0 };
      this.controls.enabled = false;
      el.setPointerCapture(ev.pointerId);
    });
    el.addEventListener('pointermove', (ev) => {
      if (!drag) return;
      const { point } = this._groundAt(ev);
      if (!point) return;
      drag.fig.position.x = THREE.MathUtils.clamp(point.x + drag.dx, -HALF, HALF);
      drag.fig.position.z = THREE.MathUtils.clamp(point.z + drag.dz, -HALF, HALF);
    });
    const end = () => { drag = null; this.controls.enabled = true; };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    // drag & drop from the list
    el.addEventListener('dragover', (ev) => ev.preventDefault());
    el.addEventListener('drop', (ev) => {
      ev.preventDefault();
      const id = ev.dataTransfer.getData('text/mini');
      if (!id) return;
      const { point } = this._groundAt(ev);
      this.addFigure(id, THREE.MathUtils.clamp(point?.x ?? 0, -HALF, HALF), THREE.MathUtils.clamp(point?.z ?? 0, -HALF, HALF));
    });
    this.root.querySelector('#photo-locs').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-loc]');
      if (b) this.setLocation(b.dataset.loc);
    });
    this.root.querySelector('#photo-sel').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-act]');
      if (b) this.act(b.dataset.act);
    });
    this.root.querySelector('#photo-snap').addEventListener('click', () => this.snap());
    this.root.querySelector('#photo-close').addEventListener('click', () => this.close());
    this.root.querySelector('#photo-search').addEventListener('input', () => this.renderList());
    const list = this.root.querySelector('#photo-list');
    list.addEventListener('dragstart', (ev) => {
      const it = ev.target.closest('[data-mini]');
      if (it) ev.dataTransfer.setData('text/mini', it.dataset.mini);
    });
    list.addEventListener('click', (ev) => {
      const it = ev.target.closest('[data-mini]');
      if (!it) return;
      const n = this.figures.length;
      this.addFigure(it.dataset.mini, ((n % 5) - 2) * 45, Math.floor(n / 5) * 45 - 20);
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
        if (s) this.opts.drawThumb(e.target, s);
      }
    }, { rootMargin: '300px' });
  }

  renderList() {
    const q = this.root.querySelector('#photo-search').value.trim().toLowerCase();
    const list = this.root.querySelector('#photo-list');
    list.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (const s of this.opts.sprites()) {
      if (q && ![s.name, s.race, s.class, s.category].join(' ').toLowerCase().includes(q)) continue;
      const it = document.createElement('div');
      it.className = 'photo-item';
      it.draggable = true;
      it.dataset.mini = s.id;
      const c = document.createElement('canvas');
      c.dataset.id = s.id;
      this._thumbs.observe(c);
      it.appendChild(c);
      it.insertAdjacentHTML('beforeend', `<span>${s.name.replace(/[&<>"]/g, '')}</span><b>＋</b>`);
      frag.appendChild(it);
    }
    list.appendChild(frag);
  }

  show(startWith) {
    this.open = true;
    this.root.classList.remove('hidden');
    document.body.classList.add('lib-open');
    if (!this.world.children.length) this.setLocation(this.locationId);
    this.renderList();
    if (startWith && !this.figures.length) this.addFigure(startWith, 0, 0);
    this._resize();
    const loop = (t) => {
      if (!this.open) return;
      this.controls.update();
      for (const l of this.lights) l.intensity = l.userData.base * (0.88 + 0.12 * Math.sin(t / 90 + l.position.x) * Math.sin(t / 37 + l.position.z));
      if (this.selected) {
        const r = this.selected.userData.radius;
        this.ring.visible = true;
        this.ring.position.set(this.selected.position.x, 0.8, this.selected.position.z);
        this.ring.scale.set(r, r, 1);
      } else this.ring.visible = false;
      this.renderer.render(this.scene, this.camera);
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
    this.renderer.render(this.scene, this.camera);
    const url = this.renderer.domElement.toDataURL('image/png');
    this.ring.visible = ringWas;
    const a = document.createElement('a');
    a.href = url;
    a.download = `retro-mango-${this.locationId}.png`;
    a.click();
  }
}
