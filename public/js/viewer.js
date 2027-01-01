// three.js stage: shows the voxel mini on its stand, lets you orbit, hover and
// click parts, and toggles size cues (1" table grid, d20).
import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';

const BASE_ID = '__base';

function gridTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#1b2b35';
  g.fillRect(0, 0, 256, 256);
  // wood-ish speckle
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,220,180' : '0,0,0'},${Math.random() * 0.05})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 10, 1);
  }
  g.strokeStyle = 'rgba(255,190,120,0.22)';
  g.lineWidth = 3;
  g.strokeRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export class Viewer {
  constructor(container, { compact = false } = {}) {
    this.container = container;
    this.compact = compact;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false; // shadows only re-render when the scene changes
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(compact ? '#111c23' : '#0e171d');
    this.scene.fog = new THREE.Fog(this.scene.background, 260, 620);

    this.camera = new THREE.PerspectiveCamera(32, 1, 1, 2000);
    this.camera.position.set(55, 45, 110);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 20;
    this.controls.maxDistance = 700;
    this.controls.maxPolarAngle = Math.PI * 0.52;

    // Lights: warm key, cool rim, soft fill.
    this.scene.add(new THREE.HemisphereLight('#fff4e6', '#1a2a30', 1.1));
    const key = new THREE.DirectionalLight('#fff1dc', 2.4);
    key.position.set(60, 120, 90);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -120; key.shadow.camera.right = 120;
    key.shadow.camera.top = 120; key.shadow.camera.bottom = -120;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.3;
    this.scene.add(key);
    this.key = key;
    const rim = new THREE.DirectionalLight('#a8c8ff', 1.1);
    rim.position.set(-80, 70, -110);
    this.scene.add(rim);
    const fill = new THREE.DirectionalLight('#ffd2a6', 0.5);
    fill.position.set(-90, 30, 60);
    this.scene.add(fill);
    // Soft light that follows the camera, so the back is lit when you orbit round.
    const head = new THREE.DirectionalLight('#fff6ec', 0.75);
    head.position.set(0, 0, 0);
    head.target.position.set(0, -0.15, -1);
    this.camera.add(head);
    this.camera.add(head.target);
    this.scene.add(this.camera);
    this.anims = [];
    this.lights = { key, rim, fill, head, hemi: this.scene.children.find((c) => c.isHemisphereLight) };
    // Torch mode: a warm flickering light, like a mini on a dungeon table.
    this.torch = new THREE.PointLight('#ff9a3c', 0, 220, 1.6);
    this.torch.position.set(-34, 46, 38);
    this.torch.castShadow = false; // enabled only while the torch is on (point shadows cost 6 passes)
    this.torch.shadow.mapSize.set(1024, 1024);
    this.scene.add(this.torch);
    this.torchOn = false;

    // Table (1" squares) and a soft floor.
    const tex = gridTexture();
    tex.repeat.set(40, 40);
    this.table = new THREE.Mesh(
      new THREE.PlaneGeometry(25.4 * 40, 25.4 * 40),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0 }),
    );
    this.table.rotation.x = -Math.PI / 2;
    this.table.receiveShadow = true;
    this.table.position.set(12.7, 0, 12.7);
    this.scene.add(this.table);

    this.shadowFloor = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.ShadowMaterial({ opacity: 0.35 }));
    this.shadowFloor.rotation.x = -Math.PI / 2;
    this.shadowFloor.receiveShadow = true;
    this.shadowFloor.visible = false;
    this.scene.add(this.shadowFloor);

    const glow = new THREE.Mesh(
      new THREE.CircleGeometry(160, 64),
      new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.05, depthWrite: false }),
    );
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.05;
    this.scene.add(glow);
    this.glow = glow;

    // d20 size cue (≈20 mm across, the classic die).
    const d20 = new THREE.Mesh(
      new THREE.IcosahedronGeometry(10.5, 0),
      new THREE.MeshStandardMaterial({ color: '#7d3cc8', roughness: 0.35, metalness: 0.1, flatShading: true }),
    );
    d20.castShadow = true;
    d20.visible = false;
    this.scene.add(d20);
    this.d20 = d20;

    this.model = new THREE.Group();
    this.model.rotation.x = -Math.PI / 2; // printer Z-up -> three Y-up
    this.scene.add(this.model);
    this.figure = new THREE.Group();
    this.model.add(this.figure);
    this.decorGroup = new THREE.Group(); // base decorations: separate pieces, they lift with the figure
    this.model.add(this.decorGroup);
    this.decorMeshes = new Map();
    this.partMeshes = new Map();
    this.baseMesh = null;
    this.explode = 0;
    this.hover = null;
    this.selected = null;
    this.onPick = null;
    this.onHover = null;
    this.turntable = false;

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this._down = null;
    const el = this.renderer.domElement;
    el.addEventListener('pointermove', (e) => this._pointerMove(e));
    el.addEventListener('pointerdown', (e) => { this._down = [e.clientX, e.clientY]; });
    el.addEventListener('pointerup', (e) => this._pointerUp(e));
    el.addEventListener('pointerleave', () => this._setHover(null));

    this._resize = () => this.resize();
    this._ro = new ResizeObserver(this._resize);
    this._ro.observe(container);
    this.resize();
    this._clock = new THREE.Clock();
    this.renderer.setAnimationLoop(() => this._tick());
  }

  resize() {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.invalidate(true);
  }

  animate(dur, fn, key = null) {
    if (key) this.anims = this.anims.filter((a) => a.key !== key);
    const a = { t0: performance.now(), dur, fn, key };
    this.anims.push(a);
    fn(0);
    return a;
  }

  _tick() {
    const dt = Math.min(this._clock.getDelta(), 0.05);
    const now = performance.now();
    this.anims = this.anims.filter((a) => {
      const k = Math.min(1, (now - a.t0) / a.dur);
      a.fn(k);
      return k < 1;
    });
    this._spin = (this._spin || 0) + ((this.turntable ? 0.6 : 0) - (this._spin || 0)) * Math.min(1, dt * 3);
    const spinning = Math.abs(this._spin) > 0.0005;
    if (spinning) this.model.rotation.z += dt * this._spin;
    const t = performance.now() / 1000;
    if (this.torchOn) {
      const f = 0.85 + 0.1 * Math.sin(t * 13.1) + 0.06 * Math.sin(t * 31.7 + 1.3) + 0.04 * Math.sin(t * 7.3);
      this.torch.intensity = 4200 * f;
    }
    const moved = this.controls.update();
    const sceneChanged = this.anims.length > 0 || spinning || this._shadowDirty;
    // Render on demand: only when something actually changed on screen.
    if (!(moved || sceneChanged || this.torchOn || this._dirty)) return;
    if (sceneChanged || this.torchOn) this.renderer.shadowMap.needsUpdate = true;
    this.renderer.render(this.scene, this.camera);
    this._dirty = false;
    this._shadowDirty = false;
  }

  invalidate(shadows = false) {
    this._dirty = true;
    if (shadows) this._shadowDirty = true;
  }

  _material(hex) {
    return new THREE.MeshStandardMaterial({ color: hex, roughness: 0.78, metalness: 0.02, flatShading: true, emissive: '#ffffff', emissiveIntensity: 0 });
  }

  _geometry(mesh) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
    g.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }

  clear() {
    for (const m of this.partMeshes.values()) { m.geometry.dispose(); m.material.dispose(); this.figure.remove(m); }
    this.partMeshes.clear();
    for (const m of this.decorMeshes.values()) { m.geometry.dispose(); m.material.dispose(); this.decorGroup.remove(m); }
    this.decorMeshes.clear();
    if (this.baseMesh) { this.baseMesh.geometry.dispose(); this.baseMesh.material.dispose(); this.model.remove(this.baseMesh); this.baseMesh = null; }
  }

  /** mini: assembled mini; colors: { partId: hex }, baseHex */
  setMini(mini, { keepCamera = false } = {}) {
    this.clear();
    if (!mini) return;
    for (const p of mini.previewParts()) {
      const m = new THREE.Mesh(this._geometry(p.mesh), this._material(mini.partColor(p.partIndex).hex));
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData.partId = p.partId;
      this.figure.add(m);
      this.partMeshes.set(p.partId, m);
    }
    for (const d of mini.decorParts?.() || []) {
      const m = new THREE.Mesh(this._geometry(d.mesh), this._material(d.hex));
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData.partId = d.key;
      this.decorGroup.add(m);
      this.decorMeshes.set(d.key, m);
    }
    if (mini.base) {
      this.baseMesh = new THREE.Mesh(this._geometry(mini.base), this._material(mini.baseColor.hex));
      this.baseMesh.castShadow = true;
      this.baseMesh.receiveShadow = true;
      this.baseMesh.userData.partId = BASE_ID;
      this.model.add(this.baseMesh);
    }
    this.mini = mini;
    this.invalidate(true);
    this.setExplode(this.explode, false);
    // Size cues relative to the base.
    const r = mini.hasBase ? (mini.baseMm || mini.size.baseMm) / 2 : mini.vox.dims.widthMm / 2;
    this.d20.position.set(r + 18, 9.6, 6);
    this.d20.rotation.set(0.4, 0.6, 0.2);
    this.glow.scale.setScalar(Math.max(0.35, r / 40));
    if (!keepCamera) {
      this.frame();
      const fig = this.figure;
      this.animate(650, (k) => {
        const e = k === 1 ? 1 : 1 - Math.pow(2, -10 * k) * Math.cos(k * Math.PI * 2.2);
        fig.scale.set(1, 1, Math.max(0.001, e));
        fig.position.z = this.explode + (1 - Math.min(1, k * 1.4)) * 6;
      }, 'pop');
      if (this.baseMesh) {
        const b = this.baseMesh;
        this.animate(380, (k) => { const e = 1 - Math.pow(1 - k, 3); b.scale.set(0.85 + 0.15 * e, 0.85 + 0.15 * e, Math.max(0.001, e)); }, 'basepop');
      }
    }
    if (this.selected && !this._meshFor(this.selected)) this.selected = null;
    this.setSelected(this.selected);
  }

  setExplode(mm, animate = true) {
    const from = this.figure.position.z;
    this.explode = mm;
    if (!animate || Math.abs(from - mm) < 0.01) { this.figure.position.z = mm; this.decorGroup.position.z = mm; return; }
    this.animate(450, (k) => {
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      this.figure.position.z = from + (mm - from) * e;
      this.decorGroup.position.z = this.figure.position.z;
    }, 'explode');
  }

  setColors(partHex, baseHex, decorHex = {}) {
    const jobs = [];
    for (const [id, m] of this.partMeshes) if (partHex[id]) jobs.push([m.material.color, new THREE.Color(partHex[id])]);
    for (const [id, m] of this.decorMeshes) if (decorHex[id]) jobs.push([m.material.color, new THREE.Color(decorHex[id])]);
    if (this.baseMesh && baseHex) jobs.push([this.baseMesh.material.color, new THREE.Color(baseHex)]);
    const from = jobs.map(([c]) => c.clone());
    this.animate(260, (k) => {
      const e = 1 - Math.pow(1 - k, 3);
      jobs.forEach(([c, to], i) => c.copy(from[i]).lerp(to, e));
    }, 'colors');
  }

  setTable(on) {
    this.invalidate(true);
    this.table.visible = on;
    this.shadowFloor.visible = !on;
    this.glow.visible = !on;
  }

  setDie(on) { this.d20.visible = on; this.invalidate(true); }

  setTorch(on) {
    this.torchOn = on;
    this.torch.castShadow = on;
    this.invalidate(true);
    const L = this.lights;
    const target = on ? { key: 0.35, rim: 0.25, fill: 0.1, head: 0.25, hemi: 0.35, exp: 1.0 } : { key: 2.4, rim: 1.1, fill: 0.5, head: 0.75, hemi: 1.1, exp: 1.05 };
    const from = { key: L.key.intensity, rim: L.rim.intensity, fill: L.fill.intensity, head: L.head.intensity, hemi: L.hemi.intensity };
    if (!on) this.torch.intensity = 0;
    this.animate(500, (k) => {
      for (const n of ['key', 'rim', 'fill', 'head', 'hemi']) L[n].intensity = from[n] + (target[n] - from[n]) * k;
    }, 'torch');
    this.scene.background.set(on ? '#0d0a0c' : (this.compact ? '#111c23' : '#0e171d'));
    this.scene.fog.color.copy(this.scene.background);
  }

  _flyTo(pos, target, dur = 650) {
    const p0 = this.camera.position.clone();
    const t0 = this.controls.target.clone();
    if (dur <= 0) { this.camera.position.copy(pos); this.controls.target.copy(target); this.controls.update(); return; }
    this.animate(dur, (k) => {
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      this.camera.position.lerpVectors(p0, pos, e);
      this.controls.target.lerpVectors(t0, target, e);
    }, 'camera');
  }

  frame(animate = true) {
    const box = new THREE.Box3().setFromObject(this.model);
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(size.x, size.y, size.z) * 0.62;
    const dist = radius / Math.sin((this.camera.fov * Math.PI) / 360) * (this.compact ? 1.05 : 1.2);
    const dir = new THREE.Vector3(0.42, 0.32, 1).normalize();
    this.camera.near = Math.max(0.5, dist / 100);
    this.camera.far = dist * 20;
    this.camera.updateProjectionMatrix();
    const pos = center.clone().addScaledVector(dir, dist);
    this._flyTo(pos, center, animate && this._framedOnce ? 650 : 0);
    this._framedOnce = true;
  }

  view(name) {
    const target = this.controls.target.clone();
    const dist = this.camera.position.distanceTo(target);
    const dirs = { front: [0, 0.12, 1], back: [0, 0.12, -1], left: [-1, 0.12, 0], right: [1, 0.12, 0], top: [0.001, 1, 0.001] };
    const d = new THREE.Vector3(...(dirs[name] || dirs.front)).normalize();
    const rz = this.model.rotation.z % (Math.PI * 2);
    this.animate(500, (k) => { this.model.rotation.z = rz * (1 - (1 - Math.pow(1 - k, 3))); }, 'unspin');
    this._flyTo(target.clone().addScaledVector(d, dist), target);
  }

  _pick(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const targets = [...this.partMeshes.values(), ...this.decorMeshes.values()];
    if (this.baseMesh) targets.push(this.baseMesh);
    const hit = this.raycaster.intersectObjects(targets, false)[0];
    return hit ? hit.object.userData.partId : null;
  }

  _pointerMove(e) {
    if (e.buttons) return;
    this._lastMove = e;
    if (this._moveQueued) return;
    this._moveQueued = true;
    requestAnimationFrame(() => {
      this._moveQueued = false;
      this._setHover(this._pick(this._lastMove));
    });
  }

  _pointerUp(e) {
    if (!this._down) return;
    const moved = Math.hypot(e.clientX - this._down[0], e.clientY - this._down[1]);
    this._down = null;
    if (moved > 5 || e.button !== 0) return;
    const id = this._pick(e);
    if (this.onPick) this.onPick(id === BASE_ID ? 'base' : id, e);
  }

  _setHover(id) {
    if (id === this.hover) return;
    const prev = this._meshFor(this.hover);
    if (prev && this.hover !== this.selected) prev.material.emissiveIntensity = 0;
    this.hover = id;
    const m = this._meshFor(id);
    if (m && id !== this.selected) m.material.emissiveIntensity = 0.08;
    this.renderer.domElement.style.cursor = id ? 'pointer' : 'grab';
    this.invalidate();
    if (this.onHover) this.onHover(id === BASE_ID ? 'base' : id);
  }

  _meshFor(id) {
    if (!id) return null;
    if (id === 'base' || id === BASE_ID) return this.baseMesh;
    return this.partMeshes.get(id) || this.decorMeshes.get(id);
  }

  setSelected(id) {
    const prev = this._meshFor(this.selected);
    if (prev) prev.material.emissiveIntensity = 0;
    this.selected = id === 'base' ? BASE_ID : id;
    const m = this._meshFor(this.selected);
    if (m) m.material.emissiveIntensity = 0.1;
    this.invalidate();
  }

  /** Glow every mesh of one base decoration (the one being edited), or none. */
  highlightDecor(slot) {
    for (const [id, m] of this.decorMeshes) if (id !== this.selected) m.material.emissiveIntensity = slot && id.startsWith(`decor:${slot}:`) ? 0.12 : 0;
    this.invalidate();
  }

  /** PNG bytes of a clean front-3/4 render, for 3MF thumbnails. */
  async snapshot(size = 512) {
    const prev = { pos: this.camera.position.clone(), target: this.controls.target.clone(), aspect: this.camera.aspect, rot: this.model.rotation.z };
    const sel = this.selected;
    this.setSelected(null);
    this._setHover(null);
    const tableOn = this.table.visible;
    const dieOn = this.d20.visible;
    this.setTable(false);
    this.d20.visible = false;
    this.model.rotation.z = 0;
    const saved = this.anims;
    this.anims = [];
    this.figure.scale.set(1, 1, 1);
    this.frame(false);
    this.renderer.setSize(size, size, false);
    this.camera.aspect = 1;
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
    const blob = await new Promise((r) => this.renderer.domElement.toBlob(r, 'image/png'));
    this.setTable(tableOn);
    this.d20.visible = dieOn;
    this.model.rotation.z = prev.rot;
    this.camera.position.copy(prev.pos);
    this.controls.target.copy(prev.target);
    this.resize();
    this.anims = saved.filter((a) => a.key !== 'camera');
    this.setSelected(sel);
    return new Uint8Array(await blob.arrayBuffer());
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    this._ro.disconnect();
    this.clear();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
