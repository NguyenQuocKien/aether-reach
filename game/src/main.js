/**
 * Main entrypoint for Aether Reach — The Last Wayfinder (WebGL2 3D Edition).
 * Imports ordered for clear architectural dossier outline; 0-reflow cached canvas rect,
 * hybrid keyboard/mouse 1-click auto-interact, right-drag/Q/R 3D camera orbit, and 60Hz loop.
 */

import { WorldRenderer } from './render/worldRenderer.js';
import { buildArchipelagoWorld } from './world/archipelagoBlueprint.js';
import {
  setMousePathTarget, summonSkiffToNearestDock, triggerSafeUnstuck, trySkipCameraPan, updateMovementAndCamera,
} from './systems/playerAndSkiff.js';
import {
  findBestInteractable, purchaseOptionalUpgrade, triggerInteraction, updateWorldInteractions,
} from './systems/worldInteractions.js';
import { HudAndWorldMapController } from './ui/hudAndWorldMap.js';
import { ProceduralAudioEngine } from './audio/proceduralAudio.js';
import { verifyWorldReachability } from './world/navigationGrid.js';
import {
  EventBus, clearSavedGameState, createInitialGameState, getPlaytestSnapshot, loadSavedGameState, saveGameState,
} from './core/gameState.js';

export function bootAetherReach() {
  const canvas = document.getElementById('world-canvas');
  const overlayCanvas = document.getElementById('overlay-canvas');
  let world = buildArchipelagoWorld();
  let state = createInitialGameState(world);
  const bus = new EventBus();
  const audio = new ProceduralAudioEngine(bus);
  const renderer = new WorldRenderer(canvas, overlayCanvas, world);

  const hasSaved = (() => { try { return Boolean(window.localStorage.getItem('aether_reach_save_v1')); } catch { return false; } })();

  const input = {
    keys: new Set(), mouseDown: false, mouseDownAt: 0, mouseHoldSteer: false,
    rightDrag: false, rightDragMoved: false, rightLastX: 0,
    mouseClientX: 0, mouseClientY: 0, mouseWorldX: state.player.x, mouseWorldY: state.player.y,
    canvasRect: { left: 0, top: 0, width: 1280, height: 720 },
  };

  const actions = {
    startFreshOrCurrent(useSaved) {
      audio.unlock();
      if (useSaved) {
        loadSavedGameState(state, world);
        renderer.rebuildTerrain();
        hud.refreshMapBase();
      }
      state.started = true; state.paused = false;
      hud.updateDom();
    },
    toggleMap(force) {
      if (!state.started) return;
      state.mapOpen = typeof force === 'boolean' ? force : !state.mapOpen;
      if (state.mapOpen) { state.paused = false; bus.emit('map:open'); }
      hud.updateDom();
    },
    togglePause(force) {
      if (!state.started) return;
      if (state.mapOpen) { state.mapOpen = false; hud.updateDom(); return; }
      state.paused = typeof force === 'boolean' ? force : !state.paused;
      hud.updateDom();
    },
    summonSkiff() { audio.unlock(); summonSkiffToNearestDock(state, world, bus); },
    unstuck() { triggerSafeUnstuck(state, world, bus); },
    craftUpgrade(id) { audio.unlock(); if (purchaseOptionalUpgrade(state, id, bus)) hud.updateDom(); },
    resetVoyage() {
      audio.unlock(); clearSavedGameState();
      world = buildArchipelagoWorld(); state = createInitialGameState(world); state.started = true;
      renderer.setWorld(world);
      hud.world = world; hud.state = state; hud.refreshMapBase(); hud.setHasSavedGame(false); hud.updateDom();
    },
  };

  const hud = new HudAndWorldMapController(state, world, audio, actions);
  hud.setHasSavedGame(hasSaved);
  bus.on('shortcut:unlock', () => hud.refreshMapBase());

  const handleResize = () => {
    renderer.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
    input.canvasRect = canvas.getBoundingClientRect();
  };
  handleResize();
  window.addEventListener('resize', handleResize);

  // Keyboard Controls (WASD / Arrows + Q/R Camera Orbit + E Interact + M Sea Chart + B Skiff)
  window.addEventListener('keydown', (e) => {
    audio.unlock();
    if (!state.started && (e.code === 'Enter' || e.code === 'Space')) { e.preventDefault(); actions.startFreshOrCurrent(false); return; }
    if (e.code === 'KeyM') { e.preventDefault(); actions.toggleMap(); return; }
    if (e.code === 'KeyV' || e.code === 'KeyU') { e.preventDefault(); audio.toggleMute(); hud.syncAudioButton(); return; }
    if (e.code === 'KeyH') { e.preventDefault(); state.hudHidden = !state.hudHidden; hud.updateDom(); return; }
    if (e.code === 'Slash' && e.shiftKey) { state.controlsHintPinned = !state.controlsHintPinned; hud.updateDom(); return; }
    if (e.code === 'KeyB') { e.preventDefault(); if (state.started && !state.paused && !state.mapOpen) actions.summonSkiff(); return; }
    if (e.code === 'Escape') {
      e.preventDefault();
      if (state.activeDialogue) { state.activeDialogue = null; hud.updateDom(); }
      else if (state.channeling) state.channeling = null;
      else if (state.camera.pan) trySkipCameraPan(state);
      else if (state.victoryShown) { state.victoryShown = false; state.victoryDismissed = true; hud.updateDom(); }
      else actions.togglePause();
      return;
    }
    if (e.code === 'KeyE' || e.code === 'Space') {
      if (state.started && !state.paused && !state.mapOpen) {
        e.preventDefault();
        if (trySkipCameraPan(state)) return;
        triggerInteraction(state, world, bus, renderer);
        hud.updateDom();
      }
      return;
    }
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyR', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'].includes(e.code)) {
      if (e.code.startsWith('Arrow')) e.preventDefault();
      input.keys.add(e.code);
    }
  });
  window.addEventListener('keyup', (e) => input.keys.delete(e.code));
  window.addEventListener('blur', () => {
    input.keys.clear(); input.mouseDown = false; input.mouseHoldSteer = false; input.rightDrag = false; state.channeling = null;
  });

  // Zero-reflow Mouse Controls: Left-Click (<200ms) = 1-click Auto-Interact / A* Move; Left-Hold = Steer; Right-Drag = Orbit 3D Camera
  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!input.rightDragMoved) {
      state.player.path = []; state.player.pendingInteract = null; input.mouseHoldSteer = false;
    }
  });
  canvas.addEventListener('mousedown', (e) => {
    if (!state.started || state.paused || state.mapOpen || state.activeDialogue || state.victoryShown) return;
    audio.unlock();
    if (e.button === 2) {
      input.rightDrag = true; input.rightDragMoved = false; input.rightLastX = e.clientX;
      return;
    }
    if (e.button !== 0) return;
    if (trySkipCameraPan(state)) return;
    input.mouseClientX = e.clientX - input.canvasRect.left;
    input.mouseClientY = e.clientY - input.canvasRect.top;
    const wp = renderer.screenToWorld(input.mouseClientX, input.mouseClientY);
    input.mouseWorldX = wp.x; input.mouseWorldY = wp.y;
    input.mouseDown = true; input.mouseDownAt = performance.now(); input.mouseHoldSteer = false;
  });

  window.addEventListener('mousemove', (e) => {
    if (input.rightDrag) {
      const dx = e.clientX - input.rightLastX;
      if (Math.abs(dx) > 1) input.rightDragMoved = true;
      state.camera.yaw = (state.camera.yaw ?? 0) + dx * 0.0065;
      input.rightLastX = e.clientX;
      return;
    }
    input.mouseClientX = e.clientX - input.canvasRect.left;
    input.mouseClientY = e.clientY - input.canvasRect.top;
    if (!state.started || state.paused || state.mapOpen) return;
    const wp = renderer.screenToWorld(input.mouseClientX, input.mouseClientY);
    input.mouseWorldX = wp.x; input.mouseWorldY = wp.y;
    const hovered = findBestInteractable(state, world, wp.x, wp.y, 16);
    canvas.classList.toggle('interactive', Boolean(hovered));
  });

  window.addEventListener('mouseup', (e) => {
    if (e.button === 2) { input.rightDrag = false; return; }
    if (e.button !== 0 || !input.mouseDown) return;
    const heldMs = performance.now() - input.mouseDownAt;
    const wasHold = input.mouseHoldSteer;
    input.mouseDown = false; input.mouseHoldSteer = false;
    if (!state.started || state.paused || state.mapOpen || state.activeDialogue || state.victoryShown) return;

    if (!wasHold && heldMs < 200) {
      const wp = renderer.screenToWorld(e.clientX - input.canvasRect.left, e.clientY - input.canvasRect.top);
      const clicked = findBestInteractable(state, world, wp.x, wp.y, 26);
      if (clicked) {
        const reach = clicked.kind === 'lighthouse' ? 122 : clicked.kind === 'boardSkiff' || clicked.kind === 'repairSkiff' || clicked.kind === 'disembark' ? 200 : 80;
        if (Math.hypot(clicked.x - state.player.x, clicked.y - state.player.y) <= reach) {
          triggerInteraction(state, world, bus, renderer, clicked);
          hud.updateDom();
        } else {
          setMousePathTarget(state, world, clicked.x, clicked.y, clicked);
        }
      } else {
        setMousePathTarget(state, world, wp.x, wp.y, null);
      }
    }
  });

  window.__AETHER_REACH_QA__ = Object.freeze({
    getSnapshot: () => getPlaytestSnapshot(state, world),
    verifyReachability: () => verifyWorldReachability(world, true),
  });

  const FIXED_DT = 1 / 60;
  let acc = 0; let last = performance.now(); let realTime = 0; let saveTimer = 0;

  function frame(now) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now; realTime += dt;
    if (input.mouseDown && !input.mouseHoldSteer && now - input.mouseDownAt >= 180) input.mouseHoldSteer = true;
    if (input.mouseHoldSteer) {
      const wp = renderer.screenToWorld(input.mouseClientX, input.mouseClientY);
      input.mouseWorldX = wp.x; input.mouseWorldY = wp.y;
    }
    acc += dt;
    while (acc >= FIXED_DT) {
      if (state.started && !state.paused) {
        state.elapsedSec += FIXED_DT;
        saveTimer += FIXED_DT;
        if (saveTimer >= 12) { saveTimer = 0; saveGameState(state); }
      }
      updateMovementAndCamera(state, world, input, FIXED_DT, bus);
      if (state.started && !state.paused) updateWorldInteractions(state, world, FIXED_DT, bus, renderer);
      acc -= FIXED_DT;
    }
    renderer.render(state, realTime);
    hud.update(realTime);
    window.requestAnimationFrame(frame);
  }
  window.requestAnimationFrame(frame);
}

bootAetherReach();
