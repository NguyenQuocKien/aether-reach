/**
 * Commercial-grade Stylized Fantasy GLSL ES 3.00 shaders for Aether Reach 3D:
 * 1. SHADOW_PROGRAM — Fast depth-only directional sun shadow map pass (2048x2048)
 * 2. SKY_PROGRAM    — 3-stop fantasy sky dome (zenith -> mid-sky -> glowing horizon), sun disc & sunlit clouds
 * 3. WORLD_PROGRAM  — 3x3 PCF soft shadows, warm-sun vs cool-indigo cel shading, cliff strata, ACES filmic grading
 * 4. OCEAN_PROGRAM  — Rich deep-to-shallow fantasy sea (#082F49 -> #075985 -> #0891B2 -> #22D3EE), soft glints, caustics & V-wake
 * 5. FX_PROGRAM     — Translucent volumetric lighthouse shafts, waterfalls, sky arcs, wind ribbons & ambient motes
 */

export function compileShaderProgram(gl, vsSrc, fsSrc) {
  const vs = gl.createShader(gl.VERTEX_SHADER);
  gl.shaderSource(vs, vsSrc);
  gl.compileShader(vs);
  if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
    throw new Error(`VS compile error: ${gl.getShaderInfoLog(vs)}`);
  }
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  gl.shaderSource(fs, fsSrc);
  gl.compileShader(fs);
  if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
    throw new Error(`FS compile error: ${gl.getShaderInfoLog(fs)}`);
  }
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(`Program link error: ${gl.getProgramInfoLog(prog)}`);
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  return prog;
}

export const SHADOW_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
uniform mat4 uLightViewProj;
uniform mat4 uModel;
void main() {
  gl_Position = uLightViewProj * uModel * vec4(aPos, 1.0);
}`;

export const SHADOW_FS = `#version 300 es
precision highp float;
void main() {}`;

export const SKY_VS = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vUv = POS[gl_VertexID] * 0.5 + 0.5;
  gl_Position = vec4(POS[gl_VertexID], 0.9999, 1.0);
}`;

export const SKY_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform mat4 uInvViewProj;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uZenithColor;
uniform vec3 uMidSkyColor;
uniform vec3 uHorizonColor;
uniform vec3 uSunColor;
uniform float uTime;
out vec4 outColor;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

void main() {
  vec4 clip = vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec4 worldPos = uInvViewProj * clip;
  vec3 dir = normalize(worldPos.xyz / worldPos.w - uCamPos);
  float h = clamp(dir.y, 0.0, 1.0);

  // Rich 3-stop fantasy sky gradient (supports vivid cerulean days AND violet->magenta->tangerine sunsets!)
  vec3 lowBand = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.28, h));
  vec3 sky = mix(lowBand, uZenithColor, smoothstep(0.20, 0.78, h));

  // Warm horizon radiance band & directional solar scatter
  vec3 sDir = normalize(uSunDir);
  float sunDot = max(dot(dir, sDir), 0.0);
  float horizonGlow = exp(-abs(dir.y) * 8.5);
  sky += uSunColor * horizonGlow * (0.18 + 0.36 * pow(sunDot, 2.5));

  // Crisp glowing sun disc + painterly golden Mie corona
  sky += uSunColor * pow(sunDot, 14.0) * 0.45;
  sky += vec3(1.0, 0.96, 0.80) * smoothstep(0.9968, 0.9988, sunDot) * 1.45;

  // Stylized backlit cloud ribbons high across the sky dome
  if (dir.y > 0.025) {
    vec2 uv = dir.xz / (dir.y + 0.22) * 1.1 + vec2(uTime * 0.007, uTime * 0.0025);
    float c = noise(uv * 2.1) * 0.62 + noise(uv * 4.7 + vec2(3.1, 1.7)) * 0.38;
    float mask = smoothstep(0.55, 0.78, c) * smoothstep(0.025, 0.18, dir.y) * (1.0 - smoothstep(0.55, 0.92, dir.y));
    vec3 cloudShadow = mix(uMidSkyColor * 0.85, vec3(0.94, 0.95, 0.98), 0.55);
    vec3 cloudLit = mix(vec3(1.0, 0.98, 0.94), uSunColor * 1.15, 0.42 + 0.4 * pow(sunDot, 2.0));
    vec3 cloudCol = mix(cloudShadow, cloudLit, smoothstep(0.58, 0.82, c));
    sky = mix(sky, cloudCol, mask * 0.68);
  }

  // Soft ACES filmic polish on sky
  sky = (sky * (2.51 * sky + 0.03)) / (sky * (2.43 * sky + 0.59) + 0.14);
  outColor = vec4(clamp(sky, 0.0, 1.0), 1.0);
}`;

export const WORLD_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aEmissive;

uniform mat4 uViewProj;
uniform mat4 uLightViewProj;
uniform mat4 uModel;

out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vColor;
out float vEmissive;
out vec4 vLightSpacePos;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(uModel) * aNormal);
  vColor = aColor;
  vEmissive = aEmissive;
  vLightSpacePos = uLightViewProj * wp;
  gl_Position = uViewProj * wp;
}`;

export const WORLD_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vColor;
in float vEmissive;
in vec4 vLightSpacePos;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyAmbient;
uniform vec3 uShadowTint;
uniform vec3 uFogColor;
uniform vec3 uFogSunColor;
uniform float uFogDensity;
uniform float uTime;
uniform sampler2D uShadowMap;
uniform vec4 uBeacons[3];
uniform vec3 uBeaconColors[3];

out vec4 outColor;

float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x),
             mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
}

// Soft 3x3 PCF directional shadow sampling with smooth distance fade at frustum edge
float sampleSoftShadow(vec4 lsPos, float ndl) {
  vec3 proj = lsPos.xyz / lsPos.w;
  proj = proj * 0.5 + 0.5;
  if (proj.x < 0.01 || proj.x > 0.99 || proj.y < 0.01 || proj.y > 0.99 || proj.z > 0.995) return 1.0;
  float edgeFade = smoothstep(0.01, 0.12, min(min(proj.x, 1.0 - proj.x), min(proj.y, 1.0 - proj.y)));
  float bias = max(0.0055 * (1.0 - ndl), 0.0022);
  vec2 texel = vec2(1.0 / 2048.0);
  float litSum = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      float depth = texture(uShadowMap, proj.xy + vec2(float(x), float(y)) * texel * 1.8).r;
      litSum += (proj.z - bias <= depth) ? 1.0 : 0.0;
    }
  }
  return mix(1.0, litSum / 9.0, edgeFade);
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(uCamPos - vWorldPos);

  // Multi-scale hand-painted surface detail: sunlit grass dapple, cliff geological strata & wet surf line
  float nCoarse = vnoise(vWorldPos.xz * 0.24);
  float nFine = vnoise(vWorldPos.xz * 1.25);
  float grain = (nCoarse * 0.6 + nFine * 0.4) * 0.10 - 0.05;
  vec3 albedo = clamp(vColor * (1.0 + grain * 1.25), 0.0, 1.0);

  if (vEmissive < 0.05) {
    // Sculpted layered basalt/coastal cliff strata on steep slopes
    if (N.y < 0.80 && vWorldPos.y > 0.45) {
      float strata = sin(vWorldPos.y * 4.8 + nCoarse * 3.5) * 0.5 + 0.5;
      float cliffMask = smoothstep(0.80, 0.52, N.y);
      albedo *= mix(1.0, 0.78 + strata * 0.30, cliffMask);
    }
    // Rich damp sand darkening right at lapping waterline
    float wetBand = (1.0 - smoothstep(0.04, 0.48, vWorldPos.y)) * smoothstep(-0.35, 0.06, vWorldPos.y);
    albedo *= 1.0 - wetBand * 0.24;
  }

  // Real-time 3x3 PCF soft shadows + moving overhead cloud dapples
  float ndl = dot(N, L);
  float shadowMap = sampleSoftShadow(vLightSpacePos, max(ndl, 0.0));
  float cloud = vnoise(vWorldPos.xz * 0.038 + vec2(uTime * 0.03, uTime * 0.012));
  float cloudDapple = 1.0 - smoothstep(0.60, 0.84, cloud) * 0.14;

  // Stylized warm-key vs luminous cool-indigo shadow contrast (never muddy black, never washed-out!)
  float sunTerm = smoothstep(-0.10, 0.45, ndl) * (0.45 + 0.55 * max(ndl, 0.0));
  float softShadow = mix(0.28, 1.0, shadowMap);
  float directLight = sunTerm * softShadow * cloudDapple;

  vec3 ambientCol = mix(uShadowTint * 1.25, uSkyAmbient, N.y * 0.5 + 0.5);
  vec3 keyLight = uSunColor * directLight * 1.15;

  // Stylized golden/sky Fresnel rim along mountain crests & hero silhouettes
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * (0.35 + 0.65 * max(ndl, 0.0)) * softShadow;
  vec3 lit = albedo * (ambientCol * 0.66 + keyLight) + uSunColor * rim * 0.18;

  // Warm localized glow from restored Ancient Lighthouses
  for (int i = 0; i < 3; i++) {
    if (uBeacons[i].w > 0.1) {
      float d = length(uBeacons[i].xyz - vWorldPos);
      float att = uBeacons[i].w / (1.0 + d * d * 0.0085);
      lit += albedo * uBeaconColors[i] * att * 0.36;
    }
  }

  // Emissive crystals, lanterns, windows & lighthouse cores glow vividly
  lit = mix(lit, vColor * 1.42, clamp(vEmissive, 0.0, 1.0));

  // Layered Firewatch-style aerial perspective (keeps foreground crisp & saturated, tints distant peaks!)
  float dist = length(uCamPos - vWorldPos);
  float viewSun = pow(max(dot(-V, L), 0.0), 4.0);
  vec3 fogTint = mix(uFogColor, uFogSunColor, viewSun * 0.65);
  float fogAmt = 1.0 - exp(-pow(max(0.0, dist - 36.0) * uFogDensity, 1.5));
  vec3 col = mix(lit, fogTint, clamp(fogAmt, 0.0, 0.86));

  // ACES Filmic tone mapping + gentle vibrance boost for rich commercial indie contrast
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(luma), col, 1.14);
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

export const OCEAN_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aXZ;

uniform mat4 uViewProj;
uniform float uTime;

out vec3 vWorldPos;
out vec3 vNormal;

void main() {
  float x = aXZ.x;
  float z = aXZ.y;
  float w1 = sin(x * 0.36 + uTime * 1.55 + z * 0.16) * 0.12;
  float w2 = cos(z * 0.44 - uTime * 1.2 + x * 0.18) * 0.08;
  float w3 = sin((x - z) * 0.28 + uTime * 0.95) * 0.05;
  float y = w1 + w2 + w3;

  float dx = cos(x * 0.36 + uTime * 1.55 + z * 0.16) * 0.36 * 0.12
           - sin(z * 0.44 - uTime * 1.2 + x * 0.18) * 0.18 * 0.08
           + cos((x - z) * 0.28 + uTime * 0.95) * 0.28 * 0.05;
  float dz = cos(x * 0.36 + uTime * 1.55 + z * 0.16) * 0.16 * 0.12
           - sin(z * 0.44 - uTime * 1.2 + x * 0.18) * 0.44 * 0.08
           - cos((x - z) * 0.28 + uTime * 0.95) * 0.28 * 0.05;

  vWorldPos = vec3(x, y, z);
  vNormal = normalize(vec3(-dx * 1.4, 1.0, -dz * 1.4));
  gl_Position = uViewProj * vec4(vWorldPos, 1.0);
}`;

export const OCEAN_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uHorizonColor;
uniform vec3 uFogColor;
uniform vec3 uFogSunColor;
uniform float uFogDensity;
uniform float uTime;
uniform sampler2D uHeightTex;
uniform float uWorldSize;
uniform vec2 uSkiffPos;
uniform vec2 uSkiffDir;
uniform float uSkiffSpeed;

out vec4 outColor;

float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x),
             mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
}

void main() {
  vec2 uv = vWorldPos.xz / uWorldSize;
  float terrainH = -2.2;
  if (uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0) {
    terrainH = texture(uHeightTex, uv).r * 16.0 - 3.0;
  }
  float depth = max(0.0, vWorldPos.y - terrainH);

  // Rich commercial fantasy sea palette: #082F49 -> #075985 -> #0891B2 -> #22D3EE
  vec3 cShallow = vec3(0.133, 0.827, 0.933); // #22D3EE luminous lagoon
  vec3 cMidTeal = vec3(0.031, 0.569, 0.698); // #0891B2 vivid tropical teal
  vec3 cSapphire = vec3(0.027, 0.349, 0.522); // #075985 rich ocean sapphire
  vec3 cDeep = vec3(0.031, 0.184, 0.286);    // #082F49 deep midnight sea

  vec3 water = mix(cShallow, cMidTeal, smoothstep(0.08, 0.72, depth));
  water = mix(water, cSapphire, smoothstep(0.62, 1.55, depth));
  water = mix(water, cDeep, smoothstep(1.45, 2.55, depth));

  // Subtle dancing shallow lagoon caustics + Wind-Waker stylized wave foam lines
  float n1 = vnoise(vWorldPos.xz * 0.42 + vec2(uTime * 0.32, uTime * 0.16));
  float n2 = vnoise(vWorldPos.xz * 0.85 - vec2(uTime * 0.24, -uTime * 0.22));
  float caustic = smoothstep(0.62, 0.86, abs(n1 - n2) * 2.1 + n2 * 0.35) * (1.0 - smoothstep(0.2, 1.2, depth));
  water += vec3(0.28, 0.68, 0.76) * caustic * 0.34;

  float swellLine = smoothstep(0.76, 0.90, n1 * 0.55 + n2 * 0.45);
  water = mix(water, vec3(0.76, 0.96, 1.0), swellLine * 0.28);

  // Crisp double-ring animated shoreline surf foam
  float surfWave = sin(depth * 18.0 - uTime * 3.4 + n1 * 4.5) * 0.5 + 0.5;
  float shoreFoam = (1.0 - smoothstep(0.01, 0.22, depth)) * 0.88
                  + (1.0 - smoothstep(0.16, 0.58, depth)) * smoothstep(0.64, 0.90, surfWave) * 0.48;

  // Sculpted Wind-Waker twin-curl V-wake + bow foam splash around moving Skiff!
  vec2 toSkiff = vWorldPos.xz - uSkiffPos;
  float dSkiff = length(toSkiff);
  float bowDist = length(toSkiff - uSkiffDir * 1.45);
  float bowFoam = smoothstep(1.25, 0.25, bowDist) * smoothstep(0.2, 1.8, uSkiffSpeed) * 0.78;
  float idleRing = smoothstep(1.45, 0.35, abs(dSkiff - (0.75 + fract(uTime * 0.85) * 1.3))) * smoothstep(2.4, 0.5, dSkiff) * 0.34;
  float backDist = -dot(toSkiff, uSkiffDir);
  float sideDist = abs(toSkiff.x * (-uSkiffDir.y) + toSkiff.y * uSkiffDir.x);
  float vTarget = 0.45 + backDist * 0.36;
  float vArm = smoothstep(0.46, 0.06, abs(sideDist - vTarget)) * smoothstep(0.15, 1.1, backDist) * (1.0 - smoothstep(3.8, 10.5, backDist));
  float centerTrail = smoothstep(0.62, 0.05, sideDist) * smoothstep(0.3, 1.4, backDist) * (1.0 - smoothstep(2.2, 6.2, backDist)) * 0.45;
  float vWake = (vArm + centerTrail) * smoothstep(0.15, 2.0, uSkiffSpeed) * (0.72 + 0.28 * sin(backDist * 5.2 - uTime * 8.5));
  shoreFoam = clamp(shoreFoam + bowFoam + idleRing + vWake * 0.92, 0.0, 0.96);

  vec3 N = normalize(vNormal + vec3((n2 - 0.5) * 0.16, 0.0, (n1 - 0.5) * 0.16));
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L = normalize(uSunDir);

  // Balanced grazing sky reflection & soft sparkling sun path (no harsh blinding white patch!)
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.0);
  water = mix(water, uHorizonColor * 0.92, fresnel * 0.42);

  vec3 H = normalize(L + V);
  float sparkleMask = smoothstep(0.45, 0.75, n2);
  float spec = pow(max(dot(N, H), 0.0), 140.0) * (0.45 + 0.55 * sparkleMask);
  water += uSunColor * spec * 0.62;

  // Blend crisp frothy white-turquoise foam
  water = mix(water, vec3(0.95, 0.99, 1.0), shoreFoam);

  float dist = length(uCamPos - vWorldPos);
  float viewSun = pow(max(dot(-V, L), 0.0), 4.0);
  vec3 fogTint = mix(uFogColor, uFogSunColor, viewSun * 0.65);
  float fogAmt = 1.0 - exp(-pow(max(0.0, dist - 38.0) * uFogDensity, 1.5));
  vec3 col = mix(water, fogTint, clamp(fogAmt, 0.0, 0.92));

  // ACES Filmic polish matching terrain lighting seamlessly
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(luma), col, 1.12);

  float alpha = mix(0.86, 0.98, clamp(depth * 0.9 + shoreFoam, 0.0, 1.0));
  outColor = vec4(clamp(col, 0.0, 1.0), alpha);
}`;

export const FX_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aColor;

uniform mat4 uViewProj;
uniform mat4 uModel;

out vec4 vColor;
void main() {
  vColor = aColor;
  gl_Position = uViewProj * uModel * vec4(aPos, 1.0);
}`;

export const FX_FS = `#version 300 es
precision highp float;
in vec4 vColor;
uniform float uAlphaScale;
out vec4 outColor;
void main() {
  outColor = vec4(vColor.rgb, vColor.a * uAlphaScale);
}`;
