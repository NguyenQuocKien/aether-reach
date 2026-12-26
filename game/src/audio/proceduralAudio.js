/**
 * 100% Procedural Web Audio API engine (zero external audio files or network calls).
 * - Master limiter (-1.5 dBFS / 18:1), LFO-modulated 5-biome ambient + FM birds / fen bubbles
 * - Surface-textured noise footsteps, dynamic Skiff wake & wind-catch swell, scheduled chords
 */

import { BIOMES, SURFACES } from '../data/worldLore.js';

const AUDIO_KEY = 'aether_reach_audio_v1';
const PENTATONIC = [392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];

export class ProceduralAudioEngine {
  constructor(bus) {
    this.bus = bus;
    this.ctx = null; this.master = null; this.sfxGain = null; this.ambientGain = null;
    this.noiseBuffer = null; this.boatGain = null; this.boatFilter = null;
    this.ambientFilter = null; this.muted = false; this.volume = 0.7;
    this.activeVoices = 0; this.lastSfxAt = 0;
    this.currentBiome = BIOMES.SETTLEMENT; this.litCount = 0;
    this.musicTimer = null; this.stepIdx = 0;
    this.loadPrefs();
    this.bindEvents();
  }

  loadPrefs() {
    try {
      const p = JSON.parse(window.localStorage.getItem(AUDIO_KEY) || 'null');
      if (p && typeof p.muted === 'boolean') this.muted = p.muted;
      if (p && typeof p.volume === 'number') this.volume = Math.max(0, Math.min(1, p.volume));
    } catch { /* ignore */ }
  }

  savePrefs() {
    try { window.localStorage.setItem(AUDIO_KEY, JSON.stringify({ muted: this.muted, volume: this.volume })); } catch { /* ignore */ }
  }

  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -1.5; limiter.knee.value = 6; limiter.ratio.value = 18;
      limiter.attack.value = 0.003; limiter.release.value = 0.12;

      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.ambientGain = this.ctx.createGain(); this.ambientGain.gain.value = 0.24;
      this.sfxGain = this.ctx.createGain(); this.sfxGain.gain.value = 0.56;

      this.ambientGain.connect(limiter);
      this.sfxGain.connect(limiter);
      limiter.connect(this.master);
      this.master.connect(this.ctx.destination);

      this.noiseBuffer = this.buildPinkNoise(2.0);
      this.startAmbientLoop();
      this.startBoatNodes();
      this.startMusicPulse();
    }
    if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  buildPinkNoise(sec) {
    const sr = this.ctx.sampleRate; const len = Math.floor(sr * sec);
    const buf = this.ctx.createBuffer(1, len, sr); const d = buf.getChannelData(0);
    let b0 = 0; let b1 = 0; let b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + w * 0.029; b1 = 0.985 * b1 + w * 0.032; b2 = 0.95 * b2 + w * 0.048;
      d[i] = (b0 + b1 + b2 + w * 0.02) * 0.35;
    }
    return buf;
  }

  startAmbientLoop() {
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuffer; src.loop = true;
    const filter = this.ctx.createBiquadFilter(); filter.type = 'bandpass'; filter.frequency.value = 460; filter.Q.value = 0.9;
    // Slow LFO sweeps ambient noise like ocean surf / mountain breeze
    const lfo = this.ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.18;
    const lfoDepth = this.ctx.createGain(); lfoDepth.gain.value = 140;
    lfo.connect(lfoDepth); lfoDepth.connect(filter.frequency);
    const gain = this.ctx.createGain(); gain.gain.value = 0.3;
    src.connect(filter); filter.connect(gain); gain.connect(this.ambientGain);
    src.start(); lfo.start();
    this.ambientFilter = filter;
  }

  startBoatNodes() {
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuffer; src.loop = true;
    const filter = this.ctx.createBiquadFilter(); filter.type = 'bandpass'; filter.frequency.value = 520; filter.Q.value = 1.1;
    const gain = this.ctx.createGain(); gain.gain.value = 0.0001;
    src.connect(filter); filter.connect(gain); gain.connect(this.sfxGain);
    src.start();
    this.boatFilter = filter; this.boatGain = gain;
  }

  startMusicPulse() {
    if (this.musicTimer) clearInterval(this.musicTimer);
    const motifs = {
      [BIOMES.SETTLEMENT]: [261.63, 329.63, 392.0, 523.25],
      [BIOMES.COAST]: [293.66, 392.0, 440.0, 587.33],
      [BIOMES.WOODS]: [220.0, 261.63, 329.63, 392.0],
      [BIOMES.FEN]: [196.0, 246.94, 293.66, 369.99],
      [BIOMES.CRAGS]: [261.63, 392.0, 493.88, 587.33],
      [BIOMES.WATER]: [293.66, 349.23, 440.0, 523.25],
    };
    this.musicTimer = setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
      const chord = motifs[this.currentBiome] ?? motifs[BIOMES.SETTLEMENT];
      const hz = chord[this.stepIdx % chord.length];
      this.stepIdx++;
      this.playTone(hz, 'triangle', 1.0, 0.055, 1300, this.ambientGain, 0);
      if (this.litCount >= 1 && this.stepIdx % 2 === 0) this.playTone(hz * 1.5, 'sine', 1.15, 0.04 + this.litCount * 0.01, 1800, this.ambientGain, 0.14);
      if (this.litCount >= 2 && this.stepIdx % 3 === 0) this.playTone(hz * 2.0, 'sine', 0.75, 0.032, 2300, this.ambientGain, 0.28);
      // Living biome wildlife textures (FM bird chirp in Woods, luminous bubble bloop in Fen)
      if (this.currentBiome === BIOMES.WOODS && this.stepIdx % 3 === 0) {
        this.playChirp(1320 + Math.random() * 420, 1780 + Math.random() * 300, 0.12, 0.035);
      } else if (this.currentBiome === BIOMES.FEN && this.stepIdx % 2 === 0) {
        this.playChirp(260, 480, 0.16, 0.04);
      }
    }, 1550);
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    this.savePrefs();
  }
  toggleMute() { this.setMuted(!this.muted); return this.muted; }
  setVolume(val) {
    this.volume = Math.max(0, Math.min(1, val));
    if (!this.muted && this.master && this.ctx) this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
    this.savePrefs();
  }

  playTone(freq, type, dur, peak, cutoff = 2800, bus = null, delay = 0) {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted || this.activeVoices >= 12) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator(); osc.type = type;
    osc.frequency.setValueAtTime(freq * (1 + (Math.random() - 0.5) * 0.03), t0);
    const flt = this.ctx.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.setValueAtTime(Math.min(3400, cutoff), t0);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(flt); flt.connect(g); g.connect(bus ?? this.sfxGain);
    this.activeVoices++;
    osc.onended = () => { this.activeVoices = Math.max(0, this.activeVoices - 1); osc.disconnect(); flt.disconnect(); g.disconnect(); };
    osc.start(t0); osc.stop(t0 + dur + 0.03);
  }

  playChirp(fStart, fEnd, dur, peak) {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted || this.activeVoices >= 12) return;
    const t0 = this.ctx.currentTime;
    const osc = this.ctx.createOscillator(); osc.type = 'sine';
    osc.frequency.setValueAtTime(fStart, t0);
    osc.frequency.exponentialRampToValueAtTime(fEnd, t0 + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(peak, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(this.ambientGain);
    this.activeVoices++;
    osc.onended = () => { this.activeVoices = Math.max(0, this.activeVoices - 1); osc.disconnect(); g.disconnect(); };
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  }

  playFootstep(surface) {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted || this.activeVoices >= 12) return;
    const nowMs = performance.now();
    if (nowMs - this.lastSfxAt < 65) return;
    this.lastSfxAt = nowMs;

    // Short filtered noise burst for realistic sand/grass/mud/stone crunch
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter(); flt.type = 'bandpass';
    const fMap = { [SURFACES.SAND]: 1100, [SURFACES.GRASS]: 820, [SURFACES.ROAD]: 1450, [SURFACES.BRIDGE]: 620, [SURFACES.DOCK]: 580, [SURFACES.MUD]: 340, [SURFACES.STONE]: 1700 };
    flt.frequency.setValueAtTime(fMap[surface] ?? 900, t0); flt.Q.value = 1.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t0); g.gain.linearRampToValueAtTime(0.085, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.065);
    src.connect(flt); flt.connect(g); g.connect(this.sfxGain);
    this.activeVoices++;
    src.onended = () => { this.activeVoices = Math.max(0, this.activeVoices - 1); src.disconnect(); flt.disconnect(); g.disconnect(); };
    src.start(t0, Math.random() * 1.4, 0.075);
  }

  playLighthouseChord(totalLit) {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    this.litCount = totalLit;
    const notes = [261.63, 329.63, 392.0, 523.25, 659.25];
    notes.forEach((hz, i) => {
      this.playTone(hz, 'triangle', 1.4, 0.13, 2400, this.sfxGain, i * 0.11);
      this.playTone(hz * 0.5, 'sine', 1.6, 0.1, 900, this.sfxGain, i * 0.11);
    });
  }

  bindEvents() {
    this.bus.on('biome:change', ({ biome }) => {
      this.currentBiome = biome;
      if (!this.ambientFilter || !this.ctx) return;
      const map = { [BIOMES.SETTLEMENT]: 460, [BIOMES.COAST]: 660, [BIOMES.WATER]: 600, [BIOMES.WOODS]: 380, [BIOMES.FEN]: 280, [BIOMES.CRAGS]: 920 };
      this.ambientFilter.frequency.setTargetAtTime(map[biome] ?? 460, this.ctx.currentTime, 0.6);
    });
    this.bus.on('player:step', ({ surface }) => this.playFootstep(surface));
    this.bus.on('audio:boatSpeed', ({ speed, inWind }) => {
      if (!this.boatGain || !this.boatFilter || !this.ctx) return;
      const lv = this.muted ? 0 : Math.min(0.28, (speed / 260) * 0.24);
      this.boatGain.gain.setTargetAtTime(Math.max(0.0001, lv), this.ctx.currentTime, 0.08);
      this.boatFilter.frequency.setTargetAtTime(inWind ? 960 : 480 + speed * 1.4, this.ctx.currentTime, 0.12);
    });
    this.bus.on('skiff:windCatch', () => this.playChirp(380, 760, 0.34, 0.1));
    this.bus.on('resource:collect', ({ combo }) => {
      const hz = PENTATONIC[(Math.max(1, combo) - 1) % PENTATONIC.length];
      this.playTone(hz, 'triangle', 0.26, 0.15, 2600);
      this.playTone(hz * 1.5, 'sine', 0.22, 0.075, 3000, this.sfxGain, 0.04);
    });
    this.bus.on('landmark:discover', () => {
      this.playTone(440, 'sine', 0.4, 0.11, 2200, this.sfxGain, 0);
      this.playTone(659.25, 'triangle', 0.55, 0.1, 2400, this.sfxGain, 0.12);
    });
    this.bus.on('map:open', () => this.playChirp(520, 390, 0.08, 0.06));
    this.bus.on('skiff:repaired', () => this.playLighthouseChord(this.litCount));
    this.bus.on('skiff:board', () => this.playTone(330, 'triangle', 0.2, 0.11, 1400));
    this.bus.on('skiff:disembark', () => this.playTone(262, 'triangle', 0.18, 0.1, 1200));
    this.bus.on('skiff:summon', () => { this.playTone(587.33, 'sine', 0.45, 0.13, 2400); this.playTone(783.99, 'sine', 0.5, 0.1, 2400, this.sfxGain, 0.12); });
    this.bus.on('dialogue:open', () => this.playTone(349.23, 'sine', 0.1, 0.07, 1200));
    this.bus.on('waystone:attune', () => { this.playTone(523.25, 'sine', 0.45, 0.13, 2400); this.playTone(659.25, 'triangle', 0.55, 0.11, 2400, this.sfxGain, 0.13); });
    this.bus.on('shortcut:unlock', () => { this.playTone(293.66, 'triangle', 0.35, 0.13, 1600); this.playTone(440.0, 'triangle', 0.4, 0.13, 2000, this.sfxGain, 0.13); });
    this.bus.on('lighthouse:channelStart', () => this.playTone(220.0, 'sine', 0.9, 0.1, 1000));
    this.bus.on('lighthouse:lit', ({ totalLit }) => this.playLighthouseChord(totalLit));
    this.bus.on('upgrade:craft', () => { this.playTone(440, 'triangle', 0.28, 0.13, 2200); this.playTone(659.25, 'triangle', 0.35, 0.13, 2400, this.sfxGain, 0.11); });
    this.bus.on('ui:deny', () => this.playTone(170, 'triangle', 0.16, 0.09, 700));
  }
}
