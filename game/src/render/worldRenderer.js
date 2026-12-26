/**
 * Commercial Stylized Fantasy 3D WebGL2 Renderer + transparent 2D HUD Projection Overlay
 * for Aether Reach — The Last Wayfinder.
 * Pipeline:
 *   Pass 0: 2048x2048 Texel-Snapped Directional Sun Shadow Map (PCF soft shadows)
 *   Pass 1: 3-Stop Fantasy Sky Dome + Sun Corona + Backlit Clouds
 *   Pass 2: Opaque 3D World (Baked AO Terrain, Ruins, Diverse Trees, Multi-Part Animated Hero & Skiff,
 *           3 Fantasy Lighthouses + Spinning Astrolabe Rings, Flapping Seagulls & Fluffy Clouds)
 *   Pass 3: Rich Fantasy Ocean Shader (#082F49 -> #075985 -> #0891B2 -> #22D3EE, caustics & V-wake)
 *   Pass 4: Translucent Volumetric Lighthouse Shafts, Waterfalls, Sky Convergence Arcs, Fireflies & Smoke
 *   Pass 5: Crisp 2D Projected Prompts, Floating Texts, Compass & Region Banner
 */

import { BIOMES } from '../data/worldLore.js';
import { getActiveQuestSummary } from '../core/gameState.js';
import {
  mat4Identity, mat4Invert, mat4LookAt, mat4Mul, mat4Ortho, mat4Perspective, mat4TRS,
  projectPoint3D, unprojectScreenRay,
} from './webgl3dMath.js';
import {
  compileShaderProgram, FX_FS, FX_VS, OCEAN_FS, OCEAN_VS, SHADOW_FS, SHADOW_VS,
  SKY_FS, SKY_VS, WORLD_FS, WORLD_VS,
} from './webgl3dShaders.js';
import {
  buildDynamicMeshLibrary, buildOceanMeshData, buildSmoothHeightfield,
  buildStaticPropsMesh, buildTerrainMeshData, buildVolumetricBeamData, hexRgb,
  sampleHeight3D, WATERFALL_SPOTS,
} from './meshFactory3d.js';

const IDENTITY = mat4Identity();
const UNIT_SCALE = 1 / 32;
const SHADOW_SIZE = 2048;

// Rich warm-vs-cool Fantasy Lighting & Sky Presets (0/3 Dawn -> 1/3 Wind-Waker Azure -> 2/3 Firewatch Amber -> 3/3 Royal Sunset!)
const ATMOSPHERE = [
  {
    zenith: hexRgb('#123B7A'), midSky: hexRgb('#3A84C8'), horizon: hexRgb('#F5C07A'),
    fog: hexRgb('#7CA8CA'), fogSun: hexRgb('#F6BE78'),
    sun: [1.15, 0.96, 0.72], skyAmb: hexRgb('#4C7BB0'), shadowTint: hexRgb('#1E2D52'),
    fogDensity: 0.0056, sunDir: [0.58, 0.44, -0.68],
  },
  {
    zenith: hexRgb('#0A4A99'), midSky: hexRgb('#2A8FE6'), horizon: hexRgb('#9BE8FA'),
    fog: hexRgb('#69B8DC'), fogSun: hexRgb('#FFEBB3'),
    sun: [1.20, 1.06, 0.84], skyAmb: hexRgb('#4C8BC8'), shadowTint: hexRgb('#19335E'),
    fogDensity: 0.0048, sunDir: [0.54, 0.54, -0.64],
  },
  {
    zenith: hexRgb('#183673'), midSky: hexRgb('#C26B64'), horizon: hexRgb('#F7A44C'),
    fog: hexRgb('#8B7D9E'), fogSun: hexRgb('#F9A24B'),
    sun: [1.28, 0.92, 0.56], skyAmb: hexRgb('#5C6C9C'), shadowTint: hexRgb('#25204A'),
    fogDensity: 0.0046, sunDir: [0.68, 0.36, -0.63],
  },
  {
    // Exact Royal Sunset palette (#2E1F6B -> #C81E68 -> #F97316 -> #FDE047) with glowing sun over eastern bay!
    zenith: hexRgb('#2E1F6B'), midSky: hexRgb('#C81E68'), horizon: hexRgb('#F97316'),
    fog: hexRgb('#7D486E'), fogSun: hexRgb('#FB923C'),
    sun: [1.38, 0.88, 0.44], skyAmb: hexRgb('#6E5088'), shadowTint: hexRgb('#21174A'),
    fogDensity: 0.0042, sunDir: [0.91, 0.21, 0.36],
  },
];

function lerp3(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export class WorldRenderer {
  constructor(canvas, overlayCanvas, world) {
    this.canvas = canvas;
    this.overlayCanvas = overlayCanvas;
    this.octx = overlayCanvas.getContext('2d');
    this.world = world;
    this.width = 1280;
    this.height = 720;
    this.dpr = 1;

    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 is required for Aether Reach 3D rendering.');
    this.gl = gl;

    this.proj = new Float32Array(16);
    this.view = new Float32Array(16);
    this.viewProj = new Float32Array(16);
    this.invViewProj = new Float32Array(16);
    this.lightProj = new Float32Array(16);
    this.lightView = new Float32Array(16);
    this.lightViewProj = new Float32Array(16);
    this.modelMat = new Float32Array(16);
    this.partMat = new Float32Array(16);
    this.childMat = new Float32Array(16);
    this.camPos = [72, 10, 114];
    this.camTarget = [72, 3, 100];
    this.moodProgress = 0;
    this.prevSkiffAngle = -Math.PI / 2;
    this.smoothedRudder = 0;
    this.fpsSamples = [];

    this._initShaders();
    this._initShadowMap();
    this._initMeshes();
    this._initAtmosphereDecor();
  }

  _initShaders() {
    const gl = this.gl;
    this.shadowProg = compileShaderProgram(gl, SHADOW_VS, SHADOW_FS);
    this.skyProg = compileShaderProgram(gl, SKY_VS, SKY_FS);
    this.worldProg = compileShaderProgram(gl, WORLD_VS, WORLD_FS);
    this.oceanProg = compileShaderProgram(gl, OCEAN_VS, OCEAN_FS);
    this.fxProg = compileShaderProgram(gl, FX_VS, FX_FS);

    const getU = (p, names) => {
      const out = {};
      for (const n of names) out[n] = gl.getUniformLocation(p, n);
      return out;
    };

    this.shadowU = getU(this.shadowProg, ['uLightViewProj', 'uModel']);
    this.skyU = getU(this.skyProg, ['uInvViewProj', 'uCamPos', 'uSunDir', 'uZenithColor', 'uMidSkyColor', 'uHorizonColor', 'uSunColor', 'uTime']);
    this.worldU = getU(this.worldProg, [
      'uViewProj', 'uLightViewProj', 'uModel', 'uCamPos', 'uSunDir', 'uSunColor', 'uSkyAmbient',
      'uShadowTint', 'uFogColor', 'uFogSunColor', 'uFogDensity', 'uTime', 'uShadowMap', 'uBeacons[0]', 'uBeaconColors[0]',
    ]);
    this.oceanU = getU(this.oceanProg, [
      'uViewProj', 'uTime', 'uCamPos', 'uSunDir', 'uSunColor', 'uHorizonColor',
      'uFogColor', 'uFogSunColor', 'uFogDensity', 'uHeightTex', 'uWorldSize', 'uSkiffPos', 'uSkiffDir', 'uSkiffSpeed',
    ]);
    this.fxU = getU(this.fxProg, ['uViewProj', 'uModel', 'uAlphaScale']);
  }

  _initShadowMap() {
    const gl = this.gl;
    this.shadowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, SHADOW_SIZE, SHADOW_SIZE, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.shadowFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  _uploadWorldMesh(floatData, indices = null) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, floatData, gl.STATIC_DRAW);
    const stride = 40;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 24);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 36);
    let ebo = null;
    if (indices) {
      ebo = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    }
    gl.bindVertexArray(null);
    return { vao, vbo, ebo, count: indices ? indices.length : floatData.length / 10, indexed: Boolean(indices) };
  }

  _uploadFxMesh(floatData, dynamic = false) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, floatData, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    const stride = 28;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 12);
    gl.bindVertexArray(null);
    return { vao, vbo, count: floatData.length / 7 };
  }

  _disposeMesh(mesh) {
    if (!mesh) return;
    const gl = this.gl;
    if (mesh.vao) gl.deleteVertexArray(mesh.vao);
    if (mesh.vbo) gl.deleteBuffer(mesh.vbo);
    if (mesh.ebo) gl.deleteBuffer(mesh.ebo);
  }

  _initMeshes() {
    const gl = this.gl;
    this.skyVao = gl.createVertexArray();

    const oceanData = buildOceanMeshData();
    const oVao = gl.createVertexArray();
    gl.bindVertexArray(oVao);
    const oVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, oVbo);
    gl.bufferData(gl.ARRAY_BUFFER, oceanData.verts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    const oEbo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, oEbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, oceanData.indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.oceanMesh = { vao: oVao, vbo: oVbo, ebo: oEbo, count: oceanData.indices.length };

    this.heightTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.heightTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const rawLib = buildDynamicMeshLibrary();
    this.lib = {};
    for (const [k, arr] of Object.entries(rawLib)) {
      this.lib[k] = this._uploadWorldMesh(arr);
    }

    this.beamMeshes = {};
    for (const lh of this.world.lighthouses) {
      this.beamMeshes[lh.id] = this._uploadFxMesh(buildVolumetricBeamData(46, 5.6, hexRgb(lh.beamColor)));
    }

    this.fxFloats = new Float32Array(28000 * 7);
    this.fxStream = this._uploadFxMesh(this.fxFloats, true);
    this.rebuildTerrain();
  }

  _initAtmosphereDecor() {
    this.clouds = [];
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + 0.3;
      const r = 24 + (i % 4) * 20;
      this.clouds.push({
        x: 72 + Math.cos(a) * r, y: 24 + (i % 3) * 3.8, z: 68 + Math.sin(a) * r,
        scale: 1.05 + (i % 4) * 0.35, speed: 0.42 + (i % 3) * 0.2, rot: (i * 0.7) % (Math.PI * 2),
      });
    }
    this.gulls = [];
    for (let i = 0; i < 12; i++) {
      this.gulls.push({
        cx: 72 + Math.cos(i * 1.15) * 26, cz: 70 + Math.sin(i * 1.35) * 24,
        radius: 9 + (i % 4) * 4.8, height: 5.8 + (i % 3) * 2.2,
        speed: 0.30 + (i % 3) * 0.11, phase: i * 0.85,
      });
    }
    // Ambient glowing golden fireflies / spores drifting in Woods, Fen & Solhaven
    this.ambientMotes = [];
    const seeds = [
      [35, 72, 16, [0.98, 0.84, 0.28]], // Whisperbough Woods golden pollen/fireflies
      [102, 40, 16, [0.22, 0.94, 0.90]], // Mireglow Fen luminous spores
      [72, 98, 12, [1.0, 0.88, 0.48]],   // Solhaven Quay harbor fireflies
      [34, 30, 12, [0.82, 0.68, 1.0]],   // Windspire Crags arcane dust
    ];
    for (const [cx, cz, count, col] of seeds) {
      for (let i = 0; i < count; i++) {
        this.ambientMotes.push({
          bx: cx + Math.cos(i * 2.3) * (4 + (i % 5) * 2.6),
          bz: cz + Math.sin(i * 1.9) * (4 + (i % 4) * 2.6),
          phase: i * 1.7, col,
        });
      }
    }
  }

  rebuildTerrain() {
    const gl = this.gl;
    this.heightField = buildSmoothHeightfield(this.world);
    const { verts, indices, heightTexBytes } = buildTerrainMeshData(this.world, this.heightField);

    this._disposeMesh(this.terrainMesh);
    this.terrainMesh = this._uploadWorldMesh(verts, indices);

    gl.bindTexture(gl.TEXTURE_2D, this.heightTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, this.world.width, this.world.height, 0, gl.RED, gl.UNSIGNED_BYTE, heightTexBytes);

    this._disposeMesh(this.staticPropsMesh);
    this.staticPropsMesh = this._uploadWorldMesh(buildStaticPropsMesh(this.world, this.heightField));
  }

  setWorld(world) {
    this.world = world;
    this.rebuildTerrain();
  }

  resize(cssWidth, cssHeight, dpr = 1) {
    this.width = Math.max(320, Math.round(cssWidth));
    this.height = Math.max(240, Math.round(cssHeight));
    this.dpr = Math.min(2, dpr);

    const pw = Math.round(this.width * this.dpr);
    const ph = Math.round(this.height * this.dpr);
    this.canvas.width = pw;
    this.canvas.height = ph;
    this.overlayCanvas.width = pw;
    this.overlayCanvas.height = ph;
    this.gl.viewport(0, 0, pw, ph);
    this.octx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  _groundY(ux, uz) {
    return sampleHeight3D(this.heightField, this.world, ux, uz);
  }

  _updateCameraMatrices(state, time) {
    const cam = state.camera;
    const tx = cam.x * UNIT_SCALE;
    const tz = cam.y * UNIT_SCALE;
    const groundY = state.player.sailing && !cam.pan ? 0.15 : Math.max(0.25, this._groundY(tx, tz));

    const yaw = cam.yaw ?? 0;
    const fwdX = Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);

    let horizDist = 14.8;
    let eyeHeight = 7.1;
    let lookLift = 2.45;

    if (!state.started) {
      const demoYaw = Math.sin(time * 0.16) * 0.35;
      const fx = Math.sin(demoYaw);
      const fz = -Math.cos(demoYaw);
      this.camTarget = [72, 2.8, 94];
      this.camPos = [72 - fx * 21, 9.2, 94 - fz * 21];
    } else {
      if (state.player.sailing && !cam.pan) {
        horizDist = 15.2 / Math.max(0.78, cam.zoom || 0.87);
        eyeHeight = 5.6;
        lookLift = 2.05;
      } else if (state.player.biome === BIOMES.CRAGS || cam.pan) {
        horizDist = 18.2;
        eyeHeight = 7.2;
        lookLift = 3.35;
      } else {
        horizDist = 11.4 / Math.max(0.84, cam.zoom || 1.0);
        eyeHeight = 6.3;
        lookLift = 1.75;
      }

      const shakeX = cam.shake > 0 ? Math.sin(time * 52) * cam.shake * 0.04 : 0;
      const shakeY = cam.shake > 0 ? Math.cos(time * 47) * cam.shake * 0.03 : 0;

      const ex = tx - fwdX * horizDist + shakeX;
      const ez = tz - fwdZ * horizDist;
      const eyeTerrain = this._groundY(ex, ez);
      const ey = Math.max(groundY + eyeHeight, eyeTerrain + 2.5) + shakeY;

      this.camTarget = [tx, groundY + lookLift, tz];
      this.camPos = [ex, ey, ez];
    }

    const fovRad = (50 * Math.PI) / 180;
    mat4Perspective(fovRad, this.width / this.height, 0.35, 360, this.proj);
    mat4LookAt(this.camPos, this.camTarget, [0, 1, 0], this.view);
    mat4Mul(this.proj, this.view, this.viewProj);
    mat4Invert(this.viewProj, this.invViewProj);
  }

  _updateLightMatrix(sunDir) {
    // Texel-snapped orthographic directional shadow frustum following camera focus smoothly
    const halfExt = 44;
    const texelStep = (halfExt * 2) / SHADOW_SIZE;
    const cx = Math.round(this.camTarget[0] / texelStep) * texelStep;
    const cy = Math.round(this.camTarget[1] / texelStep) * texelStep;
    const cz = Math.round(this.camTarget[2] / texelStep) * texelStep;
    const len = Math.hypot(sunDir[0], sunDir[1], sunDir[2]) || 1;
    const sx = sunDir[0] / len, sy = sunDir[1] / len, sz = sunDir[2] / len;
    const eye = [cx + sx * 68, cy + sy * 68, cz + sz * 68];
    mat4Ortho(-halfExt, halfExt, -halfExt, halfExt, 4.0, 155.0, this.lightProj);
    mat4LookAt(eye, [cx, cy, cz], [0, 1, 0], this.lightView);
    mat4Mul(this.lightProj, this.lightView, this.lightViewProj);
  }

  screenToWorld(sx, sy) {
    const ray = unprojectScreenRay(sx, sy, this.width, this.height, this.invViewProj, this.camPos);
    const maxT = 160;
    let prevT = 0.5;
    for (let t = 1.5; t <= maxT; t += 1.0) {
      const px = ray.ox + ray.dx * t;
      const py = ray.oy + ray.dy * t;
      const pz = ray.oz + ray.dz * t;
      const surfY = Math.max(0, this._groundY(px, pz));
      if (py - surfY <= 0) {
        let lo = prevT; let hi = t;
        for (let i = 0; i < 6; i++) {
          const mid = (lo + hi) * 0.5;
          const mx = ray.ox + ray.dx * mid;
          const my = ray.oy + ray.dy * mid;
          const mz = ray.oz + ray.dz * mid;
          if (my - Math.max(0, this._groundY(mx, mz)) <= 0) hi = mid;
          else lo = mid;
        }
        const hitT = (lo + hi) * 0.5;
        return {
          x: Math.max(32, Math.min(this.world.pixelWidth - 32, (ray.ox + ray.dx * hitT) * 32)),
          y: Math.max(32, Math.min(this.world.pixelHeight - 32, (ray.oz + ray.dz * hitT) * 32)),
        };
      }
      prevT = t;
    }
    const tPlane = ray.dy < -0.02 ? (0.5 - ray.oy) / ray.dy : 25;
    const clampedT = Math.max(2, Math.min(90, tPlane));
    return {
      x: Math.max(32, Math.min(this.world.pixelWidth - 32, (ray.ox + ray.dx * clampedT) * 32)),
      y: Math.max(32, Math.min(this.world.pixelHeight - 32, (ray.oz + ray.dz * clampedT) * 32)),
    };
  }

  worldToScreen(wx, wy, extraY = 0) {
    const ux = wx * UNIT_SCALE;
    const uz = wy * UNIT_SCALE;
    const uy = Math.max(0.15, this._groundY(ux, uz)) + extraY;
    return projectPoint3D(ux, uy, uz, this.viewProj, this.width, this.height);
  }

  _drawMesh(mesh, modelMat, modelLoc) {
    const gl = this.gl;
    gl.uniformMatrix4fv(modelLoc, false, modelMat);
    gl.bindVertexArray(mesh.vao);
    if (mesh.indexed) gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0);
    else gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  }

  /** Renders all animated & static world geometry (used by both Pass 0 Shadow Map and Pass 2 Color). */
  _renderSceneObjects(state, time, modelLoc, shadowOnly) {
    const gl = this.gl;
    this._drawMesh(this.terrainMesh, IDENTITY, modelLoc);
    this._drawMesh(this.staticPropsMesh, IDENTITY, modelLoc);

    // 1. Three Fantasy Ancient Lighthouses + Spinning Celestial Astrolabe Rings
    for (let i = 0; i < this.world.lighthouses.length; i++) {
      const lh = this.world.lighthouses[i];
      const lx = lh.tx + 0.5; const lz = lh.ty + 0.5;
      const ly = this._groundY(lx, lz);
      const lit = state.litLighthouses.has(lh.id);
      mat4TRS(lx, ly, lz, 0, 1, 1, 1, 0, 0, this.modelMat);
      this._drawMesh(this.lib[`lh_${lh.id}_${lit ? 'on' : 'off'}`], this.modelMat, modelLoc);
      if (lit && !shadowOnly) {
        mat4TRS(lx, ly + 8.85, lz, time * 0.75 + i, 1, 1, 1, Math.sin(time * 0.6 + i) * 0.25, 0, this.modelMat);
        this._drawMesh(this.lib[`lh_ring_${lh.id}`], this.modelMat, modelLoc);
      }
    }

    // 2. Waystones & Locked Shortcut Plinths
    for (const ws of this.world.waystones) {
      const wx = ws.x * UNIT_SCALE; const wz = ws.y * UNIT_SCALE;
      mat4TRS(wx, this._groundY(wx, wz), wz, 0, 1, 1, 1, 0, 0, this.modelMat);
      this._drawMesh(this.lib[state.discoveredWaystones.has(ws.id) ? 'waystone_on' : 'waystone_off'], this.modelMat, modelLoc);
    }
    for (const sc of this.world.shortcuts) {
      if (sc.unlocked) continue;
      const sx = sc.x * UNIT_SCALE; const sz = sc.y * UNIT_SCALE;
      mat4TRS(sx, Math.max(0.25, this._groundY(sx, sz)), sz, time * 0.4, 1, 1, 1, 0, 0, this.modelMat);
      this._drawMesh(this.lib.shortcut_plinth, this.modelMat, modelLoc);
    }

    // 3. Glowing Resource Crystals (skip shadows on tiny crystals for extra crispness & speed)
    if (!shadowOnly) {
      for (let i = 0; i < this.world.resourceNodes.length; i++) {
        const rn = this.world.resourceNodes[i];
        if (rn.collected) continue;
        const rx = rn.x * UNIT_SCALE; const rz = rn.y * UNIT_SCALE;
        const bob = Math.sin(time * 2.5 + i * 1.1) * 0.14;
        const ry = rn.floating ? 0.24 + bob : this._groundY(rx, rz) + 0.14 + bob;
        const mesh = this.lib[`res_${rn.type}`];
        if (!mesh) continue;
        mat4TRS(rx, ry, rz, time * 0.95 + i * 0.7, 1.08, 1.08, 1.08, 0, 0, this.modelMat);
        this._drawMesh(mesh, this.modelMat, modelLoc);
      }
    }

    // 4. Expressive Fantasy NPCs
    for (let i = 0; i < this.world.npcs.length; i++) {
      const npc = this.world.npcs[i];
      const nx = npc.x * UNIT_SCALE; const nz = npc.y * UNIT_SCALE;
      const ny = this._groundY(nx, nz);
      const rotY = -Math.atan2(state.player.y - npc.y, state.player.x - npc.x);
      mat4TRS(nx, ny + Math.sin(time * 2.2 + i) * 0.03, nz, rotY, 1.05, 1.05, 1.05, 0, 0, this.modelMat);
      this._drawMesh(this.lib[`npc_${npc.id}`] ?? this.lib.npc_maren, this.modelMat, modelLoc);
    }

    // 5. Sculpted Wind-Waker Skiff with Animated Sail Swell, Steering Rudder & Waving Pennant!
    const skX = state.skiff.x * UNIT_SCALE;
    const skZ = state.skiff.y * UNIT_SCALE;
    const skWave = Math.sin(skX * 0.36 + time * 1.55 + skZ * 0.16) * 0.12 + Math.cos(skZ * 0.44 - time * 1.2) * 0.08;
    const skSpd = Math.hypot(state.skiff.vx, state.skiff.vy);
    const spdNorm = Math.min(1, skSpd / 260);
    const skPitch = Math.sin(time * 2.6) * 0.04 + spdNorm * 0.06;
    const skRoll = Math.cos(time * 2.1) * 0.055 + this.smoothedRudder * 0.18;

    mat4TRS(skX, 0.14 + skWave, skZ, -state.skiff.angle, 1.12, 1.12, 1.12, skRoll, skPitch, this.modelMat);
    this._drawMesh(state.skiffRepaired ? this.lib.skiff_ready : this.lib.skiff_broken, this.modelMat, modelLoc);

    // Animated Rudder turning smoothly with steering
    mat4TRS(-1.52, 0.30, 0, this.smoothedRudder * 0.65, 1, 1, 1, 0, 0, this.partMat);
    mat4Mul(this.modelMat, this.partMat, this.childMat);
    this._drawMesh(this.lib.skiff_rudder, this.childMat, modelLoc);

    if (state.skiffRepaired) {
      // Animated billowing sail puffing with speed & breeze
      const puff = 1.0 + spdNorm * 0.24 + Math.sin(time * 3.4) * 0.045;
      mat4TRS(0.26, 0.92, 0, 0, puff, 1.0, 1.0, 0, 0, this.partMat);
      mat4Mul(this.modelMat, this.partMat, this.childMat);
      this._drawMesh(state.upgrades.aetherSail ? this.lib.skiff_sail_aether : this.lib.skiff_sail_ready, this.childMat, modelLoc);

      // Fluttering crimson-gold pennant at masthead
      const waveY = Math.sin(time * 10.5) * (0.20 + spdNorm * 0.22);
      mat4TRS(0.26, 3.60, 0, waveY, 1, 1, 1, 0, 0, this.partMat);
      mat4Mul(this.modelMat, this.partMat, this.childMat);
      this._drawMesh(this.lib.skiff_pennant, this.childMat, modelLoc);
    }

    // 6. Multi-Part Animated Wayfinder Hero (stride legs, fluttering scarf/cape & swaying glowing staff!)
    const px = state.player.sailing ? skX - Math.cos(state.skiff.angle) * 0.56 : state.player.x * UNIT_SCALE;
    const pz = state.player.sailing ? skZ - Math.sin(state.skiff.angle) * 0.56 : state.player.y * UNIT_SCALE;
    const py = state.player.sailing ? 0.50 + skWave : this._groundY(px, pz);
    const pSpd = state.player.sailing ? 0 : Math.hypot(state.player.vx, state.player.vy);
    const walkNorm = Math.min(1, pSpd / 190);
    const stride = walkNorm > 0.08 ? Math.sin(state.player.stepPhase * Math.PI * 2) * 0.52 * walkNorm : 0;
    const strideBob = walkNorm > 0.08 ? Math.abs(Math.sin(state.player.stepPhase * Math.PI)) * 0.16 * walkNorm : Math.sin(time * 2.5) * 0.025;
    const pScale = state.player.sailing ? 0.98 : 1.18;
    const pRotY = state.player.sailing ? -state.skiff.angle : -state.player.facing;
    const pLean = state.player.sailing ? skPitch * 0.4 : -walkNorm * 0.10;

    mat4TRS(px, py + strideBob, pz, pRotY, pScale, pScale, pScale, state.player.sailing ? skRoll * 0.45 : 0, pLean, this.modelMat);
    this._drawMesh(this.lib.wayfinder_body, this.modelMat, modelLoc);

    // Animated Left & Right Boots/Legs
    mat4TRS(0.05, 0.36, -0.15, 0, 1, 1, 1, 0, stride, this.partMat);
    mat4Mul(this.modelMat, this.partMat, this.childMat);
    this._drawMesh(this.lib.wayfinder_leg, this.childMat, modelLoc);
    mat4TRS(0.05, 0.36, 0.15, 0, 1, 1, 1, 0, -stride, this.partMat);
    mat4Mul(this.modelMat, this.partMat, this.childMat);
    this._drawMesh(this.lib.wayfinder_leg, this.childMat, modelLoc);

    // Animated Fluttering Scarf & Cloak Tail
    const capeLift = -0.10 - (state.player.sailing ? spdNorm * 0.35 : walkNorm * 0.30) + Math.sin(time * 8.0) * 0.12;
    mat4TRS(-0.26, 1.12, 0, Math.sin(time * 6.0) * 0.14, 1, 1, 1, 0, capeLift, this.partMat);
    mat4Mul(this.modelMat, this.partMat, this.childMat);
    this._drawMesh(this.lib.wayfinder_cape, this.childMat, modelLoc);

    // Animated Glowing Wayfinder Staff
    mat4TRS(0.24, 1.00, 0.48, 0, 1, 1, 1, 0, -0.06 + stride * 0.25, this.partMat);
    mat4Mul(this.modelMat, this.partMat, this.childMat);
    this._drawMesh(this.lib.wayfinder_staff, this.childMat, modelLoc);

    // 7. Fluffy Drifting 3D Sky Clouds & Animated Flapping Seagulls (color pass only)
    if (!shadowOnly) {
      gl.disable(gl.CULL_FACE);
      for (const cl of this.clouds) {
        const cx = ((cl.x + time * cl.speed) % 184) - 20;
        mat4TRS(cx, cl.y, cl.z, cl.rot, cl.scale, cl.scale * 0.85, cl.scale, 0, 0, this.modelMat);
        this._drawMesh(this.lib.cloud, this.modelMat, modelLoc);
      }
      for (const g of this.gulls) {
        const a = time * g.speed + g.phase;
        const gx = g.cx + Math.cos(a) * g.radius;
        const gz = g.cz + Math.sin(a) * g.radius;
        const gy = g.height + Math.sin(time * 2.4 + g.phase) * 0.45;
        const heading = Math.atan2(Math.cos(a), -Math.sin(a));
        const flap = Math.sin(time * 7.5 + g.phase * 2.0) * 0.48;
        mat4TRS(gx, gy, gz, -heading, 1.1, 1.1, 1.1, 0.22, 0, this.modelMat);
        this._drawMesh(this.lib.gull_body, this.modelMat, modelLoc);
        mat4TRS(0, 0.04, 0.06, 0, 1, 1, 1, flap, 0, this.partMat);
        mat4Mul(this.modelMat, this.partMat, this.childMat);
        this._drawMesh(this.lib.gull_wing_l, this.childMat, modelLoc);
        mat4TRS(0, 0.04, -0.06, 0, 1, 1, 1, -flap, 0, this.partMat);
        mat4Mul(this.modelMat, this.partMat, this.childMat);
        this._drawMesh(this.lib.gull_wing_r, this.childMat, modelLoc);
      }
    }
  }

  _buildDynamicFxVertices(state, time) {
    const buf = this.fxFloats;
    let p = 0;
    const maxFloats = buf.length - 48;

    const pushTri = (ax, ay, az, ar, ag, ab, aa, bx, by, bz, br, bg, bb, ba, cx, cy, cz, cr, cg, cb, ca) => {
      if (p > maxFloats) return;
      buf[p++] = ax; buf[p++] = ay; buf[p++] = az; buf[p++] = ar; buf[p++] = ag; buf[p++] = ab; buf[p++] = aa;
      buf[p++] = bx; buf[p++] = by; buf[p++] = bz; buf[p++] = br; buf[p++] = bg; buf[p++] = bb; buf[p++] = ba;
      buf[p++] = cx; buf[p++] = cy; buf[p++] = cz; buf[p++] = cr; buf[p++] = cg; buf[p++] = cb; buf[p++] = ca;
    };

    const pushRing = (cx, cy, cz, rIn, rOut, col, alpha, segs = 14) => {
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
        const ix0 = cx + c0 * rIn, iz0 = cz + s0 * rIn;
        const ox0 = cx + c0 * rOut, oz0 = cz + s0 * rOut;
        const ix1 = cx + c1 * rIn, iz1 = cz + s1 * rIn;
        const ox1 = cx + c1 * rOut, oz1 = cz + s1 * rOut;
        pushTri(ix0, cy, iz0, col[0], col[1], col[2], alpha, ox0, cy, oz0, col[0], col[1], col[2], 0, ox1, cy, oz1, col[0], col[1], col[2], 0);
        pushTri(ix0, cy, iz0, col[0], col[1], col[2], alpha, ox1, cy, oz1, col[0], col[1], col[2], 0, ix1, cy, iz1, col[0], col[1], col[2], alpha);
      }
    };

    const pushRibbon = (pts, halfW, col, alphaStart, alphaMid, alphaEnd) => {
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i]; const b = pts[i + 1];
        const t0 = i / (pts.length - 1); const t1 = (i + 1) / (pts.length - 1);
        const al0 = t0 < 0.5 ? alphaStart + (alphaMid - alphaStart) * (t0 * 2) : alphaMid + (alphaEnd - alphaMid) * ((t0 - 0.5) * 2);
        const al1 = t1 < 0.5 ? alphaStart + (alphaMid - alphaStart) * (t1 * 2) : alphaMid + (alphaEnd - alphaMid) * ((t1 - 0.5) * 2);
        const dx = b[0] - a[0]; const dz = b[2] - a[2];
        const len = Math.hypot(dx, dz) || 1;
        const px = (-dz / len) * halfW; const pz = (dx / len) * halfW;
        pushTri(a[0] - px, a[1], a[2] - pz, col[0], col[1], col[2], al0, a[0] + px, a[1], a[2] + pz, col[0], col[1], col[2], al0, b[0] + px, b[1], b[2] + pz, col[0], col[1], col[2], al1);
        pushTri(a[0] - px, a[1], a[2] - pz, col[0], col[1], col[2], al0, b[0] + px, b[1], b[2] + pz, col[0], col[1], col[2], al1, b[0] - px, b[1], b[2] - pz, col[0], col[1], col[2], al1);
        pushTri(a[0], a[1] - halfW, a[2], col[0], col[1], col[2], al0 * 0.8, a[0], a[1] + halfW, a[2], col[0], col[1], col[2], al0 * 0.8, b[0], b[1] + halfW, b[2], col[0], col[1], col[2], al1 * 0.8);
        pushTri(a[0], a[1] - halfW, a[2], col[0], col[1], col[2], al0 * 0.8, b[0], b[1] + halfW, b[2], col[0], col[1], col[2], al1 * 0.8, b[0], b[1] - halfW, b[2], col[0], col[1], col[2], al1 * 0.8);
      }
    };

    const pushDiamond = (px, py, pz, s, c, al) => {
      pushTri(px, py + s, pz, c[0], c[1], c[2], al, px - s, py, pz, c[0], c[1], c[2], al, px + s, py, pz, c[0], c[1], c[2], al);
      pushTri(px, py - s, pz, c[0], c[1], c[2], al, px + s, py, pz, c[0], c[1], c[2], al, px - s, py, pz, c[0], c[1], c[2], al);
      pushTri(px, py + s, pz, c[0], c[1], c[2], al, px, py, pz - s, c[0], c[1], c[2], al, px, py, pz + s, c[0], c[1], c[2], al);
    };

    // 1. Parabolic 3D Sky Convergence Arcs from restored Lighthouses to Solhaven Sundial
    const sdX = this.world.sundial.x * UNIT_SCALE;
    const sdZ = this.world.sundial.y * UNIT_SCALE;
    const sdY = this._groundY(sdX, sdZ) + 2.3;
    for (const lh of this.world.lighthouses) {
      if (!state.litLighthouses.has(lh.id)) continue;
      const lx = lh.tx + 0.5; const lz = lh.ty + 0.5;
      const ly = this._groundY(lx, lz) + 8.9;
      const rgb = hexRgb(lh.beamCore);
      const pts = [];
      const steps = 22;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const arc = Math.sin(t * Math.PI) * 14.5;
        const pulse = Math.sin(t * 14 - time * 4.5) * 0.22;
        pts.push([lx + (sdX - lx) * t, ly + (sdY - ly) * t + arc + pulse, lz + (sdZ - lz) * t]);
      }
      pushRibbon(pts, 0.42, rgb, 0.58, 0.34, 0.60);
      pushRibbon(pts, 0.14, [1, 0.97, 0.88], 0.68, 0.44, 0.68);
    }

    // 2. Animated 3D Cascading Cliff Waterfalls + Rising Foam Mist Pools!
    for (let wi = 0; wi < WATERFALL_SPOTS.length; wi++) {
      const wf = WATERFALL_SPOTS[wi];
      const pts = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8;
        const x = wf.x1 + (wf.x2 - wf.x1) * t;
        const z = wf.z1 + (wf.z2 - wf.z1) * t;
        const y = Math.max(0.22, this._groundY(x, z) + 0.22 + Math.sin(t * 10 - time * 8 + wi) * 0.08);
        pts.push([x, y, z]);
      }
      pushRibbon(pts, wf.width * 0.45, [0.14, 0.84, 0.94], 0.45, 0.58, 0.28);
      pushRibbon(pts, wf.width * 0.22, [0.92, 0.99, 1.0], 0.55, 0.72, 0.35);
      // Churning waterfall plunge pool mist rings
      const baseY = Math.max(0.24, this._groundY(wf.x2, wf.z2) + 0.18);
      const rPulse = 0.65 + ((time * 1.1 + wi * 0.4) % 1) * 1.45;
      pushRing(wf.x2, baseY, wf.z2, Math.max(0.15, rPulse * 0.45), rPulse, [0.85, 0.98, 1.0], 0.52 * (1 - (rPulse - 0.65) / 1.45), 12);
    }

    // 3. Vertical Golden-Cyan Beacon Pillar at active Sea Chart Waypoint
    if (state.waypoint) {
      const wx = state.waypoint.x * UNIT_SCALE; const wz = state.waypoint.y * UNIT_SCALE;
      const wy = Math.max(0.2, this._groundY(wx, wz));
      const r = 0.55 + Math.sin(time * 4) * 0.1;
      for (let i = 0; i < 6; i++) {
        const a0 = (i / 6) * Math.PI * 2 + time * 0.6;
        const a1 = ((i + 1) / 6) * Math.PI * 2 + time * 0.6;
        const x0 = wx + Math.cos(a0) * r, z0 = wz + Math.sin(a0) * r;
        const x1 = wx + Math.cos(a1) * r, z1 = wz + Math.sin(a1) * r;
        pushTri(x0, wy, z0, 0.98, 0.85, 0.35, 0.55, x1, wy, z1, 0.98, 0.85, 0.35, 0.55, x1, wy + 28, z1, 0.14, 0.83, 0.93, 0.0);
        pushTri(x0, wy, z0, 0.98, 0.85, 0.35, 0.55, x1, wy + 28, z1, 0.14, 0.83, 0.93, 0.0, x0, wy + 28, z0, 0.14, 0.83, 0.93, 0.0);
      }
      pushRing(wx, wy + 0.18, wz, 0.6, 1.8, [0.98, 0.85, 0.35], 0.68, 14);
    }

    // 4. Flowing 3D Aether Wind-Current Ribbons over Aether Bay
    for (const cur of this.world.windCurrents) {
      if (cur.lighthouseId && !state.litLighthouses.has(cur.lighthouseId)) continue;
      const x1 = cur.x1 * UNIT_SCALE; const z1 = cur.y1 * UNIT_SCALE;
      const x2 = cur.x2 * UNIT_SCALE; const z2 = cur.y2 * UNIT_SCALE;
      const dx = x2 - x1; const dz = z2 - z1;
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len; const nz = dx / len;
      for (let lane = -1; lane <= 1; lane += 2) {
        const phase = (time * 0.24 + (lane > 0 ? 0.45 : 0)) % 1;
        const tStart = Math.max(0, phase - 0.28); const tEnd = Math.min(1, phase);
        if (tEnd - tStart < 0.04) continue;
        const pts = [];
        for (let k = 0; k <= 7; k++) {
          const t = tStart + (tEnd - tStart) * (k / 7);
          const wave = Math.sin(t * 12 + time * 2.5 + lane) * 0.65;
          pts.push([x1 + dx * t + nx * (lane * 1.1 + wave), 0.58 + Math.sin(t * 8 + time) * 0.15, z1 + dz * t + nz * (lane * 1.1 + wave)]);
        }
        pushRibbon(pts, 0.28, [0.18, 0.90, 0.96], 0.0, 0.52, 0.0);
      }
    }

    // 5. Ambient Floating Golden Fireflies, Fen Spores & Cottage Chimney Smoke Wisps
    for (const m of this.ambientMotes) {
      const mx = m.bx + Math.sin(time * 0.7 + m.phase) * 1.2;
      const mz = m.bz + Math.cos(time * 0.6 + m.phase) * 1.2;
      const my = Math.max(0.5, this._groundY(mx, mz)) + 1.1 + Math.sin(time * 1.5 + m.phase) * 0.65;
      const pulse = 0.45 + 0.55 * Math.sin(time * 2.8 + m.phase * 2.0);
      pushDiamond(mx, my, mz, 0.14 * pulse, m.col, 0.75 * pulse);
    }
    for (let bi = 0; bi < this.world.buildings.length; bi++) {
      const b = this.world.buildings[bi];
      if (b.kind === 'shipwreck') continue;
      const cx = b.tx + 0.5 + b.w * 0.24; const cz = b.ty + 0.5 - b.h * 0.14;
      const baseY = this._groundY(cx, cz) + (b.kind === 'hall' ? 5.2 : 4.7);
      for (let k = 0; k < 2; k++) {
        const life = (time * 0.35 + bi * 0.27 + k * 0.5) % 1;
        pushDiamond(cx + Math.sin(time + k) * 0.3 + life * 0.9, baseY + life * 2.8, cz - life * 0.4, 0.24 + life * 0.35, [0.95, 0.92, 0.88], (1 - life) * 0.28);
      }
    }

    // 6. Water Ripples, Lighthouse Pulses, Click Path & Dynamic Harvest Particles
    for (const r of state.effects.ripples) {
      const rx = r.x * UNIT_SCALE; const rz = r.y * UNIT_SCALE;
      const rad = r.radius * UNIT_SCALE;
      pushRing(rx, 0.22, rz, Math.max(0.05, rad * 0.72), rad, [0.60, 0.96, 1.0], (r.life / r.maxLife) * 0.52, 14);
    }
    for (const bp of state.effects.beamPulses) {
      const bx = bp.x * UNIT_SCALE; const bz = bp.y * UNIT_SCALE;
      const rad = bp.radius * UNIT_SCALE;
      pushRing(bx, this._groundY(bx, bz) + 2.5, bz, Math.max(0.1, rad - 1.2), rad, hexRgb(bp.color), (bp.life / bp.maxLife) * 0.85, 22);
    }
    for (let i = 0; i < state.player.path.length; i += 2) {
      const pt = state.player.path[i];
      const px = pt.x * UNIT_SCALE; const pz = pt.y * UNIT_SCALE;
      pushRing(px, Math.max(0.25, this._groundY(px, pz) + 0.18), pz, 0.08, 0.36, [0.98, 0.86, 0.36], 0.65, 8);
    }
    for (const pt of state.effects.particles) {
      const px = pt.x * UNIT_SCALE; const pz = pt.y * UNIT_SCALE;
      const age = 1 - pt.life / pt.maxLife;
      const py = Math.max(0.25, this._groundY(px, pz)) + 0.65 + age * 1.9;
      const s = pt.size * 0.07 * (pt.life / pt.maxLife);
      const c = pt.color.startsWith('#') ? hexRgb(pt.color) : [0.98, 0.90, 0.68];
      pushDiamond(px, py, pz, s, c, Math.min(1, (pt.life / pt.maxLife) * 1.15));
    }
    if (state.nearbyPrompt && state.started && !state.mapOpen) {
      const np = state.nearbyPrompt;
      const nx = np.x * UNIT_SCALE; const nz = np.y * UNIT_SCALE;
      const pulse = 1.0 + Math.sin(time * 5.2) * 0.15;
      const col = np.kind === 'lighthouse' ? [0.14, 0.83, 0.93] : [0.98, 0.84, 0.28];
      pushRing(nx, Math.max(0.28, this._groundY(nx, nz) + 0.16), nz, 0.65 * pulse, 1.25 * pulse, col, 0.68, 16);
    }

    return p / 7;
  }

  render(state, time) {
    const gl = this.gl;
    // Track smooth Skiff steering rudder response
    let dAng = state.skiff.angle - this.prevSkiffAngle;
    while (dAng > Math.PI) dAng -= Math.PI * 2;
    while (dAng < -Math.PI) dAng += Math.PI * 2;
    this.prevSkiffAngle = state.skiff.angle;
    this.smoothedRudder += (Math.max(-1, Math.min(1, dAng * 18)) - this.smoothedRudder) * 0.18;

    this._updateCameraMatrices(state, time);

    const targetMood = Math.min(3, state.litLighthouses.size);
    this.moodProgress += (targetMood - this.moodProgress) * 0.035;
    const m0 = Math.floor(this.moodProgress);
    const m1 = Math.min(3, m0 + 1);
    const mt = this.moodProgress - m0;
    const a0 = ATMOSPHERE[m0]; const a1 = ATMOSPHERE[m1];
    const zenith = lerp3(a0.zenith, a1.zenith, mt);
    const midSky = lerp3(a0.midSky, a1.midSky, mt);
    const horizon = lerp3(a0.horizon, a1.horizon, mt);
    const fog = lerp3(a0.fog, a1.fog, mt);
    const fogSun = lerp3(a0.fogSun, a1.fogSun, mt);
    const sunCol = lerp3(a0.sun, a1.sun, mt);
    const skyAmb = lerp3(a0.skyAmb, a1.skyAmb, mt);
    const shadowTint = lerp3(a0.shadowTint, a1.shadowTint, mt);
    const sunDir = lerp3(a0.sunDir, a1.sunDir, mt);
    const fogDensity = a0.fogDensity + (a1.fogDensity - a0.fogDensity) * mt;

    // PASS 0: 2048x2048 Real-Time Directional Sun Shadow Map Pass
    this._updateLightMatrix(sunDir);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.useProgram(this.shadowProg);
    gl.uniformMatrix4fv(this.shadowU.uLightViewProj, false, this.lightViewProj);
    this._renderSceneObjects(state, time, this.shadowU.uModel, true);

    // Restore main viewport & clear
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(fog[0], fog[1], fog[2], 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // PASS 1: 3-Stop Fantasy Sky Dome + Sun Corona + Sunlit Clouds
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.BLEND);
    gl.useProgram(this.skyProg);
    gl.uniformMatrix4fv(this.skyU.uInvViewProj, false, this.invViewProj);
    gl.uniform3fv(this.skyU.uCamPos, this.camPos);
    gl.uniform3fv(this.skyU.uSunDir, sunDir);
    gl.uniform3fv(this.skyU.uZenithColor, zenith);
    gl.uniform3fv(this.skyU.uMidSkyColor, midSky);
    gl.uniform3fv(this.skyU.uHorizonColor, horizon);
    gl.uniform3fv(this.skyU.uSunColor, sunCol);
    gl.uniform1f(this.skyU.uTime, time);
    gl.bindVertexArray(this.skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // PASS 2: Opaque Stylized Fantasy 3D World with PCF Soft Shadows & ACES Filmic Grading
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.useProgram(this.worldProg);
    gl.uniformMatrix4fv(this.worldU.uViewProj, false, this.viewProj);
    gl.uniformMatrix4fv(this.worldU.uLightViewProj, false, this.lightViewProj);
    gl.uniform3fv(this.worldU.uCamPos, this.camPos);
    gl.uniform3fv(this.worldU.uSunDir, sunDir);
    gl.uniform3fv(this.worldU.uSunColor, sunCol);
    gl.uniform3fv(this.worldU.uSkyAmbient, skyAmb);
    gl.uniform3fv(this.worldU.uShadowTint, shadowTint);
    gl.uniform3fv(this.worldU.uFogColor, fog);
    gl.uniform3fv(this.worldU.uFogSunColor, fogSun);
    gl.uniform1f(this.worldU.uFogDensity, fogDensity);
    gl.uniform1f(this.worldU.uTime, time);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.uniform1i(this.worldU.uShadowMap, 1);

    const beaconPosArr = new Float32Array(12);
    const beaconColArr = new Float32Array(9);
    for (let i = 0; i < 3; i++) {
      const lh = this.world.lighthouses[i];
      const lx = lh.tx + 0.5; const lz = lh.ty + 0.5;
      beaconPosArr[i * 4] = lx;
      beaconPosArr[i * 4 + 1] = this._groundY(lx, lz) + 8.9;
      beaconPosArr[i * 4 + 2] = lz;
      beaconPosArr[i * 4 + 3] = state.litLighthouses.has(lh.id) ? 1.0 : 0.0;
      const rgb = hexRgb(lh.beamColor);
      beaconColArr[i * 3] = rgb[0]; beaconColArr[i * 3 + 1] = rgb[1]; beaconColArr[i * 3 + 2] = rgb[2];
    }
    gl.uniform4fv(this.worldU['uBeacons[0]'], beaconPosArr);
    gl.uniform3fv(this.worldU['uBeaconColors[0]'], beaconColArr);
    this._renderSceneObjects(state, time, this.worldU.uModel, false);

    // PASS 3: Rich Fantasy Ocean Shader (#082F49 -> #075985 -> #0891B2 -> #22D3EE) + Soft Glints & V-Wake
    const skX = state.skiff.x * UNIT_SCALE;
    const skZ = state.skiff.y * UNIT_SCALE;
    const skSpd = Math.hypot(state.skiff.vx, state.skiff.vy);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.useProgram(this.oceanProg);
    gl.uniformMatrix4fv(this.oceanU.uViewProj, false, this.viewProj);
    gl.uniform1f(this.oceanU.uTime, time);
    gl.uniform3fv(this.oceanU.uCamPos, this.camPos);
    gl.uniform3fv(this.oceanU.uSunDir, sunDir);
    gl.uniform3fv(this.oceanU.uSunColor, sunCol);
    gl.uniform3fv(this.oceanU.uHorizonColor, horizon);
    gl.uniform3fv(this.oceanU.uFogColor, fog);
    gl.uniform3fv(this.oceanU.uFogSunColor, fogSun);
    gl.uniform1f(this.oceanU.uFogDensity, fogDensity);
    gl.uniform1f(this.oceanU.uWorldSize, this.world.width);
    gl.uniform2f(this.oceanU.uSkiffPos, skX, skZ);
    gl.uniform2f(this.oceanU.uSkiffDir, Math.cos(state.skiff.angle), Math.sin(state.skiff.angle));
    gl.uniform1f(this.oceanU.uSkiffSpeed, skSpd * UNIT_SCALE);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.heightTex);
    gl.uniform1i(this.oceanU.uHeightTex, 0);
    gl.bindVertexArray(this.oceanMesh.vao);
    gl.drawElements(gl.TRIANGLES, this.oceanMesh.count, gl.UNSIGNED_INT, 0);

    // PASS 4: Translucent Volumetric Lighthouse Shafts + Additive Waterfalls, Sky Arcs, Wind Ribbons & Fireflies
    gl.useProgram(this.fxProg);
    gl.uniformMatrix4fv(this.fxU.uViewProj, false, this.viewProj);

    gl.enable(gl.CULL_FACE);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    for (let i = 0; i < this.world.lighthouses.length; i++) {
      const lh = this.world.lighthouses[i];
      if (!state.litLighthouses.has(lh.id)) continue;
      const lx = lh.tx + 0.5; const lz = lh.ty + 0.5;
      const ly = this._groundY(lx, lz) + 8.9;
      const rot = time * 0.48 + i * 2.1;
      const beam = this.beamMeshes[lh.id];
      gl.uniform1f(this.fxU.uAlphaScale, 0.85);
      gl.bindVertexArray(beam.vao);
      mat4TRS(lx, ly, lz, rot, 1, 1, 1, 0, -0.05, this.modelMat);
      gl.uniformMatrix4fv(this.fxU.uModel, false, this.modelMat);
      gl.drawArrays(gl.TRIANGLES, 0, beam.count);
      mat4TRS(lx, ly, lz, rot + Math.PI, 1, 1, 1, 0, -0.05, this.modelMat);
      gl.uniformMatrix4fv(this.fxU.uModel, false, this.modelMat);
      gl.drawArrays(gl.TRIANGLES, 0, beam.count);
    }

    gl.disable(gl.CULL_FACE);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    const fxCount = this._buildDynamicFxVertices(state, time);
    if (fxCount > 0) {
      gl.uniformMatrix4fv(this.fxU.uModel, false, IDENTITY);
      gl.uniform1f(this.fxU.uAlphaScale, 1.0);
      gl.bindVertexArray(this.fxStream.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.fxStream.vbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.fxFloats.subarray(0, fxCount * 7));
      gl.drawArrays(gl.TRIANGLES, 0, fxCount);
    }

    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    // PASS 5: Crisp 2D Projected World Labels, Prompts, Channeling Arc, Compass & Region Banner
    this._renderOverlay2D(state);
  }

  _renderOverlay2D(state) {
    const ctx = this.octx;
    ctx.clearRect(0, 0, this.width, this.height);
    if (!state.started || state.mapOpen || state.hudHidden) return;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 14.5px "Segoe UI", system-ui, sans-serif';
    for (const f of state.effects.floatingTexts) {
      const p = this.worldToScreen(f.x, f.y, 2.3 + (1 - f.life / f.maxLife) * 1.4);
      if (!p.visible) continue;
      ctx.save();
      ctx.globalAlpha = Math.min(1, f.life * 1.6);
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(7, 15, 24, 0.94)';
      ctx.strokeText(f.text, p.x, p.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, p.x, p.y);
      ctx.restore();
    }

    if (state.channeling) {
      const p = this.worldToScreen(state.channeling.x, state.channeling.y, 4.0);
      if (p.visible) {
        ctx.save();
        ctx.beginPath(); ctx.arc(p.x, p.y, 32, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(10, 19, 30, 0.76)'; ctx.fill();
        ctx.beginPath(); ctx.arc(p.x, p.y, 26, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, state.channeling.progress));
        ctx.strokeStyle = '#22D3EE'; ctx.lineWidth = 5; ctx.stroke();
        ctx.font = 'bold 12px "Segoe UI", system-ui, sans-serif';
        ctx.fillStyle = '#ffffff'; ctx.fillText('Restoring...', p.x, p.y + 46);
        ctx.restore();
      }
    }

    if (state.nearbyPrompt && !state.activeDialogue && !state.channeling && !state.victoryShown) {
      const np = state.nearbyPrompt;
      const lift = np.kind === 'lighthouse' ? 4.4 : np.kind === 'npc' ? 2.8 : 2.2;
      const p = this.worldToScreen(np.x, np.y, lift);
      if (p.visible) {
        const px = Math.max(150, Math.min(this.width - 150, p.x));
        const py = Math.max(88, Math.min(this.height - 108, p.y));
        const text = `[${np.keyHint}]  ${np.label}`;
        ctx.save();
        ctx.font = '600 13.5px "Segoe UI", system-ui, sans-serif';
        const tw = ctx.measureText(text).width;
        const bw = tw + 24; const bh = 31;
        ctx.fillStyle = 'rgba(10, 19, 30, 0.90)';
        ctx.strokeStyle = np.affordable === false ? '#F97316' : '#EAB308';
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.roundRect(px - bw / 2, py - bh / 2, bw, bh, 8);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = np.affordable === false ? '#FED7AA' : '#FFF7E4';
        ctx.fillText(text, px, py + 0.5);
        ctx.restore();
      }
    }

    const quest = getActiveQuestSummary(state, this.world);
    const tgt = state.waypoint ?? (state.litLighthouses.size < 3 ? quest.target : null);
    if (tgt && !state.activeDialogue && !state.victoryShown) {
      const distUnits = Math.hypot(tgt.x - state.player.x, tgt.y - state.player.y) * UNIT_SCALE;
      if (distUnits > 10) {
        const p = this.worldToScreen(tgt.x, tgt.y, tgt.cost ? 11.8 : 3.2);
        const onScreen = p.visible && p.x > 80 && p.x < this.width - 80 && p.y > 70 && p.y < this.height - 90;
        let bx; let by;
        if (onScreen) { bx = p.x; by = p.y - 12; }
        else {
          const dx = (tgt.x - state.player.x) * UNIT_SCALE;
          const dz = (tgt.y - state.player.y) * UNIT_SCALE;
          const yaw = state.camera.yaw ?? 0;
          const relX = dx * Math.cos(yaw) + dz * Math.sin(yaw);
          const relFwd = dx * Math.sin(yaw) - dz * Math.cos(yaw);
          const ang = Math.atan2(-relFwd, relX);
          bx = this.width * 0.5 + Math.cos(ang) * Math.min(this.width * 0.38, 420);
          by = Math.max(78, Math.min(this.height - 110, this.height * 0.44 + Math.sin(ang) * 200));
        }
        const label = state.waypoint ? `Waypoint · ${Math.round(distUnits)}m` : `${tgt.name ?? 'Objective'} · ${Math.round(distUnits)}m`;
        ctx.save();
        ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = 'rgba(10, 19, 30, 0.84)';
        ctx.strokeStyle = state.waypoint ? '#EAB308' : '#22D3EE';
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.roundRect(bx - tw / 2 - 12, by - 12, tw + 24, 24, 999);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = state.waypoint ? '#FEF08A' : '#CFFAFE';
        ctx.fillText(label, bx, by + 0.5);
        ctx.restore();
      }
    }

    if (state.regionBanner) {
      const rb = state.regionBanner;
      const alpha = Math.min(Math.min(1, (rb.maxTimer - rb.timer) * 3.5), Math.min(1, rb.timer * 1.8));
      ctx.save();
      ctx.globalAlpha = alpha;
      const cx = this.width * 0.5; const cy = 54;
      ctx.font = 'bold 22px Georgia, serif';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(8, 16, 26, 0.88)';
      ctx.strokeText(rb.title, cx, cy);
      ctx.fillStyle = '#FDE047'; ctx.fillText(rb.title, cx, cy);
      ctx.font = '600 12.5px "Segoe UI", system-ui, sans-serif';
      ctx.strokeText(rb.subtitle, cx, cy + 22);
      ctx.fillStyle = '#CFFAFE'; ctx.fillText(rb.subtitle, cx, cy + 22);
      ctx.restore();
    }
  }
}
