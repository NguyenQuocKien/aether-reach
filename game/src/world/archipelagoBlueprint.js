/**
 * Hand-crafted deterministic 144x144 archipelago blueprint for Aether Reach.
 * Features organic sine-curved sea channels, 5 distinct biomes, luminous Fen bog pools,
 * basalt elevation terraces, 6 docks, sea-floating Tide Drift nodes, and guaranteed land locks.
 */

import {
  BIOMES, LANDMARK_SPECS, LIGHTHOUSE_SPECS, NPC_SPECS, SHORTCUT_SPECS, SURFACES, WAYSTONE_SPECS,
} from '../data/worldLore.js';

export const MAP_WIDTH = 144;
export const MAP_HEIGHT = 144;
export const TILE_SIZE = 32;
export const CHUNK_TILES = 16;
export const WORLD_PIXEL_WIDTH = MAP_WIDTH * TILE_SIZE;
export const WORLD_PIXEL_HEIGHT = MAP_HEIGHT * TILE_SIZE;

export const NAV_WALKABLE = 1;
export const NAV_SAILABLE = 2;
export const NAV_DOCK = 4;

export const DOCK_SPECS = Object.freeze([
  { id: 'dock_solhaven', name: 'Solhaven Pier', tx: 72, ty: 88, waterTx: 72, waterTy: 83, biome: BIOMES.SETTLEMENT },
  { id: 'dock_coast', name: 'Tidecall Landing', tx: 96, ty: 85, waterTx: 91, waterTy: 83, biome: BIOMES.COAST },
  { id: 'dock_woods', name: 'Whisper Cove Dock', tx: 52, ty: 75, waterTx: 57, waterTy: 75, biome: BIOMES.WOODS },
  { id: 'dock_reef', name: 'Reef Anchorage', tx: 72, ty: 71, waterTx: 72, waterTy: 75, biome: BIOMES.COAST },
  { id: 'dock_fen', name: 'Mireglow Jetty', tx: 92, ty: 49, waterTx: 88, waterTy: 53, biome: BIOMES.FEN },
  { id: 'dock_crags', name: 'Cragfoot Wharf', tx: 51, ty: 46, waterTx: 55, waterTy: 50, biome: BIOMES.CRAGS },
]);

function hash2D(x, y, seed = 1337) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function organicBlob(x, y, cx, cy, rx, ry, wobble = 0.14, phase = 0) {
  const dx = (x - cx) / rx;
  const dy = (y - cy) / ry;
  const ang = Math.atan2(dy, dx);
  const distort = 1 + wobble * Math.sin(ang * 3 + phase) + wobble * 0.55 * Math.cos(ang * 5 - phase * 1.7) + wobble * 0.25 * Math.sin(ang * 7 + phase);
  return Math.hypot(dx, dy) / distort;
}

const idxOf = (tx, ty) => ty * MAP_WIDTH + tx;
const inBounds = (tx, ty) => tx >= 0 && ty >= 0 && tx < MAP_WIDTH && ty < MAP_HEIGHT;

function paintCurvedPath(x0, y0, cx, cy, x1, y1, halfWidth, painter) {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 3 + 4;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const inv = 1 - t;
    const px = Math.round(inv * inv * x0 + 2 * inv * t * cx + t * t * x1);
    const py = Math.round(inv * inv * y0 + 2 * inv * t * cy + t * t * y1);
    for (let dy = -halfWidth; dy <= halfWidth; dy++) {
      for (let dx = -halfWidth; dx <= halfWidth; dx++) {
        if (inBounds(px + dx, py + dy)) painter(px + dx, py + dy);
      }
    }
  }
}

function paintLine(x0, y0, x1, y1, halfWidth, painter) {
  paintCurvedPath(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5, x1, y1, halfWidth, painter);
}

function paintDisc(cx, cy, radius, painter) {
  const r = Math.ceil(radius);
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (inBounds(cx + dx, cy + dy) && dx * dx + dy * dy <= radius * radius) painter(cx + dx, cy + dy);
    }
  }
}

export function buildArchipelagoWorld() {
  const count = MAP_WIDTH * MAP_HEIGHT;
  const biome = new Uint8Array(count);
  const elevation = new Uint8Array(count);
  const surface = new Uint8Array(count);
  const navMask = new Uint8Array(count);
  const decorSeed = new Float32Array(count);

  // 1. Sculpt 5 organic island biomes
  for (let ty = 0; ty < MAP_HEIGHT; ty++) {
    for (let tx = 0; tx < MAP_WIDTH; tx++) {
      const idx = idxOf(tx, ty);
      decorSeed[idx] = hash2D(tx, ty, 709);
      if (tx < 5 || ty < 5 || tx > MAP_WIDTH - 6 || ty > MAP_HEIGHT - 6) continue;

      const dSol = organicBlob(tx, ty, 72, 102, 22, 13.5, 0.11, 0.4);
      const dCoast = organicBlob(tx, ty, 111, 95, 22, 18.5, 0.14, 1.3);
      const dSpit = organicBlob(tx, ty, 118, 84, 11, 9.5, 0.11, 2.1);
      const dWoods = organicBlob(tx, ty, 35, 84, 20.5, 21.5, 0.13, 2.7);
      const dRoot = organicBlob(tx, ty, 76, 42, 12.2, 9.2, 0.12, 0.9);
      const dFen = organicBlob(tx, ty, 110, 39, 20, 17, 0.15, 3.6);
      const dCrags = organicBlob(tx, ty, 35, 32, 22, 18, 0.13, 4.4);
      const dReef = organicBlob(tx, ty, 72, 68, 6.2, 5.2, 0.09, 1.8);

      let b = BIOMES.WATER;
      let e = 0;
      let s = SURFACES.DEEP_WATER;

      if (dSol <= 1) { b = BIOMES.SETTLEMENT; e = 1; s = dSol > 0.87 ? SURFACES.SAND : SURFACES.GRASS; }
      if (dCoast <= 1 || dSpit <= 1) {
        const dm = Math.min(dCoast, dSpit);
        if (b === BIOMES.WATER || dm < dSol) { b = BIOMES.COAST; e = dSpit <= 0.6 ? 2 : 1; s = dm > 0.68 ? SURFACES.SAND : SURFACES.GRASS; }
      }
      if (dWoods <= 1 && (b === BIOMES.WATER || dWoods < dSol)) {
        b = BIOMES.WOODS; e = dWoods < 0.44 ? 2 : 1; s = dWoods > 0.88 ? SURFACES.SAND : SURFACES.GRASS;
      }
      if (dFen <= 1) {
        b = BIOMES.FEN; e = 1; s = Math.sin(tx * 0.37) * Math.cos(ty * 0.41) > -0.15 ? SURFACES.MUD : SURFACES.GRASS;
      }
      if (dRoot <= 1) {
        b = tx < 74 ? BIOMES.WOODS : BIOMES.FEN; e = dRoot < 0.52 ? 2 : 1; s = b === BIOMES.FEN && dRoot > 0.72 ? SURFACES.MUD : SURFACES.GRASS;
      }
      if (dCrags <= 1) {
        b = BIOMES.CRAGS; e = dCrags < 0.46 ? 3 : dCrags < 0.76 ? 2 : 1; s = e >= 2 ? SURFACES.STONE : SURFACES.GRASS;
      }
      if (dReef <= 1 && b === BIOMES.WATER) { b = BIOMES.COAST; e = 1; s = SURFACES.SAND; }

      biome[idx] = b; elevation[idx] = e; surface[idx] = s;
    }
  }

  // 2. Carve organic sine-curved navigable channels (min >= 7 tiles, eliminating straight knife cuts!)
  for (let tx = 86; tx <= 136; tx++) {
    const midY = 63 + Math.sin(tx * 0.14) * 3.2;
    for (let ty = Math.floor(midY - 5.5); ty <= Math.ceil(midY + 5.5); ty++) {
      if (!inBounds(tx, ty)) continue;
      const idx = idxOf(tx, ty);
      biome[idx] = BIOMES.WATER; elevation[idx] = 0; surface[idx] = SURFACES.DEEP_WATER;
    }
  }
  for (let tx = 8; tx <= 66; tx++) {
    const midY = 54 + Math.sin(tx * 0.13 + 1.1) * 3.0;
    for (let ty = Math.floor(midY - 4.5); ty <= Math.ceil(midY + 4.5); ty++) {
      if (!inBounds(tx, ty)) continue;
      const idx = idxOf(tx, ty);
      biome[idx] = BIOMES.WATER; elevation[idx] = 0; surface[idx] = SURFACES.DEEP_WATER;
    }
  }

  // Open central Aether Bay so sailing to all 6 docks is spacious & scenic
  paintDisc(72, 68, 22, (tx, ty) => {
    if (organicBlob(tx, ty, 72, 68, 5.5, 4.6, 0.08, 1.8) <= 1) return;
    if (ty < 87 && ty > 50) {
      const idx = idxOf(tx, ty);
      biome[idx] = BIOMES.WATER; elevation[idx] = 0; surface[idx] = SURFACES.DEEP_WATER;
    }
  });

  // 3. Sculpt luminous Fen bog pools & coastal tidal pool beside Halcyon Wreck for rich micro-geography
  const fenPools = [[106, 36, 4.2], [116, 42, 4.0], [99, 46, 3.4]];
  for (const [cx, cy, r] of fenPools) {
    paintDisc(cx, cy, r, (tx, ty) => {
      const idx = idxOf(tx, ty);
      biome[idx] = BIOMES.WATER; elevation[idx] = 0; surface[idx] = SURFACES.SHALLOW_WATER;
    });
  }
  paintDisc(105, 112, 3.2, (tx, ty) => {
    const idx = idxOf(tx, ty);
    biome[idx] = BIOMES.WATER; elevation[idx] = 0; surface[idx] = SURFACES.SHALLOW_WATER;
  });

  // 4. Harbor plaza & lighthouse summits
  paintDisc(72, 100, 7.6, (tx, ty) => {
    const idx = idxOf(tx, ty);
    biome[idx] = BIOMES.SETTLEMENT; elevation[idx] = 1; surface[idx] = SURFACES.ROAD;
  });
  for (const lh of LIGHTHOUSE_SPECS) {
    const elev = lh.id === 'skycrown' ? 3 : 2;
    paintDisc(lh.tx, lh.ty, 5.2, (tx, ty) => {
      const idx = idxOf(tx, ty);
      biome[idx] = lh.biome; elevation[idx] = elev; surface[idx] = SURFACES.STONE;
    });
  }

  // 5. Curved hand-crafted roads, bridges & boardwalks (width >= 3 tiles)
  const paintRoad = (tx, ty) => {
    const idx = idxOf(tx, ty);
    if (biome[idx] === BIOMES.WATER) { biome[idx] = BIOMES.SETTLEMENT; elevation[idx] = 1; surface[idx] = SURFACES.BRIDGE; }
    else surface[idx] = SURFACES.ROAD;
  };
  const paintBridge = (tx, ty) => {
    const idx = idxOf(tx, ty);
    surface[idx] = SURFACES.BRIDGE;
    if (elevation[idx] === 0) elevation[idx] = 1;
    if (biome[idx] === BIOMES.WATER) biome[idx] = BIOMES.SETTLEMENT;
  };
  const paintBoardwalk = (tx, ty) => {
    const idx = idxOf(tx, ty);
    surface[idx] = SURFACES.BRIDGE;
    if (elevation[idx] === 0) elevation[idx] = 1;
    if (biome[idx] === BIOMES.WATER) biome[idx] = BIOMES.FEN;
  };

  paintLine(72, 100, 72, 88, 1, paintRoad);
  // Solhaven -> Shatterglass Coast -> Tidecall Spire & Halcyon Wreck (curved scenic routes)
  paintCurvedPath(78, 100, 86, 102, 94, 98, 1, paintBridge);
  paintCurvedPath(94, 98, 103, 94, 108, 92, 1, paintRoad);
  paintCurvedPath(108, 92, 114, 88, 118, 85, 1, paintRoad);
  paintCurvedPath(106, 94, 100, 88, 96, 85, 1, paintRoad);
  paintCurvedPath(106, 94, 109, 101, 108, 107, 1, paintRoad);

  // Solhaven -> Whisperbough Woods -> Whisper Cove Dock & Scout Veyra outpost (on firm land!)
  paintCurvedPath(65, 103, 55, 103, 47, 99, 1, paintBridge);
  paintCurvedPath(47, 99, 39, 94, 35, 86, 1, paintRoad);
  paintCurvedPath(35, 86, 44, 80, 52, 75, 1, paintRoad);
  paintCurvedPath(35, 86, 33, 75, 36, 63, 1, paintRoad);
  // Guarantee generous forest clearing around Scout Veyra (35,66) & Outpost (39,64)
  paintDisc(36, 65, 5.2, (tx, ty) => {
    const idx = idxOf(tx, ty);
    biome[idx] = BIOMES.WOODS; elevation[idx] = 1;
    if (surface[idx] === SURFACES.DEEP_WATER || surface[idx] === SURFACES.SHALLOW_WATER) surface[idx] = SURFACES.GRASS;
  });

  // Fen boardwalk network linking Mireglow Jetty <-> Mireglow Fen <-> Heartwood Beacon
  paintCurvedPath(92, 49, 98, 44, 103, 41, 1, paintBoardwalk);
  paintCurvedPath(92, 49, 88, 44, 85, 42, 1, paintBoardwalk);
  paintCurvedPath(103, 41, 110, 39, 114, 35, 1, paintBoardwalk);
  paintCurvedPath(103, 41, 92, 42, 76, 42, 1, paintBoardwalk);

  // Windspire Crags terraced ascent: Cragfoot Wharf -> Olin -> Cloudwatch -> Skycrown Lighthouse
  paintCurvedPath(51, 46, 48, 43, 45, 40, 1, paintRoad);
  paintCurvedPath(45, 40, 42, 36, 40, 33, 1, paintRoad);
  paintCurvedPath(40, 33, 36, 28, 32, 24, 1, paintRoad);
  paintCurvedPath(40, 33, 31, 35, 24, 34, 1, paintRoad);

  // 6. Build 6 standardized Docks (firm pier + open 6x6 water basin)
  for (const dock of DOCK_SPECS) {
    paintDisc(dock.waterTx, dock.waterTy, 3.4, (tx, ty) => {
      const idx = idxOf(tx, ty);
      biome[idx] = BIOMES.WATER; elevation[idx] = 0; surface[idx] = SURFACES.DEEP_WATER;
    });
    const dx = Math.sign(dock.waterTx - dock.tx);
    const dy = Math.sign(dock.waterTy - dock.ty);
    paintDisc(dock.tx, dock.ty, 2.2, (tx, ty) => {
      const idx = idxOf(tx, ty);
      biome[idx] = dock.biome; elevation[idx] = 1; surface[idx] = SURFACES.DOCK;
    });
    for (let step = 1; step <= 2; step++) {
      paintDisc(dock.tx + dx * step, dock.ty + dy * step, 1.1, (tx, ty) => {
        const idx = idxOf(tx, ty);
        biome[idx] = dock.biome; elevation[idx] = 1; surface[idx] = SURFACES.DOCK;
      });
    }
    const wIdx = idxOf(dock.waterTx, dock.waterTy);
    biome[wIdx] = BIOMES.WATER; elevation[wIdx] = 0; surface[wIdx] = SURFACES.DEEP_WATER;
  }

  // 7. Shallow turquoise shoals within 2 tiles of land
  for (let ty = 2; ty < MAP_HEIGHT - 2; ty++) {
    for (let tx = 2; tx < MAP_WIDTH - 2; tx++) {
      const idx = idxOf(tx, ty);
      if (biome[idx] !== BIOMES.WATER) continue;
      let near = false;
      for (let oy = -2; oy <= 2 && !near; oy++) {
        for (let ox = -2; ox <= 2; ox++) {
          if (biome[idxOf(tx + ox, ty + oy)] !== BIOMES.WATER) { near = true; break; }
        }
      }
      surface[idx] = near ? SURFACES.SHALLOW_WATER : SURFACES.DEEP_WATER;
    }
  }

  // 8. Unlockable Shortcuts (none block central Aether Bay sea access to the 6 docks!)
  const shortcutTiles = { northSpan: [], fenCauseway: [], cragSteps: [] };
  paintLine(53, 41, 66, 42, 1, (tx, ty) => shortcutTiles.northSpan.push([tx, ty]));
  paintLine(112, 54, 112, 72, 1, (tx, ty) => shortcutTiles.fenCauseway.push([tx, ty]));
  paintLine(36, 47, 36, 61, 1, (tx, ty) => shortcutTiles.cragSteps.push([tx, ty]));

  const shortcutTriggers = {
    northSpan: { tx: 66, ty: 42, b: BIOMES.WOODS },
    fenCauseway: { tx: 112, ty: 72, b: BIOMES.COAST },
    cragSteps: { tx: 36, ty: 61, b: BIOMES.WOODS },
  };
  for (const sc of SHORTCUT_SPECS) {
    const t = shortcutTriggers[sc.id];
    paintDisc(t.tx, t.ty, 2.2, (tx, ty) => {
      const idx = idxOf(tx, ty);
      biome[idx] = t.b; elevation[idx] = 1; surface[idx] = SURFACES.ROAD;
    });
  }

  // 9. Derive navigation bitmask
  for (let ty = 0; ty < MAP_HEIGHT; ty++) {
    for (let tx = 0; tx < MAP_WIDTH; tx++) {
      const idx = idxOf(tx, ty);
      if (biome[idx] === BIOMES.WATER) {
        navMask[idx] = tx >= 3 && ty >= 3 && tx <= MAP_WIDTH - 4 && ty <= MAP_HEIGHT - 4 ? NAV_SAILABLE : 0;
      } else {
        navMask[idx] = NAV_WALKABLE | (surface[idx] === SURFACES.DOCK ? NAV_DOCK : 0);
      }
    }
  }

  // 10. Generous (>= 2.5x) Land Resource Nodes + Sea-Floating Tide Drift Nodes (harvestable from Skiff!)
  const rawLandResources = {
    tideglass: [
      [79, 98], [84, 99], [96, 94], [102, 102], [108, 103], [115, 101], [122, 95], [125, 88],
      [113, 86], [103, 87], [116, 78], [122, 79], [99, 108], [114, 109], [70, 66], [75, 69],
    ],
    heartamber: [
      [64, 98], [60, 102], [46, 96], [42, 88], [32, 92], [25, 86], [28, 74], [38, 72],
      [46, 76], [43, 69], [38, 66], [27, 68], [22, 78], [44, 102], [32, 70], [70, 44],
    ],
    glowspore: [
      [95, 45], [100, 38], [104, 44], [112, 46], [119, 43], [123, 35], [117, 29],
      [109, 28], [101, 31], [94, 36], [85, 43], [81, 39], [105, 50], [118, 49],
    ],
    skyshard: [
      [48, 42], [43, 38], [38, 36], [30, 38], [24, 36], [20, 29], [26, 23],
      [35, 21], [43, 24], [49, 29], [52, 36], [39, 28], [27, 30], [34, 42],
    ],
  };

  const resourceNodes = [];
  let nodeId = 1;
  for (const [type, coords] of Object.entries(rawLandResources)) {
    for (const [tx, ty] of coords) {
      const idx = idxOf(tx, ty);
      if ((navMask[idx] & NAV_WALKABLE) === 0) {
        biome[idx] = type === 'tideglass' ? BIOMES.COAST : type === 'heartamber' ? BIOMES.WOODS : type === 'glowspore' ? BIOMES.FEN : BIOMES.CRAGS;
        elevation[idx] = 1; surface[idx] = SURFACES.GRASS; navMask[idx] = NAV_WALKABLE;
      }
      resourceNodes.push({
        id: `res_${type}_${nodeId++}`, type, tx, ty,
        x: (tx + 0.5) * TILE_SIZE, y: (ty + 0.5) * TILE_SIZE,
        floating: false, collected: false, respawnTimer: 0,
      });
    }
  }

  // Floating Tide Drift crates/crystals in open Aether Bay for sailing combos!
  const seaDriftCoords = [
    ['tideglass', 81, 80], ['tideglass', 84, 72], ['heartamber', 64, 78],
    ['glowspore', 81, 60], ['skyshard', 62, 58], ['tideglass', 76, 82],
  ];
  for (const [type, tx, ty] of seaDriftCoords) {
    if ((navMask[idxOf(tx, ty)] & NAV_SAILABLE) !== 0) {
      resourceNodes.push({
        id: `drift_${type}_${nodeId++}`, type, tx, ty,
        x: (tx + 0.5) * TILE_SIZE, y: (ty + 0.5) * TILE_SIZE,
        floating: true, collected: false, respawnTimer: 0,
      });
    }
  }

  // 11. Guaranteed-on-land Buildings (every building sits squarely on solid land!)
  const buildings = [
    { id: 'b_harbor_hall', kind: 'hall', tx: 66.5, ty: 94.5, w: 3, h: 2, roof: '#b85a3a' },
    { id: 'b_workshop', kind: 'workshop', tx: 78.5, ty: 93, w: 2.6, h: 2, roof: '#9e5438' },
    { id: 'b_cottage_w', kind: 'cottage', tx: 63, ty: 102, w: 2.2, h: 1.8, roof: '#c46c44' },
    { id: 'b_cottage_e', kind: 'cottage', tx: 81, ty: 102, w: 2.2, h: 1.8, roof: '#b5613f' },
    { id: 'b_watchpost', kind: 'outpost', tx: 39, ty: 64, w: 2, h: 1.7, roof: '#4e7562' },
    { id: 'b_wreck', kind: 'shipwreck', tx: 105, ty: 109, w: 3.5, h: 1.8, roof: '#6e4e39' },
  ];
  for (const b of buildings) {
    const cx = Math.round(b.tx);
    const cy = Math.round(b.ty);
    if ((navMask[idxOf(cx, cy)] & NAV_WALKABLE) === 0) {
      biome[idxOf(cx, cy)] = BIOMES.WOODS; elevation[idxOf(cx, cy)] = 1; surface[idxOf(cx, cy)] = SURFACES.GRASS;
    }
    if (surface[idxOf(cx, cy)] !== SURFACES.ROAD && surface[idxOf(cx, cy)] !== SURFACES.DOCK) {
      navMask[idxOf(cx, cy)] = 0;
    }
  }

  // Guarantee NPCs & Waystones always sit on walkable land
  for (const ent of [...NPC_SPECS, ...WAYSTONE_SPECS]) {
    const idx = idxOf(ent.tx, ent.ty);
    if ((navMask[idx] & NAV_WALKABLE) === 0) {
      biome[idx] = ent.biome ?? BIOMES.WOODS; elevation[idx] = 1; surface[idx] = SURFACES.GRASS; navMask[idx] = NAV_WALKABLE;
    }
  }

  // 12. Lush multi-biome foliage, harbor lantern posts along paths & readable signposts
  const reserved = new Set();
  const reserve = (cx, cy, r) => {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) reserved.add(idxOf(cx + dx, cy + dy));
  };
  reserve(72, 100, 8);
  for (const d of DOCK_SPECS) reserve(d.tx, d.ty, 3);
  for (const lh of LIGHTHOUSE_SPECS) reserve(lh.tx, lh.ty, 5);
  for (const n of NPC_SPECS) reserve(n.tx, n.ty, 2);
  for (const ws of WAYSTONE_SPECS) reserve(ws.tx, ws.ty, 2);
  for (const rn of resourceNodes) reserve(rn.tx, rn.ty, 1);
  for (const b of buildings) reserve(Math.round(b.tx), Math.round(b.ty), 2);

  const props = [];
  // Intentional harbor lantern posts flanking Solhaven Pier & main roads
  const harborLanterns = [[70, 90], [74, 90], [69, 98], [75, 98], [80, 99], [64, 101]];
  for (const [tx, ty] of harborLanterns) {
    props.push({ kind: 'lanternPost', x: (tx + 0.5) * TILE_SIZE, y: (ty + 0.5) * TILE_SIZE, scale: 1, variant: 0 });
  }

  for (let ty = 8; ty < MAP_HEIGHT - 8; ty += 2) {
    for (let tx = 8; tx < MAP_WIDTH - 8; tx += 2) {
      const idx = idxOf(tx, ty);
      if ((navMask[idx] & NAV_WALKABLE) === 0 || reserved.has(idx)) continue;
      const s = surface[idx];
      if (s === SURFACES.ROAD || s === SURFACES.BRIDGE || s === SURFACES.DOCK) continue;
      const r = hash2D(tx, ty, 4242);
      const b = biome[idx];
      const ox = (tx + 0.25 + hash2D(tx, ty, 11) * 0.5) * TILE_SIZE;
      const oy = (ty + 0.25 + hash2D(tx, ty, 17) * 0.5) * TILE_SIZE;
      const sc = 0.85 + hash2D(tx, ty, 23) * 0.45;

      if (b === BIOMES.WOODS && r < 0.54) {
        props.push({ kind: r < 0.16 ? 'amberTree' : 'pine', x: ox, y: oy, scale: sc, variant: Math.floor(hash2D(tx, ty, 31) * 3) });
      } else if (b === BIOMES.FEN && r < 0.34) {
        props.push({ kind: r < 0.18 ? 'willow' : 'reed', x: ox, y: oy, scale: sc, variant: 0 });
      } else if (b === BIOMES.COAST && r < 0.22) {
        props.push({ kind: r < 0.13 ? 'palm' : 'coralRock', x: ox, y: oy, scale: sc, variant: 0 });
      } else if (b === BIOMES.CRAGS && r < 0.28) {
        props.push({ kind: r < 0.18 ? 'basalt' : 'windTree', x: ox, y: oy, scale: sc, variant: 0 });
      } else if (b === BIOMES.SETTLEMENT && r < 0.14) {
        props.push({ kind: 'oak', x: ox, y: oy, scale: sc * 0.9, variant: 0 });
      }
    }
  }

  const signposts = [
    { id: 'sp_quay', x: 75 * TILE_SIZE, y: 97 * TILE_SIZE, label: 'East: Shatterglass Coast & Tidecall Spire · North: Solhaven Pier' },
    { id: 'sp_west', x: 66 * TILE_SIZE, y: 101 * TILE_SIZE, label: 'West: Whisperbough Woods (Heartamber Groves)' },
    { id: 'sp_woods', x: 38 * TILE_SIZE, y: 84 * TILE_SIZE, label: 'East: Whisper Cove Dock · North: Scout Veyra & Gale Arch' },
    { id: 'sp_fen', x: 96 * TILE_SIZE, y: 46 * TILE_SIZE, label: 'West: Heartwood Beacon · East: Mireglow Fen Spore Pools' },
    { id: 'sp_crags', x: 45 * TILE_SIZE, y: 38 * TILE_SIZE, label: 'Northwest Summit: Skycrown Lighthouse · West: Cloudwatch Pillar' },
  ];

  const shortcuts = SHORTCUT_SPECS.map((sc) => {
    const t = shortcutTriggers[sc.id];
    return { ...sc, tx: t.tx, ty: t.ty, x: (t.tx + 0.5) * TILE_SIZE, y: (t.ty + 0.5) * TILE_SIZE, tiles: shortcutTiles[sc.id], unlocked: false };
  });

  // Directional Aether Wind Currents (2 natural currents always active + 3 lighthouse currents!)
  const windCurrents = [
    { x1: 72 * TILE_SIZE, y1: 81 * TILE_SIZE, x2: 90 * TILE_SIZE, y2: 79 * TILE_SIZE, lighthouseId: null },
    { x1: 68 * TILE_SIZE, y1: 76 * TILE_SIZE, x2: 59 * TILE_SIZE, y2: 73 * TILE_SIZE, lighthouseId: null },
    { x1: 89 * TILE_SIZE, y1: 77 * TILE_SIZE, x2: 88 * TILE_SIZE, y2: 56 * TILE_SIZE, lighthouseId: 'tidecall' },
    { x1: 84 * TILE_SIZE, y1: 55 * TILE_SIZE, x2: 58 * TILE_SIZE, y2: 52 * TILE_SIZE, lighthouseId: 'heartwood' },
    { x1: 58 * TILE_SIZE, y1: 56 * TILE_SIZE, x2: 70 * TILE_SIZE, y2: 79 * TILE_SIZE, lighthouseId: 'skycrown' },
  ];

  return {
    width: MAP_WIDTH, height: MAP_HEIGHT, tileSize: TILE_SIZE, chunkTiles: CHUNK_TILES,
    pixelWidth: WORLD_PIXEL_WIDTH, pixelHeight: WORLD_PIXEL_HEIGHT,
    biome, elevation, surface, navMask, decorSeed,
    docks: DOCK_SPECS.map((d) => ({ ...d, x: (d.tx + 0.5) * TILE_SIZE, y: (d.ty + 0.5) * TILE_SIZE, waterX: (d.waterTx + 0.5) * TILE_SIZE, waterY: (d.waterTy + 0.5) * TILE_SIZE })),
    lighthouses: LIGHTHOUSE_SPECS.map((lh) => ({ ...lh, x: (lh.tx + 0.5) * TILE_SIZE, y: (lh.ty + 0.5) * TILE_SIZE })),
    npcs: NPC_SPECS.map((n) => ({ ...n, x: (n.tx + 0.5) * TILE_SIZE, y: (n.ty + 0.5) * TILE_SIZE })),
    waystones: WAYSTONE_SPECS.map((w) => ({ ...w, x: (w.tx + 0.5) * TILE_SIZE, y: (w.ty + 0.5) * TILE_SIZE })),
    landmarks: LANDMARK_SPECS.map((l) => ({ ...l, x: (l.tx + 0.5) * TILE_SIZE, y: (l.ty + 0.5) * TILE_SIZE })),
    sundial: { tx: 72, ty: 100, x: 72.5 * TILE_SIZE, y: 100.5 * TILE_SIZE },
    spawn: { tx: 72, ty: 97, x: 72.5 * TILE_SIZE, y: 97.5 * TILE_SIZE },
    resourceNodes, buildings, props, signposts, shortcuts, windCurrents,
  };
}

export function applyShortcutToWorld(world, shortcut) {
  for (const [tx, ty] of shortcut.tiles) {
    const idx = idxOf(tx, ty);
    if (world.biome[idx] === BIOMES.WATER) world.biome[idx] = shortcut.id === 'fenCauseway' ? BIOMES.FEN : BIOMES.SETTLEMENT;
    if (world.elevation[idx] === 0) world.elevation[idx] = 1;
    world.surface[idx] = SURFACES.BRIDGE;
    world.navMask[idx] = NAV_WALKABLE;
  }
}
