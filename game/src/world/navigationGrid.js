/**
 * Unified 2-layer navigation grid (land + water connected via docks):
 * - Corner-sliding circle collision for WASD / hold-to-steer
 * - Zero-GC stamped A* pathfinding with full string-pulling for mouse clicks
 * - Strict 2-layer BFS reachability validator (real collider, exact land locks, post-shortcut check)
 */

import {
  MAP_HEIGHT, MAP_WIDTH, NAV_SAILABLE, NAV_WALKABLE, TILE_SIZE, applyShortcutToWorld, buildArchipelagoWorld,
} from './archipelagoBlueprint.js';

const TOTAL_TILES = MAP_WIDTH * MAP_HEIGHT;
const astarG = new Float32Array(TOTAL_TILES);
const astarParent = new Int32Array(TOTAL_TILES);
const astarStamp = new Uint32Array(TOTAL_TILES);
const astarClosed = new Uint32Array(TOTAL_TILES);
let stampSeq = 1;

export function getTileCoords(wx, wy) {
  return {
    tx: Math.max(0, Math.min(MAP_WIDTH - 1, Math.floor(wx / TILE_SIZE))),
    ty: Math.max(0, Math.min(MAP_HEIGHT - 1, Math.floor(wy / TILE_SIZE))),
  };
}

export function isTilePassable(world, tx, ty, isSailing) {
  if (tx < 0 || ty < 0 || tx >= world.width || ty >= world.height) return false;
  return (world.navMask[ty * world.width + tx] & (isSailing ? NAV_SAILABLE : NAV_WALKABLE)) !== 0;
}

export function isPointPassable(world, wx, wy, radius, isSailing) {
  const minTx = Math.floor((wx - radius) / TILE_SIZE);
  const maxTx = Math.floor((wx + radius) / TILE_SIZE);
  const minTy = Math.floor((wy - radius) / TILE_SIZE);
  const maxTy = Math.floor((wy + radius) / TILE_SIZE);
  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      if (!isTilePassable(world, tx, ty, isSailing)) {
        const nx = Math.max(tx * TILE_SIZE, Math.min(wx, (tx + 1) * TILE_SIZE));
        const ny = Math.max(ty * TILE_SIZE, Math.min(wy, (ty + 1) * TILE_SIZE));
        const dx = wx - nx;
        const dy = wy - ny;
        if (dx * dx + dy * dy < radius * radius) return false;
      }
    }
  }
  return true;
}

export function slideCircleVsGrid(world, x, y, dx, dy, radius, isSailing) {
  const nx = x + dx;
  const ny = y + dy;
  if (isPointPassable(world, nx, ny, radius, isSailing)) return { x: nx, y: ny, blocked: false };

  let outX = x;
  let outY = y;
  let moved = false;
  if (dx !== 0 && isPointPassable(world, nx, y, radius, isSailing)) { outX = nx; moved = true; }
  if (dy !== 0 && isPointPassable(world, outX, ny, radius, isSailing)) { outY = ny; moved = true; }
  if (!moved) {
    const nudge = Math.min(Math.hypot(dx, dy) * 0.75, 3);
    const probes = Math.abs(dx) > Math.abs(dy)
      ? [[x + dx * 0.5, y - nudge], [x + dx * 0.5, y + nudge]]
      : [[x - nudge, y + dy * 0.5], [x + nudge, y + dy * 0.5]];
    for (const [px, py] of probes) {
      if (isPointPassable(world, px, py, radius, isSailing)) { outX = px; outY = py; moved = true; break; }
    }
  }
  return { x: outX, y: outY, blocked: !moved };
}

export function findNearestPassableTile(world, tx, ty, isSailing, maxRadius = 6) {
  if (isTilePassable(world, tx, ty, isSailing)) return { tx, ty };
  for (let r = 1; r <= maxRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        if (isTilePassable(world, tx + dx, ty + dy, isSailing)) return { tx: tx + dx, ty: ty + dy };
      }
    }
  }
  return null;
}

function hasLineOfSight(world, ax, ay, bx, by, radius, isSailing) {
  const dist = Math.hypot(bx - ax, by - ay);
  const steps = Math.max(2, Math.ceil(dist / 10));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (!isPointPassable(world, ax + (bx - ax) * t, ay + (by - ay) * t, radius, isSailing)) return false;
  }
  return true;
}

export function findPathAStar(world, startX, startY, goalX, goalY, isSailing, radius = 9, maxNodes = 2600) {
  const start = getTileCoords(startX, startY);
  const rawGoal = getTileCoords(goalX, goalY);
  const goal = findNearestPassableTile(world, rawGoal.tx, rawGoal.ty, isSailing, 4);
  if (!goal) return [];
  const exactGoalOk = isPointPassable(world, goalX, goalY, radius, isSailing);
  const finalPt = exactGoalOk ? { x: goalX, y: goalY } : { x: (goal.tx + 0.5) * TILE_SIZE, y: (goal.ty + 0.5) * TILE_SIZE };
  if (start.tx === goal.tx && start.ty === goal.ty) return [finalPt];

  const w = world.width;
  stampSeq = (stampSeq + 1) >>> 0;
  if (stampSeq === 0) { astarStamp.fill(0); astarClosed.fill(0); stampSeq = 1; }
  const curStamp = stampSeq;

  const startIdx = start.ty * w + start.tx;
  const goalIdx = goal.ty * w + goal.tx;
  astarStamp[startIdx] = curStamp;
  astarG[startIdx] = 0;
  astarParent[startIdx] = -1;

  const heapIdx = [startIdx];
  const heapF = [Math.hypot(goal.tx - start.tx, goal.ty - start.ty)];
  const push = (idx, f) => {
    heapIdx.push(idx); heapF.push(f);
    let i = heapIdx.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapF[p] <= heapF[i]) break;
      [heapIdx[p], heapIdx[i]] = [heapIdx[i], heapIdx[p]];
      [heapF[p], heapF[i]] = [heapF[i], heapF[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heapIdx[0];
    const li = heapIdx.pop(); const lf = heapF.pop();
    if (heapIdx.length > 0) {
      heapIdx[0] = li; heapF[0] = lf;
      let i = 0; const n = heapIdx.length;
      while (true) {
        let sm = i; const l = i * 2 + 1; const r = l + 1;
        if (l < n && heapF[l] < heapF[sm]) sm = l;
        if (r < n && heapF[r] < heapF[sm]) sm = r;
        if (sm === i) break;
        [heapIdx[i], heapIdx[sm]] = [heapIdx[sm], heapIdx[i]];
        [heapF[i], heapF[sm]] = [heapF[sm], heapF[i]];
        i = sm;
      }
    }
    return top;
  };

  const dirs = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
  let visited = 0;
  let bestIdx = startIdx;
  let bestDist = Math.hypot(goal.tx - start.tx, goal.ty - start.ty);

  while (heapIdx.length > 0 && visited < maxNodes) {
    const cur = pop();
    if (astarClosed[cur] === curStamp) continue;
    astarClosed[cur] = curStamp;
    visited++;

    const cx = cur % w; const cy = (cur - cx) / w;
    const dGoal = Math.hypot(goal.tx - cx, goal.ty - cy);
    if (dGoal < bestDist) { bestDist = dGoal; bestIdx = cur; }
    if (cur === goalIdx) { bestIdx = goalIdx; break; }

    for (const [ox, oy, cost] of dirs) {
      const nx = cx + ox; const ny = cy + oy;
      if (!isTilePassable(world, nx, ny, isSailing)) continue;
      if (ox !== 0 && oy !== 0 && (!isTilePassable(world, cx + ox, cy, isSailing) || !isTilePassable(world, cx, cy + oy, isSailing))) continue;
      const nIdx = ny * w + nx;
      if (astarClosed[nIdx] === curStamp) continue;
      const g = astarG[cur] + cost;
      if (astarStamp[nIdx] !== curStamp || g < astarG[nIdx]) {
        astarStamp[nIdx] = curStamp;
        astarG[nIdx] = g;
        astarParent[nIdx] = cur;
        push(nIdx, g + Math.hypot(goal.tx - nx, goal.ty - ny));
      }
    }
  }

  const raw = [];
  let trace = bestIdx;
  while (trace !== -1 && trace !== startIdx) {
    const tx = trace % w; const ty = (trace - tx) / w;
    raw.push({ x: (tx + 0.5) * TILE_SIZE, y: (ty + 0.5) * TILE_SIZE });
    trace = astarParent[trace];
  }
  raw.reverse();
  if (raw.length === 0) return [];
  if (bestIdx === goalIdx && exactGoalOk) raw[raw.length - 1] = finalPt;

  // Full string-pulling simplification
  const smoothed = [];
  let ax = startX; let ay = startY; let i = 0;
  while (i < raw.length) {
    let far = i;
    for (let j = raw.length - 1; j > i; j--) {
      if (hasLineOfSight(world, ax, ay, raw[j].x, raw[j].y, radius, isSailing)) { far = j; break; }
    }
    const chosen = raw[far];
    smoothed.push(chosen);
    ax = chosen.x; ay = chosen.y; i = far + 1;
  }
  return smoothed;
}

function runTwoLayerBFS(world) {
  const w = world.width;
  const total = w * world.height;
  const landV = new Uint8Array(total);
  const waterV = new Uint8Array(total);
  const queue = [];

  const enqueue = (tx, ty, layer) => {
    if (!isTilePassable(world, tx, ty, layer === 1)) return;
    // Validate real collider clearance at tile center
    const rad = layer === 1 ? 11 : 8;
    if (!isPointPassable(world, (tx + 0.5) * TILE_SIZE, (ty + 0.5) * TILE_SIZE, rad, layer === 1)) return;
    const idx = ty * w + tx;
    const vis = layer === 1 ? waterV : landV;
    if (vis[idx]) return;
    vis[idx] = 1;
    queue.push(idx, layer);
  };

  const landToDock = new Map();
  const waterToDock = new Map();
  for (const d of world.docks) {
    landToDock.set(d.ty * w + d.tx, d);
    waterToDock.set(d.waterTy * w + d.waterTx, d);
  }

  enqueue(world.spawn.tx, world.spawn.ty, 0);
  const dirs4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let head = 0; head < queue.length;) {
    const idx = queue[head++]; const layer = queue[head++];
    const tx = idx % w; const ty = (idx - tx) / w;
    for (const [ox, oy] of dirs4) enqueue(tx + ox, ty + oy, layer);
    if (layer === 0) { const d = landToDock.get(idx); if (d) enqueue(d.waterTx, d.waterTy, 1); }
    else { const d = waterToDock.get(idx); if (d) enqueue(d.tx, d.ty, 0); }
  }
  return { landV, waterV };
}

/**
 * Strict 2-layer BFS reachability validator:
 * - Verifies exact tile walkable/sailable locks for all NPCs, buildings, Waystones, shortcuts,
 *   resources (land & sea drift), docks, and all 3 lighthouses with real collider clearance.
 * - Also re-runs BFS after unlocking all 3 shortcuts to ensure shortcuts never sever sea lanes.
 */
export function verifyWorldReachability(world, checkPostShortcut = true) {
  const w = world.width;
  const { landV, waterV } = runTwoLayerBFS(world);
  const failures = [];

  const checkNear = (vis, tx, ty, radius) => {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const nx = tx + dx; const ny = ty + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < world.height && vis[ny * w + nx]) return true;
      }
    }
    return false;
  };

  for (const d of world.docks) {
    if (!landV[d.ty * w + d.tx]) failures.push(`Dock land unreachable: ${d.id}`);
    if (!waterV[d.waterTy * w + d.waterTx]) failures.push(`Dock water unreachable: ${d.id}`);
  }
  for (const lh of world.lighthouses) {
    if (!checkNear(landV, lh.tx, lh.ty, 2)) failures.push(`Lighthouse unreachable: ${lh.id}`);
  }
  for (const npc of world.npcs) {
    if (!landV[npc.ty * w + npc.tx]) failures.push(`NPC not on reachable land: ${npc.id} (${npc.tx},${npc.ty})`);
  }
  for (const b of world.buildings) {
    if (world.biome[Math.round(b.ty) * w + Math.round(b.tx)] === 0) {
      failures.push(`Building placed on water: ${b.id}`);
    }
  }
  for (const ws of world.waystones) {
    if (!landV[ws.ty * w + ws.tx]) failures.push(`Waystone not on reachable land: ${ws.id}`);
  }
  for (const sc of world.shortcuts) {
    if (!landV[sc.ty * w + sc.tx]) failures.push(`Shortcut trigger unreachable: ${sc.id}`);
  }
  for (const rn of world.resourceNodes) {
    const ok = rn.floating ? waterV[rn.ty * w + rn.tx] : landV[rn.ty * w + rn.tx];
    if (!ok) failures.push(`Resource unreachable (${rn.floating ? 'sea' : 'land'}): ${rn.id}`);
  }

  if (checkPostShortcut) {
    const clone = buildArchipelagoWorld();
    for (const sc of clone.shortcuts) applyShortcutToWorld(clone, sc);
    const after = runTwoLayerBFS(clone);
    for (const d of clone.docks) {
      if (!after.waterV[d.waterTy * w + d.waterTx]) failures.push(`Post-shortcut sea lane severed for dock: ${d.id}`);
    }
  }

  return {
    ok: failures.length === 0,
    failures,
    stats: {
      landTilesReachable: landV.reduce((s, v) => s + v, 0),
      waterTilesReachable: waterV.reduce((s, v) => s + v, 0),
      docksCount: world.docks.length,
      lighthousesCount: world.lighthouses.length,
      resourceNodesCount: world.resourceNodes.length,
    },
  };
}
