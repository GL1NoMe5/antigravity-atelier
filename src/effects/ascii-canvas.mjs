/**
 * Antigravity Atelier v5 — Fast 3D Volumetric WebGL2 ASCII Worlds
 *
 * Pure browser ESM, zero external dependencies, zero network access.
 *
 * Performance & Stability Architecture:
 *   - Uniform-guarded loop bounds (`int z = min(int(uRes.x), 0)`) prevent ANGLE/D3D11
 *     FXC static loop unrolling on Windows, cutting shader compile time from ~10s to <40ms.
 *   - Uses `KHR_parallel_shader_compile` + staggered idle pre-warming so all 4 worlds
 *     compile off the main thread and switch instantaneously (<16ms, zero UI freeze).
 *   - Completely static locked 3D camera (zero mouse parallax, zero cursor distortion)
 *     with serene, minimalist ambient world animation (24 FPS active, 0 FPS hidden/off).
 */

export const SCENE_PALETTES = Object.freeze({
  underwater: Object.freeze({
    id: 'underwater',
    sidebar: '#061118',
    canvas: '#040D14',
    card: '#0C1C25',
    raised: '#142B35',
    accent: '#43D0C8',
    accent2: '#26A6A0',
    text: '#EBF5F7',
    highlight: '#FF7A9C',
    swatches: Object.freeze(['#040D14', '#43D0C8', '#2EB886', '#FF7A9C', '#F2B263'])
  }),
  beach: Object.freeze({
    id: 'beach',
    sidebar: '#E6EEF0',
    canvas: '#9CCCE0',
    card: '#F1EFE8',
    raised: '#F6F4EE',
    accent: '#0B87A8',
    accent2: '#086F8C',
    text: '#102B3E',
    highlight: '#F3DC96',
    swatches: Object.freeze(['#4E9AD6', '#249EB2', '#F3DC96', '#2E8A57', '#DFCFA8'])
  }),
  milkyway: Object.freeze({
    id: 'milkyway',
    sidebar: '#070810',
    canvas: '#05060C',
    card: '#121420',
    raised: '#1C1F30',
    accent: '#9D8CF2',
    accent2: '#7B68D8',
    text: '#F0F2FA',
    highlight: '#F5D6A8',
    swatches: Object.freeze(['#05060C', '#8C7AF0', '#C46BB8', '#F5D6A8', '#5A9CFF'])
  }),
  dragon: Object.freeze({
    id: 'dragon',
    sidebar: '#E4EFEA',
    canvas: '#B8CEC8',
    card: '#EFF5F2',
    raised: '#F5FAF8',
    accent: '#0A7855',
    accent2: '#075E42',
    text: '#0A211C',
    highlight: '#C9983A',
    swatches: Object.freeze(['#DCEAE5', '#8DB3A8', '#255249', '#16A864', '#D4A548'])
  }),
  off: Object.freeze({
    id: 'off',
    sidebar: '#0E0E10',
    canvas: '#121215',
    card: '#1A1A1F',
    raised: '#24242A',
    accent: '#E2E4EC',
    accent2: '#BFC3D0',
    text: '#F2F2F5',
    highlight: '#E2E4EC',
    swatches: Object.freeze(['#121215', '#1A1A1F', '#24242A', '#A8A8B2', '#E2E4EC'])
  })
});

export function getSceneColors(scene) {
  return SCENE_PALETTES[scene] || SCENE_PALETTES.milkyway;
}

const VALID_SCENES = new Set(['milkyway', 'underwater', 'beach', 'dragon', 'off']);
const RENDERABLE_SCENES = Object.freeze(['milkyway', 'underwater', 'beach', 'dragon']);
const MONO_STACK = '"JetBrains Mono", "Cascadia Mono", "Cascadia Code", Consolas, "Courier New", monospace';
const MAX_DPR = 1.5;
const MAX_ATLAS_DPR = 2;
const RESIZE_DEBOUNCE_MS = 80;
const ACTIVE_FPS = 24;
const BLURRED_FPS = 8;

// 24-slot clean pure 7-bit ASCII glyph strip:
//   0..11 : 12-level shaded 3D surface density ramp (' .,:;-=+*#%@')
//  12..15 : 4 directional 3D silhouette/ridge contours ('| / \ _')
//  16..23 : material & atmospheric accents ('~ ^ \' o O ( ) +')
const ATLAS_GLYPHS = ' .,:;-=+*#%@|/\\_~^\'oO()+';
const ATLAS_COUNT = ATLAS_GLYPHS.length; // 24

const clamp = (v, a, b) => (v < a ? a : (v > b ? b : v));

const NOOP_CONTROLLER = Object.freeze({
  setScene() {},
  setOpacity() {},
  setPalette() {},
  setMode() {},
  setReducedMotion() {},
  refresh() {},
  destroy() {}
});

/* ==========================================================================
   Shared GLSL 300 es Shaders (FXC Anti-Unroll Optimized)
   ========================================================================== */

const FULLSCREEN_VERT = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const GLSL_COMMON = `#version 300 es
precision highp float;
in vec2 vUv;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outMeta;

uniform vec2 uRes;
uniform float uTime;
uniform float uMode; // 0 = agent, 1 = chat

const float PI = 3.14159265;
const float TAU = 6.28318530;

// Uniform-dependent zero stops Windows ANGLE/D3D11 FXC from unrolling heavy loops
int loopZero() {
  return min(int(uRes.x), 0);
}

mat2 rot2(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 hash33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}

float vnoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float vnoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(
      mix(hash13(i), hash13(i + vec3(1.0, 0.0, 0.0)), u.x),
      mix(hash13(i + vec3(0.0, 1.0, 0.0)), hash13(i + vec3(1.0, 1.0, 0.0)), u.x),
      u.y
    ),
    mix(
      mix(hash13(i + vec3(0.0, 0.0, 1.0)), hash13(i + vec3(1.0, 0.0, 1.0)), u.x),
      mix(hash13(i + vec3(0.0, 1.0, 1.0)), hash13(i + vec3(1.0, 1.0, 1.0)), u.x),
      u.y
    ),
    u.z
  );
}

float fbm2(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 m = mat2(0.80, -0.60, 0.60, 0.80);
  int z = loopZero();
  for (int i = z; i < 3; i++) {
    v += a * vnoise2(p);
    p = m * p * 2.03 + vec2(13.1, 7.7);
    a *= 0.5;
  }
  return v;
}

float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

float sdCapsule(vec3 p, vec3 a, vec3 b, float r) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - r;
}

float sdEllipsoid(vec3 p, vec3 r) {
  float k0 = length(p / r);
  float k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / max(k1, 1e-4);
}

// Right-handed camera basis: cu = +X (right), cv = +Y (up), cw = +Z (forward)
mat3 buildCamera(vec3 ro, vec3 ta) {
  vec3 cw = normalize(ta - ro);
  vec3 cu = normalize(cross(vec3(0.0, 1.0, 0.0), cw));
  vec3 cv = cross(cw, cu);
  return mat3(cu, cv, cw);
}

// Hue- & vibrance-preserving calm tone curve
vec3 vibrantTone(vec3 c, float satBoost) {
  c = max(c, 0.0);
  float peak = max(c.r, max(c.g, c.b));
  float mappedPeak = (peak * (1.18 + 0.16 * peak)) / (1.0 + peak * 1.24);
  vec3 outC = (peak > 1e-4) ? c * (mappedPeak / peak) : c;
  float lum = dot(outC, vec3(0.299, 0.587, 0.114));
  outC = mix(vec3(lum), outC, satBoost);
  return clamp(outC, 0.0, 1.0);
}

vec4 packMeta(vec3 viewN, float dist, float matTag) {
  float prox = clamp(1.0 / (1.0 + max(dist, 0.0) * 0.11), 0.0, 1.0);
  return vec4(viewN.x * 0.5 + 0.5, viewN.y * 0.5 + 0.5, prox, matTag);
}
`;

/* ==========================================================================
   SCENE 1: 3D PELAGIC CORAL SANCTUARY (underwater) — Calm & Sculpted
   ========================================================================== */

const FRAG_UNDERWATER = GLSL_COMMON + `
// Smooth animated caustic interference network (fast, zero inner 3x3 loop)
float causticPattern(vec2 p, float t) {
  vec2 p1 = p * 1.15 + vec2(t * 0.24, -t * 0.18);
  vec2 p2 = (rot2(0.85) * p) * 1.38 + vec2(-t * 0.21, t * 0.26);
  float n1 = abs(vnoise2(p1) * 2.0 - 1.0);
  float n2 = abs(vnoise2(p2) * 2.0 - 1.0);
  float ridge = 1.0 - min(n1, n2);
  return pow(clamp(ridge, 0.0, 1.0), 4.2);
}

float seabedHeight(vec2 xz) {
  float valley = smoothstep(2.2, 6.2, abs(xz.x - 0.25 * sin(xz.y * 0.16)));
  float dunes = fbm2(xz * 0.18) * 0.62;
  return -1.58 + dunes * 0.42 + valley * 1.38;
}

// Hoisted per-frame invariants (scalar globals only — avoids D3D11/ANGLE FXC dynamic array register spilling)
const mat2 ARCH_ROT = mat2(0.990216, 0.139543, -0.139543, 0.990216);
float gBedC1, gBedC2, gBedK0, gBedK1;
vec3 gMantaPos, gJellyPos0, gJellyPos1;
float gJellyPulse0, gJellyPulse1;
mat2 gMantaRot;
vec3 gFishPos0, gFishPos1, gFishPos2;

vec3 computeFishPos(float ff, float t) {
  float ang = t * (0.28 + ff * 0.03) + ff * 2.05;
  float rad = 1.60 + 0.35 * sin(ff * 2.1);
  return vec3(
    cos(ang) * rad * 1.42,
    0.92 + 0.34 * sin(ang * 1.2 + ff) + (ff - 1.0) * 0.18,
    4.15 + sin(ang) * 1.65
  );
}

void initUnderwaterInvariants(float t) {
  gBedC1 = seabedHeight(vec2(3.15, 0.6)) + 0.26;
  gBedC2 = seabedHeight(vec2(-2.95, 1.0)) + 0.24;
  gBedK0 = seabedHeight(vec2(-3.65, 1.6));
  gBedK1 = seabedHeight(vec2(3.75, 1.5));

  gMantaPos = vec3(2.55 + sin(t * 0.15) * 0.58, 2.58 + cos(t * 0.19) * 0.16, 4.35);
  gMantaRot = rot2(0.32 + sin(t * 0.15) * 0.10);

  gJellyPulse0 = sin(t * 1.30);
  gJellyPulse1 = sin(t * 1.30 + 2.5);
  gJellyPos0 = vec3(-2.10 + sin(t * 0.18) * 0.24, 1.98 + gJellyPulse0 * 0.12, 2.25);
  gJellyPos1 = vec3(2.65 + cos(t * 0.17) * 0.24, 1.48 + gJellyPulse1 * 0.11, 3.70);

  gFishPos0 = computeFishPos(0.0, t);
  gFishPos1 = computeFishPos(1.0, t);
  gFishPos2 = computeFishPos(2.0, t);
}

// matId: 1=sand, 2=reef arch, 3=coral rose/amber, 4=coral violet, 5=kelp, 6=jellyfish, 7=fish, 8=manta ray
vec2 mapScene(vec3 p) {
  float t = uTime;
  int z0 = loopZero();
  float bedY = seabedHeight(p.xz);
  vec2 res = vec2((p.y - bedY) * 0.86, 1.0);

  // Monumental 3D Natural Reef Arch framing calm mid-canyon
  vec3 ap = p - vec3(0.25, 0.25, 8.8);
  if (dot(ap, ap) < 30.0) {
    ap.xz *= ARCH_ROT;
    vec2 qArch = vec2(length(vec2(ap.x * 0.52, max(ap.y, -0.5) * 0.74)) - 3.05, ap.z * 0.80);
    float dArch = length(qArch) - (0.58 + 0.14 * vnoise3(p * 0.9));
    if (dArch < res.x + 0.35) {
      float merged = smin(res.x, dArch, 0.45);
      res = (dArch < res.x) ? vec2(merged, 2.0) : vec2(merged, res.y);
    }
  }

  // Minimal sculpted coral accents tucked calmly at far lower-outer corners
  vec3 c1 = p - vec3(3.15, gBedC1, 0.6);
  if (dot(c1, c1) < 3.6) {
    float dC1 = length(c1 * vec3(0.88, 1.0, 0.88)) - 0.54;
    dC1 = smin(dC1, sdCapsule(c1, vec3(0.08, 0.12, 0.0), vec3(0.46, 1.02, -0.08), 0.12), 0.18);
    if (dC1 < res.x) res = vec2(dC1 * 0.86, 3.0);
  }

  vec3 c2 = p - vec3(-2.95, gBedC2, 1.0);
  if (dot(c2, c2) < 3.4) {
    float dC2 = length(c2 * vec3(0.88, 1.0, 0.88)) - 0.52;
    dC2 = smin(dC2, sdCapsule(c2, vec3(-0.08, 0.12, 0.0), vec3(-0.42, 0.96, -0.08), 0.11), 0.16);
    if (dC2 < res.x) res = vec2(dC2 * 0.86, 4.0);
  }

  // Two slender swaying emerald kelp ribbons framing extreme outer flanks only
  for (int k = z0; k < 2; k++) {
    float kf = float(k);
    vec2 kBase = (k == 0) ? vec2(-3.65, 1.6) : vec2(3.75, 1.5);
    vec2 kd = p.xz - kBase;
    if (dot(kd, kd) < 1.8) {
      float kh = (k == 0) ? gBedK0 : gBedK1;
      vec3 kp = p - vec3(kBase.x, kh, kBase.y);
      float sway = sin(t * 0.82 + kf * 1.9 + kp.y * 0.72) * 0.22 * clamp(kp.y * 0.30, 0.0, 1.0);
      kp.x -= sway;
      float leafW = 0.075 + 0.036 * sin(kp.y * 3.8 + kf);
      float dKelp = length(vec3(kp.x, max(0.0, max(-kp.y, kp.y - 3.9)), kp.z * 1.85)) - leafW;
      if (dKelp < res.x) res = vec2(dKelp * 0.78, 5.0);
    }
  }

  // Graceful 3D Manta Ray gliding serenely across open upper-right pelagic space
  vec3 mp = p - gMantaPos;
  if (dot(mp, mp) < 3.6) {
    mp.xz *= gMantaRot;
    float wingSpan = abs(mp.x);
    float flap = sin(t * 1.55 - wingSpan * 2.0) * 0.20 * smoothstep(0.14, 1.18, wingSpan);
    vec3 mq = vec3(mp.x, mp.y - flap, mp.z);
    float chord = max(0.06, 0.62 - wingSpan * 0.44);
    float zOff = mq.z + wingSpan * 0.22;
    float thickness = mix(0.12, 0.025, clamp(wingSpan / 1.18, 0.0, 1.0));
    float dWing = length(vec3(max(0.0, wingSpan - 1.16), mq.y / thickness * 0.12, max(0.0, abs(zOff) - chord))) - 0.075;
    float dTail = sdCapsule(mp, vec3(0.0, 0.0, -0.45), vec3(sin(t * 1.4) * 0.12, -0.05, -1.45), 0.024);
    float dManta = smin(dWing, dTail, 0.06);
    if (dManta < res.x) res = vec2(dManta * 0.76, 8.0);
  }

  // Two serene glowing 3D jellyfish floating in open pelagic space
  for (int j = z0; j < 2; j++) {
    float jf = float(j);
    float pulse = (j == 0) ? gJellyPulse0 : gJellyPulse1;
    vec3 jPos = (j == 0) ? gJellyPos0 : gJellyPos1;
    vec3 jp = p - jPos;
    if (dot(jp, jp) < 2.4) {
      float bellR = 0.42 + 0.04 * pulse;
      float dBell = length(jp * vec3(1.0, 1.32 - 0.14 * pulse, 1.0)) - bellR;
      dBell = max(dBell, -(jp.y + 0.03));
      float dTent = 9.0;
      if (jp.y < 0.04 && jp.y > -1.18 && dot(jp.xz, jp.xz) < 0.25) {
        vec3 tp = jp;
        tp.x += sin(t * 1.6 + tp.y * 3.8 + jf) * 0.07 * (-tp.y);
        float ang = atan(tp.z, tp.x);
        float rad = length(tp.xz);
        float ring = abs(rad - (0.19 - 0.035 * (-tp.y)));
        float strands = abs(sin(ang * 3.0)) * 0.11;
        dTent = max(length(vec2(ring, strands)) - 0.028, max(tp.y - 0.02, -tp.y - 1.15));
      }
      float dJelly = min(dBell, dTent);
      if (dJelly < res.x) res = vec2(dJelly * 0.82, 6.0);
    }
  }

  // Calm trio of reef fish gliding softly through the arch
  for (int f = z0; f < 3; f++) {
    float ff = float(f);
    vec3 fPos = (f == 0) ? gFishPos0 : ((f == 1) ? gFishPos1 : gFishPos2);
    vec3 fp = p - fPos;
    if (dot(fp, fp) < 0.58) {
      float ang = t * (0.28 + ff * 0.03) + ff * 2.05;
      float rad = 1.60 + 0.35 * sin(ff * 2.1);
      float sa = sin(ang), ca = cos(ang);
      vec3 fDir = normalize(vec3(-sa * rad * 1.42, 0.16 * cos(ang * 1.2 + ff), ca * 1.65));
      vec3 fRight = normalize(cross(vec3(0.0, 1.0, 0.0), fDir));
      vec3 fUp = cross(fDir, fRight);
      vec3 lp = vec3(dot(fp, fRight), dot(fp, fUp), dot(fp, fDir));
      lp.x += sin(t * 8.5 + ff * 2.0 - lp.z * 6.0) * 0.04 * clamp(-lp.z * 2.2, 0.0, 1.0);
      float dBody = sdEllipsoid(lp, vec3(0.065, 0.12, 0.27));
      float dTail = sdEllipsoid(lp - vec3(0.0, 0.0, -0.25), vec3(0.022, 0.135, 0.10));
      float dFish = smin(dBody, dTail, 0.042);
      if (dFish < res.x) res = vec2(dFish * 0.88, 7.0);
    }
  }

  return res;
}

vec3 calcNormal(vec3 p) {
  int z = loopZero();
  vec3 n = vec3(0.0);
  for (int i = z; i < 4; i++) {
    vec3 e = 0.5773 * (2.0 * vec3((((i + 3) >> 1) & 1), ((i >> 1) & 1), (i & 1)) - 1.0);
    n += e * mapScene(p + e * 0.018).x;
  }
  return normalize(n);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  uv.x -= 0.07;
  float t = uTime;
  int z0 = loopZero();
  initUnderwaterInvariants(t);

  // Locked, rock-steady 3D camera
  vec3 ro = vec3(0.0, 1.58, -4.85);
  vec3 ta = vec3(0.0, 1.50, 4.60);
  mat3 cam = buildCamera(ro, ta);
  vec3 rd = normalize(cam * vec3(uv, 1.40));

  float dist = 0.0;
  float maxDist = 22.0;
  float matId = 0.0;
  for (int i = z0; i < 36; i++) {
    vec3 p = ro + rd * dist;
    vec2 h = mapScene(p);
    if (h.x < 0.018) { matId = h.y; break; }
    dist += h.x;
    if (dist > maxDist) break;
  }

  // Serene deep midnight-ocean negative space (calm & effortless on the eyes)
  vec3 deepCol = mix(vec3(0.006, 0.028, 0.062), vec3(0.016, 0.125, 0.215), smoothstep(-0.25, 0.58, rd.y));
  vec3 col = deepCol;
  vec3 viewN = vec3(0.0, 0.0, 1.0);
  float metaDist = maxDist;
  float metaMat = 0.0;
  float asciiDens = 0.02 + 0.06 * smoothstep(0.05, 0.55, rd.y);
  vec3 sunDir = normalize(vec3(0.28, 0.90, 0.32));

  // Gentle luminous overhead Snell's window (clearly visible calm surface, never noisy)
  float hitDist = (matId > 0.5) ? dist : maxDist;
  if (rd.y > 0.06) {
    float surfT = (4.85 - ro.y) / rd.y;
    if (surfT > 0.0 && surfT < hitDist) {
      vec3 sp = ro + rd * surfT;
      float wv = vnoise2(sp.xz * 0.45 + vec2(t * 0.28, -t * 0.20));
      float caust = causticPattern(sp.xz * 0.48, t);
      float snell = smoothstep(0.08, 0.48, rd.y);
      vec3 surfCol = mix(vec3(0.025, 0.20, 0.34), vec3(0.18, 0.72, 0.84), snell * (0.42 + 0.52 * caust));
      surfCol += vec3(0.32, 0.82, 0.90) * pow(max(dot(rd, sunDir), 0.0), 8.0) * 0.50;
      float surfFog = exp(-surfT * 0.072);
      col = mix(deepCol, surfCol, surfFog);
      asciiDens = mix(0.04, 0.18 + 0.30 * caust + 0.08 * wv, surfFog);
      viewN = normalize(vec3((wv - 0.5) * 0.30, -0.9, 0.2));
      metaDist = surfT;
      metaMat = 0.25;
      hitDist = surfT;
    }
  }

  if (matId > 0.5 && dist <= hitDist + 0.02) {
    vec3 p = ro + rd * dist;
    vec3 n = calcNormal(p);
    viewN = vec3(dot(n, cam[0]), dot(n, cam[1]), dot(n, cam[2]));
    metaDist = dist;

    float diff = clamp(dot(n, sunDir), 0.0, 1.0);
    float skyDiff = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
    float rim = pow(clamp(1.0 - max(dot(n, -rd), 0.0), 0.0, 1.0), 2.4);
    float caust = causticPattern(p.xz * 0.68 + p.y * 0.15, t);
    float caustMask = smoothstep(0.10, 0.76, n.y) * exp(-max(0.0, 2.8 - p.y) * 0.22);

    vec3 albedo = vec3(0.5);
    vec3 emit = vec3(0.0);
    float baseDens = 0.08;
    float densScale = 0.72;
    if (matId < 1.5) {
      // Quiet dark-teal smooth seabed: soft readable dunes without loud busy symbols
      float grain = vnoise2(p.xz * 1.4);
      albedo = mix(vec3(0.08, 0.19, 0.26), vec3(0.18, 0.34, 0.36), grain);
      metaMat = 0.50;
      baseDens = 0.06;
      densScale = 0.36;
    } else if (matId < 2.5) {
      // Sculpted Reef Arch clearly silhouetted in serene deep ocean
      float strata = vnoise3(p * 1.0);
      albedo = mix(vec3(0.07, 0.26, 0.40), vec3(0.18, 0.54, 0.66), strata);
      emit = vec3(0.06, 0.24, 0.34) * (0.28 + 0.55 * rim);
      metaMat = 0.50;
      baseDens = 0.18;
      densScale = 0.64;
    } else if (matId < 3.5) {
      float pat = vnoise3(p * 1.6);
      albedo = mix(vec3(0.88, 0.30, 0.48), vec3(0.92, 0.56, 0.24), pat);
      emit = albedo * 0.24;
      metaMat = 0.75;
      baseDens = 0.22;
      densScale = 0.66;
    } else if (matId < 4.5) {
      float pat = vnoise3(p * 1.7 + vec3(3.0));
      albedo = mix(vec3(0.68, 0.36, 0.92), vec3(0.90, 0.70, 0.32), pat);
      emit = albedo * 0.24;
      metaMat = 0.75;
      baseDens = 0.22;
      densScale = 0.66;
    } else if (matId < 5.5) {
      float tip = smoothstep(0.0, 3.4, p.y - seabedHeight(p.xz));
      albedo = mix(vec3(0.06, 0.42, 0.30), vec3(0.22, 0.78, 0.52), tip);
      emit = albedo * 0.16;
      metaMat = 0.75;
      baseDens = 0.16;
      densScale = 0.56;
    } else if (matId < 6.5) {
      // Serene bioluminescent jellyfish stand out cleanly against tranquil dark water
      albedo = vec3(0.84, 0.52, 0.98);
      emit = mix(vec3(0.62, 0.34, 0.94), vec3(0.26, 0.88, 0.96), rim) * (0.76 + 0.72 * rim);
      metaMat = 0.78;
      baseDens = 0.30;
      densScale = 0.80;
    } else if (matId < 7.5) {
      albedo = vec3(0.96, 0.68, 0.26);
      emit = albedo * 0.44;
      metaMat = 0.75;
      baseDens = 0.32;
      densScale = 0.76;
    } else {
      // Graceful gliding Manta Ray — unmistakable glowing silhouette in calm open water
      float belly = smoothstep(0.05, -0.45, n.y);
      albedo = mix(vec3(0.18, 0.44, 0.68), vec3(0.62, 0.92, 0.96), belly);
      emit = vec3(0.28, 0.88, 0.96) * (0.40 + 0.76 * rim);
      metaMat = 0.76;
      baseDens = 0.34;
      densScale = 0.78;
    }

    vec3 lit = albedo * (vec3(0.10, 0.26, 0.38) * skyDiff + vec3(0.84, 0.92, 0.98) * diff * 0.85);
    lit += vec3(0.22, 0.80, 0.90) * caust * caustMask * (matId < 2.5 ? 0.38 : 0.24);
    lit += vec3(0.22, 0.78, 0.88) * rim * 0.34;
    lit += emit;

    float fogD = max(0.0, dist - 4.4);
    vec3 absorb = exp(-fogD * vec3(0.12, 0.058, 0.038));
    vec3 fogCol = mix(vec3(0.008, 0.056, 0.115), vec3(0.024, 0.16, 0.25), smoothstep(-0.2, 0.5, rd.y));
    col = mix(fogCol, lit, absorb);

    float lum = dot(col, vec3(0.30, 0.56, 0.14));
    asciiDens = clamp(baseDens * absorb.g + pow(lum, 0.95) * densScale + caust * caustMask * 0.10 * absorb.g, 0.02, 0.84);
  }

  // Gentle soft diagonal volumetric god-rays (silky cyan light shafts)
  float volShaft = 0.0;
  float volMax = min(hitDist, 13.5);
  float stepLen = volMax / 6.0;
  for (int i = z0; i < 6; i++) {
    float sd = (float(i) + 0.5) * stepLen;
    vec3 vp = ro + rd * sd;
    vec2 proj = vp.xz - sunDir.xz * (4.85 - vp.y) / sunDir.y;
    float shaftStripe = 0.5 + 0.5 * sin(proj.x * 1.10 + proj.y * 0.30 + t * 0.20);
    float beam = pow(smoothstep(0.38, 0.86, vnoise2(proj * 0.38 + vec2(t * 0.10, -t * 0.06)) * 0.55 + shaftStripe * 0.48), 2.5);
    float depthFade = smoothstep(-0.2, 4.4, vp.y) * exp(-sd * 0.095);
    volShaft += beam * depthFade * stepLen * 0.28;
  }
  col += vec3(0.20, 0.84, 0.94) * volShaft;
  asciiDens = clamp(asciiDens + volShaft * 0.40, 0.02, 0.86);

  // Sparse delicate rising micro-bubbles
  for (int b = z0; b < 2; b++) {
    float bf = float(b);
    float shellZ = 2.6 + bf * 2.8;
    if (shellZ < hitDist) {
      vec3 bp = ro + rd * shellZ;
      bp.y -= t * (0.34 + bf * 0.10);
      bp.x += sin(bp.y * 1.1 + bf * 2.0) * 0.16;
      vec3 cell = floor(bp * 1.35);
      vec3 f = fract(bp * 1.35) - 0.5;
      vec3 rnd = hash33(cell + bf * 19.0);
      if (rnd.x > 0.945) {
        float bd = length(f - (rnd - 0.5) * 0.48);
        float bub = smoothstep(0.13, 0.03, bd);
        col += vec3(0.46, 0.90, 0.96) * bub * (0.64 - bf * 0.12);
        if (bub > 0.38) { asciiDens = max(asciiDens, 0.76); metaMat = 1.0; }
      }
    }
  }

  col = vibrantTone(col * (1.02 + 0.04 * uMode), 1.16);
  outColor = vec4(col, asciiDens);
  outMeta = packMeta(viewN, metaDist, metaMat);
}
`;

/* ==========================================================================
   SCENE 2: 3D ZENITH-SUN TROPICAL COVE (beach) — Radiant Daylight Light Mode
   ========================================================================== */

const FRAG_BEACH = GLSL_COMMON + `
float oceanHeight(vec2 xz, float t) {
  float h = sin(xz.y * 0.78 - t * 1.20 + sin(xz.x * 0.30) * 0.75) * 0.14;
  h += sin(xz.y * 1.42 - xz.x * 0.40 - t * 1.65) * 0.07;
  h += (vnoise2(xz * 1.15 + vec2(t * 0.24, -t * 0.52)) - 0.5) * 0.055;
  return h;
}

float shoreZ(float x, float t) {
  return 2.25 + 0.080 * (x - 0.4) * (x - 0.4) + sin(x * 0.44) * 0.34 + sin(t * 0.72 + x * 0.22) * 0.26;
}

// Hoisted per-frame palm sway invariants
float gPalmSwayL, gPalmSwayR;

// Sculpted tropical palm with coconuts (O(1) polar-folded crown — distinct trunk vs frond material!)
// Returns vec2(distance, matId): matId 2.0 = trunk/coconuts, matId 5.0 = emerald fronds
vec2 sdPalm(vec3 p, vec3 base, float leanDir, float scale, float sway, float t) {
  vec3 lp = (p - base) / scale;
  vec3 boundD = lp - vec3(leanDir * 0.85, 1.85, 0.0);
  if (dot(boundD, boundD) > 18.0) return vec2(3.8 * scale, 2.0);
  float topH = 2.85;
  float h = clamp(lp.y / topH, 0.0, 1.0);
  vec3 trunkCenter = vec3(leanDir * (0.86 * h * h) + sway * h * h, clamp(lp.y, 0.0, topH), -0.18 * h * h);
  float trunkR = mix(0.145, 0.078, h) + 0.008 * sin(lp.y * 14.0);
  vec2 res = vec2(length(lp - trunkCenter) - trunkR, 2.0);

  vec3 crown = vec3(leanDir * 0.86 + sway, topH, -0.18);
  vec3 cp = lp - crown;
  if (dot(cp, cp) < 9.6) {
    // 3 little coconuts nestled cleanly beneath the sunlit fronds
    float dCoco = min(
      length(cp - vec3(0.12, -0.14, 0.08)) - 0.11,
      min(
        length(cp - vec3(-0.11, -0.15, 0.07)) - 0.105,
        length(cp - vec3(0.01, -0.17, -0.11)) - 0.105
      )
    );
    if (dCoco < res.x) res = vec2(dCoco, 2.0);

    float sectorSize = TAU / 7.0;
    float ang = atan(cp.z, cp.x) - leanDir * 0.35;
    float sectorId = floor(ang / sectorSize + 0.5);
    float localAng = ang - sectorId * sectorSize;
    float rXZ = length(cp.xz);
    vec3 fp = vec3(rXZ * cos(localAng), cp.y, rXZ * sin(localAng));
    float fsway = sin(t * 1.25 + sectorId * 1.7) * 0.045;
    float fx = clamp(fp.x, 0.0, 1.82);
    float archY = 0.46 * sin(fx * 1.24) - 0.28 * fx * fx + fsway * fx;
    float taper = sin(clamp(fx / 1.82, 0.0, 1.0) * PI);
    float width = 0.25 * taper;
    vec3 q = fp - vec3(fx, archY, 0.0);
    // Solid continuous emerald palm frond silhouette (zero bounding-sphere clipping or holes)
    float dFrond = (length(vec3(q.x, q.y * 1.85, max(abs(q.z) - width, 0.0))) - (0.046 + 0.032 * taper)) * 0.72;
    if (dFrond < res.x) res = vec2(dFrond, 5.0);
  }
  return vec2(res.x * scale, res.y);
}

// landMat: 1=sand, 2=palm trunk/coconuts, 4=coastal boulder, 5=palm fronds
vec2 mapLand(vec3 p) {
  float t = uTime;
  float sz = shoreZ(p.x, 0.0);
  float beachSlope = max(0.0, sz - p.z) * 0.21;
  float sandRipples = vnoise2(p.xz * 0.65) * 0.095;
  vec2 res = vec2((p.y - (-0.25 + beachSlope + sandRipples)) * 0.86, 1.0);

  // Outer-flank lush framing palms with proud curved trunks & unbroken emerald canopies
  vec2 palmL = sdPalm(p, vec3(-3.70, 0.10, 1.45), 1.0, 0.96, gPalmSwayL, t);
  if (palmL.x < res.x) res = palmL;
  vec2 palmR = sdPalm(p, vec3(4.65, -0.04, 1.65), -1.0, 1.00, gPalmSwayR, t);
  if (palmR.x < res.x) res = palmR;

  // Smooth sunlit coastal boulders tucked at far-right shore edge
  vec3 rk = p - vec3(4.35, 0.12, 2.05);
  if (dot(rk, rk) < 3.2) {
    float dRk = min(
      sdEllipsoid(rk, vec3(0.68, 0.34, 0.56)),
      sdEllipsoid(rk - vec3(-0.62, -0.12, 0.25), vec3(0.42, 0.22, 0.36))
    );
    if (dRk < res.x) res = vec2(dRk * 0.88, 4.0);
  }
  return res;
}

vec3 calcLandNormal(vec3 p) {
  int z = loopZero();
  vec3 n = vec3(0.0);
  for (int i = z; i < 4; i++) {
    vec3 e = 0.5773 * (2.0 * vec3((((i + 3) >> 1) & 1), ((i >> 1) & 1), (i & 1)) - 1.0);
    n += e * mapLand(p + e * 0.022).x;
  }
  return normalize(n);
}

// Soft Sunlit Positive Midday Sky + High Zenith Sun (eye-comfortable, zero harsh glare!)
vec3 evalSkyGradient(vec3 rd, vec3 sunDir) {
  float h = clamp(rd.y, 0.0, 1.0);
  vec3 zenith = vec3(0.22, 0.54, 0.82);
  vec3 mid    = vec3(0.44, 0.73, 0.88);
  vec3 horiz  = vec3(0.73, 0.86, 0.89);

  vec3 sky = mix(horiz, mid, smoothstep(0.0, 0.24, h));
  sky = mix(sky, zenith, smoothstep(0.22, 0.74, h));

  // Warm gentle golden midday zenith sun corona + subtle sunbeams
  float mu = max(dot(rd, sunDir), 0.0);
  vec3 sRight = normalize(cross(vec3(0.0, 1.0, 0.0), sunDir));
  vec3 sUp = cross(sunDir, sRight);
  float rayAng = atan(dot(rd, sUp), dot(rd, sRight));
  float sunRays = (0.5 + 0.5 * sin(rayAng * 10.0)) * pow(mu, 8.0) * 0.14;

  sky += vec3(0.26, 0.22, 0.10) * pow(mu, 4.5) * 0.42;
  sky += vec3(0.88, 0.80, 0.48) * (pow(mu, 24.0) * 0.46 + sunRays);
  float sunDisc = smoothstep(0.9922, 0.9960, mu);
  sky = mix(sky, vec3(0.96, 0.90, 0.66), sunDisc);
  return sky;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  uv.x -= 0.07;
  float t = uTime;
  int z0 = loopZero();
  gPalmSwayL = sin(t * 0.85 - 3.85) * 0.08;
  gPalmSwayR = sin(t * 0.85 + 5.05) * 0.08;

  // Locked, rock-steady bright tropical cove camera angled gently upward so zenith sun beams cleanly
  vec3 ro = vec3(0.0, 1.80, -4.90);
  vec3 ta = vec3(0.0, 2.02, 6.50);
  mat3 cam = buildCamera(ro, ta);
  vec3 rd = normalize(cam * vec3(uv, 1.38));

  // Radiant zenith midday sun clearly visible high in the open upper-right sky
  vec3 sunDir = normalize(vec3(0.43, 0.27, 0.86));
  vec3 zenithLight = normalize(vec3(0.24, 0.90, 0.36));

  float landT = 0.0;
  float landMat = 0.0;
  for (int i = z0; i < 44; i++) {
    vec3 p = ro + rd * landT;
    vec2 h = mapLand(p);
    if (h.x < 0.014) { landMat = h.y; break; }
    landT += h.x;
    if (landT > 76.0) break;
  }

  float waterT = -1.0;
  if (rd.y < -0.002) {
    float wt = (0.0 - ro.y) / rd.y;
    if (wt > 0.0 && wt < 105.0) {
      for (int s = z0; s < 2; s++) {
        vec3 wp = ro + rd * wt;
        wt += (wp.y - oceanHeight(wp.xz, t)) / max(-rd.y, 0.08) * 0.7;
      }
      waterT = wt;
    }
  }

  // Soft sunlit sky + gentle warm-cream cumulus clouds (comfortable on the eyes)
  vec3 col = evalSkyGradient(rd, sunDir);
  float cloudDens = 0.0;
  if (rd.y > 0.02) {
    float ct = 11.2 / max(rd.y, 0.03);
    vec2 cp = rd.xz * ct * 0.048 + vec2(t * 0.018, -t * 0.005);
    float rawCloud = fbm2(cp) * 0.72 + vnoise2(cp * 2.1 + vec2(3.1, 1.7)) * 0.28;
    float sunClear = 1.0 - smoothstep(0.955, 0.992, max(dot(rd, sunDir), 0.0));
    float cMask = smoothstep(0.56, 0.80, rawCloud) * smoothstep(0.04, 0.18, rd.y) * smoothstep(0.78, 0.26, rd.y) * sunClear;
    float topLit = smoothstep(0.36, 0.70, vnoise2(cp - vec2(0.08, 0.12))) * 0.55 + 0.45;
    vec3 cloudCol = mix(vec3(0.75, 0.83, 0.88), vec3(0.89, 0.91, 0.90), clamp(topLit, 0.0, 1.0));
    col = mix(col, cloudCol, cMask * 0.84);
    cloudDens = cMask;
  }

  vec3 viewN = vec3(0.0, 0.0, 1.0);
  float metaDist = 90.0;
  float metaMat = 0.0;
  float sunMu = max(dot(rd, sunDir), 0.0);
  float asciiDens = clamp(0.06 + 0.18 * smoothstep(0.42, 0.0, max(rd.y, 0.0)) + cloudDens * 0.30 + pow(sunMu, 12.0) * 0.84, 0.04, 0.90);
  if (sunMu > 0.985) metaMat = 1.0;

  bool hitWater = (waterT > 0.0) && (landMat < 0.5 || waterT < landT);
  bool hitLand = (landMat > 0.5) && (!hitWater || landT <= waterT);

  if (hitWater) {
    vec3 wp = ro + rd * waterT;
    float eps = 0.09 + waterT * 0.004;
    float h0 = oceanHeight(wp.xz, t);
    float hx = oceanHeight(wp.xz + vec2(eps, 0.0), t);
    float hz = oceanHeight(wp.xz + vec2(0.0, eps), t);
    vec3 wn = normalize(vec3(h0 - hx, eps * 1.25, h0 - hz));

    viewN = vec3(dot(wn, cam[0]), dot(wn, cam[1]), dot(wn, cam[2]));
    metaDist = waterT;
    metaMat = 0.25;

    vec3 reflDir = reflect(rd, wn);
    reflDir.y = max(reflDir.y, 0.01);
    vec3 skyRefl = evalSkyGradient(reflDir, sunDir);

    float sz = shoreZ(wp.x, t);
    float shoreDist = max(0.0, wp.z - sz);
    float shallow = exp(-shoreDist * 0.13);
    float crest = smoothstep(-0.08, 0.18, h0);

    // Relaxing calm Maldives aquamarine shallows -> warm sunny sapphire horizon
    vec3 deepSea = mix(vec3(0.11, 0.42, 0.72), vec3(0.14, 0.60, 0.78), crest);
    vec3 lagoon = mix(vec3(0.14, 0.66, 0.74), vec3(0.26, 0.79, 0.78), crest);
    vec3 waterBase = mix(deepSea, lagoon, shallow);
    float shallowCaust = pow(clamp(1.0 - abs(vnoise2(wp.xz * 1.5 + vec2(t * 0.3, -t * 0.2)) * 2.0 - 1.0), 0.0, 1.0), 3.0);
    waterBase += vec3(0.18, 0.78, 0.78) * shallowCaust * shallow * 0.22;

    float fresnel = 0.08 + 0.56 * pow(1.0 - max(dot(-rd, wn), 0.0), 3.6);
    vec3 halfV = normalize(sunDir - rd);
    float specWide = pow(max(dot(wn, halfV), 0.0), 28.0) * 0.26;
    float specSharp = pow(max(dot(wn, halfV), 0.0), 170.0) * 0.85;

    col = mix(waterBase, skyRefl, clamp(fresnel * 0.40, 0.0, 0.50));
    col += vec3(0.92, 0.88, 0.70) * (specWide + specSharp);

    // Soft pearl-cream surf foam bands (zero harsh white blocks)
    float foamLine1 = exp(-pow(shoreDist * 2.4, 2.0));
    float foamLine2 = exp(-pow((shoreDist - 1.55) * 2.0, 2.0)) * (0.46 + 0.54 * sin(t * 1.3 + wp.x * 0.65));
    float foamNoise = vnoise2(wp.xz * 2.4 + vec2(0.0, -t * 0.42));
    float foam = clamp((foamLine1 * 1.12 + foamLine2 * 0.62) * smoothstep(0.28, 0.68, foamNoise), 0.0, 1.0);
    col = mix(col, vec3(0.88, 0.91, 0.90), foam * 0.86);

    float fog = 1.0 - exp(-waterT * 0.011);
    col = mix(col, vec3(0.71, 0.85, 0.89), fog * 0.54);
    asciiDens = clamp(0.14 + crest * 0.20 + specWide * 0.38 + specSharp * 0.36 + foam * 0.48, 0.10, 0.82);
    if (specSharp > 0.32) metaMat = 1.0;
  } else if (hitLand) {
    vec3 p = ro + rd * landT;
    vec3 n = calcLandNormal(p);
    viewN = vec3(dot(n, cam[0]), dot(n, cam[1]), dot(n, cam[2]));
    metaDist = landT;

    float diff = clamp(dot(n, zenithLight), 0.0, 1.0);
    float rim = pow(clamp(1.0 - max(dot(n, -rd), 0.0), 0.0, 1.0), 2.2);

    if (landMat < 1.5) {
      float sz = shoreZ(p.x, t);
      float wet = smoothstep(1.30, 0.0, sz - p.z);
      float grain = vnoise2(p.xz * 2.6);
      // Warm gentle sun-baked linen sand (soothing, zero glare)
      vec3 drySand = mix(vec3(0.80, 0.72, 0.55), vec3(0.88, 0.82, 0.67), grain);
      vec3 wetSand = vec3(0.66, 0.61, 0.48);
      vec3 lit = mix(drySand, wetSand, wet * 0.46) * (0.80 + 0.24 * diff);
      if (wet > 0.06) {
        vec3 refl = reflect(rd, n);
        lit = mix(lit, evalSkyGradient(vec3(refl.x, max(refl.y, 0.02), refl.z), sunDir), wet * 0.30);
      }
      vec2 sf = p.xz - vec2(-2.25, 0.45);
      float sAng = atan(sf.y, sf.x);
      float sRad = 0.20 + 0.085 * cos(sAng * 5.0);
      if (length(sf) < sRad) {
        lit = vec3(0.86, 0.42, 0.32);
      }
      float foam = exp(-pow((sz - p.z) * 3.0, 2.0)) * smoothstep(0.32, 0.72, vnoise2(p.xz * 2.6));
      col = mix(lit, vec3(0.88, 0.91, 0.90), foam * 0.86);
      metaMat = (foam > 0.44) ? 0.25 : 0.50;
      asciiDens = clamp(0.11 + diff * 0.22 + foam * 0.46 + wet * 0.08, 0.09, 0.78);
    } else if (landMat < 2.5) {
      vec3 bark = mix(vec3(0.46, 0.33, 0.21), vec3(0.62, 0.47, 0.31), 0.5 + 0.5 * sin(p.y * 14.0));
      col = bark * (0.62 + 0.44 * diff) + vec3(0.84, 0.76, 0.56) * rim * 0.18;
      metaMat = 0.75;
      asciiDens = clamp(0.36 + diff * 0.22 + rim * 0.22, 0.28, 0.84);
    } else if (landMat < 4.5) {
      vec3 rock = mix(vec3(0.64, 0.59, 0.50), vec3(0.78, 0.74, 0.64), vnoise2(p.xz * 3.0));
      col = rock * (0.66 + 0.38 * diff);
      metaMat = 0.50;
      asciiDens = clamp(0.24 + diff * 0.26, 0.18, 0.80);
    } else {
      vec3 frond = mix(vec3(0.11, 0.52, 0.26), vec3(0.42, 0.76, 0.30), diff);
      col = frond * (0.62 + 0.46 * diff) + vec3(0.82, 0.90, 0.62) * rim * 0.22;
      metaMat = 0.75;
      asciiDens = clamp(0.38 + diff * 0.22 + rim * 0.24, 0.30, 0.86);
    }
  }

  // Cheerful white sailboat gliding across the sunny right-side turquoise sea
  vec3 boatPos = vec3(6.8 + sin(t * 0.09) * 1.4, 0.04, 24.0);
  vec3 toBoat = boatPos - ro;
  float bDist = length(toBoat);
  if ((!hitLand || bDist < landT) && (!hitWater || bDist < waterT + 1.5)) {
    vec3 bLocal = (ro + rd * bDist) - boatPos;
    bool inMainSail = bLocal.y > 0.28 && bLocal.y < 2.25 && bLocal.x > -0.06 && bLocal.x < (2.25 - bLocal.y) * 0.56;
    bool inJib = bLocal.y > 0.32 && bLocal.y < 1.75 && bLocal.x < -0.10 && bLocal.x > -(1.75 - bLocal.y) * 0.34;
    bool inHull = bLocal.y > -0.02 && bLocal.y < 0.28 && abs(bLocal.x) < (0.86 - max(0.0, 0.14 - bLocal.y) * 1.4);
    if (inMainSail || inJib) {
      col = vec3(0.92, 0.93, 0.90);
      asciiDens = 0.86;
      metaDist = bDist;
      metaMat = 1.0;
    } else if (inHull) {
      col = vec3(0.16, 0.36, 0.56);
      asciiDens = 0.78;
      metaDist = bDist;
      metaMat = 0.75;
    }
  }

  // Eye-comfortable sunlit daylight tone curve (soft ceiling ~0.85 prevents white-screen fatigue!)
  float peak = max(col.r, max(col.g, col.b));
  float mapped = (peak * 0.86) / (0.86 + 0.16 * peak);
  col = (peak > 1e-4) ? col * (mapped / peak) : col;
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = clamp(mix(vec3(lum), col, 1.08), 0.0, 0.90);
  outColor = vec4(col, asciiDens);
  outMeta = packMeta(viewN, metaDist, metaMat);
}
`;

/* ==========================================================================
   SCENE 3: 3D ALPINE MILKY WAY & MIRROR TARN (milkyway) — Sleek & Serene
   ========================================================================== */

const FRAG_MILKYWAY = GLSL_COMMON + `
float mountainHeight(vec2 xz) {
  float valleyAxis = 0.55 * sin(xz.y * 0.10);
  float valleyDist = abs(xz.x - valleyAxis);
  float lakeBasin = smoothstep(2.4, 6.8, valleyDist) + smoothstep(24.0, 44.0, xz.y) * 0.48;

  float h = 0.0;
  float amp = 2.30;
  vec2 p = xz * 0.086;
  mat2 m = mat2(0.8, -0.6, 0.6, 0.8);
  int z0 = loopZero();
  for (int i = z0; i < 3; i++) {
    float n = 1.0 - abs(vnoise2(p) * 2.0 - 1.0);
    h += n * n * amp;
    p = m * p * 2.04 + vec2(7.3, 13.1);
    amp *= 0.48;
  }
  float distBoost = smoothstep(14.0, 48.0, xz.y) * 1.85;
  float rawH = (h + distBoost) * clamp(lakeBasin, 0.0, 1.22) - 1.22;

  // Sculpted foreground alpine pine silhouettes along lower left & right valley flanks (O(1))
  float pineZone = smoothstep(3.2, 6.2, valleyDist) * smoothstep(22.0, 7.0, xz.y) * smoothstep(2.4, 0.4, rawH);
  if (pineZone > 0.01) {
    vec2 pineCell = floor(xz * 0.85);
    vec2 pineF = fract(xz * 0.85) - 0.5;
    float pRand = hash12(pineCell + vec2(3.7, 9.1));
    if (pRand > 0.36) {
      vec2 pOff = (vec2(hash12(pineCell * 1.7), hash12(pineCell * 2.3)) - 0.5) * 0.36;
      float rTree = length(pineF - pOff);
      float treeCone = clamp(1.0 - rTree * 3.1, 0.0, 1.0) * (0.58 + 0.42 * pRand);
      rawH += treeCone * pineZone * 0.95;
    }
  }

  vec2 dCamp = xz - vec2(-3.2, 5.6);
  float dCamp2 = dot(dCamp, dCamp);
  if (dCamp2 < 16.0) {
    float campLedge = 1.12 * exp(-dCamp2 * 0.38);
    return max(rawH, campLedge - 0.58);
  }
  return rawH;
}

// Fast analytic galactic sky for lake reflection (zero nested 3D loop!)
vec3 evalCosmicSkyFast(vec3 rd) {
  vec3 col = mix(vec3(0.014, 0.024, 0.068), vec3(0.004, 0.005, 0.015), smoothstep(0.0, 0.55, max(rd.y, 0.0)));
  vec3 gr = rd;
  gr.xy *= rot2(-0.42);
  float galLat = (gr.y - 0.14) - 0.055 * sin(gr.x * 3.8);
  float band = exp(-galLat * galLat * 26.0);
  float core = exp(-(galLat * galLat * 28.0 + (gr.x - 0.32) * (gr.x - 0.32) * 7.5));
  float n = vnoise2(gr.xy * 5.2);
  vec3 bandCol = mix(vec3(0.42, 0.34, 0.85), vec3(0.92, 0.76, 0.48), core * 0.85);
  col += bandCol * band * (0.35 + 0.55 * n) * 0.62;
  return col;
}

// Refined 3D Volumetric Milky Way with clean Great Rift dust canyon & crisp stars
vec3 evalCosmicSky(vec3 rd, float t, out float starDens) {
  int z0 = loopZero();
  vec3 col = mix(vec3(0.014, 0.024, 0.068), vec3(0.004, 0.005, 0.015), smoothstep(0.0, 0.58, max(rd.y, 0.0)));
  float airglow = exp(-max(rd.y, 0.0) * 11.5);
  col += vec3(0.04, 0.13, 0.24) * airglow * 0.36;

  // Sweep the galactic band gracefully across the open sky & upper-right flank
  vec3 gr = rd;
  gr.xy *= rot2(-0.44);
  float galLat = (gr.y - 0.085) - 0.055 * sin(gr.x * 3.8);
  float galLon = gr.x;
  float bandEnv = exp(-galLat * galLat * 26.0);
  float wideHalo = exp(-galLat * galLat * 6.5);
  float coreEnv = exp(-(galLat * galLat * 26.0 + (galLon - 0.36) * (galLon - 0.36) * 7.0));

  // 8 fast volumetric steps (2 cheap vnoise3 samples per step -> compiles in <25ms!)
  vec3 galAcc = vec3(0.0);
  float densAcc = 0.0;
  float dustAcc = 0.0;
  for (int i = z0; i < 8; i++) {
    float z = 1.65 + float(i) * 0.46;
    vec3 gp = gr * z + vec3(0.0, 0.0, t * 0.016);
    float cloud = vnoise3(gp * vec3(1.6, 2.5, 1.6)) * 0.65 + vnoise3(gp * vec3(3.3, 4.8, 3.0) + vec3(4.1, 1.7, 8.3)) * 0.35;
    float riftLat = galLat - 0.032 * (cloud - 0.5);
    float rift = exp(-riftLat * riftLat * 165.0) * smoothstep(0.32, 0.68, cloud);

    float emission = (bandEnv * smoothstep(0.24, 0.78, cloud) + wideHalo * 0.24 * cloud) * (1.0 - 0.86 * rift);
    float nebShift = vnoise3(gp * 1.45 + vec3(7.2, 2.8, 5.1));
    vec3 stepCol = mix(vec3(0.46, 0.38, 0.94), vec3(0.96, 0.80, 0.48), coreEnv * 0.88);
    stepCol += vec3(0.86, 0.28, 0.76) * wideHalo * smoothstep(0.50, 0.82, nebShift) * 0.78;
    stepCol += vec3(0.20, 0.68, 0.96) * wideHalo * smoothstep(0.50, 0.82, 1.0 - nebShift) * 0.68;
    stepCol *= (0.64 + 1.15 * coreEnv);

    galAcc += stepCol * emission * 0.27;
    densAcc += emission * 0.18;
    dustAcc += rift * bandEnv * 0.12;
  }

  col += galAcc * smoothstep(-0.04, 0.08, rd.y);
  col *= (1.0 - clamp(dustAcc * 0.48, 0.0, 0.58));

  // Delicate high-altitude aurora borealis curtain shimmering softly in open right alpine sky
  float aurMask = smoothstep(0.08, 0.20, rd.y) * smoothstep(0.46, 0.22, rd.y) * smoothstep(0.16, 0.42, rd.x);
  if (aurMask > 0.005) {
    float wave = sin(rd.x * 10.5 + t * 0.26 + vnoise2(vec2(rd.x * 3.0, t * 0.08)) * 2.2);
    float curtain = pow(0.5 + 0.5 * wave, 1.8) * smoothstep(0.20, 0.72, vnoise2(vec2(rd.x * 5.2 - t * 0.10, rd.y * 2.2)));
    vec3 aurCol = mix(vec3(0.16, 0.94, 0.76), vec3(0.54, 0.46, 0.98), smoothstep(0.14, 0.38, rd.y));
    col += aurCol * curtain * aurMask * 0.78;
    densAcc += curtain * aurMask * 0.50;
  }

  // Luminous sculpted 3D Crescent Moon in the upper-left alpine sky
  vec3 moonDir = normalize(vec3(-0.46, 0.30, 0.84));
  float moonCos = dot(rd, moonDir);
  if (moonCos > 0.94) {
    vec3 mRight = normalize(cross(vec3(0.0, 1.0, 0.0), moonDir));
    vec3 mUp = cross(moonDir, mRight);
    vec2 mLocal = vec2(dot(rd, mRight), dot(rd, mUp));
    float mRad = length(mLocal);
    float moonHalo = exp(-mRad * 26.0) * 0.36;
    col += vec3(0.56, 0.68, 0.98) * moonHalo;
    float disc = smoothstep(0.036, 0.031, mRad);
    float shadowCut = smoothstep(0.031, 0.025, length(mLocal - vec2(0.015, 0.008)));
    float crescent = clamp(disc - shadowCut * 0.92, 0.0, 1.0);
    col += vec3(0.98, 0.96, 0.90) * crescent * 1.35;
    densAcc += crescent * 0.92 + moonHalo * 0.28;
  }

  // Crisp 3-shell twinkling pinpoint starfield
  float starGlow = 0.0;
  vec2 skyAngles = vec2(atan(rd.x, max(rd.z, 0.001)), asin(clamp(rd.y, -1.0, 1.0)));
  for (int s = z0; s < 3; s++) {
    float sf = float(s);
    float freq = 19.0 + sf * 14.0;
    vec2 sp = skyAngles * freq + vec2(sf * 17.3, sf * 9.1);
    vec2 cell = floor(sp);
    vec2 f = fract(sp) - 0.5;
    float h1 = hash12(cell + sf * 37.0);
    float h2 = hash12(cell * 1.73 + vec2(11.3, 29.7) + sf * 19.0);
    float h3 = hash12(cell * 2.41 + vec2(5.1, 13.9) + sf * 23.0);
    float thresh = (0.875 - sf * 0.025) - bandEnv * 0.07;
    if (h1 > thresh) {
      vec2 off = (vec2(h2, h3) - 0.5) * 0.62;
      float d = length(f - off);
      float tw = 0.62 + 0.38 * sin(t * (1.2 + h2 * 2.8) + h3 * TAU);
      float bright = smoothstep(0.21 - sf * 0.035, 0.03, d) * tw;
      vec3 sCol = (h2 < 0.28) ? vec3(0.58, 0.84, 1.0) :
                  (h2 > 0.76) ? vec3(1.0, 0.84, 0.56) :
                                vec3(0.95, 0.96, 1.0);
      col += sCol * bright * (1.35 - sf * 0.24);
      starGlow = max(starGlow, bright * (0.94 - sf * 0.14));
    }
  }

  // Quiet occasional shooting star in the upper right sky
  float mCycle = fract(t * 0.10);
  if (mCycle < 0.14) {
    float u = mCycle / 0.14;
    vec3 head = normalize(vec3(0.62 - u * 0.74, 0.54 - u * 0.26, 1.0));
    vec3 tail = normalize(vec3(0.62 - max(0.0, u - 0.18) * 0.74, 0.54 - max(0.0, u - 0.18) * 0.26, 1.0));
    vec3 pa = rd - head, ba = tail - head;
    float hSeg = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
    float md = length(pa - ba * hSeg);
    float streak = exp(-md * 250.0) * (1.0 - hSeg) * sin(u * PI);
    col += vec3(0.90, 0.94, 1.0) * streak * 2.0;
    starGlow = max(starGlow, streak);
  }

  starDens = clamp(0.015 + densAcc * 0.88 + starGlow * 0.94 + airglow * 0.10, 0.015, 0.94);
  return col;
}

vec3 calcMountainNormal(vec3 p) {
  float e = 0.09 + length(p.xz) * 0.004;
  float hL = mountainHeight(p.xz - vec2(e, 0.0));
  float hR = mountainHeight(p.xz + vec2(e, 0.0));
  float hD = mountainHeight(p.xz - vec2(0.0, e));
  float hU = mountainHeight(p.xz + vec2(0.0, e));
  return normalize(vec3(hL - hR, 2.0 * e, hD - hU));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  uv.x -= 0.07;
  float t = uTime;
  int z0 = loopZero();

  // Locked, rock-steady 3D alpine tarn camera
  vec3 ro = vec3(0.0, 2.05, -5.5);
  vec3 ta = vec3(0.0, 3.06, 6.5);
  mat3 cam = buildCamera(ro, ta);
  vec3 rd = normalize(cam * vec3(uv, 1.34));

  float mT = 0.0;
  bool hitMtn = false;
  for (int i = z0; i < 38; i++) {
    vec3 p = ro + rd * mT;
    float h = p.y - mountainHeight(p.xz);
    if (h < 0.025 + mT * 0.003) { hitMtn = true; break; }
    mT += h * 0.60;
    if (mT > 58.0) break;
  }

  float lakeT = (rd.y < -0.003) ? (-ro.y / rd.y) : -1.0;
  bool hitLake = (lakeT > 0.0 && lakeT < 36.0) && (!hitMtn || lakeT < mT);

  // Analytic invariant: at (-3.2, 5.6), rawH <= -0.58 < campLedge - 0.58 = 0.54 exactly
  const vec3 campPos = vec3(-3.2, 0.54 + 0.18, 5.6);
  float campFlicker = 0.86 + 0.14 * sin(t * 7.5) * sin(t * 4.3);

  vec3 col = vec3(0.0);
  vec3 viewN = vec3(0.0, 0.0, 1.0);
  float metaDist = 60.0;
  float metaMat = 0.0;
  float asciiDens = 0.03;

  if (hitLake) {
    vec3 lp = ro + rd * lakeT;
    float r1 = sin(lp.z * 3.4 + t * 1.1 + sin(lp.x * 1.5) * 0.6) * 0.016;
    float r2 = cos(lp.x * 4.8 - t * 1.4) * 0.012;
    vec3 wn = normalize(vec3(r1, 1.0, r2));
    viewN = vec3(dot(wn, cam[0]), dot(wn, cam[1]), dot(wn, cam[2]));
    metaDist = lakeT;
    metaMat = 0.25;

    vec3 reflRd = reflect(rd, wn);
    reflRd.y = max(reflRd.y, 0.01);
    vec3 skyRefl = evalCosmicSkyFast(reflRd);

    float refMtn = mountainHeight(lp.xz + reflRd.xz * 12.0) / 14.0;
    float mtnMask = smoothstep(refMtn - 0.06, refMtn + 0.08, reflRd.y);
    vec3 reflCol = mix(vec3(0.018, 0.025, 0.065), skyRefl * 0.90, mtnMask);

    // Subtle warm lantern/campfire shimmer on the left edge of the tarn
    vec2 toCamp = lp.xz - campPos.xz;
    float campRefl = exp(-abs(toCamp.x) * 1.6 - max(0.0, -toCamp.y) * 0.24) * step(lp.z, campPos.z + 1.2);
    reflCol += vec3(0.95, 0.54, 0.20) * campRefl * campFlicker * (0.45 + 0.40 * sin(lp.z * 8.0 + t * 4.2));

    float fresnel = 0.22 + 0.68 * pow(1.0 - max(dot(-rd, wn), 0.0), 3.0);
    col = mix(vec3(0.012, 0.018, 0.048), reflCol, fresnel);
    float fog = 1.0 - exp(-lakeT * 0.038);
    col = mix(col, vec3(0.045, 0.06, 0.14), fog * 0.48);
    float rLum = dot(col, vec3(0.3, 0.55, 0.15));
    asciiDens = clamp(0.07 + rLum * 1.15 + campRefl * 0.55, 0.06, 0.78);
  } else if (hitMtn) {
    vec3 p = ro + rd * mT;
    vec3 n = calcMountainNormal(p);
    viewN = vec3(dot(n, cam[0]), dot(n, cam[1]), dot(n, cam[2]));
    metaDist = mT;
    metaMat = 0.50;

    vec3 moonDir = normalize(vec3(0.45, 0.58, 0.62));
    float diff = clamp(dot(n, moonDir), 0.0, 1.0);
    float rim = pow(clamp(1.0 - max(dot(n, -rd), 0.0), 0.0, 1.0), 2.3);
    float snow = smoothstep(1.05, 2.85, p.y) * smoothstep(0.42, 0.80, n.y);
    vec3 rockCol = mix(vec3(0.045, 0.055, 0.13), vec3(0.13, 0.16, 0.32), vnoise2(p.xz * 0.48));
    vec3 albedo = mix(rockCol, vec3(0.52, 0.58, 0.86), snow * 0.72);

    vec3 lit = albedo * (vec3(0.18, 0.20, 0.40) + vec3(0.72, 0.76, 0.96) * diff * 1.05);
    lit += vec3(0.54, 0.46, 0.92) * rim * (0.34 + 0.44 * snow);

    vec3 toC = campPos - p;
    float cDist = length(toC);
    float cAtten = campFlicker / (1.0 + cDist * cDist * 0.62);
    float cDiff = max(dot(n, toC / max(cDist, 0.01)), 0.0);
    lit += vec3(0.95, 0.50, 0.18) * cAtten * (0.38 + 1.15 * cDiff);

    float heightMist = exp(-max(p.y, 0.0) * 0.60);
    float distFog = 1.0 - exp(-mT * 0.042);
    vec3 mistCol = mix(vec3(0.055, 0.075, 0.18), vec3(0.15, 0.12, 0.34), smoothstep(10.0, 42.0, mT));
    col = mix(lit, mistCol, clamp(distFog * 0.74 + heightMist * distFog * 0.30, 0.0, 0.85));
    asciiDens = clamp(0.10 + diff * 0.38 + snow * 0.30 + rim * 0.24 + cAtten * 0.52, 0.08, 0.88);
  } else {
    float sDens = 0.0;
    col = evalCosmicSky(rd, t, sDens);
    asciiDens = sDens;
    metaMat = (sDens > 0.78) ? 1.0 : 0.0;
  }

  vec3 toFire = campPos - ro;
  float fDist = length(toFire);
  if (!hitMtn || fDist < mT + 0.4) {
    float dFire = length(rd - toFire / fDist) * fDist;
    float fireCore = exp(-dFire * dFire * 36.0) * campFlicker;
    float fireHalo = exp(-dFire * dFire * 4.2) * campFlicker;
    col += vec3(1.18, 0.78, 0.32) * fireCore + vec3(0.92, 0.40, 0.14) * fireHalo * 0.46;
    if (fireCore > 0.22) { asciiDens = max(asciiDens, 0.92); metaMat = 1.0; }

    // Cozy warm glowing A-frame stargazer tent nestled beside the campfire
    vec3 tentPos = campPos + vec3(-0.72, 0.06, 0.22);
    vec3 toTent = tentPos - ro;
    float tDist = length(toTent);
    vec3 tLocal = (ro + rd * tDist) - tentPos;
    if (tLocal.y > -0.02 && tLocal.y < 0.52 && abs(tLocal.x) < (0.52 - tLocal.y) * 0.78 && abs(tLocal.z) < 0.55) {
      float innerGlow = 0.65 + 0.35 * (1.0 - tLocal.y / 0.52);
      col = mix(col, vec3(1.02, 0.68, 0.30) * innerGlow, 0.88);
      asciiDens = max(asciiDens, 0.84);
      metaMat = 0.75;
    }
  }

  col = vibrantTone(col * (1.02 + 0.05 * uMode), 1.18);
  outColor = vec4(col, asciiDens);
  outMeta = packMeta(viewN, metaDist, metaMat);
}
`;

/* ==========================================================================
   SCENE 4: 3D MISTY CHINESE MOUNTAIN VILLAGE, BRIDGES, STAIRS & MYTHIC DRAGON (dragon)
   ========================================================================== */

const FRAG_DRAGON = GLSL_COMMON + `
const vec2 SPIRE_C = vec2(0.0, 6.2);
const float DRAGON_ARC = 9.15; // ~1.46 fluid sinuous turns weaving around the upper sacred massif

// Hoisted per-frame invariants (scalar globals only — prevents D3D11 FXC register spilling)
float gHeadAng;
float gWaveT;
vec3 gHeadPos, gHeadFwd, gHeadRight, gHeadUp;
vec3 gLimbPos0, gLimbFwd0, gLimbRight0, gLimbUp0;
vec3 gLimbPos1, gLimbFwd1, gLimbRight1, gLimbUp1;

float safeAtan(float y, float x) {
  return (abs(x) + abs(y) < 1e-5) ? 0.0 : atan(y, x);
}

// Living fluid silk-wave spine + analytical dS/du tangent (traveling radial & vertical S-undulations!)
vec3 spineWithDerivLocal(float u, float t, out vec3 dS_du) {
  float a = gHeadAng - u * DRAGON_ARC;
  float ca = cos(a), sa = sin(a);
  float w1 = a * 2.0 - 0.50;
  float w2 = u * 7.8 - t * 1.35;
  float w3 = a * 2.0 + gWaveT;
  float w4 = u * 8.4 - t * 1.45 + 0.65;

  float r = mix(2.95, 3.92, u) + 0.30 * cos(w1) + 0.46 * sin(w2);
  float dr_du = (3.92 - 2.95) + 0.30 * (2.0 * DRAGON_ARC) * sin(w1) + 0.46 * 7.8 * cos(w2);

  float neckLift = 0.18 * exp(-u * u * 26.0);
  float y = mix(7.68, 4.86, u) + 0.28 * sin(w3) + 0.44 * sin(w4) + neckLift;
  float dy_du = (4.86 - 7.68) - 0.28 * (2.0 * DRAGON_ARC) * cos(w3) + 0.44 * 8.4 * cos(w4) - 52.0 * u * neckLift;

  dS_du = vec3(
    dr_du * ca + r * sa * DRAGON_ARC,
    dy_du,
    dr_du * sa - r * ca * DRAGON_ARC
  );
  return vec3(ca * r, y, sa * r);
}

void initDragonInvariants(float t) {
  gHeadAng = -2.85 + t * 0.21;
  gWaveT = t * 0.34;

  vec3 dH;
  vec3 hL = spineWithDerivLocal(0.0, t, dH);
  gHeadPos = vec3(hL.x + SPIRE_C.x, hL.y, hL.z + SPIRE_C.y);
  // Regal, gently poised level dragon head gliding smoothly across fluid swimming waves
  gHeadFwd = normalize(vec3(-dH.x, clamp(-dH.y * 0.14, -2.4, 3.2), -dH.z));
  gHeadRight = normalize(cross(vec3(0.0, 1.0, 0.0), gHeadFwd));
  gHeadUp = cross(gHeadFwd, gHeadRight);

  vec3 dL0;
  vec3 l0 = spineWithDerivLocal(0.18, t, dL0);
  gLimbPos0 = vec3(l0.x + SPIRE_C.x, l0.y, l0.z + SPIRE_C.y);
  gLimbFwd0 = normalize(-dL0);
  gLimbRight0 = normalize(cross(vec3(0.0, 1.0, 0.0), gLimbFwd0));
  gLimbUp0 = cross(gLimbFwd0, gLimbRight0);

  vec3 dL1;
  vec3 l1 = spineWithDerivLocal(0.54, t, dL1);
  gLimbPos1 = vec3(l1.x + SPIRE_C.x, l1.y, l1.z + SPIRE_C.y);
  gLimbFwd1 = normalize(-dL1);
  gLimbRight1 = normalize(cross(vec3(0.0, 1.0, 0.0), gLimbFwd1));
  gLimbUp1 = cross(gLimbFwd1, gLimbRight1);
}

// Fast zero-noise craggy Huangshan karst peak SDF (asymmetric leaning crags, sharp fractured ridges, stepped benches!)
float sdKarstSpire(vec3 p, vec2 c, float h, float rBase, float rTop, vec2 rotSeed) {
  float ty = clamp((p.y + 1.8) / (h + 1.8), 0.0, 1.0);
  // Asymmetric organic karst lean near upper summit so peaks never look like symmetrical tents!
  vec2 d = (p.xz - c) - rotSeed * ((ty * 0.22 + ty * ty * 0.18) * rBase);
  float r = length(d);
  float rBound = rBase * 1.50;
  if (r > rBound + 1.8 && p.y < h + 1.4) return r - rBound;
  vec2 dir = d / max(r, 1e-4);
  float u0 = dir.x * rotSeed.x - dir.y * rotSeed.y;
  float v0 = dir.x * rotSeed.y + dir.y * rotSeed.x;
  float tw = (ty - 0.45) * 0.62;
  vec2 uvR = normalize(vec2(u0 - v0 * tw, v0 + u0 * tw));
  float u = uvR.x, v = uvR.y;
  float c2 = u * u - v * v;
  float s2 = 2.0 * u * v;
  float c4 = c2 * c2 - s2 * s2;
  float c3 = u * (4.0 * u * u - 3.0);
  float s3 = v * (3.0 - 4.0 * v * v);

  // Steep craggy karst silhouette: vertical sheer mid-walls + crisp sculpted summit taper
  float cone = 1.0 - ty;
  float sheer = sqrt(max(1.0 - ty * ty * ty, 0.0));
  float profile = mix(cone, sheer, 0.28);
  // Pronounced stepped Mount Hua / Huangshan geological cliff benches & ledges
  float bench = 0.072 * sin(ty * 15.5 + u0 * 1.8) * smoothstep(0.95, 0.18, ty);
  float rad = rBase * (profile + bench) + rTop * 0.14 * smoothstep(1.0, 0.78, ty);

  // Sharp angular karst buttress fins extending high toward summit (craggy silhouette, zero tip glitches!)
  float tipCalm = smoothstep(0.0, 0.42, r) * smoothstep(0.995, 0.90, ty);
  float ridgeSharp = 0.26 * (1.0 - abs(c3)) + 0.19 * c4 + 0.16 * (abs(c2) - 0.5) + 0.12 * s3;
  rad += (ridgeSharp - 0.08) * (0.48 + 0.52 * (1.0 - ty)) * rBase * tipCalm;

  vec2 q2 = vec2(r - rad, p.y - h);
  return (length(max(q2, 0.0)) + min(max(q2.x, q2.y), 0.0)) * 0.58;
}

// Flattened zero-loop Chinese house / pagoda tier SDF (eliminates triple-nested D3D11 FXC loop!):
// flags: 0.0 = upper tier (no plinth), 1.0 = base floor (compact cliff plinth), 2.0 = crown tier (+ gold finial)
vec2 sdChineseHouseTier(vec3 p, vec3 pos, vec3 sz, vec2 yawCS, float flags) {
  vec3 dp = p - pos;
  vec3 hp = vec3(dp.x * yawCS.x - dp.z * yawCS.y, dp.y, dp.x * yawCS.y + dp.z * yawCS.x);

  vec2 res = vec2(9.0, 6.0);
  if (flags > 0.5 && flags < 1.5) {
    float slopeBack = clamp(-hp.y, 0.0, 0.72) * 0.42;
    vec3 fQ = abs(hp - vec3(0.0, -0.28, slopeBack)) - vec3(sz.x * 1.12, 0.30, sz.z * 1.15);
    res.x = (length(max(fQ, 0.0)) + min(max(fQ.x, max(fQ.y, fQ.z)), 0.0)) * 0.85;
  }

  // Warm rice-paper plaster & dark cedar timber walls with glowing lantern windows
  vec3 wQ = abs(hp - vec3(0.0, sz.y * 0.50, 0.0)) - vec3(sz.x, sz.y * 0.50, sz.z);
  float dWall = length(max(wQ, 0.0)) + min(max(wQ.x, max(wQ.y, wQ.z)), 0.0);
  if (dWall < res.x) res = vec2(dWall, 7.0);

  // Iconic tall concave sweeping Chinese tiled roof with upturned flying corner eaves (feiyan!)
  vec3 rp = hp - vec3(0.0, sz.y * 0.96, 0.0);
  float eW = sz.x * 1.50;
  float eD = sz.z * 1.50;
  float rx = abs(rp.x) / eW;
  float rz = abs(rp.z) / eD;
  float rE = max(rx, rz);
  float cL = max(length(vec2(rx, rz)) - 0.88, 0.0);
  float eaveFlare = (0.20 * rE * rE + 0.42 * cL * cL) * sz.y;
  float uRoof = max(1.0 - rE, 0.0);
  float roofTop = sz.y * 1.42 * (0.45 * uRoof + 0.55 * uRoof * uRoof) + eaveFlare;
  float roofBot = eaveFlare - 0.046;
  float dRoof = max((rE - 1.0) * min(eW, eD), max(rp.y - roofTop, roofBot - rp.y)) * 0.62;
  if (dRoof < res.x) res = vec2(dRoof, 8.0);

  // Burnished bronze-gold spire finial crowning top pagoda tiers
  if (flags > 1.5) {
    float dFinial = sdCapsule(hp, vec3(0.0, sz.y * 2.25, 0.0), vec3(0.0, sz.y * 2.25 + 0.38, 0.0), 0.028);
    if (dFinial < res.x) res = vec2(dFinial, 3.0);
  }
  return res;
}

// Unified arched bridge & cliff-hugging carved staircase SDF (merges 2 loops into 1 for fast D3D11 FXC compile!)
// isBridge=true: parabolic +Y stone arch + open crimson baluster railing (mat 6 & 9)
// isBridge=false: parabolic -Z cliff-hugging stair flight + compact stone retaining apron (mat 10 & 6)
vec2 sdBridgeOrStair(vec3 p, vec3 a, vec3 b, float curveAmt, float w, bool isBridge) {
  vec3 ba = b - a;
  float len = max(length(ba), 1e-4);
  float t = dot(p - a, ba) / (len * len);
  float tc = clamp(t, 0.0, 1.0);
  vec3 c = a + ba * tc;
  float arc = 4.0 * tc * (1.0 - tc);
  if (isBridge) c.y += arc * curveAmt;
  else c.z -= arc * curveAmt;

  vec3 dp = p - c;
  if (dot(dp, dp) > 1.25) return vec2(sqrt(dot(dp, dp)) - 0.72, 6.0);

  vec3 fwd = normalize(vec3(ba.x, 0.0, ba.z) + vec3(1e-4, 0.0, 0.0));
  vec3 right = vec3(-fwd.z, 0.0, fwd.x);
  float dx = abs(dot(dp, right));
  float dy = dp.y;
  float dz = isBridge ? (abs(t - tc) * len) : abs(dot(dp, fwd));

  if (isBridge) {
    float thick = mix(0.24, 0.095, arc);
    float dDeck = length(max(vec3(dx - w, abs(dy + thick * 0.5) - thick * 0.5, dz), 0.0)) - 0.018;
    float rx = abs(dx - w);
    float dTopRail = length(max(vec3(rx - 0.018, abs(dy - 0.165) - 0.022, dz), 0.0)) - 0.010;
    float postPhase = abs(fract(tc * 11.0) - 0.5) * (len / 11.0);
    float dPost = length(max(vec3(rx - 0.018, abs(dy - 0.085) - 0.085, max(dz, postPhase - 0.022)), 0.0)) - 0.008;
    float dRail = min(dTopRail, dPost) * 0.85;
    return (dRail < dDeck * 0.85) ? vec2(dRail, 9.0) : vec2(dDeck * 0.85, 6.0);
  }
  float dDeck = length(max(vec3(dx - w, abs(dy + 0.045) - 0.065, dz - 0.04), 0.0)) - 0.016;
  float dCurb = length(max(vec3(abs(dx - w) - 0.022, abs(dy - 0.055) - 0.045, dz - 0.04), 0.0)) - 0.010;
  float dSteps = min(dDeck, dCurb) * 0.82;
  float dSupport = length(max(vec3(dx - w * 0.88, abs(dy + 0.24) - 0.20, dz - 0.03), 0.0)) - 0.014;
  return (dSupport * 0.84 < dSteps) ? vec2(dSupport * 0.84, 6.0) : vec2(dSteps, 10.0);
}

// Redesigned mythic Chinese Long dragon body: serpentine musculature, fine serrated golden spine, feathered plume!
vec2 evalDragonBody(vec3 q, float u, float t) {
  vec3 dS;
  vec3 s0 = spineWithDerivLocal(u, t, dS);
  float du = clamp(dot(q - s0, dS) / max(dot(dS, dS), 1e-5), -0.042, 0.042);
  float uRef = clamp(u + du, 0.0, 1.0);
  s0 += dS * (uRef - u);
  u = uRef;

  vec3 T = normalize(-dS);
  vec3 U = normalize(vec3(0.0, 1.0, 0.0) - T * T.y);
  vec3 R = cross(U, T);

  vec3 rel = q - s0;
  float lx = dot(rel, R);
  float ly = dot(rel, U);
  float lz = dot(rel, T);

  // Sleek serpentine imperial taper: graceful neck -> strong chest -> fluid undulating body -> fine whip tail
  float neckCurve = mix(0.165, 0.250, smoothstep(0.0, 0.11, u));
  float bodyTaper = mix(1.0, 0.19, smoothstep(0.34, 0.99, u));
  float ribPulse = 1.0 + 0.04 * sin(u * 68.0);
  float rBody = neckCurve * bodyTaper * ribPulse;

  float dBody = length(vec3(lx * 1.06, ly * 0.94, lz)) - rBody;
  vec2 res = vec2(dBody * 0.80, 2.0);

  // Continuous fine serrated golden-jade dorsal spines (~30 crisp dragon teeth running along the spine!)
  float finMask = smoothstep(0.02, 0.065, u) * smoothstep(0.92, 0.78, u);
  if (finMask > 0.01) {
    float sw = 0.5 + 0.5 * sin(u * 185.0);
    float spikeWave = sw * sw * sw;
    float finMinY = rBody * 0.48;
    float finMaxY = rBody * (0.76 + 0.86 * spikeWave * finMask);
    float finW = (0.020 + 0.012 * spikeWave) * smoothstep(0.015, 0.055, u) * mix(0.45, 1.0, finMask);
    float dFin = length(vec3(lx, clamp(ly, finMinY, finMaxY) - ly, lz)) - finW;
    if (dFin * 0.78 < res.x) res = vec2(dFin * 0.78, 3.0);
  }

  // Graceful feathered emerald-gold dragon tail plume / flame fan at whip tip (u = 0.88..1.0)
  float plumeEnv = smoothstep(0.88, 0.955, u) * smoothstep(1.0, 0.975, u);
  if (plumeEnv > 0.01) {
    float featherWave = 0.68 + 0.32 * sin(u * 165.0);
    float pH = (0.19 * plumeEnv) * featherWave;
    float dPlumeUp = length(vec3(lx * 1.45, clamp(ly, 0.0, pH) - ly, lz)) - (0.024 * plumeEnv + 0.012);
    float dPlumeDn = length(vec3(lx * 1.45, clamp(ly, -pH * 0.72, 0.0) - ly, lz)) - (0.020 * plumeEnv + 0.010);
    float dPlume = min(dPlumeUp, dPlumeDn) * 0.78;
    if (dPlume < res.x) res = vec2(dPlume, (abs(ly) > pH * 0.55) ? 3.0 : 2.0);
  }
  return res;
}

// 4 sleek swimming Chinese dragon limbs with swept elbow flame tufts & fanned ivory-gold claws
vec2 evalDragonLimb(vec3 p, vec3 pos, vec3 rightV, vec3 upV, vec3 fwdV) {
  vec3 dp = p - pos;
  if (dot(dp, dp) > 0.95) return vec2(9.0, 2.0);
  vec3 lp = vec3(dot(dp, rightV), dot(dp, upV), dot(dp, fwdV));
  vec3 sp = vec3(abs(lp.x), lp.y, lp.z);
  float dUpper = sdCapsule(sp, vec3(0.16, -0.04, 0.04), vec3(0.28, -0.15, -0.22), 0.056);
  float dFore = sdCapsule(sp, vec3(0.28, -0.15, -0.22), vec3(0.31, -0.22, 0.06), 0.044);
  float dTuft = sdCapsule(sp, vec3(0.28, -0.15, -0.22), vec3(0.36, -0.10, -0.46), 0.028);
  float dLimb = smin(smin(dUpper, dFore, 0.045), dTuft, 0.035) * 0.84;
  vec3 cp = vec3(abs(sp.x - 0.32), sp.y + 0.22, sp.z - 0.05);
  float dC0 = sdCapsule(cp, vec3(0.0, 0.0, 0.0), vec3(0.0, -0.02, 0.20), 0.022);
  float dC1 = sdCapsule(cp, vec3(0.0, 0.0, 0.0), vec3(0.10, -0.01, 0.16), 0.019);
  float dClaw = min(dC0, dC1) * 0.84;
  return (dClaw < dLimb) ? vec2(dClaw, 3.0) : vec2(dLimb, 2.0);
}

// Full 3D Redesigned Mythic Jade Dragon SDF (exact 3D nearest-turn selection -> ZERO cuts or seams!)
vec2 mapDragon(vec3 p, float t) {
  vec3 q = vec3(p.x - SPIRE_C.x, p.y, p.z - SPIRE_C.y);
  float rXZ = length(q.xz);
  float dShell = length(vec2(max(abs(rXZ - 3.45) - 2.35, 0.0), max(abs(q.y - 6.45) - 3.30, 0.0)));
  if (dShell > 0.16) return vec2(dShell + 0.08, 2.0);

  // Exact 3D Euclidean nearest-turn selection sharing shared-angle cos(2a)/sin(2a) (zero extra trig!)
  float phi = safeAtan(q.z, q.x);
  float dPhi0 = mod(gHeadAng - phi + 0.42, TAU) - 0.42;
  float uA = clamp(dPhi0 / DRAGON_ARC, 0.0, 1.0);
  float uB = clamp((dPhi0 + TAU) / DRAGON_ARC, 0.0, 1.0);
  float aA = gHeadAng - uA * DRAGON_ARC;
  float aB = gHeadAng - uB * DRAGON_ARC;
  float c2A = 0.30 * cos(aA * 2.0 - 0.50);
  float s2A = 0.28 * sin(aA * 2.0 + gWaveT);
  float rA = mix(2.95, 3.92, uA) + c2A + 0.46 * sin(uA * 7.8 - t * 1.35);
  float rB = mix(2.95, 3.92, uB) + 0.30 * cos(aB * 2.0 - 0.50) + 0.46 * sin(uB * 7.8 - t * 1.35);
  float yA = mix(7.68, 4.86, uA) + s2A + 0.44 * sin(uA * 8.4 - t * 1.45 + 0.65) + ((uA < 0.14) ? 0.16 : 0.0);
  float yB = mix(7.68, 4.86, uB) + 0.28 * sin(aB * 2.0 + gWaveT) + 0.44 * sin(uB * 8.4 - t * 1.45 + 0.65);
  float angErrA = (dPhi0 < 0.0) ? (rA * dPhi0) : 0.0;
  float angErrB = (dPhi0 + TAU > DRAGON_ARC) ? (rB * (dPhi0 + TAU - DRAGON_ARC)) : 0.0;
  float dist2A = (rXZ - rA) * (rXZ - rA) + (q.y - yA) * (q.y - yA) + angErrA * angErrA;
  float dist2B = (rXZ - rB) * (rXZ - rB) + (q.y - yB) * (q.y - yB) + angErrB * angErrB;
  float uBest = (dist2A <= dist2B) ? uA : uB;

  vec2 res = evalDragonBody(q, uBest, t);

  vec3 dl0 = p - gLimbPos0;
  vec3 dl1 = p - gLimbPos1;
  bool useL0 = dot(dl0, dl0) <= dot(dl1, dl1);
  vec2 limb = evalDragonLimb(
    p,
    useL0 ? gLimbPos0 : gLimbPos1,
    useL0 ? gLimbRight0 : gLimbRight1,
    useL0 ? gLimbUp0 : gLimbUp1,
    useL0 ? gLimbFwd0 : gLimbFwd1
  );
  if (limb.x < res.x) res = limb;

  // SLEEK, REGAL, LEAN CHINESE LONG DRAGON HEAD (compact analytic curves -> crisp silhouette & fast FXC!)
  vec3 hd = p - gHeadPos;
  if (dot(hd, hd) < 6.8) {
    vec3 hp = vec3(dot(hd, gHeadRight), dot(hd, gHeadUp), dot(hd, gHeadFwd));
    float sx = abs(hp.x);
    vec3 sp = vec3(sx, hp.y, hp.z);

    // Tapered sculpted snout + cranium + parted roaring lower jaw + streamlined swept collar mane
    float dSkull = sdEllipsoid(hp - vec3(0.0, 0.12, 0.02), vec3(0.30, 0.24, 0.42));
    float snT = clamp((hp.z - 0.16) / 1.16, 0.0, 1.0);
    float dSnout = (length(vec3(hp.x, hp.y - (0.09 + 0.05 * snT * snT), hp.z - (0.16 + 1.16 * snT))) - mix(0.165, 0.105, snT)) * 0.85;
    float dJaw = sdCapsule(hp, vec3(0.0, -0.09, 0.12), vec3(0.0, -0.25, 1.06), 0.080);
    float dBrow = sdCapsule(sp, vec3(0.13, 0.25, 0.12), vec3(0.26, 0.28, 0.56), 0.068);
    float dMane = smin(
      sdCapsule(hp, vec3(0.0, 0.24, -0.10), vec3(0.0, 0.36, -0.92), 0.078),
      sdCapsule(sp, vec3(0.22, 0.04, -0.04), vec3(0.32, 0.02, -0.80), 0.070),
      0.09
    );

    float dHeadJade = smin(smin(smin(dSkull, dSnout, 0.11), dBrow, 0.065), smin(dJaw, dMane, 0.08), 0.06) * 0.84;
    if (dHeadJade < res.x + 0.16) {
      float mHead = smin(res.x, dHeadJade, 0.12);
      res = (dHeadJade < res.x) ? vec2(mHead, 2.0) : vec2(mHead, res.y);
    }

    // Smooth curved quadratic Golden Stag Antlers + crisp upward crown fork tine!
    float az = clamp(-0.02 - hp.z, 0.0, 1.36);
    float aN = az * 0.735;
    float dAntCurve = (length(vec3(sx - (0.13 + 0.34 * aN), hp.y - (0.24 + 0.22 * aN + 0.28 * aN * aN), hp.z - (-0.02 - az))) - mix(0.044, 0.024, aN)) * 0.78;
    float dTine = sdCapsule(sp, vec3(0.27, 0.40, -0.58), vec3(0.42, 0.70, -0.78), 0.023);

    // Two graceful flowing Golden Whiskers streaming smoothly outward & backward from snout sides
    float wz = clamp(1.18 - hp.z, 0.0, 2.20);
    float wNorm = wz * 0.454;
    float wX = 0.14 + 0.46 * wNorm + 0.14 * sin(wz * 2.4 - t * 2.8);
    float wY = 0.08 - 0.11 * wz + 0.13 * sin(wz * 2.2 - t * 3.0 + 0.6);
    float dWhisker = (length(vec3(sx - wX, hp.y - wY, hp.z - (1.18 - wz))) - mix(0.032, 0.016, wNorm)) * 0.70;
    float dBeard = sdCapsule(hp, vec3(0.0, -0.22, 0.65), vec3(0.0, -0.42, 0.24), 0.044);

    float dHeadGold = min(min(dAntCurve, dTine), min(dWhisker, dBeard)) * 0.84;
    if (dHeadGold < res.x) res = vec2(dHeadGold, 3.0);

    float dEye = length(sp - vec3(0.24, 0.16, 0.46)) - 0.092;
    if (dEye < res.x) res = vec2(dEye, 4.0);
  }

  return res;
}

// Constant architectural & karst spire tables (direct D3D11 constant-buffer loads -> fast FXC compile!)
const vec4 SPIRE_CH[11] = vec4[11](
  vec4(  0.00,  6.20, 10.15, 3.10), // 0: Central Mount Jade Main
  vec4( -2.35,  6.05,  4.85, 1.80), // 1: Central Left Shoulder Crag
  vec4(  2.35,  6.30,  5.10, 1.80), // 2: Central Right Shoulder Crag
  vec4(  1.38,  6.95,  8.65, 1.50), // 3: Central Upper Right Summit Tooth
  vec4( -0.20,  4.40,  2.95, 1.65), // 4: Central Lower Front Crag Buttress
  vec4( -7.85,  8.65,  8.85, 3.15), // 5: Left Village Main Peak
  vec4( -6.15,  6.90,  4.45, 2.05), // 6: Left Village Cliff Bluff
  vec4(-10.35, 10.45,  9.65, 2.55), // 7: Left Tall Rear Karst Needle
  vec4(  7.85,  8.65,  8.70, 3.15), // 8: Right Village Main Peak
  vec4(  6.15,  6.90,  4.55, 2.05), // 9: Right Village Cliff Bluff
  vec4( 10.45, 10.55,  9.55, 2.55)  // 10: Right Tall Rear Karst Needle
);
const vec4 SPIRE_RS[11] = vec4[11](
  vec4(0.34,  0.362,  0.932, 0.0), vec4(0.30, -0.848, -0.530, 0.0),
  vec4(0.30,  0.635, -0.773, 0.0), vec4(0.20, -0.540,  0.840, 0.0),
  vec4(0.38,  0.780, -0.620, 0.0), vec4(0.32, -0.737,  0.675, 0.0),
  vec4(0.38,  0.680,  0.730, 0.0), vec4(0.24,  0.983, -0.182, 0.0),
  vec4(0.32,  0.087, -0.996, 0.0), vec4(0.38, -0.620,  0.780, 0.0),
  vec4(0.24,  0.765,  0.644, 0.0)
);
// 14 village houses + 4 flattened upper pagoda tiers = 18 flat entries (ZERO triple-nested loop!)
const vec4 HOUSE_POS_F[18] = vec4[18](
  vec4(-5.30, 3.12, 5.55, 1.0), // 0: Left Grand Bridgehead Hall
  vec4(-6.10, 2.15, 5.05, 1.0), // 1: Lower-Left Gorge Cottage
  vec4(-6.50, 3.95, 5.85, 1.0), // 2: Mid-Left Terraced Teahouse
  vec4(-7.10, 4.95, 6.25, 1.0), // 3: Upper-Left 2-Tier Watch-Pavilion (tier 1)
  vec4(-5.20, 1.65, 4.65, 1.0), // 4: Lower-Left Misty Foot Cottage
  vec4(-2.45, 3.16, 4.78, 1.0), // 5: Central-Left Bridgehead Gatehouse
  vec4( 2.45, 3.16, 4.78, 1.0), // 6: Central-Right Bridgehead Shrine
  vec4(-0.20, 1.85, 3.32, 1.0), // 7: Lower Pilgrimage Gatehouse
  vec4( 0.85, 4.45, 4.18, 1.0), // 8: Mid-Cliff Hanging Monastery Hall
  vec4(-0.72, 5.65, 4.48, 1.0), // 9: High 2-Tier Jade Summit Pagoda (tier 1)
  vec4( 5.30, 3.12, 5.55, 1.0), // 10: Right Grand Bridgehead Inn
  vec4( 6.10, 2.18, 5.05, 1.0), // 11: Lower-Right Cliffside Cottage
  vec4( 6.50, 3.98, 5.85, 1.0), // 12: Mid-Right Terraced House
  vec4( 7.10, 4.98, 6.25, 1.0), // 13: Soaring 3-Tier Right Pagoda (tier 1)
  vec4(-7.10, 5.53, 6.25, 2.0), // 14: Upper-Left Watch-Pavilion (tier 2 + gold spire!)
  vec4(-0.72, 6.23, 4.48, 2.0), // 15: High Jade Summit Pagoda (tier 2 + gold spire!)
  vec4( 7.10, 5.53, 6.25, 0.0), // 16: Soaring Right Pagoda (tier 2)
  vec4( 7.10, 5.99, 6.25, 2.0)  // 17: Soaring Right Pagoda (tier 3 + gold spire!)
);
const vec4 HOUSE_SZ_YAW[18] = vec4[18](
  vec4(0.46, 0.36, 0.34,  0.28), vec4(0.42, 0.34, 0.32,  0.12),
  vec4(0.42, 0.34, 0.32, -0.28), vec4(0.38, 0.34, 0.34,  0.12),
  vec4(0.38, 0.32, 0.30,  0.12), vec4(0.42, 0.34, 0.32, -0.28),
  vec4(0.42, 0.34, 0.32,  0.28), vec4(0.42, 0.34, 0.32,  0.12),
  vec4(0.42, 0.34, 0.32,  0.28), vec4(0.38, 0.34, 0.34,  0.12),
  vec4(0.46, 0.36, 0.34, -0.28), vec4(0.38, 0.32, 0.30,  0.12),
  vec4(0.42, 0.34, 0.32,  0.12), vec4(0.38, 0.32, 0.35,  0.12),
  vec4(0.28, 0.28, 0.25,  0.12), vec4(0.28, 0.28, 0.25,  0.12),
  vec4(0.28, 0.26, 0.26,  0.12), vec4(0.21, 0.22, 0.19,  0.12)
);
// Unified 20-entry span table: 0..3 = 4 Arched Chasm Bridges, 4..19 = 16 Carved Mountain Stair Flights!
const vec4 SPAN_A[20] = vec4[20](
  vec4(-5.30, 3.12, 5.55, 0.54), // 0: Grand Upper-Left Chasm Bridge
  vec4( 2.45, 3.16, 4.78, 0.54), // 1: Grand Upper-Right Chasm Bridge
  vec4(-6.05, 2.15, 5.05, 0.38), // 2: Lower-Left Misty Ravine Footbridge
  vec4( 2.62, 2.18, 4.22, 0.38), // 3: Lower-Right Misty Ravine Footbridge
  vec4(-0.80, 0.92, 2.88, 0.16), // 4: Cloud sea -> Lower Gatehouse
  vec4(-2.62, 2.18, 4.22, 0.16), // 5: Lower-Left Bridge -> Central-Left Bridgehead
  vec4( 2.62, 2.18, 4.22, 0.16), // 6: Lower-Right Bridge -> Central-Right Bridgehead
  vec4(-2.45, 3.16, 4.74, 0.26), // 7: Central-Left Bridgehead -> Front Switchback
  vec4(-0.90, 3.78, 3.85, 0.26), // 8: Front Switchback -> Mid-Cliff Hanging Hall
  vec4( 2.45, 3.16, 4.74, 0.26), // 9: Central-Right Bridgehead -> Mid-Cliff Hanging Hall
  vec4( 0.85, 4.45, 4.12, 0.32), // 10: Mid-Cliff Hall -> Upper-Left Switchback
  vec4(-1.38, 5.02, 4.48, 0.16), // 11: Upper-Left Switchback -> High 2-Tier Jade Pagoda
  vec4(-5.15, 1.12, 4.42, 0.16), // 12: Left valley mist -> Foot Cottage -> Lower-Left Cottage
  vec4(-6.10, 2.15, 5.00, 0.16), // 13: Lower-Left Cottage -> Left Grand Bridgehead Hall
  vec4(-5.30, 3.12, 5.48, 0.16), // 14: Left Bridgehead -> Mid-Left Teahouse
  vec4(-6.50, 3.95, 5.78, 0.16), // 15: Mid-Left Teahouse -> Upper-Left 2-Tier Watch-Pavilion
  vec4( 5.65, 1.15, 4.65, 0.16), // 16: Right valley mist -> Lower-Right Cottage
  vec4( 6.10, 2.18, 5.00, 0.16), // 17: Lower-Right Cottage -> Right Grand Bridgehead Inn
  vec4( 5.30, 3.12, 5.48, 0.16), // 18: Right Bridgehead -> Mid-Right Terraced House
  vec4( 6.50, 3.98, 5.78, 0.16)  // 19: Mid-Right House -> Soaring 3-Tier Right Mountain Pagoda
);
const vec4 SPAN_B[20] = vec4[20](
  vec4(-2.45, 3.16, 4.78, 0.160), vec4( 5.30, 3.12, 5.55, 0.160),
  vec4(-2.62, 2.18, 4.22, 0.135), vec4( 6.05, 2.18, 5.05, 0.135),
  vec4(-0.20, 1.85, 3.30, 0.132), vec4(-2.45, 3.16, 4.74, 0.115),
  vec4( 2.45, 3.16, 4.74, 0.115), vec4(-0.90, 3.78, 3.85, 0.132),
  vec4( 0.85, 4.45, 4.12, 0.132), vec4( 0.85, 4.45, 4.12, 0.115),
  vec4(-1.38, 5.02, 4.48, 0.132), vec4(-0.72, 5.65, 4.42, 0.132),
  vec4(-6.10, 2.15, 5.00, 0.115), vec4(-5.30, 3.12, 5.48, 0.115),
  vec4(-6.50, 3.95, 5.78, 0.115), vec4(-7.10, 4.95, 6.20, 0.115),
  vec4( 6.10, 2.18, 5.00, 0.115), vec4( 5.30, 3.12, 5.48, 0.115),
  vec4( 6.50, 3.98, 5.78, 0.115), vec4( 7.10, 4.98, 6.20, 0.115)
);

// Unified 3D Scene SDF: 11 Multi-Crag Huangshan Peaks + 14 Village Houses/Pagodas + 4 Bridges + 16 Stairways + Dragon!
// Zero triple-nested loops + merged bridge/stair span loop -> minimal HLSL IR & rapid D3D11 FXC compile!
vec2 mapScene(vec3 p) {
  float t = uTime;
  int z0 = loopZero();

  // Deep misty valley floor hidden beneath billowing daytime cloud sea
  vec2 res = vec2((p.y + 1.85 - vnoise2(p.xz * 0.22) * 0.45) * 0.85, 1.0);

  // 1 & 2. Monumental Multi-Crag Huangshan Massifs (11 craggy spires via ONE branchless const-table loop!)
  vec2 dc = p.xz - SPIRE_C;
  float dc2 = dot(dc, dc);
  bool inCenter = dc2 < 30.0;
  bool rightSpur = dc.x >= 0.0;
  bool rightSide = p.x >= 0.0;
  float dCenter = inCenter ? 99.0 : max(length(dc) - 4.85, 0.14);
  float dFlank = 99.0;

  int kStart = inCenter ? 0 : 3;
  int flankOff = rightSide ? 5 : 2;
  for (int k = z0; k < 6; k++) {
    if (k < kStart) continue;
    int idx = (k == 0) ? 0 :
              (k == 1) ? (rightSpur ? 2 : 1) :
              (k == 2) ? ((p.y > 4.5) ? 3 : 4) : (k + flankOff);
    vec4 ch = SPIRE_CH[idx];
    vec4 rs = SPIRE_RS[idx];
    float dK = sdKarstSpire(p, ch.xy, ch.z, ch.w, rs.x, rs.yz);
    if (k < 3) {
      dCenter = (k == 0) ? dK : smin(dCenter, dK, 0.58);
    } else {
      dFlank = (k == 3) ? dK : (k == 4) ? smin(dFlank, dK, 0.58) : min(dFlank, dK);
    }
  }
  float dMtns = min(dCenter, dFlank);
  if (dMtns < res.x) res = vec2(dMtns, 1.0);

  // Rock-anchored Huangshan cliffside pine clusters (1 compact unified evaluation!)
  vec3 pineAnchor = inCenter
    ? (rightSpur ? vec3(1.85, 5.45, 5.95) : vec3(-1.95, 4.85, 5.85))
    : (rightSide ? vec3(6.45, 6.15, 7.65) : vec3(-6.45, 6.05, 7.65));
  vec3 pineP = p - pineAnchor;
  if (dot(pineP, pineP) < 1.25) {
    pineP.x *= inCenter ? (rightSpur ? 1.0 : -1.0) : (rightSide ? -1.0 : 1.0);
    float dTrunk = sdCapsule(pineP, vec3(-0.52, -0.24, 0.05), vec3(0.22, 0.14, -0.02), 0.044);
    float dPad1 = sdEllipsoid(pineP - vec3(0.26, 0.16, -0.02), vec3(0.36, 0.09, 0.24));
    float dPad2 = sdEllipsoid(pineP - vec3(0.02, 0.25, 0.04), vec3(0.28, 0.08, 0.19));
    float dPine = min(dTrunk, smin(dPad1, dPad2, 0.06)) * 0.85;
    if (dPine < res.x) res = vec2(dPine, 5.0);
  }

  // 3, 4 & 5. Unified Single Architectural Loop: 14 Village Houses/Pagodas (0..17) + 4 Bridges (18..21) + 16 Stairs (22..37)!
  // Collapsing 2 sequential nested loops into 1 slashes D3D11 FXC CFG/register-allocation compile time!
  if (p.y > 0.5 && p.y < 7.8 && abs(p.x) < 8.4 && p.z > 2.2 && p.z < 7.6) {
    for (int idx = z0; idx < 38; idx++) {
      if (idx < 18) {
        vec4 hpF = HOUSE_POS_F[idx];
        if (abs(p.x - hpF.x) > 0.95 || abs(p.z - hpF.z) > 0.95 || p.y < hpF.y - 0.78 || p.y > hpF.y + 1.35) continue;
        vec4 hsY = HOUSE_SZ_YAW[idx];
        vec2 hYaw = vec2(sqrt(1.0 - hsY.w * hsY.w), hsY.w);
        vec2 dh = sdChineseHouseTier(p, hpF.xyz, hsY.xyz, hYaw, hpF.w);
        if (dh.x < res.x) res = dh;
      } else {
        int si = idx - 18;
        vec4 sA = SPAN_A[si];
        vec4 sB = SPAN_B[si];
        bool isBr = (si < 4);
        vec3 bMin = min(sA.xyz, sB.xyz) - vec3(0.42, 0.58, isBr ? 0.42 : 0.55);
        vec3 bMax = max(sA.xyz, sB.xyz) + vec3(0.42, isBr ? 0.92 : 0.30, 0.42);
        if (any(lessThan(p, bMin)) || any(greaterThan(p, bMax))) continue;
        vec2 dSp = sdBridgeOrStair(p, sA.xyz, sB.xyz, sA.w, sB.w, isBr);
        if (dSp.x < res.x) res = dSp;
      }
    }
  }

  // 6. Hero Redesigned 3D Mythic Jade Dragon
  vec2 drg = mapDragon(p, t);
  if (drg.x < res.x) res = drg;

  return res;
}

// Bright Sunless Overcast Mountain Daylight Sky (NO sun & NO moon!) + 3 sharp jagged Guilin karst ranges
vec3 evalDaylightBackdrop(vec3 rd, float t, out float bgDens, out float bgDist, out float bgMat, out vec3 bgViewN) {
  int z0 = loopZero();
  float h = clamp(rd.y, 0.0, 1.0);
  vec3 zenith = vec3(0.557, 0.702, 0.682);
  vec3 midSky = vec3(0.741, 0.839, 0.816);
  vec3 horiz  = vec3(0.882, 0.929, 0.914);

  vec3 col = mix(horiz, midSky, smoothstep(0.0, 0.24, h));
  col = mix(col, zenith, smoothstep(0.22, 0.72, h));

  float cloudMask = 0.0;
  if (rd.y > 0.01) {
    vec2 cUv = vec2(rd.x / max(rd.y + 0.24, 0.14), rd.z / max(rd.y + 0.24, 0.14)) * 0.75 + vec2(-t * 0.022, t * 0.006);
    float rawC = fbm2(cUv) * 0.68 + vnoise2(cUv * 2.2 + vec2(3.7, 1.9)) * 0.32;
    cloudMask = smoothstep(0.42, 0.78, rawC) * smoothstep(0.02, 0.16, rd.y) * smoothstep(0.74, 0.22, rd.y);
    vec3 cloudCol = mix(vec3(0.68, 0.79, 0.78), vec3(0.87, 0.92, 0.90), smoothstep(0.45, 0.80, rawC));
    col = mix(col, cloudCol, cloudMask * 0.62);
  }

  bgMat = 0.0;
  bgDist = 62.0;
  bgViewN = vec3(0.0, 0.0, 1.0);
  bgDens = clamp(0.04 + 0.12 * smoothstep(0.36, 0.0, h) + cloudMask * 0.20, 0.04, 0.36);

  float az = safeAtan(rd.x, max(rd.z, 0.08));
  float centerDip = 1.0 - 0.34 * exp(-az * az * 7.5);

  // Three receding sharp jagged Guilin / Huangshan karst silhouettes in ONE compact loopZero loop!
  for (int L = z0; L < 3; L++) {
    float lf = float(L);
    float freq = 2.9 + lf * 0.9;
    float ph = (L == 0) ? 0.45 : (L == 1) ? -1.50 : 2.10;
    float baseY = 0.07 - lf * 0.05;
    float amp1 = 0.195 - lf * 0.020;
    float amp2 = 0.110 - lf * 0.017;
    float peakY = (baseY + amp1 * pow(1.0 - abs(sin(az * freq + ph)), 1.95 + lf * 0.12)
                + amp2 * pow(1.0 - abs(cos(az * freq * 2.04 - 1.1 + lf * 0.7)), 2.3 + lf * 0.1)
                + (vnoise2(vec2(az * (14.0 + lf * 4.0), 2.3 + lf * 4.5)) - 0.5) * (0.042 - lf * 0.006))
                * max(centerDip, 0.48 - lf * 0.05);
    if (rd.y < peakY) {
      float ridgeTex = vnoise2(vec2(az * (20.0 + lf * 5.0), rd.y * 28.0));
      float valleyMist = smoothstep(peakY - 0.01, -0.06 - lf * 0.02, rd.y);
      vec3 cDark = mix(vec3(0.56, 0.70, 0.68), vec3(0.21, 0.39, 0.37), lf * 0.5);
      vec3 cLit  = mix(vec3(0.68, 0.80, 0.78), vec3(0.34, 0.52, 0.49), lf * 0.5);
      vec3 cMist = mix(vec3(0.83, 0.90, 0.88), vec3(0.77, 0.86, 0.84), lf * 0.5);
      col = mix(mix(cDark, cLit, ridgeTex * 0.55 + 0.22), cMist, valleyMist * (0.74 - lf * 0.03));
      bgDens = clamp(0.18 + lf * 0.05 + (1.0 - valleyMist) * (0.14 + lf * 0.03), 0.12, 0.54);
      bgDist = 52.0 - lf * 12.5;
      bgMat = 0.50;
      bgViewN = normalize(vec3(sin(az * freq) * (0.26 + lf * 0.04), 0.55 - lf * 0.03, 0.78));
    }
  }
  return col;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  uv.x -= 0.07;
  float t = uTime;
  int z0 = loopZero();
  initDragonInvariants(t);

  // Grand mountain-gorge camera framing the multi-crag peaks, miniature tiered villages, 4 bridges, 16 stairs & dragon
  vec3 ro = vec3(0.0, 2.80, -9.60);
  vec3 ta = vec3(0.0, 4.18, 6.20);
  mat3 cam = buildCamera(ro, ta);
  vec3 rd = normalize(cam * vec3(uv, 1.38));

  // Single-call-site unified raymarch (<=54 steps) + 4-tap tetrahedral normal (fast FXC compile!)
  float dist = 0.0;
  float maxDist = 33.0;
  float matId = 0.0;
  vec3 hitP = ro;
  vec3 nAcc = vec3(0.0);
  int phase = 0;
  for (int i = z0; i < 58; i++) {
    vec3 e = vec3(0.0);
    vec3 sp;
    if (phase == 0) {
      sp = ro + rd * dist;
    } else {
      int ni = phase - 1;
      e = 0.5773 * (2.0 * vec3((((ni + 3) >> 1) & 1), ((ni >> 1) & 1), (ni & 1)) - 1.0);
      sp = hitP + e * 0.018;
    }
    vec2 h = mapScene(sp);
    if (phase == 0) {
      if (h.x < 0.013 + dist * 0.0010) {
        matId = h.y;
        hitP = sp;
        phase = 1;
      } else {
        dist += h.x;
        if (dist > maxDist || i >= 53) break;
      }
    } else {
      nAcc += e * h.x;
      phase += 1;
      if (phase > 4) break;
    }
  }

  vec3 viewN = vec3(0.0, 0.0, 1.0);
  float metaDist = 62.0;
  float metaMat = 0.0;
  float asciiDens = 0.05;
  vec3 col = vec3(0.0);

  vec3 skyKey = normalize(vec3(-0.42, 0.84, -0.34));
  vec3 skyRim = normalize(vec3(0.45, 0.68, 0.58));

  float hitDist = (matId > 0.5) ? dist : maxDist;
  bool isDragonHit = (matId > 1.5 && matId < 4.5);
  bool isArchHit = (matId > 5.5);

  if (matId > 0.5) {
    vec3 p = hitP;
    vec3 n = normalize(nAcc + vec3(0.0, 1e-5, 0.0));
    vec3 geoN = n;

    // Dramatic chiseled Huangshan granite cliff fracturing, vertical joint fissures & terraced rock ledges!
    float rockStrata = 0.5;
    float rockGrain = 0.5;
    float cliffCrevice = 0.5;
    if (matId < 1.5) {
      vec2 vUvRock = vec2(p.x * 1.45 + p.z * 1.10, p.y * 0.45);
      vec2 hUvRock = vec2(p.x * 0.85 - p.z * 0.65, p.y * 2.65 + p.x * 0.25);
      float vVeins = fbm2(vUvRock);
      float hLedge = fbm2(hUvRock);
      float fineCrag = vnoise2(vec2(p.x * 3.8 + p.z * 2.6, p.y * 1.9));
      float b0 = hLedge * 0.54 + vVeins * 0.46;
      float bx = (vnoise2(vUvRock * 2.6 + vec2(0.14, 0.0)) - vnoise2(vUvRock * 2.6)) * 1.95
               + (vnoise2(vec2(p.x * 4.5, p.y * 1.6) + vec2(0.12, 0.0)) - vnoise2(vec2(p.x * 4.5, p.y * 1.6))) * 0.95;
      float by = (vnoise2(hUvRock * 2.6 + vec2(0.0, 0.14)) - vnoise2(hUvRock * 2.6)) * 2.15;
      n = normalize(n - vec3(bx, by, bx * 0.72));
      rockStrata = b0;
      rockGrain = smoothstep(0.18, 0.80, vVeins * 0.56 + hLedge * 0.28 + fineCrag * 0.16);
      cliffCrevice = smoothstep(0.24, 0.74, vVeins * 0.70 + fineCrag * 0.30);
    }

    viewN = vec3(dot(n, cam[0]), dot(n, cam[1]), dot(n, cam[2]));
    metaDist = dist;

    float diff = clamp(dot(n, skyKey), 0.0, 1.0);
    float rimDiff = clamp(dot(n, skyRim), 0.0, 1.0);
    float skyDiff = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
    float mistBounce = clamp(-n.y * 0.5 + 0.5, 0.0, 1.0);
    float fresnel = pow(clamp(1.0 - max(dot(n, -rd), 0.0), 0.0, 1.0), 2.2);

    if (matId < 1.5) {
      // Richly sculpted Huangshan / Mount Hua granite cliffs, mossy terraces, dark cliff pine patches & crisp waterfalls!
      float mossNoise = fbm2(p.xz * 1.65 + vec2(p.y * 0.35));
      float moss = smoothstep(0.16, 0.58, n.y) * smoothstep(0.24, 0.66, mossNoise + 0.18);
      float cliffPine = smoothstep(0.32, 0.68, n.y) * smoothstep(0.34, 0.72, vnoise2(p.xz * 3.4)) * smoothstep(0.8, 2.8, p.y);
      float streak = smoothstep(0.18, 0.76, vnoise2(vec2(p.x * 2.9 + p.z * 2.1, p.y * 0.32)));

      vec3 rockShadow = vec3(0.068, 0.135, 0.148);
      vec3 rockSlate  = vec3(0.210, 0.330, 0.335);
      vec3 rockLight  = vec3(0.48, 0.59, 0.57);
      vec3 albedo = mix(rockShadow, rockSlate, rockGrain * 0.80 + 0.12);
      albedo = mix(albedo, rockLight, smoothstep(0.46, 0.78, rockStrata) * 0.68);
      albedo *= (0.68 + 0.36 * cliffCrevice) * (0.76 + 0.28 * streak);
      albedo = mix(albedo, vec3(0.072, 0.285, 0.180), moss * 0.80);
      albedo = mix(albedo, vec3(0.038, 0.185, 0.112), cliffPine * 0.88);

      vec3 lit = albedo * (vec3(0.48, 0.60, 0.60) * skyDiff + vec3(0.98, 1.00, 0.98) * diff * 0.96);
      lit += vec3(0.56, 0.72, 0.70) * mistBounce * 0.14;
      lit += vec3(0.76, 0.88, 0.86) * fresnel * (0.14 + 0.24 * rimDiff);

      // Three delicate braided silver-silk waterfalls cascading from cliff terraces and dissolving into valley mist!
      float wfWave = 0.055 * sin(p.y * 1.9 + p.z * 0.6);
      float wf1 = exp(-pow((p.x - 1.46 + wfWave) * 12.0, 2.0)) * smoothstep(4.45, 4.05, p.y) * smoothstep(0.6, 2.1, p.y) * step(p.z, 5.9);
      float wf2 = exp(-pow((p.x - 8.38 + wfWave) * 11.5, 2.0)) * smoothstep(5.65, 5.10, p.y) * smoothstep(0.6, 2.1, p.y) * step(p.z, 8.6);
      float wf3 = exp(-pow((p.x + 8.38 - wfWave) * 11.5, 2.0)) * smoothstep(5.55, 5.00, p.y) * smoothstep(0.6, 2.1, p.y) * step(p.z, 8.6);
      float wfMask = clamp((wf1 + wf2 + wf3) * smoothstep(0.62, 0.05, geoN.y), 0.0, 1.0);
      if (wfMask > 0.02) {
        float streakFlow = 0.52 + 0.48 * vnoise2(vec2(p.x * 26.0, p.y * 2.6 + t * 3.8));
        float foam = 0.72 + 0.28 * sin(p.y * 10.5 + t * 5.2);
        vec3 wfCol = mix(vec3(0.74, 0.88, 0.88), vec3(0.96, 1.00, 0.99), foam * streakFlow);
        lit = mix(lit, wfCol, wfMask * (0.58 + 0.36 * streakFlow));
      }

      float aerial = 1.0 - exp(-max(0.0, dist - 14.0) * 0.048);
      vec3 hazeCol = mix(vec3(0.74, 0.84, 0.82), vec3(0.84, 0.91, 0.89), smoothstep(14.0, 31.0, dist));
      col = mix(lit, hazeCol, aerial * 0.76);
      metaMat = (wfMask > 0.30) ? 0.25 : 0.50;
      asciiDens = clamp(0.24 + (1.0 - diff) * 0.28 + (1.0 - rockGrain) * 0.22 + moss * 0.10, 0.16, 0.78);
    } else if (matId < 2.5) {
      // Redesigned Mythic Jade Dragon: luminous overlapping emerald scales + bright pale celadon-cream ribbed belly!
      vec3 q = vec3(p.x - SPIRE_C.x, p.y, p.z - SPIRE_C.y);
      float ang = safeAtan(q.z, q.x);
      float scA = sin(ang * 24.0 + q.y * 8.4);
      float scB = sin(q.y * 16.5 - ang * 9.5);
      float scales = smoothstep(0.16, 0.76, abs(scA * scB));
      float scaleGroove = smoothstep(0.0, 0.24, abs(scA * scB));

      // Clearly legible pale celadon-cream ribbed ventral belly scutes brightened by mist bounce
      float belly = smoothstep(-0.18, -0.64, n.y);
      float scutePlate = smoothstep(0.08, 0.34, fract(ang * 14.0 + q.y * 3.6));
      vec3 bellyCol = mix(vec3(0.46, 0.60, 0.48), vec3(0.84, 0.90, 0.76), scutePlate);

      vec3 groovePine  = vec3(0.016, 0.21, 0.115);
      vec3 vibrantJade = vec3(0.055, 0.58, 0.30);
      vec3 sunlitJade  = vec3(0.22, 0.88, 0.49);
      vec3 scaleCol = mix(groovePine, vibrantJade, 0.26 + 0.74 * scaleGroove);
      scaleCol = mix(scaleCol, sunlitJade, scales * (0.30 + 0.48 * diff));
      vec3 albedo = mix(scaleCol, bellyCol, belly * 0.80);

      vec3 halfV = normalize(skyKey - rd);
      float spec = pow(max(dot(n, halfV), 0.0), 28.0);
      // Generous upward valley-mist bounce under the dragon so its belly & coils gleam instead of turning black!
      vec3 lit = albedo * (vec3(0.46, 0.62, 0.54) * skyDiff + vec3(0.98, 1.00, 0.97) * diff * 0.96 + vec3(0.48, 0.64, 0.58) * mistBounce * 0.58);
      lit += vec3(0.44, 0.95, 0.66) * spec * (0.48 + 0.34 * scales);
      lit = mix(lit, vec3(0.015, 0.22, 0.12), fresnel * 0.30);

      float dFog = 1.0 - exp(-max(0.0, dist - 13.0) * 0.044);
      col = mix(lit, vec3(0.72, 0.84, 0.82), dFog * 0.46);
      metaMat = 0.75;
      asciiDens = clamp(0.42 + (1.0 - diff) * 0.22 + (1.0 - scaleGroove) * 0.16 + fresnel * 0.14 - belly * 0.12, 0.34, 0.86);
    } else if (matId < 3.5) {
      // Burnished Imperial Gold antlers, flowing whiskers, serrated spines, claws, tail plume & pagoda spire finials
      vec3 goldShadow = vec3(0.34, 0.22, 0.04);
      vec3 goldMid    = vec3(0.82, 0.62, 0.18);
      vec3 goldHi     = vec3(1.00, 0.90, 0.52);
      vec3 halfV = normalize(skyKey - rd);
      float spec = pow(max(dot(n, halfV), 0.0), 32.0);
      vec3 lit = mix(goldShadow, goldMid, 0.32 + 0.68 * diff) + goldHi * spec * 0.62;
      lit = mix(lit, vec3(0.28, 0.18, 0.03), fresnel * 0.24);

      float dFog = 1.0 - exp(-max(0.0, dist - 13.0) * 0.038);
      col = mix(lit, vec3(0.76, 0.84, 0.80), dFog * 0.34);
      metaMat = 0.75;
      asciiDens = clamp(0.52 + (1.0 - diff) * 0.20 + fresnel * 0.14, 0.44, 0.86);
    } else if (matId < 4.5) {
      // Fierce glowing imperial amber-gold dragon eyes
      col = vec3(1.00, 0.82, 0.22);
      metaMat = 1.0;
      asciiDens = 0.92;
    } else if (matId < 5.5) {
      // Dark conifer Huangshan cliff pine clusters
      float needles = vnoise2(p.xy * 5.2 + vec2(p.z * 3.1));
      vec3 pineDark = vec3(0.03, 0.14, 0.085);
      vec3 pineLit  = vec3(0.10, 0.32, 0.19);
      vec3 lit = mix(pineDark, pineLit, diff * 0.62 + needles * 0.38) * (0.56 + 0.48 * skyDiff);
      float pFog = 1.0 - exp(-max(0.0, dist - 14.0) * 0.044);
      col = mix(lit, vec3(0.74, 0.84, 0.82), pFog * 0.60);
      metaMat = 0.75;
      asciiDens = clamp(0.46 + (1.0 - diff) * 0.24 + needles * 0.14, 0.36, 0.82);
    } else if (matId < 6.5) {
      // Weathered carved mountain cliffstone arches, stair supports & village retaining walls (subtle fine masonry!)
      float course = smoothstep(0.04, 0.14, fract(p.y * 8.2));
      float blockJ = smoothstep(0.04, 0.12, fract((p.x + p.z) * 4.8 + floor(p.y * 8.2) * 0.5));
      float mortar = 0.68 + 0.32 * course * blockJ;
      float rockVar = vnoise2(p.xy * 4.2 + vec2(p.z * 2.1));
      vec3 stoneCol = mix(vec3(0.30, 0.37, 0.36), vec3(0.56, 0.62, 0.59), rockVar * 0.65 + 0.25) * mortar;
      // Blend mossy weathering softly into lower cliff foundation stones
      float mossBlend = smoothstep(0.35, 0.75, vnoise2(p.xz * 3.2)) * smoothstep(0.4, -0.3, n.y);
      stoneCol = mix(stoneCol, vec3(0.16, 0.30, 0.22), mossBlend * 0.38);
      vec3 lit = stoneCol * (0.54 + 0.56 * diff + 0.18 * skyDiff);
      float aFog = 1.0 - exp(-max(0.0, dist - 14.8) * 0.042);
      col = mix(lit, vec3(0.75, 0.85, 0.83), aFog * 0.58);
      metaMat = 0.50;
      asciiDens = clamp(0.36 + (1.0 - diff) * 0.24 + (1.0 - mortar) * 0.16, 0.26, 0.78);
    } else if (matId < 7.5) {
      // Delicate Chinese mountain village walls: luminous ivory plaster, warm cedar beams & glowing amber windows!
      float colBeam = smoothstep(0.09, 0.17, abs(fract((p.x + p.z) * 2.8) - 0.5));
      float hBeam = smoothstep(0.05, 0.13, fract(p.y * 3.1));
      float timber = colBeam * hBeam;
      float winX = smoothstep(0.24, 0.13, abs(fract((p.x + p.z) * 2.8) - 0.5));
      float winY = smoothstep(0.26, 0.11, abs(fract(p.y * 3.1) - 0.50));
      float isWin = winX * winY * step(abs(n.y), 0.45);
      vec3 plaster = vec3(0.92, 0.89, 0.81) * (0.66 + 0.42 * diff);
      vec3 darkWood = vec3(0.26, 0.15, 0.09) * (0.58 + 0.48 * diff);
      vec3 lit = mix(darkWood, plaster, timber);
      lit = mix(lit, vec3(1.00, 0.80, 0.34), isWin * 0.88);
      float aFog = 1.0 - exp(-max(0.0, dist - 15.2) * 0.038);
      col = mix(lit, vec3(0.76, 0.85, 0.83), aFog * (isWin > 0.3 ? 0.25 : 0.48));
      metaMat = (isWin > 0.45) ? 1.0 : 0.75;
      asciiDens = clamp(0.30 + (1.0 - timber) * 0.28 + isWin * 0.34, 0.22, 0.84);
    } else if (matId < 8.5) {
      // Iconic curved upturned Chinese charcoal-indigo tiled pagoda roofs with fine ceramic ribs & ridge highlight!
      float ribs = 0.65 + 0.35 * sin((p.x - p.z) * 34.0);
      vec3 tileDark = vec3(0.085, 0.145, 0.185);
      vec3 tileLit  = vec3(0.26, 0.36, 0.41);
      vec3 lit = mix(tileDark, tileLit, diff * 0.65 + ribs * 0.35) * (0.72 + 0.42 * skyDiff);
      lit += vec3(0.62, 0.74, 0.76) * fresnel * 0.30;
      float aFog = 1.0 - exp(-max(0.0, dist - 14.8) * 0.040);
      col = mix(lit, vec3(0.74, 0.84, 0.82), aFog * 0.50);
      metaMat = 0.50;
      asciiDens = clamp(0.52 + (1.0 - diff) * 0.24, 0.42, 0.86);
    } else if (matId < 9.5) {
      // Delicate vermilion-lacquer wooden bridge handrails & carved baluster posts
      vec3 cedar = mix(vec3(0.38, 0.11, 0.09), vec3(0.68, 0.22, 0.15), 0.38 + 0.62 * diff);
      float aFog = 1.0 - exp(-max(0.0, dist - 14.8) * 0.038);
      col = mix(cedar, vec3(0.76, 0.85, 0.83), aFog * 0.44);
      metaMat = 0.75;
      asciiDens = clamp(0.56 + (1.0 - diff) * 0.22, 0.46, 0.86);
    } else {
      // Winding carved mountain stairs & pathways: LOTS OF FINE CRISP SUNLIT LIMESTONE STEPS (never zebra stripes!)
      float stepPhase = fract(p.y * 12.8);
      float isTread = smoothstep(0.28, 0.42, stepPhase);
      float paverJoint = smoothstep(0.05, 0.14, abs(fract((p.x + p.z) * 6.5) - 0.5));
      vec3 riserCol = vec3(0.28, 0.35, 0.35);
      vec3 treadCol = vec3(0.76, 0.79, 0.73) * (0.88 + 0.12 * paverJoint);
      vec3 stepCol = mix(riserCol, treadCol, isTread);
      // Tiny warm golden stone-lantern glints perched softly along stairway landings
      float lanternSpot = smoothstep(0.06, 0.015, abs(fract(p.y * 1.15) - 0.5)) * smoothstep(0.14, 0.03, abs(fract(p.x * 1.10) - 0.5)) * step(n.y, 0.45);
      vec3 lit = stepCol * (0.58 + 0.52 * diff + 0.18 * skyDiff);
      lit = mix(lit, vec3(0.98, 0.76, 0.34), lanternSpot * 0.82);
      float aFog = 1.0 - exp(-max(0.0, dist - 15.2) * 0.042);
      col = mix(lit, vec3(0.76, 0.85, 0.83), aFog * 0.50);
      metaMat = 0.50;
      asciiDens = clamp(0.28 + (1.0 - isTread) * 0.32 + (1.0 - diff) * 0.18, 0.22, 0.82);
    }
  } else {
    col = evalDaylightBackdrop(rd, t, asciiDens, metaDist, metaMat, viewN);
  }

  // Lush layered volumetric daytime mist: thick billowing valley cloud sea + curling inter-peak scarves
  float mistEnd = min(hitDist, 26.0);
  float mistStart = 3.8;
  if (mistEnd > mistStart) {
    float stepLen = (mistEnd - mistStart) / 9.0;
    vec3 mistAcc = vec3(0.0);
    float trans = 1.0;
    for (int i = z0; i < 9; i++) {
      float sd = mistStart + (float(i) + 0.5) * stepLen;
      vec3 vp = ro + rd * sd;
      float altCap = smoothstep(7.2, 4.6, vp.y);
      if (altCap > 0.01) {
        // Thick billowing valley cloud sea below the lower village stairs & bridges
        float valleyWave = 0.58 * sin(vp.x * 0.26 + vp.z * 0.18 - t * 0.14);
        float lowSea = smoothstep(2.15 + valleyWave, -0.45, vp.y) * 1.32;
        // Curling mid-mountain mist ribbon parting gently around the village & stairs while filling the gorges!
        float centerPart = 0.38 + 0.62 * smoothstep(2.6, 6.0, length(vp.xz - vec2(0.0, 4.5)));
        float scarfMod = smoothstep(0.24, 0.88, 0.5 + 0.5 * cos(vp.x * 0.28 + vp.z * 0.18 - t * 0.16));
        float scarfY = 3.45 + 0.60 * sin(vp.x * 0.24 - vp.z * 0.16 + t * 0.12);
        float midScarf = exp(-pow((vp.y - scarfY) * 1.18, 2.0)) * scarfMod * centerPart * 0.96;
        // Rear upper cloud bank behind the central peak so back dragon coils veil dreamily in 3D depth
        float rearBias = smoothstep(5.0, 9.8, vp.z);
        float hiScarf = exp(-pow((vp.y - 5.65) * 1.25, 2.0)) * rearBias * 0.78;

        vec3 mp = vp * vec3(0.18, 0.44, 0.18) + vec3(-t * 0.16, 0.0, t * 0.045);
        float cn = vnoise3(mp) * 0.66 + vnoise2(mp.xz * 2.25 + vec2(mp.y * 1.45, 4.3)) * 0.34;
        float dens = smoothstep(0.38, 0.78, cn) * (lowSea + midScarf + hiScarf) * altCap;

        if (dens > 0.008) {
          float puffTop = smoothstep(0.40, 0.82, cn) * 0.65 + smoothstep(-0.5, 4.8, vp.y) * 0.35;
          vec3 localMist = mix(vec3(0.70, 0.81, 0.80), vec3(0.91, 0.96, 0.94), clamp(puffTop, 0.0, 1.0));

          float a = 1.0 - exp(-dens * stepLen * 0.34);
          mistAcc += trans * a * localMist;
          trans *= (1.0 - a);
        }
      }
    }
    float mistAlpha = 1.0 - trans;
    // Keep front-passing dragon coils & village/bridges/stairs sharp while rear coils & valleys swim in mist!
    float veil = isDragonHit ? mix(0.20, 0.78, smoothstep(12.8, 20.5, hitDist)) : (isArchHit ? 0.62 : 1.0);
    float mixAmt = mistAlpha * veil;
    col = col * (1.0 - mixAmt) + mistAcc * veil;
    if (!isDragonHit && !isArchHit && mistAlpha > 0.22) {
      asciiDens = mix(asciiDens, clamp(0.10 + mistAlpha * 0.28, 0.08, 0.40), smoothstep(0.22, 0.68, mistAlpha));
      if (metaMat < 0.10 && mistAlpha > 0.32) {
        metaMat = 0.25;
      }
    }
  }

  // Eye-comfortable soft misty daylight tone curve (silky ceiling ~0.88 prevents white-screen fatigue!)
  float peak = max(col.r, max(col.g, col.b));
  float mapped = (peak * 0.88) / (0.88 + 0.14 * peak);
  col = (peak > 1e-4) ? col * (mapped / peak) : col;
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = clamp(mix(vec3(lum), col, 1.12), 0.0, 0.90);
  outColor = vec4(col, asciiDens);
  outMeta = packMeta(viewN, metaDist, metaMat);
}
`;

/* ==========================================================================
   PASS 2: CLEAN NORMAL- & DEPTH-AWARE ASCII COMPOSITOR
   ========================================================================== */

const FRAG_ASCII_POST = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uScene;
uniform sampler2D uMeta;
uniform sampler2D uAtlas;
uniform vec2 uGrid;
uniform float uAtlasCount;
uniform vec3 uBaseBg;
uniform float uLightMode;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 cellCoord = vUv * uGrid;
  vec2 cellId = floor(cellCoord);
  vec2 cellUv = fract(cellCoord);
  vec2 cellCenterUv = (cellId + 0.5) / uGrid;
  vec2 texel = 1.0 / uGrid;

  vec4 sc = texture(uScene, cellCenterUv);
  vec4 mt = texture(uMeta, cellCenterUv);

  vec3 col = sc.rgb;
  float dens = sc.a;
  float prox = mt.b;
  float mat = mt.a;

  // 3D Depth + Normal Sobel silhouette edge detection
  vec4 mL = texture(uMeta, cellCenterUv - vec2(texel.x, 0.0));
  vec4 mR = texture(uMeta, cellCenterUv + vec2(texel.x, 0.0));
  vec4 mD = texture(uMeta, cellCenterUv - vec2(0.0, texel.y));
  vec4 mU = texture(uMeta, cellCenterUv + vec2(0.0, texel.y));

  float dGx = (mR.b - mL.b) * 3.8;
  float dGy = (mU.b - mD.b) * 3.8;
  vec2 nDx = (mR.rg - mL.rg);
  vec2 nDy = (mU.rg - mD.rg);
  float gx = dGx + (nDx.x + nDx.y) * 0.42;
  float gy = dGy + (nDy.x + nDy.y) * 0.42;
  float edgeMag = length(vec2(gx, gy));

  // Calm 5-tap atmospheric depth glow behind the crisp monospace grid
  vec3 softGlow = (
    texture(uScene, vUv).rgb * 0.40 +
    texture(uScene, vUv + vec2(texel.x * 1.4, 0.0)).rgb * 0.15 +
    texture(uScene, vUv - vec2(texel.x * 1.4, 0.0)).rgb * 0.15 +
    texture(uScene, vUv + vec2(0.0, texel.y * 1.4)).rgb * 0.15 +
    texture(uScene, vUv - vec2(0.0, texel.y * 1.4)).rgb * 0.15
  );

  float dither = (hash12(cellId) - 0.5) * 0.065;
  float dVal = clamp(smoothstep(0.07, 0.96, dens) + dither, 0.0, 1.0);

  // 24-glyph strip: 0..11 ' .,:;-=+*#%@' | 12..15 '| / \ _' | 16:'~' 17:'^' 18:"'" 19:'o' 20:'O' 21:'(' 22:')' 23:'+'
  float glyphIdx = floor(dVal * 11.99);
  float edgeBoost = 1.0;

  if (edgeMag > 0.54 && mat > 0.35 && mat < 0.90) {
    float ang = atan(gy, gx);
    float a = abs(ang);
    if (a < 0.38 || a > 2.76) {
      glyphIdx = 12.0; // '|'
    } else if (a > 1.18 && a < 1.96) {
      glyphIdx = (dGy < -0.18 && mat < 0.62) ? 17.0 : 15.0; // '^' or '_'
    } else if ((ang > 0.0 && ang < 1.57) || (ang < -1.57)) {
      glyphIdx = 14.0; // '\\'
    } else {
      glyphIdx = 13.0; // '/'
    }
    edgeBoost = 1.18;
  } else if (mat > 0.15 && mat < 0.35) {
    // Water favors calm horizontal wave calligraphy
    if (dVal < 0.10) glyphIdx = 0.0;
    else if (dVal < 0.24) glyphIdx = 1.0;  // '.'
    else if (dVal < 0.42) glyphIdx = 5.0;  // '-'
    else if (dVal < 0.62) glyphIdx = 16.0; // '~'
    else if (dVal < 0.78) glyphIdx = 6.0;  // '='
    else if (dVal < 0.90) glyphIdx = 8.0;  // '*'
    else glyphIdx = 9.0;                   // '#'
  } else if (mat > 0.90) {
    // Crisp stars, bubbles, sun core, campfire
    if (dVal > 0.84) glyphIdx = (prox > 0.32) ? 20.0 : 8.0; // 'O' or '*'
    else if (dVal > 0.60) glyphIdx = (prox > 0.32) ? 19.0 : 23.0; // 'o' or '+'
    else glyphIdx = 18.0; // '\''
    edgeBoost = 1.18;
  } else if (mat < 0.10) {
    // Sky & nebulae: generous quiet space with delicate dots & stars
    if (uLightMode > 0.5) {
      // Bright airy sky & fluffy sunlit clouds — gentle calligraphic glyphs, zero clutter
      if (dVal < 0.14) glyphIdx = 0.0;
      else if (dVal < 0.32) glyphIdx = 18.0; // '\''
      else if (dVal < 0.52) glyphIdx = 1.0;  // '.'
      else if (dVal < 0.72) glyphIdx = 3.0;  // ':'
      else if (dVal < 0.88) glyphIdx = 23.0; // '+'
      else glyphIdx = 8.0;                   // '*'
    } else {
      if (dVal < 0.09) glyphIdx = 0.0;
      else if (dVal < 0.22) glyphIdx = 18.0; // '\''
      else if (dVal < 0.36) glyphIdx = 1.0;  // '.'
      else if (dVal < 0.50) glyphIdx = 3.0;  // ':'
      else if (dVal < 0.66) glyphIdx = 23.0; // '+'
      else if (dVal < 0.82) glyphIdx = 8.0;  // '*'
      else glyphIdx = 10.0;                  // '%'
    }
  } else if (mat > 0.65 && mat < 0.85 && abs(mt.r - 0.5) > 0.34 && dVal > 0.28 && dVal < 0.66) {
    glyphIdx = (mt.r < 0.5) ? 21.0 : 22.0; // '(' or ')'
  }

  vec2 atlasUv = vec2((glyphIdx + cellUv.x) / uAtlasCount, 1.0 - cellUv.y);
  float mask = texture(uAtlas, atlasUv).r;

  float depthLift = mix(0.84, 1.18, prox);
  vec3 finalRgb;

  if (uLightMode > 0.5) {
    // Rich sunlit tropical coastal daylight (zero 5-tap blur smearing!)
    // Direct crisp FBO sample preserves vibrant azure sky, turquoise lagoon, warm sand & palms
    // while refined ASCII calligraphy adds tactile texture without noisy clutter.
    vec3 crispScene = texture(uScene, vUv).rgb;
    vec3 volBg = mix(uBaseBg, crispScene, 0.88) * 0.95;
    float colLum = dot(col, vec3(0.299, 0.587, 0.114));
    vec3 glyphCol;
    float inkAlpha;
    if (mat > 0.90 || colLum > 0.75) {
      // Preserve Beach's warm cream-gold sun/foam while keeping Dragon's cool silver-celadon mist crisp
      vec3 hiTint = (uBaseBg.g > uBaseBg.b) ? vec3(0.89, 0.94, 0.92) : vec3(0.95, 0.92, 0.82);
      glyphCol = mix(col, hiTint, 0.42);
      inkAlpha = mask * clamp(0.30 + dVal * 0.38, 0.0, 0.70);
    } else {
      // Calm harmonious sunlit ink
      vec3 satInk = mix(vec3(colLum), col, 1.24) * mix(0.68, 0.80, prox);
      glyphCol = clamp(satInk * edgeBoost, 0.0, 0.92);
      inkAlpha = mask * clamp(0.22 + dVal * 0.36, 0.0, 0.58);
    }
    finalRgb = mix(volBg, glyphCol, inkAlpha);
  } else {
    vec3 glyphCol = col * depthLift * edgeBoost;
    float glowLum = dot(softGlow, vec3(0.30, 0.55, 0.15));
    float glowMix = mix(0.06, 0.24, smoothstep(0.12, 0.85, glowLum));
    vec3 volBg = mix(uBaseBg, softGlow, glowMix);
    float bloom = pow(max(glowLum, 0.0), 2.3) * 0.22;
    volBg += softGlow * bloom;
    finalRgb = mix(volBg, glyphCol, mask * clamp(0.42 + dVal * 0.64, 0.0, 1.0));
  }

  fragColor = vec4(clamp(finalRgb, 0.0, 1.0), 1.0);
}
`;

/* ==========================================================================
   WebGL2 Helpers (Parallel-Compile Aware) & Crisp Monospace Atlas
   ========================================================================== */

function startAsyncProgram(gl, vertSrc, fragSrc) {
  const vs = gl.createShader(gl.VERTEX_SHADER);
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  const prog = gl.createProgram();
  if (!vs || !fs || !prog) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    if (prog) gl.deleteProgram(prog);
    return null;
  }
  gl.shaderSource(vs, vertSrc);
  gl.compileShader(vs);
  gl.shaderSource(fs, fragSrc);
  gl.compileShader(fs);
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  // Defer getProgramParameter(LINK_STATUS) until parallel compilation completes!
  return { prog, vs, fs, ready: false, failed: false, uniforms: null };
}

function finalizeProgramSync(gl, entry) {
  if (!entry || entry.ready || entry.failed) return entry?.ready || false;
  gl.deleteShader(entry.vs);
  gl.deleteShader(entry.fs);
  entry.vs = null;
  entry.fs = null;
  if (!gl.getProgramParameter(entry.prog, gl.LINK_STATUS)) {
    gl.deleteProgram(entry.prog);
    entry.prog = null;
    entry.failed = true;
    return false;
  }
  entry.ready = true;
  return true;
}

function hexToVec3(hex) {
  const n = parseInt(hex.slice(1), 16);
  return Object.freeze([((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]);
}

const SCENE_BG_VEC3 = Object.freeze({
  underwater: hexToVec3(SCENE_PALETTES.underwater.canvas),
  beach: hexToVec3(SCENE_PALETTES.beach.canvas),
  milkyway: hexToVec3(SCENE_PALETTES.milkyway.canvas),
  dragon: hexToVec3(SCENE_PALETTES.dragon.canvas),
  off: hexToVec3(SCENE_PALETTES.off.canvas)
});

function buildGlyphAtlasCanvas(cellW, cellH, dpr) {
  const gw = Math.max(8, Math.round(cellW * dpr));
  const gh = Math.max(12, Math.round(cellH * dpr));
  const c = document.createElement('canvas');
  c.width = gw * ATLAS_COUNT;
  c.height = gh;
  const g = c.getContext('2d');
  if (!g) return null;
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = '#ffffff';
  const fontPx = Math.max(8, Math.round(gh * 0.84));
  g.font = `600 ${fontPx}px ${MONO_STACK}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < ATLAS_COUNT; i += 1) {
    const ch = ATLAS_GLYPHS[i];
    if (ch === ' ') continue;
    g.fillText(ch, i * gw + gw * 0.5, gh * 0.52);
  }
  return c;
}

function createRenderTexture(gl, w, h, filter) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  return tex;
}

/* ==========================================================================
   Lightweight 2D Fallback (used only if WebGL2 context cannot be created)
   ========================================================================== */

function createFallback2D(canvas, getState) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return { resize() {}, render() {}, destroy() {} };
  let W = 0;
  let H = 0;
  return {
    resize(w, h, dpr) {
      W = w;
      H = h;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    },
    render(t) {
      const { scene } = getState();
      if (scene === 'off' || W <= 0 || H <= 0) {
        ctx.clearRect(0, 0, W, H);
        return;
      }
      const pal = getSceneColors(scene);
      ctx.fillStyle = pal.canvas;
      ctx.fillRect(0, 0, W, H);
      ctx.font = `600 12px ${MONO_STACK}`;
      ctx.fillStyle = pal.accent;
      const stepX = 12;
      const stepY = 16;
      for (let y = stepY; y < H; y += stepY) {
        for (let x = 6; x < W; x += stepX) {
          const v = Math.sin(x * 0.015 + t * 0.6) * Math.cos(y * 0.018 - t * 0.4);
          if (v > 0.25) {
            ctx.globalAlpha = 0.2 + v * 0.45;
            ctx.fillText(v > 0.72 ? '*' : (v > 0.48 ? '+' : '.'), x, y);
          }
        }
      }
      ctx.globalAlpha = 1;
    },
    destroy() {}
  };
}

/* ==========================================================================
   Main Exported Controller
   ========================================================================== */

export function createAsciiBackground({
  container,
  scene = 'milkyway',
  opacity = 0.9,
  mode = 'agent',
  reducedMotion = false
} = {}) {
  if (!container || typeof document === 'undefined' || typeof window === 'undefined') {
    return NOOP_CONTROLLER;
  }

  let currentScene = VALID_SCENES.has(scene) ? scene : 'milkyway';
  let currentOpacity = clamp(Number.isFinite(opacity) ? opacity : 0.9, 0, 1);
  let currentMode = mode === 'chat' ? 'chat' : 'agent';
  let userReduced = Boolean(reducedMotion);
  const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let osReduced = Boolean(mq && mq.matches);
  const isReduced = () => userReduced || osReduced;

  const canvas = document.createElement('canvas');
  canvas.className = 'at-ascii-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.setAttribute('data-ag-atelier-owned', '1');
  canvas.style.transition = 'opacity 360ms cubic-bezier(0.22, 1, 0.36, 1)';
  container.appendChild(canvas);

  const gl = canvas.getContext('webgl2', {
    antialias: false,
    depth: false,
    stencil: false,
    alpha: false,
    preserveDrawingBuffer: false,
    powerPreference: 'low-power'
  });

  const parallelExt = gl ? gl.getExtension('KHR_parallel_shader_compile') : null;

  let destroyed = false;
  let W = 0;
  let H = 0;
  let dpr = 1;
  let atlasDpr = 1;
  let cols = 1;
  let rows = 1;
  let fboW = 2;
  let fboH = 2;
  let windowFocused = true;
  let resizeTimer = 0;

  let vao = null;
  let postEntry = null;
  const sceneEntries = Object.create(null);
  let fbo = null;
  let colorTex = null;
  let metaTex = null;
  let atlasTex = null;
  let contextLost = false;
  let fallback = null;
  const prewarmTimers = [];

  // Lightweight WebGL state cache to eliminate redundant driver calls per frame
  const glState = {
    vaoBound: false,
    fbo: undefined,
    program: null,
    vpW: -1,
    vpH: -1,
    texturesDirty: true,
    postGridCols: -1,
    postGridRows: -1,
    postScene: ''
  };

  function resetGlState() {
    glState.vaoBound = false;
    glState.fbo = undefined;
    glState.program = null;
    glState.vpW = -1;
    glState.vpH = -1;
    glState.texturesDirty = true;
    glState.postGridCols = -1;
    glState.postGridRows = -1;
    glState.postScene = '';
  }

  function bindVaoCached() {
    if (!glState.vaoBound && vao) {
      gl.bindVertexArray(vao);
      glState.vaoBound = true;
    }
  }

  function bindFboCached(targetFbo) {
    if (glState.fbo !== targetFbo) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo);
      glState.fbo = targetFbo;
    }
  }

  function setViewportCached(w, h) {
    if (glState.vpW !== w || glState.vpH !== h) {
      gl.viewport(0, 0, w, h);
      glState.vpW = w;
      glState.vpH = h;
    }
  }

  function useProgramCached(prog) {
    if (glState.program !== prog) {
      gl.useProgram(prog);
      glState.program = prog;
    }
  }

  const SCENE_SOURCES = {
    underwater: FRAG_UNDERWATER,
    beach: FRAG_BEACH,
    milkyway: FRAG_MILKYWAY,
    dragon: FRAG_DRAGON
  };

  function pollProgramReady(entry, isPost) {
    if (!gl || !entry || entry.failed) return false;
    if (entry.ready) return true;
    if (parallelExt && !gl.getProgramParameter(entry.prog, parallelExt.COMPLETION_STATUS_KHR)) {
      return false;
    }
    if (!finalizeProgramSync(gl, entry)) return false;
    if (isPost) {
      entry.uniforms = {
        uScene: gl.getUniformLocation(entry.prog, 'uScene'),
        uMeta: gl.getUniformLocation(entry.prog, 'uMeta'),
        uAtlas: gl.getUniformLocation(entry.prog, 'uAtlas'),
        uGrid: gl.getUniformLocation(entry.prog, 'uGrid'),
        uAtlasCount: gl.getUniformLocation(entry.prog, 'uAtlasCount'),
        uBaseBg: gl.getUniformLocation(entry.prog, 'uBaseBg'),
        uLightMode: gl.getUniformLocation(entry.prog, 'uLightMode')
      };
      useProgramCached(entry.prog);
      gl.uniform1i(entry.uniforms.uScene, 0);
      gl.uniform1i(entry.uniforms.uMeta, 1);
      gl.uniform1i(entry.uniforms.uAtlas, 2);
      gl.uniform1f(entry.uniforms.uAtlasCount, ATLAS_COUNT);
    } else {
      entry.uniforms = {
        uRes: gl.getUniformLocation(entry.prog, 'uRes'),
        uTime: gl.getUniformLocation(entry.prog, 'uTime'),
        uMode: gl.getUniformLocation(entry.prog, 'uMode')
      };
      entry.lastW = -1;
      entry.lastH = -1;
      entry.lastMode = -1;
      // Tiny 1x1 offscreen warmup draw primes D3D11 PSO before the user switches scenes
      if (fbo && vao) {
        bindVaoCached();
        bindFboCached(fbo);
        setViewportCached(1, 1);
        useProgramCached(entry.prog);
        gl.uniform2f(entry.uniforms.uRes, 2, 2);
        gl.uniform1f(entry.uniforms.uTime, 1.0);
        gl.uniform1f(entry.uniforms.uMode, 0.0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        bindFboCached(null);
        gl.flush();
      }
    }
    return true;
  }

  function kickCompileScene(name) {
    if (!gl || contextLost || !SCENE_SOURCES[name]) return null;
    if (!sceneEntries[name]) {
      sceneEntries[name] = startAsyncProgram(gl, FULLSCREEN_VERT, SCENE_SOURCES[name]);
    }
    return sceneEntries[name];
  }

  function initWebGL() {
    if (!gl) return false;
    resetGlState();
    vao = gl.createVertexArray();
    postEntry = startAsyncProgram(gl, FULLSCREEN_VERT, FRAG_ASCII_POST);
    if (!postEntry) return false;
    // Post-process shader is tiny (<1ms) — finalize right away so Pass 2 is ready
    if (!finalizeProgramSync(gl, postEntry)) return false;
    postEntry.uniforms = {
      uScene: gl.getUniformLocation(postEntry.prog, 'uScene'),
      uMeta: gl.getUniformLocation(postEntry.prog, 'uMeta'),
      uAtlas: gl.getUniformLocation(postEntry.prog, 'uAtlas'),
      uGrid: gl.getUniformLocation(postEntry.prog, 'uGrid'),
      uAtlasCount: gl.getUniformLocation(postEntry.prog, 'uAtlasCount'),
      uBaseBg: gl.getUniformLocation(postEntry.prog, 'uBaseBg'),
      uLightMode: gl.getUniformLocation(postEntry.prog, 'uLightMode')
    };
    useProgramCached(postEntry.prog);
    gl.uniform1i(postEntry.uniforms.uScene, 0);
    gl.uniform1i(postEntry.uniforms.uMeta, 1);
    gl.uniform1i(postEntry.uniforms.uAtlas, 2);
    gl.uniform1f(postEntry.uniforms.uAtlasCount, ATLAS_COUNT);
    if (currentScene !== 'off') {
      kickCompileScene(currentScene);
    }
    return true;
  }

  function schedulePrewarm() {
    if (!glReady || contextLost || destroyed) return;
    let delay = 80;
    for (const name of RENDERABLE_SCENES) {
      if (sceneEntries[name]) continue;
      const tid = window.setTimeout(() => {
        if (destroyed || contextLost) return;
        const entry = kickCompileScene(name);
        // When KHR_parallel_shader_compile is unavailable, finalize & warm PSO during idle boot
        if (entry && !parallelExt && !document.hidden) {
          pollProgramReady(entry, false);
        }
      }, delay);
      prewarmTimers.push(tid);
      delay += parallelExt ? 120 : 260;
    }
  }

  function rebuildFboAndAtlas() {
    if (!gl || contextLost) return;
    const small = W < 360;
    const cellW = small ? 5 : 8;
    const cellH = small ? 8 : 13;
    cols = Math.max(16, Math.round(W / cellW));
    rows = Math.max(12, Math.round(H / cellH));

    // Crisp 3D raymarch FBO (800x450 ceiling keeps village eaves, bridges, stairs & Beach palms razor-sharp on 2K monitors)
    fboW = Math.min(800, Math.max(cols, Math.round(W * 0.34)));
    fboH = Math.min(450, Math.max(rows, Math.round(H * 0.34)));

    if (colorTex) gl.deleteTexture(colorTex);
    if (metaTex) gl.deleteTexture(metaTex);
    if (fbo) gl.deleteFramebuffer(fbo);

    colorTex = createRenderTexture(gl, fboW, fboH, gl.LINEAR);
    metaTex = createRenderTexture(gl, fboW, fboH, gl.NEAREST);
    fbo = gl.createFramebuffer();
    glState.fbo = undefined;
    bindFboCached(fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colorTex, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, metaTex, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    bindFboCached(null);

    const atlasCanvas = buildGlyphAtlasCanvas(cellW, cellH, atlasDpr);
    if (atlasCanvas) {
      if (atlasTex) gl.deleteTexture(atlasTex);
      atlasTex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, atlasTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasCanvas);
    }

    glState.texturesDirty = true;
    glState.postGridCols = -1;
    glState.postGridRows = -1;
  }

  const glReady = initWebGL();
  if (!glReady) {
    fallback = createFallback2D(canvas, () => ({ scene: currentScene }));
  }

  function resize() {
    const r = container.getBoundingClientRect();
    const nw = Math.max(1, Math.round(r.width));
    const nh = Math.max(1, Math.round(r.height));
    const rawDpr = window.devicePixelRatio || 1;
    const ndpr = Math.min(rawDpr, MAX_DPR);
    const nAtlasDpr = Math.min(rawDpr, MAX_ATLAS_DPR);
    if (nw === W && nh === H && ndpr === dpr && nAtlasDpr === atlasDpr) return false;
    W = nw;
    H = nh;
    dpr = ndpr;
    atlasDpr = nAtlasDpr;
    if (glReady && !contextLost) {
      canvas.width = Math.max(1, Math.round(W * dpr));
      canvas.height = Math.max(1, Math.round(H * dpr));
      rebuildFboAndAtlas();
    } else if (fallback) {
      fallback.resize(W, H, dpr);
    }
    return true;
  }

  function clearWithSceneBase(sceneName) {
    if (!glReady || contextLost) return;
    const bg3 = SCENE_BG_VEC3[sceneName] || SCENE_BG_VEC3.milkyway;
    bindFboCached(null);
    setViewportCached(canvas.width, canvas.height);
    gl.clearColor(bg3[0], bg3[1], bg3[2], 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  function renderFrame(t) {
    if (currentScene === 'off' || W <= 0 || H <= 0) {
      if (glReady && !contextLost) {
        clearWithSceneBase('off');
      } else if (fallback) {
        fallback.render(t);
      }
      return true;
    }

    if (!glReady || contextLost) {
      if (fallback) fallback.render(t);
      return true;
    }

    const entry = kickCompileScene(currentScene);
    if (!entry || !postEntry || !postEntry.ready || !fbo || !atlasTex) return false;
    if (!pollProgramReady(entry, false)) {
      // Still compiling asynchronously in background; keep UI 100% responsive
      clearWithSceneBase(currentScene);
      return false;
    }

    const su = entry.uniforms;
    const pu = postEntry.uniforms;
    const modeF = currentMode === 'chat' ? 1.0 : 0.0;

    bindVaoCached();

    // Pass 1: 3D Volumetric Raymarching -> tight <=1.25x-grid MRT FBO
    bindFboCached(fbo);
    setViewportCached(fboW, fboH);
    useProgramCached(entry.prog);
    if (entry.lastW !== fboW || entry.lastH !== fboH) {
      gl.uniform2f(su.uRes, fboW, fboH);
      entry.lastW = fboW;
      entry.lastH = fboH;
    }
    if (entry.lastMode !== modeF) {
      gl.uniform1f(su.uMode, modeF);
      entry.lastMode = modeF;
    }
    gl.uniform1f(su.uTime, t);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Pass 2: Normal- & Depth-Aware ASCII Post-Process -> Screen
    bindFboCached(null);
    setViewportCached(canvas.width, canvas.height);
    useProgramCached(postEntry.prog);

    if (glState.texturesDirty) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, colorTex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, metaTex);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, atlasTex);
      glState.texturesDirty = false;
    }

    if (glState.postGridCols !== cols || glState.postGridRows !== rows) {
      gl.uniform2f(pu.uGrid, cols, rows);
      glState.postGridCols = cols;
      glState.postGridRows = rows;
    }

    if (glState.postScene !== currentScene) {
      const bg3 = SCENE_BG_VEC3[currentScene] || SCENE_BG_VEC3.milkyway;
      gl.uniform3f(pu.uBaseBg, bg3[0], bg3[1], bg3[2]);
      gl.uniform1f(pu.uLightMode, (currentScene === 'beach' || currentScene === 'dragon') ? 1.0 : 0.0);
      glState.postScene = currentScene;
    }

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  /* =============================== Loop =============================== */
  let raf = 0;
  let lastNow = 0;
  let simT = 9.4;

  function frame(now) {
    raf = 0;
    if (destroyed) return;
    if (document.hidden || currentScene === 'off' || contextLost) {
      lastNow = 0;
      return;
    }

    // Finalize at most one background pre-warmed shader per frame once parallel compile finishes
    if (parallelExt) {
      for (const name of RENDERABLE_SCENES) {
        const e = sceneEntries[name];
        if (e && !e.ready && !e.failed) {
          if (pollProgramReady(e, false)) break;
        }
      }
    }

    const targetFps = windowFocused ? ACTIVE_FPS : BLURRED_FPS;
    const minInterval = 1000 / targetFps;
    const entry = sceneEntries[currentScene];
    const waitingCompile = Boolean(entry && !entry.ready && !entry.failed);

    if (!waitingCompile && lastNow && (now - lastNow) < (minInterval - 2)) {
      raf = window.requestAnimationFrame(frame);
      return;
    }
    const dt = lastNow ? Math.min(0.14, (now - lastNow) / 1000) : 0;
    lastNow = now;
    if (!isReduced()) {
      simT += dt;
    }
    const painted = renderFrame(simT);
    if (isReduced() && painted) {
      return;
    }
    raf = window.requestAnimationFrame(frame);
  }

  function start() {
    if (destroyed || raf) return;
    if (document.hidden || currentScene === 'off' || contextLost) return;
    if (isReduced()) {
      const painted = renderFrame(simT);
      if (painted) return;
    }
    raf = window.requestAnimationFrame(frame);
  }

  function stop() {
    if (raf) window.cancelAnimationFrame(raf);
    raf = 0;
    lastNow = 0;
  }

  /* ============================== Events ============================== */
  const onContextLost = (e) => {
    e.preventDefault();
    contextLost = true;
    resetGlState();
    stop();
  };
  const onContextRestored = () => {
    contextLost = false;
    for (const k of Object.keys(sceneEntries)) delete sceneEntries[k];
    if (initWebGL()) {
      rebuildFboAndAtlas();
      schedulePrewarm();
      start();
    }
  };
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  const onVis = () => {
    if (document.hidden) stop();
    else start();
  };
  document.addEventListener('visibilitychange', onVis);

  const onBlur = () => {
    windowFocused = false;
  };
  const onFocus = () => {
    if (!windowFocused) {
      windowFocused = true;
      lastNow = 0;
      if (!document.hidden && currentScene !== 'off' && !contextLost) {
        start();
      }
    }
  };
  window.addEventListener('blur', onBlur);
  window.addEventListener('focus', onFocus);

  const onMq = (e) => {
    osReduced = e.matches;
    stop();
    start();
  };
  if (mq && typeof mq.addEventListener === 'function') mq.addEventListener('change', onMq);

  let ro = null;
  if (typeof ResizeObserver === 'function') {
    ro = new ResizeObserver(() => {
      if (destroyed) return;
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resizeTimer = 0;
        if (destroyed) return;
        if (resize()) {
          renderFrame(simT);
        }
      }, RESIZE_DEBOUNCE_MS);
    });
    ro.observe(container);
  }

  resize();
  canvas.style.opacity = currentScene === 'off' ? '0' : String(currentOpacity);
  renderFrame(simT);
  start();
  schedulePrewarm();

  return {
    setScene(next) {
      const s = VALID_SCENES.has(next) ? next : 'milkyway';
      if (s === currentScene) return;
      currentScene = s;
      canvas.style.opacity = currentScene === 'off' ? '0' : String(currentOpacity);
      if (currentScene !== 'off') {
        kickCompileScene(currentScene);
      }
      const painted = renderFrame(simT);
      if (currentScene === 'off' || (isReduced() && painted)) {
        stop();
        return;
      }
      lastNow = painted ? performance.now() : 0;
      if (!raf) start();
    },
    setOpacity(next) {
      if (typeof next !== 'number' || !Number.isFinite(next)) return;
      currentOpacity = clamp(next, 0, 1);
      canvas.style.opacity = currentScene === 'off' ? '0' : String(currentOpacity);
    },
    setPalette() {
      // Scene drives palette automatically
    },
    setMode(next) {
      currentMode = next === 'chat' ? 'chat' : 'agent';
      if (isReduced()) renderFrame(simT);
    },
    setReducedMotion(next) {
      userReduced = Boolean(next);
      stop();
      start();
    },
    refresh() {
      if (resizeTimer) {
        window.clearTimeout(resizeTimer);
        resizeTimer = 0;
      }
      W = 0;
      resize();
      renderFrame(simT);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stop();
      if (resizeTimer) {
        window.clearTimeout(resizeTimer);
        resizeTimer = 0;
      }
      for (const tid of prewarmTimers) window.clearTimeout(tid);
      prewarmTimers.length = 0;
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      if (mq && typeof mq.removeEventListener === 'function') mq.removeEventListener('change', onMq);
      if (ro) {
        ro.disconnect();
        ro = null;
      }
      if (gl && !contextLost) {
        gl.bindVertexArray(null);
        gl.useProgram(null);
        if (fbo) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, null, 0);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        }
        for (let unit = 0; unit < 3; unit += 1) {
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, null);
        }
        for (const k of Object.keys(sceneEntries)) {
          const e = sceneEntries[k];
          if (e) {
            if (e.vs) gl.deleteShader(e.vs);
            if (e.fs) gl.deleteShader(e.fs);
            if (e.prog) gl.deleteProgram(e.prog);
          }
          delete sceneEntries[k];
        }
        if (postEntry) {
          if (postEntry.vs) gl.deleteShader(postEntry.vs);
          if (postEntry.fs) gl.deleteShader(postEntry.fs);
          if (postEntry.prog) gl.deleteProgram(postEntry.prog);
          postEntry = null;
        }
        if (colorTex) { gl.deleteTexture(colorTex); colorTex = null; }
        if (metaTex) { gl.deleteTexture(metaTex); metaTex = null; }
        if (atlasTex) { gl.deleteTexture(atlasTex); atlasTex = null; }
        if (fbo) { gl.deleteFramebuffer(fbo); fbo = null; }
        if (vao) { gl.deleteVertexArray(vao); vao = null; }
      }
      resetGlState();
      if (fallback) {
        fallback.destroy();
        fallback = null;
      }
      canvas.width = 0;
      canvas.height = 0;
      canvas.remove();
    }
  };
}
