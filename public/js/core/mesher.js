// Voxel -> watertight, 2-manifold triangle meshes.
//
// Every exposed voxel face becomes a quad. Vertices are welded per grid corner
// *and* per locally-connected solid component around that corner, so voxels
// that only touch along an edge or a point get separate vertices. The result
// has no non-manifold edges and no T-junctions, which keeps slicers happy.

// comp[mask * 8 + bit] = smallest bit in the face-connected component of `bit`
// among the filled cells (bits) of a 2x2x2 neighbourhood.
const COMP = (() => {
  const t = new Uint8Array(256 * 8);
  for (let mask = 0; mask < 256; mask++) {
    const parent = [0, 1, 2, 3, 4, 5, 6, 7];
    const find = (a) => (parent[a] === a ? a : (parent[a] = find(parent[a])));
    for (let a = 0; a < 8; a++) {
      if (!(mask & (1 << a))) continue;
      for (const flip of [1, 2, 4]) {
        const b = a ^ flip;
        if (b > a && mask & (1 << b)) {
          const ra = find(a), rb = find(b);
          if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
        }
      }
    }
    for (let a = 0; a < 8; a++) {
      if (!(mask & (1 << a))) continue;
      let r = find(a), min = 8;
      for (let b = 0; b < 8; b++) if (mask & (1 << b) && find(b) === r) min = Math.min(min, b);
      t[mask * 8 + a] = min;
    }
  }
  return t;
})();

// Axis frames: for axis a, (u, v) chosen so u x v = +a.
const FRAMES = [
  { a: 0, u: 1, v: 2 }, // X: u=Y, v=Z
  { a: 1, u: 2, v: 0 }, // Y: u=Z, v=X
  { a: 2, u: 0, v: 1 }, // Z: u=X, v=Y
];

/**
 * @param vox    result of buildVoxels
 * @param select (partIndex) => boolean - which parts belong to this mesh
 * @returns { positions: Float32Array, indices: Uint32Array, triCount }
 */
export function meshVoxels(vox, select) {
  const { nx, ny, nz, cells, toWorld } = vox;
  const sel = new Uint8Array(256);
  for (let p = 0; p < 255; p++) sel[p + 1] = select(p) ? 1 : 0;
  const filled = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < nx && y < ny && z < nz && sel[cells[(y * nz + z) * nx + x]] === 1;

  const vertMap = new Map();
  const pos = [];
  const idx = [];

  const vertex = (cx, cy, cz, cell) => {
    // Neighbourhood mask of the 8 cells around corner (cx,cy,cz).
    let mask = 0;
    for (let b = 0; b < 8; b++) {
      if (filled(cx - 1 + (b & 1), cy - 1 + ((b >> 1) & 1), cz - 1 + ((b >> 2) & 1))) mask |= 1 << b;
    }
    const bit = (cell[0] - (cx - 1)) | ((cell[1] - (cy - 1)) << 1) | ((cell[2] - (cz - 1)) << 2);
    const rep = COMP[mask * 8 + bit];
    const key = ((cx * (ny + 1) + cy) * (nz + 1) + cz) * 8 + rep;
    let v = vertMap.get(key);
    if (v === undefined) {
      v = pos.length / 3;
      const w = toWorld(cx, cy, cz);
      pos.push(w[0], w[1], w[2]);
      vertMap.set(key, v);
    }
    return v;
  };

  const c = [0, 0, 0];
  const n = [0, 0, 0];
  const q = [0, 0, 0];
  for (let y = 0; y < ny; y++) {
    for (let z = 0; z < nz; z++) {
      for (let x = 0; x < nx; x++) {
        if (!filled(x, y, z)) continue;
        c[0] = x; c[1] = y; c[2] = z;
        for (const f of FRAMES) {
          for (const s of [1, -1]) {
            n[0] = x; n[1] = y; n[2] = z;
            n[f.a] += s;
            if (filled(n[0], n[1], n[2])) continue;
            const corners = [];
            for (const [du, dv] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
              q[0] = x; q[1] = y; q[2] = z;
              if (s > 0) q[f.a] += 1;
              q[f.u] += du;
              q[f.v] += dv;
              corners.push(vertex(q[0], q[1], q[2], c));
            }
            if (s > 0) idx.push(corners[0], corners[1], corners[2], corners[0], corners[2], corners[3]);
            else idx.push(corners[0], corners[2], corners[1], corners[0], corners[3], corners[2]);
          }
        }
      }
    }
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx), triCount: idx.length / 3 };
}

// Merge several indexed meshes into one (no welding across meshes).
export function mergeMeshes(meshes) {
  let vc = 0, ic = 0;
  for (const m of meshes) { vc += m.positions.length; ic += m.indices.length; }
  const positions = new Float32Array(vc);
  const indices = new Uint32Array(ic);
  let vo = 0, io = 0;
  for (const m of meshes) {
    positions.set(m.positions, vo);
    const base = vo / 3;
    for (let i = 0; i < m.indices.length; i++) indices[io + i] = m.indices[i] + base;
    vo += m.positions.length;
    io += m.indices.length;
  }
  return { positions, indices, triCount: ic / 3 };
}

export function translateMesh(mesh, dx, dy, dz) {
  const p = mesh.positions.slice();
  for (let i = 0; i < p.length; i += 3) { p[i] += dx; p[i + 1] += dy; p[i + 2] += dz; }
  return { ...mesh, positions: p };
}

// Rotate -90° about X: the figure's back (+Y) ends up facing the bed.
export function layFlatOnBack(mesh) {
  const p = mesh.positions.slice();
  for (let i = 0; i < p.length; i += 3) {
    const y = p[i + 1], z = p[i + 2];
    p[i + 1] = z;
    p[i + 2] = -y;
  }
  return { ...mesh, positions: p };
}

export function meshBounds(mesh) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const p = mesh.positions;
  for (let i = 0; i < p.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      if (p[i + k] < min[k]) min[k] = p[i + k];
      if (p[i + k] > max[k]) max[k] = p[i + k];
    }
  }
  return { min, max };
}
