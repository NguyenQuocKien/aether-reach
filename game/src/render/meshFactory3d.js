/**
 * Commercial Stylized Fantasy Low-Poly 3D mesh & smooth heightfield builder for Aether Reach.
 * Features: rich saturated biome palettes + baked vertex AO, diverse multi-silhouette trees,
 * ancient stone ruins & columns, wildflowers & grass tufts, half-timbered coastal cottages,
 * 3 distinct fantasy lighthouses + rotating celestial rings, sculpted Wind-Waker Skiff with
 * animated sail/rudder/pennant, and multi-part animated Wayfinder hero & flapping seagulls.
 * Vertex layout (WORLD_PROGRAM): [px, py, pz, nx, ny, nz, r, g, b, emissive] (10 floats).
 */

import { BIOMES, SURFACES } from '../data/worldLore.js';

export function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// Scenic 3D cliff waterfalls cascading into foam mist pools on Windspire Crags & Whisperbough Highlands
export const WATERFALL_SPOTS = Object.freeze([
  { x1: 42.5, z1: 31.0, x2: 47.0, z2: 34.5, width: 1.55 },
  { x1: 28.5, z1: 43.0, x2: 30.5, z2: 48.0, width: 1.35 },
  { x1: 44.5, z1: 68.0, x2: 48.5, z2: 66.5, width: 1.25 },
]);

export class MeshBuilder {
  constructor() { this.data = []; }
  get vertexCount() { return this.data.length / 10; }

  pushTri(a, b, c, col, emissive = 0, flatNormal = null) {
    let nx = 0, ny = 1, nz = 0;
    if (flatNormal) { [nx, ny, nz] = flatNormal; }
    else {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      nx = uy * vz - uz * vy; ny = uz * vx - ux * vz; nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
    }
    const [r, g, bl] = col;
    this.data.push(
      a[0], a[1], a[2], nx, ny, nz, r, g, bl, emissive,
      b[0], b[1], b[2], nx, ny, nz, r, g, bl, emissive,
      c[0], c[1], c[2], nx, ny, nz, r, g, bl, emissive
    );
  }

  pushTriSmooth(a, na, b, nb, c, nc, col, emissive = 0) {
    const [r, g, bl] = col;
    this.data.push(
      a[0], a[1], a[2], na[0], na[1], na[2], r, g, bl, emissive,
      b[0], b[1], b[2], nb[0], nb[1], nb[2], r, g, bl, emissive,
      c[0], c[1], c[2], nc[0], nc[1], nc[2], r, g, bl, emissive
    );
  }

  addQuad(a, b, c, d, col, em = 0) {
    this.pushTri(a, b, c, col, em);
    this.pushTri(a, c, d, col, em);
  }

  addBox(cx, cy, cz, sx, sy, sz, col, em = 0, rotY = 0) {
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    const ca = Math.cos(rotY), sa = Math.sin(rotY);
    const pt = (lx, ly, lz) => [cx + lx * ca - lz * sa, cy + ly, cz + lx * sa + lz * ca];
    const p000 = pt(-hx, -hy, -hz), p100 = pt(hx, -hy, -hz), p110 = pt(hx, hy, -hz), p010 = pt(-hx, hy, -hz);
    const p001 = pt(-hx, -hy, hz), p101 = pt(hx, -hy, hz), p111 = pt(hx, hy, hz), p011 = pt(-hx, hy, hz);
    this.addQuad(p001, p101, p111, p011, col, em);
    this.addQuad(p100, p000, p010, p110, col, em);
    this.addQuad(p101, p100, p110, p111, col, em);
    this.addQuad(p000, p001, p011, p010, col, em);
    this.addQuad(p011, p111, p110, p010, col, em);
    this.addQuad(p000, p100, p101, p001, col, em);
  }

  addCylinder(cx, y0, cz, rBot, rTop, height, segs, col, em = 0, capTop = true, tiltX = 0, tiltZ = 0) {
    const y1 = y0 + height;
    const slope = (rBot - rTop) / Math.max(0.001, Math.abs(height));
    const nLen = Math.hypot(1, slope);
    const ny = slope / nLen;
    const nr = 1 / nLen;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const b0 = [cx + c0 * rBot, y0, cz + s0 * rBot];
      const b1 = [cx + c1 * rBot, y0, cz + s1 * rBot];
      const t0 = [cx + tiltX + c0 * rTop, y1, cz + tiltZ + s0 * rTop];
      const t1 = [cx + tiltX + c1 * rTop, y1, cz + tiltZ + s1 * rTop];
      const n0 = [c0 * nr, ny, s0 * nr];
      const n1 = [c1 * nr, ny, s1 * nr];
      if (rTop > 0.001) {
        this.pushTriSmooth(b0, n0, t0, n0, t1, n1, col, em);
        this.pushTriSmooth(b0, n0, t1, n1, b1, n1, col, em);
        if (capTop) this.pushTri([cx + tiltX, y1, cz + tiltZ], t1, t0, col, em, [0, 1, 0]);
      } else {
        const nm = [(c0 + c1) * 0.5 * nr, ny, (s0 + s1) * 0.5 * nr];
        this.pushTriSmooth(b0, n0, [cx + tiltX, y1, cz + tiltZ], nm, b1, n1, col, em);
      }
    }
  }

  addIcoBlob(cx, cy, cz, rx, ry, rz, col, em = 0, segs = 12) {
    const rings = [[-1, 0], [-0.7, 0.72], [-0.22, 0.97], [0.28, 0.95], [0.74, 0.67], [1, 0]];
    const normAt = (dx, dy, dz) => {
      const nx = dx / (rx * rx || 1); const ny = dy / (ry * ry || 1); const nz = dz / (rz * rz || 1);
      const l = Math.hypot(nx, ny, nz) || 1;
      return [nx / l, ny / l, nz / l];
    };
    for (let r = 0; r < rings.length - 1; r++) {
      const [yA, radA] = rings[r];
      const [yB, radB] = rings[r + 1];
      // Subtle baked vertical canopy AO (richer underside, luminous sunlit crown)
      const ao = em > 0.3 ? 1.0 : 0.84 + (yA + yB + 2) * 0.045;
      const cTint = [Math.min(1, col[0] * ao), Math.min(1, col[1] * ao), Math.min(1, col[2] * ao)];
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        const dA0 = [Math.cos(a0) * radA * rx, yA * ry, Math.sin(a0) * radA * rz];
        const dA1 = [Math.cos(a1) * radA * rx, yA * ry, Math.sin(a1) * radA * rz];
        const dB0 = [Math.cos(a0) * radB * rx, yB * ry, Math.sin(a0) * radB * rz];
        const dB1 = [Math.cos(a1) * radB * rx, yB * ry, Math.sin(a1) * radB * rz];
        const pA0 = [cx + dA0[0], cy + dA0[1], cz + dA0[2]];
        const pA1 = [cx + dA1[0], cy + dA1[1], cz + dA1[2]];
        const pB0 = [cx + dB0[0], cy + dB0[1], cz + dB0[2]];
        const pB1 = [cx + dB1[0], cy + dB1[1], cz + dB1[2]];
        const nA0 = normAt(...dA0), nA1 = normAt(...dA1), nB0 = normAt(...dB0), nB1 = normAt(...dB1);
        if (radA > 0.01 && radB > 0.01) {
          this.pushTriSmooth(pA0, nA0, pB0, nB0, pB1, nB1, cTint, em);
          this.pushTriSmooth(pA0, nA0, pB1, nB1, pA1, nA1, cTint, em);
        } else if (radA <= 0.01) {
          this.pushTriSmooth(pA0, [0, -1, 0], pB0, nB0, pB1, nB1, cTint, em);
        } else {
          this.pushTriSmooth(pA0, nA0, pB0, [0, 1, 0], pA1, nA1, cTint, em);
        }
      }
    }
  }

  addTorusRing(cx, cy, cz, majorR, minorR, segs, col, em = 0, tiltX = 0) {
    const ct = Math.cos(tiltX), st = Math.sin(tiltX);
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const mk = (r, yOff) => {
        const lx = c0 * r, ly = yOff, lz = s0 * r;
        return [cx + lx, cy + ly * ct - lz * st, cz + ly * st + lz * ct];
      };
      const mk1 = (r, yOff) => {
        const lx = c1 * r, ly = yOff, lz = s1 * r;
        return [cx + lx, cy + ly * ct - lz * st, cz + ly * st + lz * ct];
      };
      const o0 = mk(majorR + minorR, 0), o1 = mk1(majorR + minorR, 0);
      const t0 = mk(majorR, minorR), t1 = mk1(majorR, minorR);
      const i0 = mk(majorR - minorR, 0), i1 = mk1(majorR - minorR, 0);
      const b0 = mk(majorR, -minorR), b1 = mk1(majorR, -minorR);
      this.addQuad(o0, t0, t1, o1, col, em);
      this.addQuad(t0, i0, i1, t1, col, em);
      this.addQuad(i0, b0, b1, i1, col, em);
      this.addQuad(b0, o0, o1, b1, col, em);
    }
  }

  toFloat32Array() { return new Float32Array(this.data); }
}

/** Computes a smooth continuous 3D heightfield from the 144x144 archipelago blueprint. */
export function buildSmoothHeightfield(world) {
  const w = world.width;
  const h = world.height;
  let cur = new Float32Array(w * h);
  let next = new Float32Array(w * h);

  for (let ty = 0; ty < h; ty++) {
    for (let tx = 0; tx < w; tx++) {
      const idx = ty * w + tx;
      const b = world.biome[idx];
      const s = world.surface[idx];
      const e = world.elevation[idx];
      const undul = Math.sin(tx * 0.21) * Math.cos(ty * 0.19) * 0.36;

      if (b === BIOMES.WATER) {
        cur[idx] = s === SURFACES.SHALLOW_WATER ? -0.45 : -2.15;
      } else if (s === SURFACES.BRIDGE || s === SURFACES.DOCK) {
        cur[idx] = 0.64;
      } else if (b === BIOMES.CRAGS) {
        cur[idx] = e >= 3 ? 8.9 + undul : e === 2 ? 5.2 + undul : 2.1 + undul;
      } else if (b === BIOMES.WOODS) {
        cur[idx] = e >= 2 ? 3.85 + undul * 1.2 : 1.68 + undul;
      } else if (b === BIOMES.COAST) {
        cur[idx] = e >= 2 ? 4.0 + undul * 0.5 : s === SURFACES.SAND ? 0.58 + undul * 0.3 : 1.32 + undul * 0.6;
      } else if (b === BIOMES.FEN) {
        cur[idx] = e >= 2 ? 3.6 + undul * 0.5 : s === SURFACES.MUD ? 0.30 : 0.76 + undul * 0.3;
      } else {
        cur[idx] = s === SURFACES.SAND ? 0.52 : 1.08 + undul * 0.35;
      }
    }
  }

  for (let pass = 0; pass < 3; pass++) {
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        const idx = ty * w + tx;
        const s = world.surface[idx];
        if (s === SURFACES.BRIDGE || s === SURFACES.DOCK) {
          next[idx] = Math.max(0.62, cur[idx]);
          continue;
        }
        let sum = 0; let wSum = 0;
        for (let oy = -1; oy <= 1; oy++) {
          const ny = ty + oy;
          if (ny < 0 || ny >= h) continue;
          for (let ox = -1; ox <= 1; ox++) {
            const nx = tx + ox;
            if (nx < 0 || nx >= w) continue;
            const wt = ox === 0 && oy === 0 ? 4 : (ox === 0 || oy === 0 ? 2 : 1);
            sum += cur[ny * w + nx] * wt;
            wSum += wt;
          }
        }
        next[idx] = sum / wSum;
      }
    }
    [cur, next] = [next, cur];
  }

  const flattenDisc = (cx, cy, rad, targetY) => {
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        const tx = cx + dx; const ty = cy + dy;
        if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
        const d = Math.hypot(dx, dy);
        if (d <= rad) {
          const k = Math.max(0, Math.min(1, 1 - d / rad));
          cur[ty * w + tx] = cur[ty * w + tx] * (1 - k * 0.85) + targetY * (k * 0.85);
        }
      }
    }
  };
  flattenDisc(72, 100, 6, 1.15);
  for (const lh of world.lighthouses) {
    const summitY = lh.id === 'skycrown' ? 9.2 : lh.id === 'tidecall' ? 4.4 : 4.1;
    flattenDisc(lh.tx, lh.ty, 4.5, summitY);
  }
  return cur;
}

export function sampleHeight3D(heightField, world, ux, uz) {
  const w = world.width; const h = world.height;
  const fx = Math.max(0, Math.min(w - 1.001, ux));
  const fz = Math.max(0, Math.min(h - 1.001, uz));
  const x0 = Math.floor(fx); const z0 = Math.floor(fz);
  const tx = fx - x0; const tz = fz - z0;
  const h00 = heightField[z0 * w + x0];
  const h10 = heightField[z0 * w + x0 + 1];
  const h01 = heightField[(z0 + 1) * w + x0];
  const h11 = heightField[(z0 + 1) * w + x0 + 1];
  return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
}

// Rich saturated commercial fantasy biome terrain colors (no chalky pale surfaces!)
function terrainVertexColor(world, heightField, tx, ty) {
  const idx = ty * world.width + tx;
  const b = world.biome[idx];
  const s = world.surface[idx];
  const y = heightField[idx];
  const shade = 0.94 + Math.sin(tx * 0.28 + ty * 0.24) * 0.06;

  let c;
  if (y < 0.05 && s !== SURFACES.BRIDGE && s !== SURFACES.DOCK) c = [0.64, 0.56, 0.40];
  else if (s === SURFACES.DOCK) c = hexRgb('#7C3F1D');
  else if (s === SURFACES.BRIDGE) c = hexRgb('#9A5524');
  else if (s === SURFACES.ROAD) c = b === BIOMES.CRAGS ? hexRgb('#64748B') : hexRgb('#D6B98C');
  else if (s === SURFACES.SAND || (y < 0.54 && b !== BIOMES.FEN && b !== BIOMES.CRAGS)) c = hexRgb('#F5DEB3');
  else if (s === SURFACES.MUD) c = hexRgb('#152E32');
  else if (b === BIOMES.SETTLEMENT) c = hexRgb('#4D8B31'); // lush sunlit meadow
  else if (b === BIOMES.COAST) c = hexRgb('#65A30D');      // warm coastal grass above golden sand
  else if (b === BIOMES.WOODS) c = y > 2.6 ? hexRgb('#14532D') : hexRgb('#15803D'); // deep ancient emerald forest
  else if (b === BIOMES.FEN) c = hexRgb('#1B483D');        // rich emerald-teal bog
  else if (b === BIOMES.CRAGS) c = y > 6.6 ? hexRgb('#475569') : y > 3.5 ? hexRgb('#334155') : hexRgb('#3E6236'); // deep dramatic basalt slate!
  else c = hexRgb('#3A7D34');

  return [Math.min(1, c[0] * shade), Math.min(1, c[1] * shade), Math.min(1, c[2] * shade)];
}

/** Builds indexed smooth-shaded 144x144 3D terrain mesh with baked crevice AO & Ocean height texture. */
export function buildTerrainMeshData(world, heightField) {
  const w = world.width;
  const h = world.height;
  const verts = new Float32Array(w * h * 10);
  const heightTexBytes = new Uint8Array(w * h);

  for (let ty = 0; ty < h; ty++) {
    for (let tx = 0; tx < w; tx++) {
      const idx = ty * w + tx;
      const y = heightField[idx];
      const hL = heightField[ty * w + Math.max(0, tx - 1)];
      const hR = heightField[ty * w + Math.min(w - 1, tx + 1)];
      const hU = heightField[Math.max(0, ty - 1) * w + tx];
      const hD = heightField[Math.min(h - 1, ty + 1) * w + tx];
      let nx = hL - hR; let ny = 2.0; let nz = hU - hD;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;

      let col = terrainVertexColor(world, heightField, tx, ty);
      const b = world.biome[idx];
      // Sculpted rich cliff faces (#B45309 burnt terracotta on coast/solhaven, #334155 slate basalt on crags!)
      if (ny < 0.80 && y > 0.3) {
        const rockMix = Math.min(1, (0.80 - ny) * 3.0);
        const rockCol = (b === BIOMES.COAST || b === BIOMES.SETTLEMENT) ? hexRgb('#8E522B') : hexRgb('#334155');
        col = [
          col[0] * (1 - rockMix) + rockCol[0] * rockMix,
          col[1] * (1 - rockMix) + rockCol[1] * rockMix,
          col[2] * (1 - rockMix) + rockCol[2] * rockMix,
        ];
      }

      // Baked terrain Ambient Occlusion in concave valleys & cliff bases (adds huge 3D depth!)
      const avgNeigh = (hL + hR + hU + hD) * 0.25;
      const cavity = Math.max(0, avgNeigh - y);
      const ao = Math.max(0.74, 1.0 - cavity * 0.36);
      col = [col[0] * ao, col[1] * ao, col[2] * ao];

      const o = idx * 10;
      verts[o] = tx + 0.5; verts[o + 1] = y; verts[o + 2] = ty + 0.5;
      verts[o + 3] = nx; verts[o + 4] = ny; verts[o + 5] = nz;
      verts[o + 6] = col[0]; verts[o + 7] = col[1]; verts[o + 8] = col[2];
      verts[o + 9] = 0;

      heightTexBytes[idx] = Math.max(0, Math.min(255, Math.round(((y + 3.0) / 16.0) * 255)));
    }
  }

  const indices = new Uint32Array((w - 1) * (h - 1) * 6);
  let p = 0;
  for (let ty = 0; ty < h - 1; ty++) {
    for (let tx = 0; tx < w - 1; tx++) {
      const i00 = ty * w + tx;
      const i10 = i00 + 1;
      const i01 = i00 + w;
      const i11 = i01 + 1;
      indices[p++] = i00; indices[p++] = i01; indices[p++] = i10;
      indices[p++] = i10; indices[p++] = i01; indices[p++] = i11;
    }
  }
  return { verts, indices, heightTexBytes };
}

/** Builds wide horizon-spanning ocean grid (-85..229). */
export function buildOceanMeshData() {
  const N = 160;
  const minC = -85; const maxC = 229;
  const span = maxC - minC;
  const verts = new Float32Array((N + 1) * (N + 1) * 2);
  let vp = 0;
  for (let j = 0; j <= N; j++) {
    const z = minC + (j / N) * span;
    for (let i = 0; i <= N; i++) {
      verts[vp++] = minC + (i / N) * span;
      verts[vp++] = z;
    }
  }
  const indices = new Uint32Array(N * N * 6);
  let ip = 0;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a = j * (N + 1) + i;
      const b = a + 1;
      const c = a + (N + 1);
      const d = c + 1;
      indices[ip++] = a; indices[ip++] = c; indices[ip++] = b;
      indices[ip++] = b; indices[ip++] = c; indices[ip++] = d;
    }
  }
  return { verts, indices };
}

/** Helper to add a weathered mossy ancient fantasy stone ruin arch + broken pillar. */
function addAncientRuinArch(mb, cx, y, cz, rotY = 0, scale = 1.0) {
  const stone = hexRgb('#475569');
  const stoneHi = hexRgb('#64748B');
  const moss = hexRgb('#15803D');
  const ca = Math.cos(rotY), sa = Math.sin(rotY);
  const pt = (lx, lz) => [cx + lx * ca - lz * sa, cz + lx * sa + lz * ca];
  const [lx, lz] = pt(-1.6 * scale, 0);
  const [rx, rz] = pt(1.6 * scale, 0);
  mb.addBox(lx, y + 1.3 * scale, lz, 0.65 * scale, 2.7 * scale, 0.65 * scale, stone, 0, rotY);
  mb.addBox(rx, y + 1.3 * scale, rz, 0.65 * scale, 2.7 * scale, 0.65 * scale, stone, 0, rotY);
  mb.addBox(cx, y + 2.75 * scale, cz, 4.1 * scale, 0.52 * scale, 0.78 * scale, stoneHi, 0, rotY);
  // Moss cap & glowing rune stone inlay
  mb.addBox(cx - 0.5 * scale, y + 3.04 * scale, cz, 1.5 * scale, 0.14 * scale, 0.82 * scale, moss, 0, rotY);
  mb.addBox(cx, y + 2.75 * scale, cz, 0.35 * scale, 0.25 * scale, 0.84 * scale, hexRgb('#22D3EE'), 0.85, rotY);
}

/** Batches all static 3D cottages, ancient ruins, piers, bridges, diverse trees, grass, flowers & rocks. */
export function buildStaticPropsMesh(world, heightField) {
  const mb = new MeshBuilder();
  const hAt = (ux, uz) => sampleHeight3D(heightField, world, ux, uz);

  // 1. Half-Timbered Fantasy Cottages, Watchpost & Halcyon Shipwreck
  const warmRoofs = [hexRgb('#B45309'), hexRgb('#0F766E'), hexRgb('#9A3412'), hexRgb('#B91C1C')];
  for (let bi = 0; bi < world.buildings.length; bi++) {
    const b = world.buildings[bi];
    const ux = b.tx + 0.5; const uz = b.ty + 0.5;
    const baseY = hAt(ux, uz) - 0.16;
    if (b.kind === 'shipwreck') {
      mb.addBox(ux, baseY + 0.52, uz, 4.1, 1.15, 1.55, hexRgb('#5C2C14'), 0, 0.28);
      mb.addBox(ux, baseY + 1.05, uz, 3.5, 0.24, 1.25, hexRgb('#8C522B'), 0, 0.28);
      mb.addCylinder(ux - 0.25, baseY + 0.8, uz, 0.15, 0.1, 4.5, 7, hexRgb('#451A03'), 0, true, 0.35, 0.18);
      mb.addBox(ux + 0.95, baseY + 3.5, uz + 0.2, 2.0, 1.6, 0.08, hexRgb('#FFF1D6'), 0, 0.5);
      mb.addIcoBlob(ux - 1.5, baseY + 1.35, uz - 0.4, 0.22, 0.24, 0.22, hexRgb('#22D3EE'), 0.95);
      continue;
    }
    const sx = b.w * 0.96; const sz = b.h * 0.96; const sy = b.kind === 'hall' ? 2.3 : 1.85;
    const roofCol = b.kind === 'watchpost' ? hexRgb('#115E59') : warmRoofs[bi % warmRoofs.length];
    const oak = hexRgb('#451A03');
    const plaster = hexRgb('#FFF1D6');
    const stone = hexRgb('#475569');

    mb.addBox(ux, baseY + 0.26, uz, sx + 0.26, 0.58, sz + 0.26, stone);
    mb.addBox(ux, baseY + 0.46 + sy * 0.5, uz, sx, sy, sz, plaster);
    for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      mb.addBox(ux + cx * sx * 0.49, baseY + 0.46 + sy * 0.5, uz + cz * sz * 0.49, 0.17, sy + 0.06, 0.17, oak);
    }
    mb.addBox(ux, baseY + 0.46 + sy, uz, sx + 0.14, 0.15, sz + 0.14, oak);
    mb.addBox(ux, baseY + 0.46 + sy * 0.45, uz, sx + 0.08, 0.1, sz + 0.08, oak);
    // Warm amber lantern windows with dark shutters
    for (const side of [1, -1]) {
      for (const wx of [-0.28, 0.28]) {
        mb.addBox(ux + wx * sx, baseY + 0.46 + sy * 0.62, uz + side * (sz * 0.51), 0.54, 0.58, 0.07, oak);
        mb.addBox(ux + wx * sx, baseY + 0.46 + sy * 0.62, uz + side * (sz * 0.53), 0.38, 0.44, 0.06, hexRgb('#FDE047'), 0.96);
      }
    }
    // Arched oak door + glowing porch lantern
    mb.addBox(ux, baseY + 0.94, uz + sz * 0.52, 0.60, 0.98, 0.10, oak);
    mb.addIcoBlob(ux + 0.46, baseY + 1.38, uz + sz * 0.58, 0.14, 0.16, 0.14, hexRgb('#FDBA74'), 1.0);
    // Overhanging fantasy gable roof + dark ridge beam
    const ry = baseY + 0.46 + sy; const peak = ry + 1.5;
    const hw = sx * 0.66; const hd = sz * 0.68;
    const fl = [ux - hw, ry, uz + hd], fr = [ux + hw, ry, uz + hd];
    const bl = [ux - hw, ry, uz - hd], br = [ux + hw, ry, uz - hd];
    const rL = [ux - hw, peak, uz], rR = [ux + hw, peak, uz];
    mb.addQuad(fl, fr, rR, rL, roofCol);
    mb.addQuad(br, bl, rL, rR, roofCol);
    mb.pushTri(bl, fl, rL, hexRgb('#E7D8BE'));
    mb.pushTri(fr, br, rR, hexRgb('#E7D8BE'));
    mb.addBox(ux, peak + 0.05, uz, hw * 2.06, 0.18, 0.20, oak);
    // Stone chimney
    mb.addBox(ux + sx * 0.26, peak + 0.12, uz - sz * 0.14, 0.48, 1.15, 0.48, stone);
    mb.addBox(ux + sx * 0.26, peak + 0.70, uz - sz * 0.14, 0.56, 0.12, 0.56, hexRgb('#334155'));
  }

  // 2. Solhaven Sundial Plaza + Ancient Fantasy Stone Ruins across all 5 islands!
  const sdX = world.sundial.x / world.tileSize;
  const sdZ = world.sundial.y / world.tileSize;
  const sdY = hAt(sdX, sdZ);
  mb.addCylinder(sdX, sdY - 0.1, sdZ, 3.4, 3.1, 0.36, 16, hexRgb('#334155'));
  mb.addCylinder(sdX, sdY + 0.26, sdZ, 2.6, 2.45, 0.20, 16, hexRgb('#EAB308'));
  mb.addCylinder(sdX, sdY + 0.46, sdZ, 0.48, 0.12, 1.85, 6, hexRgb('#22D3EE'), 0.85);
  addAncientRuinArch(mb, sdX, sdY, sdZ - 4.6, 0, 1.15);
  // Ancient ruins decorating Reef, Woods, Coast, Fen & Crags for strong environmental storytelling
  const ruinSpecs = [
    [72.5, 65.5, 0.25, 0.85],   // Wayfarer's Reef ancient sea-gate
    [31.5, 79.5, 0.7, 0.95],    // Whisperbough Woods mossy sanctuary arch
    [107.5, 92.5, -0.5, 0.9],   // Shatterglass Coast coral ruin arch
    [97.5, 42.5, 0.4, 0.9],     // Mireglow Fen sunken temple gate
    [39.0, 32.0, -0.65, 1.05],  // Windspire Crags highland citadel arch
  ];
  for (const [rx, rz, rot, sc] of ruinSpecs) {
    const ry = hAt(rx, rz);
    if (ry > 0.35) {
      addAncientRuinArch(mb, rx, ry - 0.08, rz, rot, sc);
      mb.addCylinder(rx + 2.4 * sc, ry - 0.1, rz + 1.1 * sc, 0.32 * sc, 0.28 * sc, 1.15 * sc, 7, hexRgb('#475569'));
    }
  }

  // 3. Docks: pilings, barrels, crates, glowing dock lanterns & brass Summon Bells
  for (const d of world.docks) {
    const ux = d.tx + 0.5; const uz = d.ty + 0.5;
    const y = hAt(ux, uz);
    for (const [ox, oz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) {
      mb.addCylinder(ux + ox, -1.2, uz + oz, 0.17, 0.16, y + 1.95, 7, hexRgb('#451A03'));
    }
    mb.addBox(ux - 1.12, y + 0.24, uz + 0.78, 0.52, 0.46, 0.52, hexRgb('#B45309'), 0, 0.28);
    mb.addCylinder(ux - 1.18, y, uz - 0.68, 0.25, 0.22, 0.56, 8, hexRgb('#7C2D12'));
    mb.addCylinder(ux + 0.92, y, uz - 0.42, 0.08, 0.08, 1.55, 6, hexRgb('#451A03'));
    mb.addBox(ux + 1.18, y + 1.50, uz - 0.42, 0.68, 0.10, 0.10, hexRgb('#451A03'));
    mb.addCylinder(ux + 1.38, y + 1.08, uz - 0.42, 0.24, 0.11, 0.40, 8, hexRgb('#EAB308'), 0.28);
  }

  // 3b. 3D Wooden Bridge Railings along active & unlocked bridges
  for (let ty = 1; ty < world.height - 1; ty++) {
    for (let tx = 1; tx < world.width - 1; tx++) {
      const idx = ty * world.width + tx;
      if (world.surface[idx] !== SURFACES.BRIDGE || (tx + ty) % 2 !== 0) continue;
      const ux = tx + 0.5; const uz = ty + 0.5; const y = hAt(ux, uz);
      const post = hexRgb('#5C2C14');
      if (world.biome[(ty - 1) * world.width + tx] === BIOMES.WATER) mb.addCylinder(ux, y, uz - 0.42, 0.09, 0.07, 0.88, 5, post);
      if (world.biome[(ty + 1) * world.width + tx] === BIOMES.WATER) mb.addCylinder(ux, y, uz + 0.42, 0.09, 0.07, 0.88, 5, post);
      if (world.biome[ty * world.width + (tx - 1)] === BIOMES.WATER) mb.addCylinder(ux - 0.42, y, uz, 0.09, 0.07, 0.88, 5, post);
      if (world.biome[ty * world.width + (tx + 1)] === BIOMES.WATER) mb.addCylinder(ux + 0.42, y, uz, 0.09, 0.07, 0.88, 5, post);
    }
  }

  // 3c. Lush 3D Grass Tufts, Wildflowers, Fen Lily Pads & Glowing Toadstools
  const flowerCols = [hexRgb('#EAB308'), hexRgb('#F43F5E'), hexRgb('#22D3EE'), hexRgb('#FFF1D6'), hexRgb('#A855F7')];
  for (let ty = 8; ty < world.height - 8; ty += 2) {
    for (let tx = 8; tx < world.width - 8; tx += 2) {
      const idx = ty * world.width + tx;
      const b = world.biome[idx]; const s = world.surface[idx];
      const seed = world.decorSeed[idx];
      if (seed < 0.62) continue;
      const ux = tx + 0.15 + ((seed * 11) % 0.7);
      const uz = ty + 0.15 + ((seed * 19) % 0.7);
      const y = hAt(ux, uz);
      if (s === SURFACES.GRASS && (b === BIOMES.SETTLEMENT || b === BIOMES.WOODS || b === BIOMES.COAST) && y > 0.45) {
        const gCol = b === BIOMES.WOODS ? hexRgb('#15803D') : hexRgb('#65A30D');
        mb.addCylinder(ux, y - 0.04, uz, 0.16, 0.02, 0.40, 4, gCol, 0, false, 0.08, 0.04);
        mb.addCylinder(ux + 0.16, y - 0.04, uz - 0.1, 0.13, 0.02, 0.34, 4, hexRgb('#15803D'), 0, false, -0.06, 0.07);
        if (seed > 0.78) {
          const fc = flowerCols[(tx * 5 + ty * 3) % flowerCols.length];
          mb.addIcoBlob(ux + 0.06, y + 0.34, uz - 0.04, 0.13, 0.11, 0.13, fc, 0.25, 6);
        }
      } else if (b === BIOMES.FEN && s === SURFACES.MUD && seed > 0.80) {
        // Giant glowing bioluminescent Fen mushroom & lily pad cluster
        mb.addCylinder(ux, y - 0.05, uz, 0.09, 0.07, 0.48, 6, hexRgb('#A7F3D0'), 0.25);
        mb.addIcoBlob(ux, y + 0.46, uz, 0.38, 0.18, 0.38, hexRgb('#22D3EE'), 0.88, 8);
      }
    }
  }

  // 4. Signposts
  for (const sp of world.signposts) {
    const ux = sp.x / world.tileSize; const uz = sp.y / world.tileSize;
    const y = hAt(ux, uz);
    mb.addCylinder(ux, y, uz, 0.09, 0.08, 1.4, 6, hexRgb('#451A03'));
    mb.addBox(ux, y + 1.18, uz, 1.0, 0.34, 0.11, hexRgb('#B45309'));
  }

  // 5. Diverse Multi-Silhouette Trees, Sculpted Basalt/Coral Rocks & Warm Harbor Lanterns
  for (let pi = 0; pi < world.props.length; pi++) {
    const p = world.props[pi];
    const ux = p.x / world.tileSize; const uz = p.y / world.tileSize;
    const y = hAt(ux, uz);
    if (y < 0.15) continue;
    const s = p.scale * (0.88 + (pi % 5) * 0.085);
    const leanX = Math.sin(pi * 2.3) * 0.22;
    const leanZ = Math.cos(pi * 1.7) * 0.22;

    if (p.kind === 'pine' || p.kind === 'windTree') {
      const ts = s * 0.90;
      const bark = hexRgb('#451A03');
      mb.addCylinder(ux, y - 0.12, uz, 0.20 * ts, 0.11 * ts, 1.25 * ts, 7, bark, 0, true, leanX * 0.4, leanZ * 0.4);
      const lowC = p.kind === 'windTree' ? hexRgb('#14532D') : pi % 2 === 0 ? hexRgb('#14532D') : hexRgb('#115E59');
      const midC = p.kind === 'windTree' ? hexRgb('#15803D') : hexRgb('#15803D');
      const topC = p.kind === 'windTree' ? hexRgb('#65A30D') : hexRgb('#65A30D');
      mb.addCylinder(ux, y + 0.78 * ts, uz, 1.12 * ts, 0.01, 1.75 * ts, 9, lowC, 0, false, leanX * 0.6, leanZ * 0.6);
      mb.addCylinder(ux + leanX * 0.3, y + 1.62 * ts, uz + leanZ * 0.3, 0.88 * ts, 0.01, 1.55 * ts, 9, midC, 0, false, leanX * 0.5, leanZ * 0.5);
      mb.addCylinder(ux + leanX * 0.5, y + 2.38 * ts, uz + leanZ * 0.5, 0.62 * ts, 0.01, 1.32 * ts, 9, topC, 0, false, leanX * 0.4, leanZ * 0.4);
    } else if (p.kind === 'amberTree' || p.kind === 'oak') {
      const ts = s * 0.88;
      const bark = p.kind === 'amberTree' ? hexRgb('#5C2C14') : hexRgb('#451A03');
      mb.addCylinder(ux, y - 0.12, uz, 0.26 * ts, 0.14 * ts, 1.82 * ts, 7, bark, 0, true, leanX * 0.5, leanZ * 0.5);
      const isAmber = p.kind === 'amberTree';
      const lowC = isAmber ? hexRgb('#B45309') : hexRgb('#14532D');
      const midC = isAmber ? hexRgb('#D97706') : hexRgb('#15803D');
      const topC = isAmber ? hexRgb('#EAB308') : hexRgb('#65A30D');
      const em = isAmber ? 0.08 : 0;
      mb.addIcoBlob(ux + leanX * 0.4, y + 2.52 * ts, uz + leanZ * 0.4, 1.12 * ts, 0.86 * ts, 1.05 * ts, midC, em);
      mb.addIcoBlob(ux + 0.56 * ts, y + 2.34 * ts, uz - 0.30 * ts, 0.78 * ts, 0.66 * ts, 0.78 * ts, topC, em * 1.4);
      mb.addIcoBlob(ux - 0.52 * ts, y + 2.16 * ts, uz + 0.36 * ts, 0.74 * ts, 0.62 * ts, 0.74 * ts, lowC, 0);
      mb.addIcoBlob(ux + 0.12 * ts, y + 3.05 * ts, uz + 0.08 * ts, 0.66 * ts, 0.52 * ts, 0.66 * ts, topC, em * 1.4);
    } else if (p.kind === 'palm') {
      mb.addCylinder(ux, y - 0.1, uz, 0.19 * s, 0.14 * s, 1.45 * s, 7, hexRgb('#854D0E'), 0, true, 0.32 * s, 0.16 * s);
      mb.addCylinder(ux + 0.32 * s, y + 1.3 * s, uz + 0.16 * s, 0.14 * s, 0.09 * s, 1.55 * s, 7, hexRgb('#A16207'), 0, true, 0.42 * s, 0.20 * s);
      const tx = ux + 0.74 * s; const ty = y + 2.82 * s; const tz = uz + 0.36 * s;
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const fc = i % 2 === 0 ? hexRgb('#15803D') : hexRgb('#65A30D');
        mb.addBox(tx + Math.cos(a) * 0.85 * s, ty - 0.14 * s, tz + Math.sin(a) * 0.85 * s, 1.65 * s, 0.11 * s, 0.44 * s, fc, 0, -a);
      }
    } else if (p.kind === 'willow') {
      mb.addCylinder(ux, y - 0.12, uz, 0.24 * s, 0.14 * s, 1.9 * s, 7, hexRgb('#2E223B'), 0, true, leanX * 0.6, leanZ * 0.6);
      mb.addIcoBlob(ux + leanX * 0.5, y + 2.45 * s, uz + leanZ * 0.5, 1.28 * s, 0.82 * s, 1.28 * s, hexRgb('#115E59'));
      mb.addIcoBlob(ux - 0.45 * s, y + 2.15 * s, uz + 0.35 * s, 0.82 * s, 0.65 * s, 0.82 * s, hexRgb('#14532D'));
      mb.addIcoBlob(ux + 0.72 * s, y + 1.62 * s, uz + 0.40 * s, 0.18, 0.28, 0.18, hexRgb('#22D3EE'), 0.98, 8);
      mb.addIcoBlob(ux - 0.62 * s, y + 1.52 * s, uz - 0.50 * s, 0.18, 0.28, 0.18, hexRgb('#7BF2C3'), 0.98, 8);
    } else if (p.kind === 'reed') {
      for (const [ox, oz] of [[-0.22, 0], [0.22, 0.16], [0, -0.22]]) {
        mb.addCylinder(ux + ox, y - 0.05, uz + oz, 0.055, 0.02, 1.05 * s, 5, hexRgb('#15803D'));
      }
    } else if (p.kind === 'basalt' || p.kind === 'coralRock') {
      const col = p.kind === 'basalt' ? hexRgb('#334155') : hexRgb('#B45309');
      const col2 = p.kind === 'basalt' ? hexRgb('#475569') : hexRgb('#D6B98C');
      mb.addCylinder(ux, y - 0.22, uz, 0.85 * s, 0.42 * s, 1.65 * s, 6, col);
      mb.addCylinder(ux + 0.58 * s, y - 0.22, uz + 0.32 * s, 0.52 * s, 0.22 * s, 1.02 * s, 6, col2);
    } else if (p.kind === 'lanternPost') {
      mb.addCylinder(ux, y - 0.05, uz, 0.08, 0.06, 1.88, 6, hexRgb('#451A03'));
      mb.addBox(ux + 0.22, y + 1.82, uz, 0.50, 0.08, 0.08, hexRgb('#451A03'));
      mb.addIcoBlob(ux + 0.42, y + 1.62, uz, 0.22, 0.26, 0.22, hexRgb('#FDE047'), 1.0, 8);
    }
  }

  return mb.toFloat32Array();
}

/** Builds reusable stylized fantasy 3D meshes + animated sub-meshes for Hero, Skiff, Lighthouses & Gulls. */
export function buildDynamicMeshLibrary() {
  const lib = {};

  // 1. Three Extraordinary Fantasy Ancient Lighthouses + Rotating Celestial Rings!
  for (const [id, shaftHex, bandHex, coreHex, trimHex] of [
    ['tidecall', '#FFF1D6', '#B45309', '#22D3EE', '#0891B2'],
    ['heartwood', '#E7DEC8', '#15803D', '#7BF2C3', '#EAB308'],
    ['skycrown', '#64748B', '#334155', '#DDD6FE', '#8B5CF6'],
  ]) {
    const buildTower = (lit) => {
      const m = new MeshBuilder();
      const shaft = hexRgb(shaftHex); const band = hexRgb(bandHex);
      const core = hexRgb(coreHex); const trim = hexRgb(trimHex);
      const gold = hexRgb('#EAB308');
      m.addCylinder(0, -0.55, 0, 2.85, 2.42, 1.25, 10, hexRgb('#334155'));
      m.addCylinder(0, 0.70, 0, 1.92, 1.50, 2.55, 12, shaft);
      m.addCylinder(0, 3.25, 0, 1.50, 1.28, 2.25, 12, band);
      m.addCylinder(0, 5.50, 0, 1.28, 1.05, 2.25, 12, shaft);
      m.addBox(0, 1.42, 1.72, 0.80, 1.45, 0.38, hexRgb('#451A03'));
      m.addIcoBlob(0, 2.45, 1.62, 0.18, 0.20, 0.18, lit ? core : gold, lit ? 1.0 : 0.45, 8);

      // Unique Fantasy Architectural Identity per Lighthouse!
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        if (id === 'tidecall') {
          m.addCylinder(Math.cos(a) * 2.05, 0.2, Math.sin(a) * 2.05, 0.45, 0.22, 2.8, 6, trim);
          m.addBox(Math.cos(a) * 1.62, 2.85, Math.sin(a) * 1.62, 0.34, 0.36, 0.95, hexRgb('#D6B98C'), 0, -a);
        } else if (id === 'heartwood') {
          m.addCylinder(Math.cos(a) * 1.92, 0.0, Math.sin(a) * 1.92, 0.44, 0.16, 3.6, 6, hexRgb('#78350F'), 0, true, -Math.cos(a) * 0.45, -Math.sin(a) * 0.45);
          m.addIcoBlob(Math.cos(a) * 1.52, 3.2, Math.sin(a) * 1.52, 0.38, 0.38, 0.38, gold, lit ? 0.55 : 0.2, 8);
        } else {
          m.addBox(Math.cos(a) * 1.38, 4.3, Math.sin(a) * 1.38, 0.26, 7.1, 0.28, trim, lit ? 0.45 : 0.12, -a);
          m.addIcoBlob(Math.cos(a) * 1.45, 7.5, Math.sin(a) * 1.45, 0.24, 0.42, 0.24, hexRgb('#DDD6FE'), lit ? 1.0 : 0.3, 6);
        }
      }
      if (id === 'skycrown') {
        for (const side of [-1, 1]) {
          m.addBox(side * 1.62, 6.55, 0, 0.09, 2.1, 0.56, hexRgb('#8B5CF6'), lit ? 0.35 : 0.05);
          m.addBox(side * 1.62, 7.55, 0, 0.15, 0.18, 0.68, gold);
        }
      }
      // Gallery deck, ornate brass railing, glowing crystal chamber & spire cupola
      m.addCylinder(0, 7.72, 0, 1.68, 1.68, 0.36, 12, hexRgb('#334155'));
      m.addCylinder(0, 8.08, 0, 1.62, 1.62, 0.20, 12, gold);
      m.addCylinder(0, 8.10, 0, 0.94, 0.94, 1.55, 12, lit ? core : hexRgb('#1E293B'), lit ? 1.0 : 0.08);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        m.addCylinder(Math.cos(a) * 1.04, 8.10, Math.sin(a) * 1.04, 0.07, 0.06, 1.58, 5, gold);
      }
      m.addCylinder(0, 9.65, 0, 1.34, 0.12, 1.48, 12, lit ? gold : hexRgb('#334155'));
      m.addCylinder(0, 11.05, 0, 0.08, 0.02, 1.05, 6, hexRgb('#FDE047'), lit ? 0.85 : 0.1);
      return m.toFloat32Array();
    };
    lib[`lh_${id}_off`] = buildTower(false);
    lib[`lh_${id}_on`] = buildTower(true);

    // Spinning golden celestial astrolabe ring around restored lighthouse lantern!
    const ring = new MeshBuilder();
    ring.addTorusRing(0, 0, 0, 1.95, 0.10, 18, hexRgb('#EAB308'), 0.45, 0.35);
    ring.addTorusRing(0, 0, 0, 1.62, 0.08, 16, hexRgb(coreHex), 0.92, -0.55);
    lib[`lh_ring_${id}`] = ring.toFloat32Array();
  }

  // 2. Sculpted Wind-Waker Fantasy Skiff Hull + Animated Sail, Rudder & Pennant!
  const buildSkiffHull = (repaired) => {
    const m = new MeshBuilder();
    const hull = repaired ? hexRgb('#9A3412') : hexRgb('#5C3B28'); // rich warm mahogany
    const hullLow = repaired ? hexRgb('#7C2D12') : hexRgb('#442A1C');
    const trim = hexRgb('#451A03');
    const gold = hexRgb('#EAB308');
    const deck = hexRgb('#D6B98C');
    const secs = [
      [-1.52, 0.48, 0.08, 0.56], [-0.90, 0.66, 0.02, 0.52], [0.15, 0.72, 0.0, 0.52],
      [1.12, 0.52, 0.06, 0.60], [1.85, 0.22, 0.22, 0.74], [2.30, 0.03, 0.46, 0.96],
    ];
    for (let i = 0; i < secs.length - 1; i++) {
      const [x0, w0, b0, t0] = secs[i]; const [x1, w1, b1, t1] = secs[i + 1];
      m.addQuad([x0, b0, w0 * 0.65], [x1, b1, w1 * 0.65], [x1, t1, w1], [x0, t0, w0], i % 2 === 0 ? hull : hullLow);
      m.addQuad([x1, b1, -w1 * 0.65], [x0, b0, -w0 * 0.65], [x0, t0, -w0], [x1, t1, -w1], i % 2 === 0 ? hull : hullLow);
      m.addQuad([x0, t0 - 0.14, w0 * 0.88], [x1, t1 - 0.14, w1 * 0.88], [x1, t1 - 0.14, -w1 * 0.88], [x0, t0 - 0.14, -w0 * 0.88], deck);
      m.addBox((x0 + x1) * 0.5, (t0 + t1) * 0.5 + 0.04, (w0 + w1) * 0.5, Math.abs(x1 - x0) + 0.08, 0.09, 0.10, trim);
      m.addBox((x0 + x1) * 0.5, (t0 + t1) * 0.5 + 0.04, -(w0 + w1) * 0.5, Math.abs(x1 - x0) + 0.08, 0.09, 0.10, trim);
      // Gold accent stripe along sheerline
      m.addBox((x0 + x1) * 0.5, (t0 + t1) * 0.5 - 0.08, (w0 + w1) * 0.51, Math.abs(x1 - x0) + 0.04, 0.05, 0.06, gold, 0.12);
      m.addBox((x0 + x1) * 0.5, (t0 + t1) * 0.5 - 0.08, -(w0 + w1) * 0.51, Math.abs(x1 - x0) + 0.04, 0.05, 0.06, gold, 0.12);
    }
    m.addBox(-1.52, 0.34, 0, 0.14, 0.50, 0.96, trim);
    m.addBox(-0.48, 0.44, 0, 0.36, 0.09, 1.12, hexRgb('#B45309'));
    // Carved golden fantasy sea-bird prow figurehead + hanging turquoise bow lantern!
    m.addBox(2.38, 1.04, 0, 0.56, 0.16, 0.16, gold, 0.15);
    m.addBox(2.58, 1.24, 0, 0.24, 0.32, 0.14, gold, 0.2);
    m.addIcoBlob(2.65, 0.78, 0, 0.19, 0.22, 0.19, repaired ? hexRgb('#22D3EE') : hexRgb('#F97316'), 1.0, 8);
    if (repaired) {
      m.addCylinder(0.26, 0.34, 0, 0.09, 0.065, 3.45, 7, hexRgb('#5C2C14'));
      // Taut diagonal rigging stays (bow & stern)
      m.addCylinder(0.26, 3.40, 0, 0.025, 0.025, -2.35, 4, hexRgb('#D6B98C'), 0, false, 1.98, 0);
      m.addCylinder(0.26, 3.40, 0, 0.025, 0.025, -2.85, 4, hexRgb('#D6B98C'), 0, false, -1.72, 0);
    }
    return m.toFloat32Array();
  };
  lib.skiff_broken = buildSkiffHull(false);
  lib.skiff_ready = buildSkiffHull(true);

  const buildSkiffSail = (upgraded) => {
    const m = new MeshBuilder();
    m.addBox(0.08, 2.24, 0, 0.09, 0.09, 2.32, hexRgb('#451A03')); // top yardarm
    m.addBox(0.06, 0.0, 0, 0.08, 0.08, 2.52, hexRgb('#451A03'));  // bottom boom
    const sailCol = upgraded ? hexRgb('#CFFAFE') : hexRgb('#FFF1D6');
    const sailEm = upgraded ? 0.34 : 0.08;
    const rows = [[0.06, 0.0, 1.26], [0.64, 0.76, 1.22], [0.66, 1.52, 1.15], [0.10, 2.24, 1.08]];
    for (let i = 0; i < rows.length - 1; i++) {
      const [x0, y0, w0] = rows[i]; const [x1, y1, w1] = rows[i + 1];
      m.addQuad([x0, y0, -w0], [x0, y0, w0], [x1, y1, w1], [x1, y1, -w1], sailCol, sailEm);
      m.addQuad([x0, y0, w0], [x0, y0, -w0], [x1, y1, -w1], [x1, y1, w1], sailCol, sailEm);
    }
    // Bold stylized Wayfinder Sun-Compass Diamond Emblem woven on both sides of the sail!
    const teal = upgraded ? hexRgb('#EAB308') : hexRgb('#0891B2');
    const gold = hexRgb('#EAB308');
    for (const off of [0.045, -0.045]) {
      const ex = 0.67 + off;
      m.pushTri([ex, 1.62, 0], [ex, 1.12, 0.48], [ex, 0.62, 0], teal, 0.22);
      m.pushTri([ex, 1.62, 0], [ex, 0.62, 0], [ex, 1.12, -0.48], teal, 0.22);
      m.pushTri([ex, 1.62, 0], [ex, 0.62, 0], [ex, 1.12, 0.48], teal, 0.22);
      m.pushTri([ex, 1.62, 0], [ex, 1.12, -0.48], [ex, 0.62, 0], teal, 0.22);
      m.addBox(ex, 1.12, 0, 0.05, 0.28, 0.28, gold, 0.35);
    }
    return m.toFloat32Array();
  };
  lib.skiff_sail_ready = buildSkiffSail(false);
  lib.skiff_sail_aether = buildSkiffSail(true);

  {
    const m = new MeshBuilder();
    const red = hexRgb('#DC2626'); const gold = hexRgb('#EAB308');
    m.pushTri([0, 0.16, 0], [0, -0.16, 0], [-0.92, 0.02, 0], red, 0.18);
    m.pushTri([0, -0.16, 0], [0, 0.16, 0], [-0.92, 0.02, 0], red, 0.18);
    m.addBox(-0.18, 0, 0, 0.24, 0.12, 0.05, gold, 0.25);
    lib.skiff_pennant = m.toFloat32Array();
  }
  {
    const m = new MeshBuilder();
    m.addBox(-0.24, -0.18, 0, 0.50, 0.56, 0.09, hexRgb('#451A03'));
    m.addBox(0.16, 0.24, 0, 0.52, 0.08, 0.08, hexRgb('#B45309')); // tiller arm
    lib.skiff_rudder = m.toFloat32Array();
  }

  // 3. Detailed Multi-Part Animated Wayfinder Hero (body + animated legs + fluttering cape + glowing staff)
  {
    const m = new MeshBuilder();
    const navy = hexRgb('#075985'); const cloak = hexRgb('#082F49');
    const gold = hexRgb('#EAB308'); const leather = hexRgb('#78350F');
    // Gold-hemmed adventurer tunic & cloak torso (lifted above legs)
    m.addCylinder(0, 0.34, 0, 0.52, 0.48, 0.11, 10, gold, 0.12);
    m.addCylinder(0, 0.44, 0, 0.49, 0.27, 0.72, 10, navy);
    m.addCylinder(0, 0.64, 0, 0.43, 0.41, 0.11, 10, leather); // leather belt
    m.addBox(0.40, 0.69, 0, 0.08, 0.13, 0.16, gold, 0.25);    // belt buckle
    // Detailed Explorer Backpack + rolled tan bedroll + brass compass charm on back (-X)
    m.addBox(-0.34, 0.82, 0, 0.30, 0.50, 0.46, leather);
    m.addBox(-0.36, 1.06, 0, 0.24, 0.18, 0.52, hexRgb('#F5DEB3')); // rolled blanket bedroll
    m.addBox(-0.50, 0.84, 0, 0.06, 0.14, 0.16, gold, 0.3);
    // Warm golden explorer scarf collar
    m.addCylinder(0, 1.12, 0, 0.36, 0.32, 0.22, 10, gold, 0.1);
    // Expressive head + chestnut hair tufts + pointed wide-brim fantasy adventurer hat/hood!
    m.addIcoBlob(0.02, 1.52, 0, 0.27, 0.29, 0.27, hexRgb('#FDE6C4'));
    m.addBox(-0.18, 1.46, 0, 0.20, 0.24, 0.42, hexRgb('#5C2C14')); // hair tufts
    m.addCylinder(0, 1.66, 0, 0.54, 0.44, 0.08, 12, cloak);        // wide explorer brim
    m.addCylinder(0, 1.72, 0, 0.34, 0.04, 0.52, 10, navy, 0, false, -0.22, 0); // tilted fantasy hat crown
    m.addCylinder(0, 1.73, 0, 0.35, 0.33, 0.09, 10, gold, 0.15);   // hat band
    lib.wayfinder_body = m.toFloat32Array();
  }
  {
    const m = new MeshBuilder();
    m.addCylinder(0, -0.36, 0, 0.12, 0.11, 0.38, 7, hexRgb('#451A03'));
    lib.wayfinder_leg = m.toFloat32Array();
  }
  {
    const m = new MeshBuilder();
    // Fluttering scarf & shoulder cape tail pivoted at shoulder (-0.28, 1.12, 0)
    m.addBox(-0.28, -0.05, 0.06, 0.56, 0.14, 0.26, hexRgb('#EAB308'), 0.12);
    m.addBox(-0.22, -0.32, 0, 0.38, 0.52, 0.54, hexRgb('#082F49'));
    lib.wayfinder_cape = m.toFloat32Array();
  }
  {
    const m = new MeshBuilder();
    m.addCylinder(0, -0.92, 0, 0.05, 0.045, 2.02, 6, hexRgb('#5C2C14'));
    m.addCylinder(0, 0.96, 0, 0.17, 0.17, 0.07, 6, hexRgb('#EAB308'), 0.2);
    m.addIcoBlob(0, 1.14, 0, 0.19, 0.24, 0.19, hexRgb('#22D3EE'), 1.0, 8);
    lib.wayfinder_staff = m.toFloat32Array();
  }

  // 4. Upgraded Expressive Fantasy NPCs (distinct hats, mantles, tunics & quest halo)
  for (const [id, cloakHex, tunicHex, hatHex] of [
    ['maren', '#082F49', '#B45309', '#FFF1D6'],
    ['bram', '#451A03', '#EAB308', '#78350F'],
    ['veyra', '#14532D', '#65A30D', '#15803D'],
    ['olin', '#334155', '#8B5CF6', '#4C1D95'],
  ]) {
    const m = new MeshBuilder();
    m.addCylinder(0, 0.0, 0, 0.46, 0.28, 1.06, 10, hexRgb(cloakHex));
    m.addBox(0, 0.78, 0.12, 0.44, 0.54, 0.34, hexRgb(tunicHex));
    m.addCylinder(0, 0.98, 0, 0.38, 0.34, 0.14, 10, hexRgb('#EAB308'));
    m.addIcoBlob(0, 1.40, 0, 0.27, 0.29, 0.27, hexRgb('#FDE6C4'));
    m.addCylinder(0, 1.58, 0, 0.42, 0.14, 0.34, 10, hexRgb(hatHex));
    m.addIcoBlob(0, 2.15, 0, 0.14, 0.14, 0.14, hexRgb('#FDE047'), 1.0, 8);
    lib[`npc_${id}`] = m.toFloat32Array();
  }

  // 5. Ancient Rune Waystone Obelisks
  for (const found of [false, true]) {
    const m = new MeshBuilder();
    m.addCylinder(0, 0, 0, 0.65, 0.36, 2.25, 6, hexRgb('#334155'));
    m.addCylinder(0, 2.25, 0, 0.36, 0.01, 0.60, 6, hexRgb('#64748B'));
    const runeCol = found ? hexRgb('#FDE047') : hexRgb('#22D3EE');
    m.addIcoBlob(0, 1.35, 0, 0.48, 0.48, 0.48, runeCol, 1.0, 8);
    lib[found ? 'waystone_on' : 'waystone_off'] = m.toFloat32Array();
  }

  // 6. Vibrant Fantasy Resource Crystals (saturated Image-2 colors!)
  {
    const m = new MeshBuilder();
    m.addCylinder(0, 0, 0, 0.46, 0.01, 1.45, 5, hexRgb('#0891B2'), 0.85);
    m.addCylinder(0.34, 0, 0.18, 0.28, 0.01, 0.95, 5, hexRgb('#22D3EE'), 1.0);
    lib.res_tideglass = m.toFloat32Array();
  }
  {
    const m = new MeshBuilder();
    m.addIcoBlob(0, 0.58, 0, 0.50, 0.58, 0.50, hexRgb('#EAB308'), 0.92, 10);
    m.addIcoBlob(0.36, 0.36, -0.22, 0.30, 0.36, 0.30, hexRgb('#FDE047'), 1.0, 8);
    lib.res_heartamber = m.toFloat32Array();
  }
  {
    const m = new MeshBuilder();
    m.addCylinder(0, 0, 0, 0.11, 0.08, 0.58, 6, hexRgb('#D1FAE5'), 0.45);
    m.addIcoBlob(0, 0.68, 0, 0.55, 0.30, 0.55, hexRgb('#22D3EE'), 0.95, 10);
    m.addIcoBlob(-0.38, 0.40, 0.28, 0.34, 0.22, 0.34, hexRgb('#7BF2C3'), 1.0, 8);
    lib.res_glowspore = m.toFloat32Array();
  }
  {
    const m = new MeshBuilder();
    m.addCylinder(0, 0.50, 0, 0.42, 0.01, 1.25, 5, hexRgb('#8B5CF6'), 0.95);
    m.addCylinder(0, 0.50, 0, 0.42, 0.01, -0.58, 5, hexRgb('#DDD6FE'), 1.0);
    lib.res_skyshard = m.toFloat32Array();
  }

  // 7. Shortcut Plinth 3D
  {
    const m = new MeshBuilder();
    m.addBox(0, 0.48, 0, 1.0, 0.96, 1.0, hexRgb('#334155'));
    m.addIcoBlob(0, 1.24, 0, 0.38, 0.38, 0.38, hexRgb('#EAB308'), 1.0, 8);
    lib.shortcut_plinth = m.toFloat32Array();
  }

  // 8. Fluffy Sunlit Fantasy 3D Cloud Cluster
  {
    const m = new MeshBuilder();
    const cTop = hexRgb('#FFFDF7'); const cSide = hexRgb('#F3EDE2');
    m.addIcoBlob(0, 0.1, 0, 3.8, 1.45, 2.4, cTop, 0.62);
    m.addIcoBlob(-2.7, -0.2, 0.4, 2.5, 1.05, 1.9, cSide, 0.58);
    m.addIcoBlob(2.8, -0.15, -0.35, 2.7, 1.15, 2.0, cSide, 0.58);
    m.addIcoBlob(0.5, 0.82, 0.2, 2.2, 0.98, 1.65, cTop, 0.68);
    lib.cloud = m.toFloat32Array();
  }

  // 9. Animated Flapping 3D Seagull (body + left wing + right wing!)
  {
    const w = hexRgb('#FFFDF7'); const tip = hexRgb('#334155');
    const b = new MeshBuilder();
    b.addBox(0, 0, 0, 0.58, 0.16, 0.20, w, 0.22);
    b.addBox(0.32, 0.02, 0, 0.16, 0.08, 0.08, hexRgb('#F97316'), 0.2); // beak
    lib.gull_body = b.toFloat32Array();

    const wl = new MeshBuilder();
    wl.pushTri([0.14, 0, 0], [-0.18, 0, 0], [-0.08, 0.16, 1.05], w, 0.22);
    wl.pushTri([0.14, 0, 0], [-0.08, 0.16, 1.05], [-0.18, 0, 0], w, 0.22);
    wl.pushTri([-0.02, 0.12, 0.72], [-0.12, 0.12, 0.72], [-0.08, 0.16, 1.08], tip, 0.1);
    lib.gull_wing_l = wl.toFloat32Array();

    const wr = new MeshBuilder();
    wr.pushTri([0.14, 0, 0], [-0.08, 0.16, -1.05], [-0.18, 0, 0], w, 0.22);
    wr.pushTri([0.14, 0, 0], [-0.18, 0, 0], [-0.08, 0.16, -1.05], w, 0.22);
    wr.pushTri([-0.02, 0.12, -0.72], [-0.08, 0.16, -1.08], [-0.12, 0.12, -0.72], tip, 0.1);
    lib.gull_wing_r = wr.toFloat32Array();
  }

  return lib;
}

/** Builds a delicate translucent volumetric light cone (oriented along +X, ethereal shaft). */
export function buildVolumetricBeamData(length = 46, endRadius = 5.6, rgb = [0.14, 0.83, 0.93]) {
  const segs = 10;
  const out = [];
  const pushV = (x, y, z, r, g, b, a) => out.push(x, y, z, r, g, b, a);
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const y0 = Math.cos(a0) * endRadius, z0 = Math.sin(a0) * endRadius;
    const y1 = Math.cos(a1) * endRadius, z1 = Math.sin(a1) * endRadius;
    pushV(0.8, 0, 0, rgb[0] * 0.75 + 0.25, rgb[1] * 0.75 + 0.25, rgb[2] * 0.75 + 0.25, 0.24);
    pushV(length, y1, z1, rgb[0], rgb[1], rgb[2], 0.0);
    pushV(length, y0, z0, rgb[0], rgb[1], rgb[2], 0.0);
  }
  return new Float32Array(out);
}
