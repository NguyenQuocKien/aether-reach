/**
 * Interactive world systems:
 * - Land & sea-floating Tide Drift harvesting (4s combo, 60s safe respawn)
 * - Auto-interact on mouse click arrival, readable signposts, authentic shoreline check
 * - Skiff repair, 4 NPC dialogues, 2 optional upgrades, 6 Waystones, 3 shortcuts, 3 Lighthouses
 */

import { RESOURCES, SKIFF_REPAIR_COST, UPGRADE_SPECS } from '../data/worldLore.js';
import { applyShortcutToWorld } from '../world/archipelagoBlueprint.js';
import { findNearestPassableTile, getTileCoords } from '../world/navigationGrid.js';
import { canAfford, formatCostSummary, saveGameState, spendResources } from '../core/gameState.js';
import {
  boardOrDisembarkSkiff, findNearestDock, spawnFloatingText, spawnParticles, spawnRipple,
  startCameraPan, summonSkiffToNearestDock,
} from './playerAndSkiff.js';

export function findBestInteractable(state, world, customX = null, customY = null, maxBonusDist = 0) {
  const px = customX ?? state.player.x;
  const py = customY ?? state.player.y;
  const candidates = [];

  if (state.player.sailing) {
    // 1. Floating Tide Drift resources scoopable right from the Skiff!
    for (const rn of world.resourceNodes) {
      if (!rn.floating || rn.collected) continue;
      const d = Math.hypot(rn.x - px, rn.y - py);
      if (d <= 85 + maxBonusDist) {
        candidates.push({
          kind: 'resource', id: rn.id, x: rn.x, y: rn.y, dist: d * 0.7,
          label: `Scoop ${RESOURCES[rn.type].name}`, keyHint: 'E / Click', entity: rn,
        });
      }
    }
    // 2. Genuine dock or real shoreline disembark (never false open-sea prompt!)
    const nearDock = findNearestDock(world, state.skiff.x, state.skiff.y, 195 + maxBonusDist);
    if (nearDock) {
      candidates.push({
        kind: 'disembark', id: nearDock.id, x: nearDock.x, y: nearDock.y,
        dist: Math.hypot(nearDock.x - px, nearDock.y - py),
        label: `Dock at ${nearDock.name}`, keyHint: 'E / Click', entity: nearDock,
      });
    } else {
      const tc = getTileCoords(state.skiff.x, state.skiff.y);
      const land = findNearestPassableTile(world, tc.tx, tc.ty, false, 3);
      if (land) {
        candidates.push({
          kind: 'disembark', id: 'shore', x: state.skiff.x, y: state.skiff.y, dist: 110,
          label: 'Step Ashore', keyHint: 'E / Click', entity: null,
        });
      }
    }
    candidates.sort((a, b) => a.dist - b.dist);
    return candidates[0] ?? null;
  }

  // On-foot interactables
  for (const lh of world.lighthouses) {
    const d = Math.hypot(lh.x - px, lh.y - py);
    if (d <= 122 + maxBonusDist) {
      const lit = state.litLighthouses.has(lh.id);
      const ok = canAfford(state.inventory, lh.cost);
      candidates.push({
        kind: 'lighthouse', id: lh.id, x: lh.x, y: lh.y, dist: d * 0.75,
        label: lit ? `${lh.name} (Restored)` : ok ? `Restore ${lh.name}` : `${lh.name} — Need ${formatCostSummary(lh.cost)}`,
        keyHint: lit || ok ? 'E / Click' : 'Gather', affordable: ok, entity: lh,
      });
    }
  }

  for (const rn of world.resourceNodes) {
    if (rn.floating || rn.collected) continue;
    const d = Math.hypot(rn.x - px, rn.y - py);
    if (d <= 68 + maxBonusDist) {
      candidates.push({
        kind: 'resource', id: rn.id, x: rn.x, y: rn.y, dist: d * 0.85,
        label: `Harvest ${RESOURCES[rn.type].name}`, keyHint: 'E / Click', entity: rn,
      });
    }
  }

  const dSkiff = Math.hypot(state.skiff.x - px, state.skiff.y - py);
  const nearDock = findNearestDock(world, px, py, 145 + maxBonusDist);
  const atDock = Boolean(nearDock && Math.hypot(state.skiff.x - nearDock.waterX, state.skiff.y - nearDock.waterY) <= 150);
  if (!state.skiffRepaired && (dSkiff <= 200 + maxBonusDist || (nearDock && nearDock.id === 'dock_solhaven'))) {
    const ok = canAfford(state.inventory, SKIFF_REPAIR_COST);
    candidates.push({
      kind: 'repairSkiff', id: 'skiff', x: state.skiff.x, y: state.skiff.y,
      dist: Math.min(dSkiff, nearDock ? Math.hypot(nearDock.x - px, nearDock.y - py) : dSkiff) * 0.8,
      label: ok ? 'Repair Wayfinder Skiff' : `Repair Skiff — Need ${formatCostSummary(SKIFF_REPAIR_COST)}`,
      keyHint: ok ? 'E / Click' : 'Gather', affordable: ok, entity: state.skiff,
    });
  } else if (state.skiffRepaired && (dSkiff <= 205 + maxBonusDist || atDock)) {
    candidates.push({
      kind: 'boardSkiff', id: 'skiff', x: state.skiff.x, y: state.skiff.y,
      dist: Math.min(dSkiff, nearDock ? Math.hypot(nearDock.x - px, nearDock.y - py) : dSkiff) * 0.88,
      label: 'Board Wayfinder Skiff', keyHint: 'E / Click', entity: state.skiff,
    });
  } else if (nearDock && state.skiffRepaired) {
    candidates.push({
      kind: 'summonSkiff', id: nearDock.id, x: nearDock.x, y: nearDock.y,
      dist: Math.hypot(nearDock.x - px, nearDock.y - py) * 1.05,
      label: `Ring Bell: Summon Skiff (${nearDock.name})`, keyHint: 'E / B', entity: nearDock,
    });
  }

  for (const npc of world.npcs) {
    const d = Math.hypot(npc.x - px, npc.y - py);
    if (d <= 74 + maxBonusDist) {
      candidates.push({ kind: 'npc', id: npc.id, x: npc.x, y: npc.y, dist: d * 0.9, label: `Speak with ${npc.name}`, keyHint: 'E / Click', entity: npc });
    }
  }
  for (const ws of world.waystones) {
    const d = Math.hypot(ws.x - px, ws.y - py);
    if (d <= 74 + maxBonusDist) {
      const found = state.discoveredWaystones.has(ws.id);
      candidates.push({ kind: 'waystone', id: ws.id, x: ws.x, y: ws.y, dist: d * 0.95, label: found ? `Read ${ws.name}` : `Attune ${ws.name}`, keyHint: 'E / Click', entity: ws });
    }
  }
  for (const sc of world.shortcuts) {
    if (sc.unlocked) continue;
    const d = Math.hypot(sc.x - px, sc.y - py);
    if (d <= 85 + maxBonusDist) {
      const ok = canAfford(state.inventory, sc.cost);
      candidates.push({
        kind: 'shortcut', id: sc.id, x: sc.x, y: sc.y, dist: d * 0.85,
        label: ok ? `Open ${sc.name}` : `${sc.name} — Need ${formatCostSummary(sc.cost)}`,
        keyHint: ok ? 'E / Click' : 'Gather', affordable: ok, entity: sc,
      });
    }
  }
  for (const sp of world.signposts) {
    const d = Math.hypot(sp.x - px, sp.y - py);
    if (d <= 60 + maxBonusDist) {
      candidates.push({ kind: 'signpost', id: sp.id, x: sp.x, y: sp.y, dist: d * 1.15, label: 'Read Signpost', keyHint: 'E / Click', entity: sp });
    }
  }

  candidates.sort((a, b) => a.dist - b.dist);
  return candidates[0] ?? null;
}

export function triggerInteraction(state, world, bus, renderer, explicitTarget = null) {
  if (state.activeDialogue) {
    state.activeDialogue = null;
    bus.emit('ui:closeDialogue');
    return true;
  }
  const target = explicitTarget ?? findBestInteractable(state, world);
  if (!target) return false;

  if (target.kind === 'resource') {
    const rn = target.entity;
    if (rn.collected) return false;
    rn.collected = true;
    rn.respawnTimer = 60;
    state.inventory[rn.type] = (state.inventory[rn.type] ?? 0) + 1;
    state.stats.resourcesCollected += 1;
    state.player.comboCount = state.player.comboTimer > 0 ? Math.min(8, state.player.comboCount + 1) : 1;
    state.player.comboTimer = 4.0;
    if (state.player.comboCount >= 2) state.player.speedBoostTimer = Math.max(state.player.speedBoostTimer, 2.2);

    const meta = RESOURCES[rn.type];
    state.effects.hitStopTimer = 0.04;
    spawnParticles(state, rn.x, rn.y, meta.glow, 14, 92, 0.72);
    spawnFloatingText(state, rn.x, rn.y - 18, `+1 ${meta.name}${state.player.comboCount >= 2 ? ' (Swift!)' : ''}`, meta.glow);
    bus.emit('resource:collect', { type: rn.type, combo: state.player.comboCount, x: rn.x, y: rn.y });
    saveGameState(state);
    return true;
  }

  if (target.kind === 'repairSkiff') {
    if (!spendResources(state.inventory, SKIFF_REPAIR_COST)) {
      spawnFloatingText(state, state.skiff.x, state.skiff.y - 24, `Need ${formatCostSummary(SKIFF_REPAIR_COST)}`, '#ffca80');
      bus.emit('ui:deny');
      return false;
    }
    state.skiffRepaired = true; state.camera.shake = 3.2;
    spawnParticles(state, state.skiff.x, state.skiff.y, '#9bfaf0', 24, 110, 0.9);
    spawnRipple(state, state.skiff.x, state.skiff.y, 48, 'rgba(155, 250, 240, 0.95)');
    spawnFloatingText(state, state.skiff.x, state.skiff.y - 30, 'Wayfinder Skiff Repaired! Press [E] to Sail', '#a8fff7');
    bus.emit('skiff:repaired', { x: state.skiff.x, y: state.skiff.y });
    saveGameState(state);
    return true;
  }

  if (target.kind === 'boardSkiff' || target.kind === 'disembark') {
    const ok = boardOrDisembarkSkiff(state, world, bus);
    if (ok) saveGameState(state);
    return ok;
  }
  if (target.kind === 'summonSkiff') {
    const ok = summonSkiffToNearestDock(state, world, bus);
    if (ok) saveGameState(state);
    return ok;
  }
  if (target.kind === 'signpost') {
    spawnFloatingText(state, target.entity.x, target.entity.y - 28, target.entity.label, '#ffe7a8');
    bus.emit('dialogue:open', { speaker: 'Signpost' });
    return true;
  }

  if (target.kind === 'npc') {
    const npc = target.entity;
    const dlg = npc.getDialogue(state);
    state.activeDialogue = {
      speaker: npc.name, role: npc.role, line: dlg.line, tip: dlg.tip,
      npcId: npc.id, offersUpgrades: Boolean(npc.offersUpgrades && state.skiffRepaired),
    };
    state.player.path = [];
    bus.emit('dialogue:open', { speaker: npc.name });
    return true;
  }

  if (target.kind === 'waystone') {
    const ws = target.entity;
    const first = !state.discoveredWaystones.has(ws.id);
    if (first) {
      state.discoveredWaystones.add(ws.id);
      for (const [k, v] of Object.entries(ws.reward)) state.inventory[k] = (state.inventory[k] ?? 0) + v;
      spawnParticles(state, ws.x, ws.y, '#ffe696', 20, 95, 0.85);
      spawnFloatingText(state, ws.x, ws.y - 26, `Waystone Attuned (+${formatCostSummary(ws.reward)})`, '#ffeb99');
      bus.emit('waystone:attune', { waystone: ws });
      saveGameState(state);
    }
    state.activeDialogue = {
      speaker: ws.name, role: `Ancient Waystone (${state.discoveredWaystones.size}/${world.waystones.length})`,
      line: ws.text, tip: first ? `Bonus: ${formatCostSummary(ws.reward)}. Archived in Sea Chart [M].` : 'Archived in your Sea Chart Waystone Log.',
      npcId: null, offersUpgrades: false,
    };
    state.player.path = [];
    return true;
  }

  if (target.kind === 'shortcut') {
    const sc = target.entity;
    if (sc.unlocked) return false;
    if (!spendResources(state.inventory, sc.cost)) {
      spawnFloatingText(state, sc.x, sc.y - 24, `Need ${formatCostSummary(sc.cost)}`, '#ffca80');
      bus.emit('ui:deny');
      return false;
    }
    sc.unlocked = true;
    state.unlockedShortcuts.add(sc.id);
    applyShortcutToWorld(world, sc);
    renderer?.rebuildTerrain?.();
    state.camera.shake = 4.0;
    spawnParticles(state, sc.x, sc.y, '#f7d07a', 26, 120, 0.9);
    spawnFloatingText(state, sc.x, sc.y - 28, `${sc.name} Opened!`, '#ffe9a6');
    bus.emit('shortcut:unlock', { shortcut: sc });
    saveGameState(state);
    return true;
  }

  if (target.kind === 'lighthouse') {
    const lh = target.entity;
    if (state.litLighthouses.has(lh.id)) {
      state.activeDialogue = {
        speaker: lh.name, role: `Restored Ancient Lighthouse (${state.litLighthouses.size}/3)`,
        line: `${lh.lore} ${lh.windEffect}.`,
        tip: state.litLighthouses.size < 3 ? 'Seek the remaining unlit spires across Aether Reach.' : 'All three beams shine onto Solhaven Quay!',
        npcId: null, offersUpgrades: false,
      };
      return true;
    }
    if (!canAfford(state.inventory, lh.cost)) {
      spawnFloatingText(state, lh.x, lh.y - 42, `Need ${formatCostSummary(lh.cost)}`, '#ffca80');
      bus.emit('ui:deny');
      return false;
    }
    state.player.path = [];
    state.channeling = { lighthouseId: lh.id, x: lh.x, y: lh.y, progress: 0, duration: 1.2 };
    bus.emit('lighthouse:channelStart', { lighthouse: lh });
    return true;
  }
  return false;
}

export function purchaseOptionalUpgrade(state, upgradeId, bus) {
  const spec = UPGRADE_SPECS.find((u) => u.id === upgradeId);
  if (!spec || state.upgrades[upgradeId]) return false;
  if (!spendResources(state.inventory, spec.cost)) {
    spawnFloatingText(state, state.player.x, state.player.y - 26, `Need ${formatCostSummary(spec.cost)}`, '#ffca80');
    bus.emit('ui:deny');
    return false;
  }
  state.upgrades[upgradeId] = true;
  spawnParticles(state, state.player.x, state.player.y, '#ffe696', 24, 105, 0.85);
  spawnFloatingText(state, state.player.x, state.player.y - 30, `Crafted ${spec.name}!`, '#ffe89e');
  bus.emit('upgrade:craft', { upgrade: spec });
  saveGameState(state);
  return true;
}

function completeLighthouseRestoration(state, world, lh, bus) {
  if (!spendResources(state.inventory, lh.cost)) return;
  state.litLighthouses.add(lh.id);
  state.discoveredLandmarks.add(`lm_${lh.id}`);
  state.camera.shake = 6.5;
  state.effects.hitStopTimer = 0.045;
  state.effects.beamPulses.push({ x: lh.x, y: lh.y, radius: 14, color: lh.beamColor, life: 1.8, maxLife: 1.8 });
  spawnParticles(state, lh.x, lh.y - 28, lh.beamCore, 36, 155, 1.15);
  spawnFloatingText(state, lh.x, lh.y - 54, `${lh.name} Restored! (${state.litLighthouses.size}/3)`, lh.beamCore);

  startCameraPan(state, lh.x * 0.72 + world.sundial.x * 0.28, lh.y * 0.72 + world.sundial.y * 0.28, 1.8);
  bus.emit('lighthouse:lit', { lighthouse: lh, totalLit: state.litLighthouses.size });

  if (state.litLighthouses.size >= 3) {
    state.victoryShown = true;
    state.victoryDismissed = false;
    bus.emit('game:victory', { elapsedSec: state.elapsedSec });
  }
  saveGameState(state);
}

export function updateWorldInteractions(state, world, dt, bus, renderer) {
  for (const rn of world.resourceNodes) {
    if (!rn.collected) continue;
    rn.respawnTimer -= dt;
    if (rn.respawnTimer <= 0) {
      rn.collected = false; rn.respawnTimer = 0;
      spawnParticles(state, rn.x, rn.y, RESOURCES[rn.type].glow, 8, 45, 0.55);
    }
  }

  // Auto-scoop sea Tide Drift when sailing directly over it!
  if (state.player.sailing) {
    for (const rn of world.resourceNodes) {
      if (!rn.floating || rn.collected) continue;
      if (Math.hypot(rn.x - state.skiff.x, rn.y - state.skiff.y) <= 44) {
        triggerInteraction(state, world, bus, renderer, { kind: 'resource', entity: rn });
      }
    }
  }

  // Click-to-Move Auto-Interact when player arrives in range of clicked target
  if (state.player.pendingInteract && !state.activeDialogue && !state.channeling) {
    const pi = state.player.pendingInteract;
    const reach = pi.kind === 'lighthouse' ? 120 : pi.kind === 'boardSkiff' || pi.kind === 'repairSkiff' ? 195 : 74;
    if (Math.hypot(pi.x - state.player.x, pi.y - state.player.y) <= reach) {
      state.player.pendingInteract = null;
      state.player.path = [];
      triggerInteraction(state, world, bus, renderer, pi);
    } else if (state.player.path.length === 0) {
      state.player.pendingInteract = null;
    }
  }

  if (state.channeling) {
    const ch = state.channeling;
    ch.progress += dt / ch.duration;
    if (Math.random() < 0.45) {
      const lh = world.lighthouses.find((item) => item.id === ch.lighthouseId);
      spawnParticles(state, ch.x, ch.y - 16, lh?.beamColor ?? '#ffffff', 2, 55, 0.45);
    }
    if (ch.progress >= 1) {
      const lh = world.lighthouses.find((item) => item.id === ch.lighthouseId);
      state.channeling = null;
      if (lh && !state.litLighthouses.has(lh.id)) completeLighthouseRestoration(state, world, lh, bus);
    }
  }

  state.nearbyPrompt = findBestInteractable(state, world);
}
