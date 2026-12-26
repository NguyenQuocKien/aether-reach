/**
 * Player & Skiff movement controller:
 * - Parallel Keyboard + Mouse (Click-to-move A* + Auto-Interact + Hold-to-steer)
 * - Directional Aether Wind currents (dot-product tailwind/headwind) & Skiff keel grip
 * - Safe dock embark/disembark, Summon Bell, Unstuck, Landmark Surge & Landmark Pull Camera
 */

import { BIOMES, BIOME_META, SURFACES } from '../data/worldLore.js';
import {
  findNearestPassableTile, findPathAStar, getTileCoords, isPointPassable, slideCircleVsGrid,
} from '../world/navigationGrid.js';

export function spawnParticles(state, x, y, color, count = 10, speed = 75, life = 0.65) {
  const list = state.effects.particles;
  for (let i = 0; i < count; i++) {
    if (list.length > 260) list.shift();
    const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
    const mag = speed * (0.45 + Math.random() * 0.75);
    list.push({ x, y, vx: Math.cos(ang) * mag, vy: Math.sin(ang) * mag - 14, size: 2 + Math.random() * 2.6, color, life, maxLife: life });
  }
}

export function spawnFloatingText(state, x, y, text, color = '#fff2c2') {
  state.effects.floatingTexts.push({ x, y, text, color, life: 1.45, maxLife: 1.45 });
}

export function spawnRipple(state, x, y, maxRadius = 26, color = 'rgba(218, 252, 250, 0.75)') {
  const list = state.effects.ripples;
  if (list.length > 75) list.shift();
  list.push({ x, y, radius: 4, maxRadius, life: 0.9, maxLife: 0.9, color });
}

export function findNearestDock(world, x, y, maxDist = Infinity) {
  let best = null;
  let bestDist = maxDist;
  for (const dock of world.docks) {
    const d = Math.min(Math.hypot(dock.x - x, dock.y - y), Math.hypot(dock.waterX - x, dock.waterY - y));
    if (d < bestDist) { bestDist = d; best = dock; }
  }
  return best;
}

export function summonSkiffToNearestDock(state, world, bus) {
  if (!state.skiffRepaired) {
    spawnFloatingText(state, state.player.x, state.player.y - 26, 'Repair Skiff at Solhaven Pier first', '#ffd27d');
    return false;
  }
  if (state.player.sailing) {
    spawnFloatingText(state, state.player.x, state.player.y - 26, 'Already aboard Skiff', '#aeeef0');
    return false;
  }
  const dock = findNearestDock(world, state.player.x, state.player.y, 180);
  if (!dock) {
    spawnFloatingText(state, state.player.x, state.player.y - 26, 'Move closer to any dock to summon Skiff', '#ffd27d');
    return false;
  }
  state.skiff.x = dock.waterX; state.skiff.y = dock.waterY;
  state.skiff.vx = 0; state.skiff.vy = 0; state.skiff.dockId = dock.id;
  spawnRipple(state, dock.waterX, dock.waterY, 38, 'rgba(130, 245, 236, 0.9)');
  spawnParticles(state, dock.waterX, dock.waterY, '#8ef7f0', 14, 70, 0.7);
  spawnFloatingText(state, dock.waterX, dock.waterY - 22, `Skiff moored at ${dock.name}`, '#a4fbf5');
  bus.emit('skiff:summon', { dock });
  return true;
}

export function boardOrDisembarkSkiff(state, world, bus) {
  const player = state.player;
  const skiff = state.skiff;

  if (!player.sailing) {
    if (!state.skiffRepaired) return false;
    const dSkiff = Math.hypot(skiff.x - player.x, skiff.y - player.y);
    const nearDock = findNearestDock(world, player.x, player.y, 150);
    const atDock = Boolean(nearDock && Math.hypot(skiff.x - nearDock.waterX, skiff.y - nearDock.waterY) <= 160);
    if (dSkiff > 215 && !atDock) return false;
    player.sailing = true; player.path = []; player.pendingInteract = null;
    player.x = skiff.x; player.y = skiff.y; player.vx = 0; player.vy = 0;
    spawnRipple(state, skiff.x, skiff.y, 34);
    spawnFloatingText(state, skiff.x, skiff.y - 28, 'Set Sail!', '#9bfaf0');
    bus.emit('skiff:board', { x: skiff.x, y: skiff.y });
    return true;
  }

  const nearDock = findNearestDock(world, skiff.x, skiff.y, 200);
  let tx = null; let ty = null;
  if (nearDock) {
    tx = nearDock.x; ty = nearDock.y; skiff.dockId = nearDock.id;
  } else {
    const tc = getTileCoords(skiff.x, skiff.y);
    const land = findNearestPassableTile(world, tc.tx, tc.ty, false, 3);
    if (land) { tx = (land.tx + 0.5) * world.tileSize; ty = (land.ty + 0.5) * world.tileSize; }
  }
  if (tx === null) {
    spawnFloatingText(state, skiff.x, skiff.y - 28, 'Steer closer to a dock or shoreline', '#ffd27d');
    return false;
  }

  player.sailing = false; player.path = []; player.pendingInteract = null;
  player.x = tx; player.y = ty; player.vx = 0; player.vy = 0; skiff.vx = 0; skiff.vy = 0;
  spawnParticles(state, tx, ty, '#f7d894', 10, 55, 0.5);
  spawnFloatingText(state, tx, ty - 26, nearDock ? `Docked at ${nearDock.name}` : 'Stepped Ashore', '#ffe5a8');
  bus.emit('skiff:disembark', { x: tx, y: ty });
  return true;
}

export function triggerSafeUnstuck(state, world, bus) {
  const dock = findNearestDock(world, state.player.x, state.player.y) ?? world.docks[0];
  state.player.path = []; state.player.pendingInteract = null; state.channeling = null;
  if (state.player.sailing) {
    state.skiff.x = dock.waterX; state.skiff.y = dock.waterY; state.skiff.vx = 0; state.skiff.vy = 0;
    state.player.x = dock.waterX; state.player.y = dock.waterY;
  } else {
    state.player.x = dock.x; state.player.y = dock.y; state.player.vx = 0; state.player.vy = 0;
  }
  spawnFloatingText(state, state.player.x, state.player.y - 26, `Returned safely to ${dock.name}`, '#a7f3ff');
  bus.emit('player:unstuck', { dock });
}

export function setMousePathTarget(state, world, worldX, worldY, pendingInteract = null) {
  const player = state.player;
  const rad = player.sailing ? state.skiff.radius : player.radius;
  const path = findPathAStar(world, player.x, player.y, worldX, worldY, player.sailing, rad);
  if (path.length > 0) {
    player.path = path;
    player.pendingInteract = pendingInteract;
    const end = path[path.length - 1];
    spawnRipple(state, end.x, end.y, 18, player.sailing ? 'rgba(130, 245, 236, 0.85)' : 'rgba(255, 224, 148, 0.85)');
  }
}

export function startCameraPan(state, targetX, targetY, duration = 1.8) {
  state.camera.pan = { targetX, targetY, elapsed: 0, duration, skippableAfter: 0.35 };
}

export function trySkipCameraPan(state) {
  if (state.camera.pan && state.camera.pan.elapsed >= state.camera.pan.skippableAfter) {
    state.camera.pan = null;
    return true;
  }
  return false;
}

/** Directional wind vector sampling: tailwind boosts +26%, headwind gently softens -10% (never traps). */
export function sampleWindCurrent(state, world, x, y, headingX, headingY) {
  for (const cur of world.windCurrents) {
    if (cur.lighthouseId && !state.litLighthouses.has(cur.lighthouseId)) continue;
    const vx = cur.x2 - cur.x1; const vy = cur.y2 - cur.y1;
    const len = Math.hypot(vx, vy) || 1;
    const t = Math.max(0, Math.min(1, ((x - cur.x1) * vx + (y - cur.y1) * vy) / (len * len)));
    const px = cur.x1 + vx * t; const py = cur.y1 + vy * t;
    if (Math.hypot(x - px, y - py) < 125) {
      const wx = vx / len; const wy = vy / len;
      const align = headingX * wx + headingY * wy;
      return { inWind: true, align, wx, wy };
    }
  }
  return { inWind: false, align: 0, wx: 0, wy: 0 };
}

export function updateMovementAndCamera(state, world, input, dt, bus) {
  const player = state.player;
  const skiff = state.skiff;

  if (state.effects.hitStopTimer > 0) state.effects.hitStopTimer = Math.max(0, state.effects.hitStopTimer - dt);
  if (player.speedBoostTimer > 0) player.speedBoostTimer = Math.max(0, player.speedBoostTimer - dt);
  if (player.comboTimer > 0) {
    player.comboTimer = Math.max(0, player.comboTimer - dt);
    if (player.comboTimer === 0) player.comboCount = 0;
  }
  if (state.regionBanner) {
    state.regionBanner.timer -= dt;
    if (state.regionBanner.timer <= 0) state.regionBanner = null;
  }
  if (state.controlsHintTimer > 0 && state.started && !state.paused) {
    state.controlsHintTimer = Math.max(0, state.controlsHintTimer - dt);
  }
  if (state.camera.pan) {
    state.camera.pan.elapsed += dt;
    if (state.camera.pan.elapsed >= Math.min(state.camera.pan.duration, 2.2)) state.camera.pan = null;
  }

  const canSteer = state.started && !state.paused && !state.mapOpen && !state.activeDialogue && !state.victoryShown;
  let moveX = 0; let moveY = 0; let kbActive = false;

  // Smooth Q / R keyboard camera orbit
  if (canSteer) {
    if (input.keys.has('KeyQ')) state.camera.yaw = (state.camera.yaw ?? 0) - 1.55 * dt;
    if (input.keys.has('KeyR')) state.camera.yaw = (state.camera.yaw ?? 0) + 1.55 * dt;
  }

  if (canSteer) {
    let inFwd = 0; let inRight = 0;
    if (input.keys.has('KeyW') || input.keys.has('ArrowUp')) inFwd += 1;
    if (input.keys.has('KeyS') || input.keys.has('ArrowDown')) inFwd -= 1;
    if (input.keys.has('KeyA') || input.keys.has('ArrowLeft')) inRight -= 1;
    if (input.keys.has('KeyD') || input.keys.has('ArrowRight')) inRight += 1;

    if (inFwd !== 0 || inRight !== 0) {
      const yaw = state.camera.yaw ?? 0;
      const fwdX = Math.sin(yaw);
      const fwdY = -Math.cos(yaw);
      const rightX = Math.cos(yaw);
      const rightY = Math.sin(yaw);
      moveX = inFwd * fwdX + inRight * rightX;
      moveY = inFwd * fwdY + inRight * rightY;
      kbActive = true;
      player.path = [];
      player.pendingInteract = null;
      if (state.channeling) { state.channeling = null; spawnFloatingText(state, player.x, player.y - 24, 'Channeling cancelled', '#ffd27d'); }
      trySkipCameraPan(state);
    } else if (input.mouseHoldSteer) {
      const dx = input.mouseWorldX - player.x; const dy = input.mouseWorldY - player.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 14) { moveX = dx / dist; moveY = dy / dist; player.path = []; player.pendingInteract = null; }
      if (state.channeling) state.channeling = null;
    } else if (player.path.length > 0) {
      const next = player.path[0];
      const dx = next.x - player.x; const dy = next.y - player.y;
      const dist = Math.hypot(dx, dy);
      if (dist < (player.sailing ? 18 : 11)) player.path.shift();
      else { moveX = dx / dist; moveY = dy / dist; }
    }
  }

  const mag = Math.hypot(moveX, moveY);
  if (mag > 0.001) { moveX /= mag; moveY /= mag; }

  // Biome & surface tracking with Region Banner on biome transition
  const tc = getTileCoords(player.x, player.y);
  const idx = tc.ty * world.width + tc.tx;
  const prevBiome = player.biome;
  player.biome = world.biome[idx];
  player.surface = world.surface[idx];
  if (player.biome !== prevBiome) {
    bus.emit('biome:change', { biome: player.biome, prevBiome });
    if (state.started && player.biome !== BIOMES.WATER) {
      const bm = BIOME_META[player.biome];
      state.regionBanner = { title: bm.name, subtitle: bm.subtitle, timer: 2.6, maxTimer: 2.6 };
    }
  }

  // Only step active simulation while playing (paused/title leaves camera peacefully framing Solhaven)
  if (state.started && !state.paused && state.effects.hitStopTimer <= 0) {
    const sprinting = input.keys.has('ShiftLeft') || input.keys.has('ShiftRight');
    player.sprinting = sprinting;

    if (player.sailing) {
      const headX = Math.cos(skiff.angle); const headY = Math.sin(skiff.angle);
      const wind = sampleWindCurrent(state, world, skiff.x, skiff.y, headX, headY);
      const wasInWind = skiff.inWindCurrent;
      skiff.inWindCurrent = wind.inWind;
      skiff.windAlign = wind.align;
      if (wind.inWind && !wasInWind && wind.align > 0.25) {
        spawnFloatingText(state, skiff.x, skiff.y - 30, 'Aether Tailwind!', '#98fff4');
        bus.emit('skiff:windCatch', { x: skiff.x, y: skiff.y });
      }

      const litBonus = 1 + state.litLighthouses.size * 0.1;
      const sailUpgrade = state.upgrades.aetherSail ? 1.22 : 1.0;
      const windMult = wind.inWind ? (wind.align >= 0 ? 1 + wind.align * 0.26 : 1 + wind.align * 0.1) : 1.0;
      const surge = player.speedBoostTimer > 0 ? 1.15 : 1.0;
      const maxSpeed = Math.min(410, 232 * (sprinting ? 1.16 : 1.0) * litBonus * sailUpgrade * windMult * surge);

      if (mag > 0.01) {
        skiff.vx += (moveX * maxSpeed - skiff.vx) * Math.min(1, 6.4 * dt);
        skiff.vy += (moveY * maxSpeed - skiff.vy) * Math.min(1, 6.4 * dt);
        if (wind.inWind) {
          skiff.vx += wind.wx * 32 * dt;
          skiff.vy += wind.wy * 32 * dt;
        }
      } else {
        skiff.vx *= Math.max(0, 1 - 2.9 * dt);
        skiff.vy *= Math.max(0, 1 - 2.9 * dt);
      }

      // Keel lateral grip: resists sideways slide so turning feels weighty & nautical
      const fwd = skiff.vx * headX + skiff.vy * headY;
      const lat = -skiff.vx * headY + skiff.vy * headX;
      const dampedLat = lat * Math.max(0, 1 - 5.2 * dt);
      skiff.vx = headX * fwd - headY * dampedLat;
      skiff.vy = headY * fwd + headX * dampedLat;

      const res = slideCircleVsGrid(world, skiff.x, skiff.y, skiff.vx * dt, skiff.vy * dt, skiff.radius, true);
      state.stats.distanceSailed += Math.hypot(res.x - skiff.x, res.y - skiff.y);
      skiff.x = res.x; skiff.y = res.y;
      player.x = skiff.x; player.y = skiff.y; player.vx = skiff.vx; player.vy = skiff.vy;
      if (res.blocked && player.path.length > 0 && !kbActive) player.path.shift();

      const spd = Math.hypot(skiff.vx, skiff.vy);
      if (spd > 8) {
        const tgtAng = Math.atan2(skiff.vy, skiff.vx);
        let diff = tgtAng - skiff.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        skiff.angle += diff * Math.min(1, 7.5 * dt);
        player.facing = skiff.angle;

        player.stepPhase += spd * dt * 0.026;
        if (player.stepPhase >= 1) {
          player.stepPhase -= 1;
          spawnRipple(state, skiff.x - Math.cos(skiff.angle) * 18, skiff.y - Math.sin(skiff.angle) * 18, 24, wind.inWind ? 'rgba(130,250,240,0.82)' : 'rgba(225,252,255,0.58)');
        }
      }
      bus.emit('audio:boatSpeed', { speed: spd, inWind: wind.inWind });
    } else {
      let terrainMult = 1.0;
      if (player.surface === SURFACES.ROAD || player.surface === SURFACES.BRIDGE || player.surface === SURFACES.DOCK) terrainMult = 1.15;
      else if (player.surface === SURFACES.MUD && !state.upgrades.mireBoots) terrainMult = 0.7;
      const surge = player.speedBoostTimer > 0 ? 1.18 : 1.0;
      const maxSpeed = 188 * (sprinting ? 1.32 : 1.0) * terrainMult * surge;

      if (mag > 0.01) {
        player.vx += (moveX * maxSpeed - player.vx) * Math.min(1, 14 * dt);
        player.vy += (moveY * maxSpeed - player.vy) * Math.min(1, 14 * dt);
        player.facing = Math.atan2(moveY, moveX);
      } else {
        player.vx *= Math.max(0, 1 - 12 * dt);
        player.vy *= Math.max(0, 1 - 12 * dt);
        if (Math.hypot(player.vx, player.vy) < 4) { player.vx = 0; player.vy = 0; }
      }

      const res = slideCircleVsGrid(world, player.x, player.y, player.vx * dt, player.vy * dt, player.radius, false);
      state.stats.distanceWalked += Math.hypot(res.x - player.x, res.y - player.y);
      player.x = res.x; player.y = res.y;
      if (res.blocked && player.path.length > 0 && !kbActive) player.path.shift();

      const spd = Math.hypot(player.vx, player.vy);
      if (spd > 24) {
        player.stepPhase += spd * dt * 0.022;
        if (player.stepPhase >= 1) {
          player.stepPhase -= 1;
          // Visual footstep puff (preserves tactile ground feel even when muted!)
          const dustCol = player.surface === SURFACES.SAND ? '#f2dfb8' : player.surface === SURFACES.MUD ? '#548779' : '#d9d0be';
          spawnParticles(state, player.x, player.y + 4, dustCol, 2, 22, 0.32);
          bus.emit('player:step', { surface: player.surface, biome: player.biome });
        }
      }
      bus.emit('audio:boatSpeed', { speed: 0, inWind: false });

      if (!isPointPassable(world, player.x, player.y, 4, false)) {
        const safe = findNearestPassableTile(world, tc.tx, tc.ty, false, 4);
        if (safe) { player.x = (safe.tx + 0.5) * world.tileSize; player.y = (safe.ty + 0.5) * world.tileSize; }
      }
    }

    // Discover landmarks + reward 2.5s Aether Surge speed boost
    for (const lm of world.landmarks) {
      if (state.discoveredLandmarks.has(lm.id)) continue;
      if (Math.hypot(lm.x - player.x, lm.y - player.y) < 220) {
        state.discoveredLandmarks.add(lm.id);
        player.speedBoostTimer = Math.max(player.speedBoostTimer, 2.5);
        spawnFloatingText(state, player.x, player.y - 36, `Discovered: ${lm.name} (+Surge!)`, '#ffe79c');
        bus.emit('landmark:discover', { landmark: lm });
      }
    }

    if (state.waypoint && Math.hypot(state.waypoint.x - player.x, state.waypoint.y - player.y) < 62) {
      spawnFloatingText(state, state.waypoint.x, state.waypoint.y - 24, 'Waypoint Reached', '#ffe38f');
      state.waypoint = null;
    }
  }

  // Camera damped look-ahead + soft Landmark Pull toward nearby unlit lighthouse + dynamic framing zoom
  const lookX = state.camera.pan ? 0 : Math.max(-105, Math.min(105, player.vx * 0.34));
  const lookY = state.camera.pan ? 0 : Math.max(-80, Math.min(80, player.vy * 0.34));
  let pullX = 0; let pullY = 0;
  if (!state.camera.pan && state.started) {
    for (const lh of world.lighthouses) {
      if (state.litLighthouses.has(lh.id)) continue;
      const d = Math.hypot(lh.x - player.x, lh.y - player.y);
      if (d < 520 && d > 90) {
        const w = (1 - d / 520) * 0.14;
        pullX += (lh.x - player.x) * w;
        pullY += (lh.y - player.y) * w;
        break;
      }
    }
  }
  const camTgtX = state.camera.pan ? state.camera.pan.targetX : player.x + lookX + pullX;
  const camTgtY = state.camera.pan ? state.camera.pan.targetY : player.y + lookY + pullY;
  const camLerp = Math.min(1, (state.camera.pan ? 4.2 : 6.0) * dt);
  state.camera.x += (camTgtX - state.camera.x) * camLerp;
  state.camera.y += (camTgtY - state.camera.y) * camLerp;

  const desiredZoom = state.camera.pan
    ? 0.92
    : player.sailing
      ? (skiff.inWindCurrent && skiff.windAlign > 0.2 ? 0.82 : 0.87)
      : player.biome === BIOMES.CRAGS
        ? 0.92
        : 1.0;
  state.camera.zoom += (desiredZoom - state.camera.zoom) * Math.min(1, 3.6 * dt);
  if (state.camera.shake > 0) state.camera.shake = Math.max(0, state.camera.shake - dt * 14);

  // Update visual effect pools
  for (let i = state.effects.particles.length - 1; i >= 0; i--) {
    const p = state.effects.particles[i];
    p.life -= dt;
    if (p.life <= 0) { state.effects.particles.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= Math.max(0, 1 - 2.6 * dt); p.vy *= Math.max(0, 1 - 2.6 * dt);
  }
  for (let i = state.effects.floatingTexts.length - 1; i >= 0; i--) {
    const f = state.effects.floatingTexts[i];
    f.life -= dt; f.y -= 26 * dt;
    if (f.life <= 0) state.effects.floatingTexts.splice(i, 1);
  }
  for (let i = state.effects.ripples.length - 1; i >= 0; i--) {
    const r = state.effects.ripples[i];
    r.life -= dt;
    r.radius = 4 + (r.maxRadius - 4) * (1 - r.life / r.maxLife);
    if (r.life <= 0) state.effects.ripples.splice(i, 1);
  }
  for (let i = state.effects.beamPulses.length - 1; i >= 0; i--) {
    const bp = state.effects.beamPulses[i];
    bp.life -= dt; bp.radius += 260 * dt;
    if (bp.life <= 0) state.effects.beamPulses.splice(i, 1);
  }
}
