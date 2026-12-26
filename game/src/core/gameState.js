/**
 * Single-source game state, EventBus, validated localStorage persistence, and read-only QA snapshot.
 */

import { BIOMES, RESOURCE_ORDER } from '../data/worldLore.js';
import { applyShortcutToWorld } from '../world/archipelagoBlueprint.js';
import { findNearestPassableTile, getTileCoords, isPointPassable } from '../world/navigationGrid.js';

const SAVE_KEY = 'aether_reach_save_v1';

export class EventBus {
  constructor() { this.listeners = new Map(); }
  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(fn);
    return () => this.listeners.get(event)?.delete(fn);
  }
  emit(event, payload) {
    const set = this.listeners.get(event);
    if (set) for (const fn of set) fn(payload);
  }
}

export function createInitialGameState(world) {
  const startDock = world.docks[0];
  return {
    started: false, paused: false, mapOpen: false, hudHidden: false,
    victoryShown: false, victoryDismissed: false, controlsHintTimer: 10.0, controlsHintPinned: false,
    elapsedSec: 0,
    player: {
      x: world.spawn.x, y: world.spawn.y, vx: 0, vy: 0, facing: -Math.PI / 2,
      radius: 10, sailing: false, sprinting: false, stepPhase: 0,
      speedBoostTimer: 0, comboCount: 0, comboTimer: 0, path: [],
      pendingInteract: null, biome: BIOMES.SETTLEMENT, surface: 4,
    },
    skiff: {
      x: startDock.waterX, y: startDock.waterY, vx: 0, vy: 0,
      angle: -Math.PI / 2, radius: 13, dockId: startDock.id,
      inWindCurrent: false, windAlign: 0,
    },
    skiffRepaired: false,
    inventory: { tideglass: 0, heartamber: 0, glowspore: 0, skyshard: 0 },
    litLighthouses: new Set(),
    discoveredLandmarks: new Set(['lm_solhaven', 'lm_sundial']),
    discoveredWaystones: new Set(),
    unlockedShortcuts: new Set(),
    upgrades: { aetherSail: false, mireBoots: false },
    waypoint: null,
    activeDialogue: null,
    regionBanner: null, // { title, subtitle, timer, maxTimer }
    channeling: null,
    camera: { x: world.spawn.x, y: world.spawn.y, yaw: 0, zoom: 1.0, targetZoom: 1.0, shake: 0, pan: null },
    effects: { hitStopTimer: 0, floatingTexts: [], particles: [], ripples: [], beamPulses: [] },
    stats: { resourcesCollected: 0, distanceWalked: 0, distanceSailed: 0 },
    nearbyPrompt: null,
  };
}

export function canAfford(inventory, cost) {
  for (const k of Object.keys(cost)) if ((inventory[k] ?? 0) < cost[k]) return false;
  return true;
}

export function spendResources(inventory, cost) {
  if (!canAfford(inventory, cost)) return false;
  for (const k of Object.keys(cost)) inventory[k] -= cost[k];
  return true;
}

export function formatCostSummary(cost) {
  return Object.entries(cost).map(([k, v]) => `${v} ${k[0].toUpperCase()}${k.slice(1)}`).join(' + ');
}

export function saveGameState(state) {
  try {
    const payload = {
      schemaVersion: 1,
      elapsedSec: Math.round(state.elapsedSec),
      player: { x: Math.round(state.player.x), y: Math.round(state.player.y), sailing: state.player.sailing },
      skiff: { x: Math.round(state.skiff.x), y: Math.round(state.skiff.y), angle: Number(state.skiff.angle.toFixed(3)), dockId: state.skiff.dockId },
      skiffRepaired: state.skiffRepaired,
      inventory: { ...state.inventory },
      litLighthouses: [...state.litLighthouses],
      discoveredLandmarks: [...state.discoveredLandmarks],
      discoveredWaystones: [...state.discoveredWaystones],
      unlockedShortcuts: [...state.unlockedShortcuts],
      upgrades: { ...state.upgrades },
      victoryDismissed: state.victoryDismissed,
      stats: { ...state.stats },
    };
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
    return true;
  } catch { return false; }
}

export function loadSavedGameState(state, world) {
  try {
    const raw = window.localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    const p = JSON.parse(raw);
    if (!p || p.schemaVersion !== 1) return false;

    state.elapsedSec = Number(p.elapsedSec) || 0;
    state.skiffRepaired = Boolean(p.skiffRepaired);
    for (const k of RESOURCE_ORDER) state.inventory[k] = Math.max(0, Number(p.inventory?.[k]) || 0);
    state.litLighthouses = new Set(p.litLighthouses ?? []);
    state.discoveredLandmarks = new Set(p.discoveredLandmarks ?? ['lm_solhaven', 'lm_sundial']);
    state.discoveredWaystones = new Set(p.discoveredWaystones ?? []);
    state.unlockedShortcuts = new Set(p.unlockedShortcuts ?? []);
    state.upgrades.aetherSail = Boolean(p.upgrades?.aetherSail);
    state.upgrades.mireBoots = Boolean(p.upgrades?.mireBoots);
    state.victoryDismissed = Boolean(p.victoryDismissed);
    state.victoryShown = state.litLighthouses.size >= 3 && !state.victoryDismissed;
    if (p.stats) Object.assign(state.stats, p.stats);

    for (const sc of world.shortcuts) {
      if (state.unlockedShortcuts.has(sc.id)) { sc.unlocked = true; applyShortcutToWorld(world, sc); }
    }

    // Validate restored Skiff & Player positions against navigation masks so reload never traps player
    if (typeof p.skiff?.x === 'number' && typeof p.skiff?.y === 'number') {
      if (isPointPassable(world, p.skiff.x, p.skiff.y, state.skiff.radius, true)) {
        state.skiff.x = p.skiff.x; state.skiff.y = p.skiff.y;
      } else {
        const tc = getTileCoords(p.skiff.x, p.skiff.y);
        const safe = findNearestPassableTile(world, tc.tx, tc.ty, true, 6);
        state.skiff.x = safe ? (safe.tx + 0.5) * world.tileSize : world.docks[0].waterX;
        state.skiff.y = safe ? (safe.ty + 0.5) * world.tileSize : world.docks[0].waterY;
      }
      state.skiff.angle = Number(p.skiff.angle) || -Math.PI / 2;
      state.skiff.dockId = p.skiff.dockId ?? world.docks[0].id;
    }

    if (typeof p.player?.x === 'number' && typeof p.player?.y === 'number') {
      const sail = Boolean(p.player.sailing && state.skiffRepaired);
      state.player.sailing = sail;
      if (sail) {
        state.player.x = state.skiff.x; state.player.y = state.skiff.y;
      } else if (isPointPassable(world, p.player.x, p.player.y, state.player.radius, false)) {
        state.player.x = p.player.x; state.player.y = p.player.y;
      } else {
        const tc = getTileCoords(p.player.x, p.player.y);
        const safe = findNearestPassableTile(world, tc.tx, tc.ty, false, 6);
        state.player.x = safe ? (safe.tx + 0.5) * world.tileSize : world.spawn.x;
        state.player.y = safe ? (safe.ty + 0.5) * world.tileSize : world.spawn.y;
      }
      state.camera.x = state.player.x; state.camera.y = state.player.y;
    }
    return true;
  } catch { return false; }
}

export function clearSavedGameState() {
  try { window.localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ }
}

export function getActiveQuestSummary(state, world) {
  if (!state.skiffRepaired) {
    const needT = Math.max(0, 1 - state.inventory.tideglass);
    const needH = Math.max(0, 1 - state.inventory.heartamber);
    if (needT === 0 && needH === 0) {
      return { title: 'Repair Your Skiff', detail: 'Return to Solhaven Pier and interact with your Skiff [E / Click]', cost: null, target: world.docks[0] };
    }
    return {
      title: 'Patch the Damaged Skiff',
      detail: 'Gather crystals along Solhaven Quay to repair your hull',
      cost: { tideglass: 1, heartamber: 1 },
      target: world.resourceNodes.find((n) => !n.collected && !n.floating && ((needT > 0 && n.type === 'tideglass') || (needH > 0 && n.type === 'heartamber'))) ?? world.docks[0],
    };
  }

  const remaining = world.lighthouses.filter((lh) => !state.litLighthouses.has(lh.id));
  if (remaining.length === 0) {
    return { title: 'Aether Reach Restored', detail: 'All 3 Ancient Lighthouses shine! Chart Waystones & shortcuts freely.', cost: null, target: world.sundial };
  }

  let nearest = remaining[0];
  let best = Infinity;
  for (const lh of remaining) {
    const d = Math.hypot(lh.x - state.player.x, lh.y - state.player.y);
    if (d < best) { best = d; nearest = lh; }
  }
  return {
    title: `Restore Ancient Lighthouses (${state.litLighthouses.size}/3)`,
    detail: `Nearest: ${nearest.name} (${nearest.region})`,
    cost: nearest.cost,
    target: state.waypoint ?? nearest,
  };
}

export function getPlaytestSnapshot(state, world) {
  const q = getActiveQuestSummary(state, world);
  return Object.freeze({
    started: state.started, paused: state.paused, mapOpen: state.mapOpen,
    skiffRepaired: state.skiffRepaired, sailing: state.player.sailing,
    playerX: Math.round(state.player.x), playerY: Math.round(state.player.y),
    biome: state.player.biome,
    inventory: Object.freeze({ ...state.inventory }),
    litLighthouses: Object.freeze([...state.litLighthouses]),
    waystonesFound: state.discoveredWaystones.size,
    shortcutsUnlocked: state.unlockedShortcuts.size,
    upgrades: Object.freeze({ ...state.upgrades }),
    questTitle: q.title, victory: state.litLighthouses.size >= 3,
  });
}
