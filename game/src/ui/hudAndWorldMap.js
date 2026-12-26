/**
 * Dark Nautical Glass HUD, compass Minimap, DPR-crisp interactive Sea Chart [M]
 * with clickable Lighthouse waypoints, zoom +/-, Waystone Log, and clean modals.
 */

import {
  BIOMES, BIOME_META, LIGHTHOUSE_SPECS, RESOURCE_ORDER, RESOURCES, SURFACES, UPGRADE_SPECS,
} from '../data/worldLore.js';
import { canAfford, formatCostSummary, getActiveQuestSummary } from '../core/gameState.js';

function bakeWorldMapBase(world) {
  const c = document.createElement('canvas');
  c.width = world.width; c.height = world.height;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(world.width, world.height);
  const d = img.data;
  const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const P = {
    deep: rgb('#082F49'), shallow: rgb('#0891B2'), settle: rgb('#4D8B31'), coast: rgb('#E7CE98'),
    woods: rgb('#15803D'), fen: rgb('#1B483D'), c1: rgb('#475569'), c2: rgb('#64748B'),
    road: rgb('#D6B98C'), bridge: rgb('#B45309'), dock: rgb('#D97706'),
  };
  for (let i = 0; i < world.width * world.height; i++) {
    const b = world.biome[i]; const s = world.surface[i]; const e = world.elevation[i];
    const col = b === BIOMES.WATER ? (s === SURFACES.SHALLOW_WATER ? P.shallow : P.deep)
      : s === SURFACES.DOCK ? P.dock : s === SURFACES.BRIDGE ? P.bridge : s === SURFACES.ROAD ? P.road
      : b === BIOMES.SETTLEMENT ? P.settle : b === BIOMES.COAST ? P.coast : b === BIOMES.WOODS ? P.woods
      : b === BIOMES.FEN ? P.fen : (e >= 3 ? P.c2 : P.c1);
    const p = i * 4;
    d[p] = col[0]; d[p + 1] = col[1]; d[p + 2] = col[2]; d[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

export class HudAndWorldMapController {
  constructor(state, world, audio, actions) {
    this.state = state; this.world = world; this.audio = audio; this.actions = actions;
    this.mapBase = bakeWorldMapBase(world);
    this.mapView = { zoom: 1.0, panX: 0, panY: 0, dragging: false, sx: 0, sy: 0, moved: false };
    this.waystoneLogOpen = false;
    this.lastKey = '';

    const $ = (id) => document.getElementById(id);
    this.els = {
      hudRoot: $('hud-root'), regionName: $('hud-region-name'), regionSub: $('hud-region-sub'),
      questTitle: $('hud-quest-title'), questDetail: $('hud-quest-detail'), questChips: $('hud-quest-chips'),
      beaconPips: $('hud-beacon-pips'), controlsStrip: $('hud-controls-strip'),
      resCounts: { tideglass: $('res-tideglass'), heartamber: $('res-heartamber'), glowspore: $('res-glowspore'), skyshard: $('res-skyshard') },
      modeBadge: $('hud-mode-badge'), minimap: $('minimap-canvas'),
      btnMap: $('btn-open-map'), btnSkiff: $('btn-summon-skiff'), btnMute: $('btn-toggle-mute'),
      btnPause: $('btn-open-pause'), btnHelp: $('btn-toggle-help'),
      titleOverlay: $('title-overlay'), btnStart: $('btn-start-voyage'), btnContinue: $('btn-continue-saved'),
      dialogueBox: $('dialogue-box'), dlgSpeaker: $('dlg-speaker'), dlgRole: $('dlg-role'),
      dlgLine: $('dlg-line'), dlgTip: $('dlg-tip'), dlgUpgrades: $('dlg-upgrades'), btnDlgClose: $('btn-dlg-close'),
      mapModal: $('world-map-modal'), mapCanvas: $('world-map-canvas'), mapLegend: $('world-map-legend'),
      btnMapClose: $('btn-map-close'), btnMapClearWp: $('btn-map-clear-wp'),
      btnZoomIn: $('btn-map-zoom-in'), btnZoomOut: $('btn-map-zoom-out'),
      pauseModal: $('pause-modal'), btnResume: $('btn-resume'), btnUnstuck: $('btn-unstuck'),
      btnReset: $('btn-reset-game'), volumeSlider: $('audio-volume-slider'),
      victoryModal: $('victory-modal'), victoryStats: $('victory-stats'),
      btnVictoryExplore: $('btn-victory-explore'), btnVictoryReplay: $('btn-victory-replay'),
    };
    this.miniCtx = this.els.minimap.getContext('2d');
    this.mapCtx = this.els.mapCanvas.getContext('2d');
    this.bindUiEvents();
    this.syncAudioButton();
  }

  refreshMapBase() { this.mapBase = bakeWorldMapBase(this.world); }
  setHasSavedGame(hasSave) { this.els.btnContinue.hidden = !hasSave; }

  syncAudioButton() {
    this.els.btnMute.setAttribute('aria-pressed', String(this.audio.muted));
    this.els.btnMute.classList.toggle('muted', this.audio.muted);
    this.els.btnMute.title = this.audio.muted ? 'Unmute Audio [V]' : 'Mute Audio [V]';
    if (this.els.volumeSlider) this.els.volumeSlider.value = String(Math.round(this.audio.volume * 100));
  }

  resizeMapCanvas() {
    const mc = this.els.mapCanvas;
    const rect = mc.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 40) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const tw = Math.floor(rect.width * dpr); const th = Math.floor(rect.height * dpr);
    if (mc.width !== tw || mc.height !== th) { mc.width = tw; mc.height = th; }
  }

  bindUiEvents() {
    const on = (el, fn) => el.addEventListener('click', (e) => { e.stopPropagation(); fn(e); });
    on(this.els.btnStart, () => this.actions.startFreshOrCurrent(false));
    on(this.els.btnContinue, () => this.actions.startFreshOrCurrent(true));
    on(this.els.btnMap, () => this.actions.toggleMap());
    on(this.els.minimap, () => this.actions.toggleMap());
    on(this.els.btnSkiff, () => this.actions.summonSkiff());
    on(this.els.btnMute, () => { this.audio.unlock(); this.audio.toggleMute(); this.syncAudioButton(); });
    on(this.els.btnPause, () => this.actions.togglePause());
    on(this.els.btnHelp, () => { this.state.controlsHintPinned = !this.state.controlsHintPinned; this.lastKey = ''; this.updateDom(); });
    on(this.els.btnDlgClose, () => { this.state.activeDialogue = null; this.updateDom(); });
    on(this.els.btnMapClose, () => this.actions.toggleMap(false));
    on(this.els.btnMapClearWp, () => { this.state.waypoint = null; });
    on(this.els.btnZoomIn, () => { this.mapView.zoom = Math.min(2.6, this.mapView.zoom * 1.25); });
    on(this.els.btnZoomOut, () => {
      this.mapView.zoom = Math.max(1.0, this.mapView.zoom / 1.25);
      if (this.mapView.zoom === 1.0) { this.mapView.panX = 0; this.mapView.panY = 0; }
    });
    on(this.els.btnResume, () => this.actions.togglePause(false));
    on(this.els.btnUnstuck, () => { this.actions.unstuck(); this.actions.togglePause(false); });
    on(this.els.btnReset, () => this.actions.resetVoyage());
    on(this.els.btnVictoryExplore, () => { this.state.victoryShown = false; this.state.victoryDismissed = true; this.updateDom(); });
    on(this.els.btnVictoryReplay, () => this.actions.resetVoyage());
    this.els.volumeSlider.addEventListener('input', (e) => {
      this.audio.unlock();
      this.audio.setVolume(Number(e.target.value) / 100);
      if (this.audio.muted && Number(e.target.value) > 0) this.audio.setMuted(false);
      this.syncAudioButton();
    });

    const mc = this.els.mapCanvas;
    mc.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      this.mapView.dragging = true; this.mapView.moved = false;
      this.mapView.sx = e.clientX; this.mapView.sy = e.clientY;
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.mapView.dragging || !this.state.mapOpen) return;
      const dx = e.clientX - this.mapView.sx; const dy = e.clientY - this.mapView.sy;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) this.mapView.moved = true;
      this.mapView.panX = Math.max(-240, Math.min(240, this.mapView.panX + dx));
      this.mapView.panY = Math.max(-240, Math.min(240, this.mapView.panY + dy));
      this.mapView.sx = e.clientX; this.mapView.sy = e.clientY;
    });
    window.addEventListener('mouseup', () => { this.mapView.dragging = false; });
    mc.addEventListener('wheel', (e) => {
      e.preventDefault(); e.stopPropagation();
      this.mapView.zoom = Math.max(1.0, Math.min(2.6, this.mapView.zoom * (e.deltaY < 0 ? 1.15 : 0.87)));
      if (this.mapView.zoom === 1.0) { this.mapView.panX = 0; this.mapView.panY = 0; }
    }, { passive: false });
    mc.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.mapView.moved) return;
      const rect = mc.getBoundingClientRect();
      const dpr = mc.width / rect.width;
      const sx = (e.clientX - rect.left) * dpr; const sy = (e.clientY - rect.top) * dpr;
      const pt = this.mapScreenToWorld(sx, sy, mc.width, mc.height);
      if (!pt) return;
      if (this.state.waypoint && Math.hypot(this.state.waypoint.x - pt.x, this.state.waypoint.y - pt.y) < 160) this.state.waypoint = null;
      else this.state.waypoint = { x: pt.x, y: pt.y, label: 'Custom Waypoint' };
    });
  }

  mapScreenToWorld(sx, sy, cw, ch) {
    const scale = (Math.min(cw, ch) / this.world.width) * this.mapView.zoom;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const ox = cw * 0.5 - (this.world.width * 0.5) * scale + this.mapView.panX * dpr;
    const oy = ch * 0.5 - (this.world.height * 0.5) * scale + this.mapView.panY * dpr;
    const tx = (sx - ox) / scale; const ty = (sy - oy) / scale;
    if (tx < 0 || ty < 0 || tx >= this.world.width || ty >= this.world.height) return null;
    return { x: tx * this.world.tileSize, y: ty * this.world.tileSize };
  }

  update(t) {
    this.updateDom();
    this.renderMinimap(t);
    if (this.state.mapOpen) {
      this.resizeMapCanvas();
      this.renderWorldMap(t);
    }
  }

  updateDom() {
    const s = this.state;
    const quest = getActiveQuestSummary(s, this.world);
    const bm = BIOME_META[s.player.biome] ?? BIOME_META[BIOMES.WATER];
    const showHint = s.controlsHintPinned || s.controlsHintTimer > 0;

    this.els.titleOverlay.hidden = s.started;
    this.els.hudRoot.hidden = !s.started || s.hudHidden;
    this.els.mapModal.hidden = !s.mapOpen;
    this.els.pauseModal.hidden = !s.paused;
    this.els.victoryModal.hidden = !s.victoryShown;
    this.els.controlsStrip.hidden = !showHint;

    const dlgKey = s.activeDialogue ? `${s.activeDialogue.speaker}:${s.activeDialogue.line}:${s.upgrades.aetherSail}:${s.upgrades.mireBoots}` : 'none';
    const key = [
      s.started, s.hudHidden, s.mapOpen, s.paused, s.victoryShown, showHint, this.waystoneLogOpen,
      bm.name, quest.title, quest.detail, s.player.sailing, s.skiffRepaired,
      s.litLighthouses.size, s.discoveredLandmarks.size, s.discoveredWaystones.size, s.unlockedShortcuts.size,
      ...RESOURCE_ORDER.map((k) => s.inventory[k]), dlgKey,
    ].join('|');
    if (key === this.lastKey) return;
    this.lastKey = key;

    this.els.regionName.textContent = bm.name;
    this.els.regionSub.textContent = bm.subtitle;
    this.els.questTitle.textContent = quest.title;
    this.els.questDetail.textContent = quest.detail;
    this.els.modeBadge.textContent = s.player.sailing ? 'Sailing Skiff' : s.skiffRepaired ? 'On Foot · Skiff Ready' : 'On Foot · Skiff Damaged';
    for (const k of RESOURCE_ORDER) this.els.resCounts[k].textContent = String(s.inventory[k]);

    // Color-coded live requirement chips (e.g. "2/3 Tideglass", illuminates when ready!)
    if (quest.cost) {
      this.els.questChips.hidden = false;
      this.els.questChips.innerHTML = Object.entries(quest.cost).map(([k, req]) => {
        const have = s.inventory[k] ?? 0;
        const met = have >= req;
        return `<span class="req-chip ${met ? 'met' : ''}" style="--chip-col:${RESOURCES[k].color}">
          <span class="chip-dot"></span>${have}/${req} ${RESOURCES[k].name}
        </span>`;
      }).join('');
    } else {
      this.els.questChips.hidden = true;
    }

    this.els.beaconPips.innerHTML = LIGHTHOUSE_SPECS.map((lh) => {
      const lit = s.litLighthouses.has(lh.id);
      return `<span class="beacon-pip ${lit ? 'lit' : ''}" style="--pip-color:${lh.beamColor}" title="${lh.name} (${lh.region})">
        <span class="pip-dot"></span>${lh.name.split(' ')[0]}
      </span>`;
    }).join('');

    if (s.activeDialogue) {
      this.els.dialogueBox.hidden = false;
      this.els.dlgSpeaker.textContent = s.activeDialogue.speaker;
      this.els.dlgRole.textContent = s.activeDialogue.role;
      this.els.dlgLine.textContent = s.activeDialogue.line;
      this.els.dlgTip.textContent = s.activeDialogue.tip;
      if (s.activeDialogue.offersUpgrades) {
        this.els.dlgUpgrades.hidden = false;
        this.els.dlgUpgrades.innerHTML = '';
        for (const up of UPGRADE_SPECS) {
          const owned = s.upgrades[up.id];
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `upgrade-btn ${owned ? 'owned' : ''}`;
          btn.disabled = owned || !canAfford(s.inventory, up.cost);
          btn.textContent = owned ? `${up.name} (Equipped)` : `Craft ${up.name} (${formatCostSummary(up.cost)}) — ${up.description}`;
          btn.addEventListener('click', (e) => { e.stopPropagation(); this.actions.craftUpgrade(up.id); });
          this.els.dlgUpgrades.appendChild(btn);
        }
      } else this.els.dlgUpgrades.hidden = true;
    } else this.els.dialogueBox.hidden = true;

    if (s.mapOpen) this.renderMapSidebar();

    if (s.victoryShown) {
      const m = Math.floor(s.elapsedSec / 60); const sec = Math.floor(s.elapsedSec % 60);
      this.els.victoryStats.innerHTML = `
        <div><span>Voyage Time</span><strong>${m}m ${String(sec).padStart(2, '0')}s</strong></div>
        <div><span>Lighthouses</span><strong>3 / 3 Restored</strong></div>
        <div><span>Landmarks</span><strong>${s.discoveredLandmarks.size} / ${this.world.landmarks.length}</strong></div>
        <div><span>Waystones</span><strong>${s.discoveredWaystones.size} / ${this.world.waystones.length}</strong></div>`;
    }
  }

  renderMapSidebar() {
    const s = this.state;
    const leg = this.els.mapLegend;
    leg.innerHTML = `
      <div class="legend-section">
        <h3>Ancient Lighthouses (${s.litLighthouses.size}/3)</h3>
        ${this.world.lighthouses.map((lh) => {
          const lit = s.litLighthouses.has(lh.id);
          return `<button type="button" class="legend-btn ${lit ? 'done' : ''}" data-lh="${lh.id}" title="Click to set Waypoint">
            <span class="swatch" style="background:${lit ? lh.beamColor : '#5e6b78'}"></span>
            <span><strong>${lh.name}</strong><small>${lit ? 'Restored' : `${lh.region} · ${formatCostSummary(lh.cost)}`}</small></span>
          </button>`;
        }).join('')}
      </div>
      <div class="legend-section">
        <h3>Chart Symbols &amp; Regions</h3>
        ${[BIOMES.SETTLEMENT, BIOMES.COAST, BIOMES.WOODS, BIOMES.FEN, BIOMES.CRAGS].map((b) =>
          `<div class="legend-row compact"><span class="swatch" style="background:${BIOME_META[b].mapColor}"></span><span>${BIOME_META[b].name}</span></div>`
        ).join('')}
        <div class="symbol-grid">
          <span><i class="sym sym-player"></i>You</span>
          <span><i class="sym sym-skiff"></i>Skiff</span>
          <span><i class="sym sym-dock"></i>Dock</span>
          <span><i class="sym sym-ws"></i>Waystone</span>
        </div>
      </div>
      <div class="legend-section">
        <h3>Expedition Log</h3>
        <p class="legend-stat">Landmarks: <strong>${s.discoveredLandmarks.size}/${this.world.landmarks.length}</strong> · Shortcuts: <strong>${s.unlockedShortcuts.size}/${this.world.shortcuts.length}</strong></p>
        <button type="button" id="btn-toggle-ws-log" class="hud-btn" style="width:100%;margin-top:4px;">
          Waystone Lore (${s.discoveredWaystones.size}/${this.world.waystones.length}) ${this.waystoneLogOpen ? '▲' : '▼'}
        </button>
        ${this.waystoneLogOpen ? `<div class="ws-log">${
          this.world.waystones.filter((w) => s.discoveredWaystones.has(w.id)).map((w) =>
            `<div class="ws-entry"><strong>${w.name}</strong><p>${w.text}</p></div>`
          ).join('') || '<p class="legend-hint">Attune ancient Waystones across the islands to archive their inscriptions.</p>'
        }</div>` : '<p class="legend-hint">Click any lighthouse above or anywhere on the chart to set a golden Waypoint.</p>'}
      </div>`;

    leg.querySelectorAll('[data-lh]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const lh = this.world.lighthouses.find((item) => item.id === btn.dataset.lh);
        if (lh) s.waypoint = { x: lh.x, y: lh.y, label: lh.name };
      });
    });
    const wsBtn = document.getElementById('btn-toggle-ws-log');
    if (wsBtn) wsBtn.addEventListener('click', (e) => { e.stopPropagation(); this.waystoneLogOpen = !this.waystoneLogOpen; this.lastKey = ''; this.updateDom(); });
  }

  renderMinimap(t) {
    const ctx = this.miniCtx; const cw = this.els.minimap.width; const ch = this.els.minimap.height;
    const scale = cw / this.world.width;
    ctx.clearRect(0, 0, cw, ch);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.mapBase, 0, 0, cw, ch);

    const sd = this.world.sundial;
    for (const lh of this.world.lighthouses) {
      if (!this.state.litLighthouses.has(lh.id)) continue;
      ctx.strokeStyle = lh.beamColor; ctx.globalAlpha = 0.7; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(lh.tx * scale, lh.ty * scale); ctx.lineTo(sd.tx * scale, sd.ty * scale); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#e8b954';
    for (const d of this.world.docks) ctx.fillRect(d.tx * scale - 1.5, d.ty * scale - 1.5, 3, 3);
    for (const lh of this.world.lighthouses) {
      const lit = this.state.litLighthouses.has(lh.id);
      ctx.fillStyle = lit ? lh.beamColor : '#ffcf73';
      ctx.beginPath(); ctx.arc(lh.tx * scale, lh.ty * scale, lit ? 4.2 : 3.4, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#0c151f'; ctx.lineWidth = 1.2; ctx.stroke();
    }
    if (this.state.waypoint) {
      ctx.strokeStyle = '#ffe378'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc((this.state.waypoint.x / this.world.tileSize) * scale, (this.state.waypoint.y / this.world.tileSize) * scale, 4.5 + Math.sin(t * 5) * 1.2, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = '#8efcf2';
    ctx.fillRect((this.state.skiff.x / this.world.tileSize) * scale - 2, (this.state.skiff.y / this.world.tileSize) * scale - 2, 4, 4);
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc((this.state.player.x / this.world.tileSize) * scale, (this.state.player.y / this.world.tileSize) * scale, 3.6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#0d2236'; ctx.lineWidth = 1.5; ctx.stroke();

    // Subtle 'N' compass badge on top-center rim of minimap
    ctx.fillStyle = 'rgba(10,18,28,0.78)'; ctx.fillRect(cw * 0.5 - 8, 2, 16, 13);
    ctx.fillStyle = '#f2cf83'; ctx.font = '700 10px Georgia, serif'; ctx.textAlign = 'center'; ctx.fillText('N', cw * 0.5, 12);
  }

  renderWorldMap(t) {
    const mc = this.els.mapCanvas; const ctx = this.mapCtx;
    const cw = mc.width; const ch = mc.height;
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    ctx.fillStyle = '#0f2f47'; ctx.fillRect(0, 0, cw, ch);
    ctx.strokeStyle = 'rgba(200,170,115,0.14)'; ctx.lineWidth = dpr;
    for (let x = 40 * dpr; x < cw; x += 64 * dpr) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ch); ctx.stroke(); }
    for (let y = 40 * dpr; y < ch; y += 64 * dpr) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(cw, y); ctx.stroke(); }

    const scale = (Math.min(cw, ch) / this.world.width) * this.mapView.zoom;
    const ox = cw * 0.5 - (this.world.width * 0.5) * scale + this.mapView.panX * dpr;
    const oy = ch * 0.5 - (this.world.height * 0.5) * scale + this.mapView.panY * dpr;

    ctx.save(); ctx.translate(ox, oy);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.mapBase, 0, 0, this.world.width * scale, this.world.height * scale);

    // Sea lanes connecting docks across Aether Bay
    ctx.strokeStyle = 'rgba(155,240,232,0.42)'; ctx.lineWidth = 1.5 * dpr; ctx.setLineDash([5 * dpr, 5 * dpr]);
    for (const [a, b] of [[0, 3], [3, 1], [3, 2], [3, 4], [3, 5], [4, 5]]) {
      const da = this.world.docks[a]; const db = this.world.docks[b];
      ctx.beginPath(); ctx.moveTo(da.waterTx * scale, da.waterTy * scale); ctx.lineTo(db.waterTx * scale, db.waterTy * scale); ctx.stroke();
    }
    ctx.setLineDash([]);

    const sd = this.world.sundial;
    for (const lh of this.world.lighthouses) {
      if (!this.state.litLighthouses.has(lh.id)) continue;
      ctx.strokeStyle = lh.beamColor; ctx.lineWidth = 2.6 * dpr;
      ctx.beginPath(); ctx.moveTo(lh.tx * scale, lh.ty * scale); ctx.lineTo(sd.tx * scale, sd.ty * scale); ctx.stroke();
    }

    // Docks with subtle dock names when zoomed or clear pins
    ctx.font = `600 ${9 * dpr}px "Segoe UI", system-ui, sans-serif`; ctx.textAlign = 'center';
    for (const d of this.world.docks) {
      const dx = d.tx * scale; const dy = d.ty * scale;
      ctx.fillStyle = '#f2c76e'; ctx.fillRect(dx - 3.5 * dpr, dy - 3.5 * dpr, 7 * dpr, 7 * dpr);
      ctx.strokeStyle = '#12202d'; ctx.lineWidth = 1.2 * dpr; ctx.strokeRect(dx - 3.5 * dpr, dy - 3.5 * dpr, 7 * dpr, 7 * dpr);
      if (this.mapView.zoom >= 1.25) {
        ctx.fillStyle = 'rgba(10,18,28,0.82)';
        const tw = ctx.measureText(d.name).width + 6 * dpr;
        ctx.fillRect(dx - tw * 0.5, dy + 6 * dpr, tw, 12 * dpr);
        ctx.fillStyle = '#f5d896'; ctx.fillText(d.name, dx, dy + 15 * dpr);
      }
    }

    for (const ws of this.world.waystones) {
      const found = this.state.discoveredWaystones.has(ws.id);
      const wx = ws.tx * scale; const wy = ws.ty * scale;
      ctx.fillStyle = found ? '#ffe68a' : 'rgba(130,235,224,0.7)';
      ctx.beginPath(); ctx.moveTo(wx, wy - 5 * dpr); ctx.lineTo(wx + 4 * dpr, wy); ctx.lineTo(wx, wy + 5 * dpr); ctx.lineTo(wx - 4 * dpr, wy); ctx.closePath(); ctx.fill();
    }

    // 5 Region labels (including Shatterglass Coast!)
    ctx.font = `600 ${10.5 * dpr}px Georgia, serif`; ctx.textAlign = 'center';
    for (const lm of this.world.landmarks) {
      if (!lm.major || lm.id.includes('tidecall') || lm.id.includes('heartwood') || lm.id.includes('skycrown')) continue;
      const lx = lm.tx * scale; const ly = lm.ty * scale;
      const tw = ctx.measureText(lm.name).width + 12 * dpr;
      ctx.fillStyle = 'rgba(10,18,28,0.8)'; ctx.beginPath(); ctx.roundRect(lx - tw * 0.5, ly + 5 * dpr, tw, 16 * dpr, 4 * dpr); ctx.fill();
      ctx.fillStyle = '#f2e8d2'; ctx.fillText(lm.name, lx, ly + 16.5 * dpr);
    }

    // 3 Lighthouses with rounded labels
    ctx.font = `700 ${11 * dpr}px "Segoe UI", system-ui, sans-serif`;
    for (const lh of this.world.lighthouses) {
      const lit = this.state.litLighthouses.has(lh.id);
      const lx = lh.tx * scale; const ly = lh.ty * scale;
      ctx.fillStyle = lit ? lh.beamColor : '#ffcf73';
      ctx.beginPath(); ctx.arc(lx, ly, 7.5 * dpr, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#0e1b27'; ctx.lineWidth = 2 * dpr; ctx.stroke();
      const tw = ctx.measureText(lh.name).width + 12 * dpr;
      ctx.fillStyle = 'rgba(10,18,28,0.88)'; ctx.beginPath(); ctx.roundRect(lx - tw * 0.5, ly - 26 * dpr, tw, 16 * dpr, 4 * dpr); ctx.fill();
      ctx.fillStyle = lit ? lh.beamCore : '#f8f0dc'; ctx.fillText(lh.name, lx, ly - 14.5 * dpr);
    }

    if (this.state.waypoint) {
      const wx = (this.state.waypoint.x / this.world.tileSize) * scale;
      const wy = (this.state.waypoint.y / this.world.tileSize) * scale;
      ctx.strokeStyle = '#ffe378'; ctx.lineWidth = 2.4 * dpr;
      ctx.beginPath(); ctx.arc(wx, wy, (9 + Math.sin(t * 5) * 2) * dpr, 0, Math.PI * 2); ctx.stroke();
    }

    // Skiff & Player
    ctx.fillStyle = '#8efcf2';
    ctx.beginPath(); ctx.arc((this.state.skiff.x / this.world.tileSize) * scale, (this.state.skiff.y / this.world.tileSize) * scale, 5 * dpr, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc((this.state.player.x / this.world.tileSize) * scale, (this.state.player.y / this.world.tileSize) * scale, 6.2 * dpr, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#12263a'; ctx.lineWidth = 2.2 * dpr; ctx.stroke();
    ctx.restore();

    // Brass compass rose watermark
    ctx.save(); ctx.translate(44 * dpr, ch - 44 * dpr);
    ctx.strokeStyle = 'rgba(214,174,102,0.58)'; ctx.lineWidth = 1.5 * dpr;
    ctx.beginPath(); ctx.arc(0, 0, 20 * dpr, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#e5c177'; ctx.font = `700 ${11 * dpr}px Georgia, serif`; ctx.textAlign = 'center';
    ctx.fillText('N', 0, -24 * dpr); ctx.fillText('S', 0, 32 * dpr); ctx.fillText('W', -28 * dpr, 4 * dpr); ctx.fillText('E', 28 * dpr, 4 * dpr);
    ctx.restore();
  }
}
