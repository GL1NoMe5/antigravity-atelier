/**
 * Antigravity Atelier v5 — Fast 3D Volumetric WebGL2 ASCII Worlds
 *
 * Pure browser ESM, zero external dependencies, zero network access.
 *
 * Performance & Stability Architecture:
 *   - Uniform-guarded loop bounds (`int z = min(int(uRes.x), 0)`) prevent ANGLE/D3D11
 *     FXC static loop unrolling on Windows, cutting shader compile time from ~10s to <40ms.
 *   - Uses `KHR_parallel_shader_compile` + staggered idle pre-warming so all 5 worlds
 *     compile off the main thread and switch smoothly (<16ms compile, 320ms GPU dissolve).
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
  kyoto: Object.freeze({
    id: 'kyoto',
    sidebar: '#120E0D',
    canvas: '#100C0B',
    card: '#1D1715',
    raised: '#28201C',
    accent: '#EAA24E',
    accent2: '#C87932',
    text: '#F8EFE4',
    highlight: '#FFE0A3',
    swatches: Object.freeze(['#100C0B', '#EAA24E', '#E84D82', '#32D8E0', '#28201C'])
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

const VALID_SCENES = new Set(['milkyway', 'underwater', 'beach', 'dragon', 'kyoto', 'off']);
const RENDERABLE_SCENES = Object.freeze(['milkyway', 'underwater', 'beach', 'dragon', 'kyoto']);
const MONO_STACK = '"JetBrains Mono", "Cascadia Mono", "Cascadia Code", Consolas, "Courier New", monospace';
const MAX_DPR = 1.5;
const MAX_ATLAS_DPR = 2;
const RESIZE_DEBOUNCE_MS = 80;
const ACTIVE_FPS = 24;
const BLURRED_FPS = 3;
export const SCENE_CROSSFADE_MS = 320;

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
  setPaused() {},
  setReducedMotion() {},
  refresh() {},
  getDebugInfo() {
    return {
      renderer: 'none',
      scene: 'off',
      paused: false,
      reducedMotion: false,
      width: 0,
      height: 0,
      cols: 0,
      rows: 0,
      parallelCompile: false,
      targetFps: 0,
      crossfading: false,
      crossfadeDurationMs: SCENE_CROSSFADE_MS
    };
  },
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

  col = vibrantTone(col * 1.02, 1.16);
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

  col = vibrantTone(col * 1.02, 1.18);
  outColor = vec4(col, asciiDens);
  outMeta = packMeta(viewN, metaDist, metaMat);
}
`;

/* ==========================================================================
   SCENE 4: 3D MISTY CHINESE MOUNTAIN SANCTUARY, BRIDGES, STAIRS & MYTHIC DRAGON (dragon)
   ========================================================================== */

const FRAG_DRAGON = GLSL_COMMON + `
const vec2 SPIRE_C = vec2(-0.12, 6.30);
const float DRAGON_ARC = 9.45; // ~1.50 calligraphic sinuous turns weaving through upper summit clouds

// Hoisted per-frame invariants (scalar globals only — prevents D3D11 FXC register spilling)
float gHeadAng;
vec3 gHeadPos, gHeadFwd, gHeadRight, gHeadUp;
vec3 gLimbPos0, gLimbFwd0, gLimbRight0, gLimbUp0;
vec3 gLimbPos1, gLimbFwd1, gLimbRight1, gLimbUp1;

float safeAtan(float y, float x) {
  return (abs(x) + abs(y) < 1e-5) ? 0.0 : atan(y, x);
}

// Continuous multi-harmonic 3D calligraphic S-wave spine + analytical dS/du tangent (~3.4 S-waves -> zero stiff rings or flat bars!)
vec3 spineWithDerivLocal(float u, float t, out vec3 dS_du) {
  float a = gHeadAng - u * DRAGON_ARC;
  float ca = cos(a), sa = sin(a);
  float w1 = a * 2.0 - 0.50;
  float w2 = u * 18.5 - t * 1.85;
  float w3 = a - 0.45;
  float w4 = u * 21.5 - t * 2.05 + 0.60;

  float r = mix(3.58, 4.40, u) + 0.24 * cos(w1) + 0.30 * sin(w2);
  float dr_du = (4.40 - 3.58) + 0.24 * (2.0 * DRAGON_ARC) * sin(w1) + 0.30 * 18.5 * cos(w2);

  float ampY = 0.36 + 0.16 * u;
  float neckLift = 0.16 * exp(-u * u * 28.0);
  float y = mix(8.18, 5.82, u) + 0.26 * sin(w3) + ampY * sin(w4) + neckLift;
  float dy_du = (5.82 - 8.18) - 0.26 * DRAGON_ARC * cos(w3) + 0.16 * sin(w4) + ampY * 21.5 * cos(w4) - 56.0 * u * neckLift;

  dS_du = vec3(
    dr_du * ca + r * sa * DRAGON_ARC,
    dy_du,
    dr_du * sa - r * ca * DRAGON_ARC
  );
  return vec3(ca * r, y, sa * r);
}

void initDragonInvariants(float t) {
  gHeadAng = -2.85 + t * 0.21;

  vec3 dH;
  vec3 hL = spineWithDerivLocal(0.0, t, dH);
  gHeadPos = vec3(hL.x + SPIRE_C.x, hL.y, hL.z + SPIRE_C.y);
  // Proudly poised dragon head following the swimming neck tangent with subtle regal level poise
  gHeadFwd = normalize(vec3(-dH.x, clamp(-dH.y * 0.26 + 0.35, -1.9, 2.8), -dH.z));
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

// Sculptural zero-noise Huangshan / Song-dynasty pinnacle SDF (concave spire taper -> razor-sharp craggy peaks, ZERO flat-chopped tops or apex swirl!)
float sdKarstSpire(vec3 p, vec2 c, float h, float rBase, float rTop, vec2 rotSeed) {
  float ty = clamp((p.y + 1.8) / (h + 1.8), 0.0, 1.0);
  float oneMinus = max(1.0 - ty, 0.0);
  vec2 d = (p.xz - c) - rotSeed * ((ty * 0.16 + ty * ty * 0.14) * rBase);
  float r = length(d);
  float rBound = rBase * 1.56;
  if (r > rBound + 1.8 && p.y < h + 1.4) return r - rBound;
  float axisCalm = smoothstep(0.03, 0.24, r);
  vec2 dir = d / max(r, 1e-4);
  float u0 = dir.x * rotSeed.x - dir.y * rotSeed.y;
  float v0 = dir.x * rotSeed.y + dir.y * rotSeed.x;
  float tw = (ty - 0.42) * 0.68;
  vec2 uvR = normalize(vec2(u0 - v0 * tw, v0 + u0 * tw));
  float u = uvR.x, v = uvR.y;
  float c2 = u * u - v * v;
  float s2 = 2.0 * u * v;
  float c4 = c2 * c2 - s2 * s2;
  float c3 = u * (4.0 * u * u - 3.0);
  float s3 = v * (3.0 - 4.0 * v * v);

  // Concave-spired Song-dynasty pinnacle taper (pow > 1 -> dramatic sharp craggy apex, ZERO blunt or flat-shaved tops!)
  float taper = pow(oneMinus, 1.24);
  float bench = (0.068 * sin(ty * 19.0 + u0 * 2.0) + 0.028 * sin(ty * 38.0 - v0 * 1.6)) * oneMinus * axisCalm;
  float rad = rBase * (taper * 1.12 + bench) + rTop * 0.02 * oneMinus;

  // Deep angular vertical granite fins & crevices tapering proportionally right to the needle point (ZERO ty=0.94 shelf!)
  float ridgeSharp = 0.34 * (1.0 - abs(c3)) + 0.25 * c4 + 0.20 * (abs(c2) - 0.5) + 0.15 * s3;
  rad += (ridgeSharp - 0.08) * pow(oneMinus, 0.88) * 0.85 * rBase * axisCalm;

  vec2 q2 = vec2(r - rad, p.y - h);
  return (length(max(q2, 0.0)) + min(max(q2.x, q2.y), 0.0)) * 0.58;
}

// Poetic Chinese mountain architecture SDF: varied cottages/halls (flags=1.0), open-pillared viewing ting pavilions (flags=3.0), & pagoda tiers (0.0/2.0)
// Seated on flaring natural dark mossy cliff rock outcrops (mat 1.0) so houses grow out of the mountain instead of floating!
vec2 sdChineseHouseTier(vec3 p, vec3 pos, vec3 sz, vec2 yawCS, float flags) {
  vec3 dp = p - pos;
  vec3 hp = vec3(dp.x * yawCS.x - dp.z * yawCS.y, dp.y, dp.x * yawCS.y + dp.z * yawCS.x);

  vec2 res = vec2(9.0, 1.0);
  bool isBase = (flags > 0.5 && flags < 1.5) || (flags > 2.5);
  bool isOpenTing = (flags > 2.5);
  if (isBase) {
    // Natural flaring dark mossy cliff-rock shelf (mat 1.0) widening downward & backward into the mountain crag!
    float downY = clamp(-hp.y, 0.0, 0.34);
    float flareX = sz.x * (1.06 + downY * 1.15);
    vec3 rockQ = abs(hp - vec3(0.0, -0.15, 0.10 + downY * 0.45)) - vec3(flareX, 0.15, sz.z * (1.04 + downY * 0.65));
    float dShelf = (length(max(rockQ, 0.0)) + min(max(rockQ.x, max(rockQ.y, rockQ.z)), 0.0) - 0.025) * 0.84;
    res = vec2(dShelf, 1.0);
  }

  if (isOpenTing) {
    // Airy open-pillared Song-dynasty viewing pavilion (ting): 4 slender dark-cedar columns + low balustrade + warm lantern core!
    vec3 colP = vec3(abs(hp.x) - sz.x * 0.84, hp.y - sz.y * 0.48, abs(hp.z) - sz.z * 0.82);
    float dCols = length(max(abs(colP) - vec3(0.022, sz.y * 0.48, 0.022), 0.0)) - 0.008;
    float railEdge = abs(max(abs(hp.x) - sz.x * 0.86, abs(hp.z) - sz.z * 0.84));
    float dRail = max(railEdge - 0.016, abs(hp.y - 0.042) - 0.038);
    float dTimber = min(dCols, dRail) * 0.85;
    if (dTimber < res.x) res = vec2(dTimber, 9.0);
    float dLantern = length(hp - vec3(0.0, sz.y * 0.62, 0.0)) - 0.052;
    if (dLantern < res.x) res = vec2(dLantern, 4.0);
  } else {
    // Warm aged parchment-limestone & dark-cedar cottage / monastery walls
    vec3 wQ = abs(hp - vec3(0.0, sz.y * 0.50, 0.0)) - vec3(sz.x, sz.y * 0.50, sz.z);
    float dWall = length(max(wQ, 0.0)) + min(max(wQ.x, max(wQ.y, wQ.z)), 0.0);
    if (dWall < res.x) res = vec2(dWall, 7.0);
  }

  // Razor-crisp sweeping concave Song-dynasty Xieshan / pavilion roof with upturned flying eaves (feiyan!)
  vec3 rp = hp - vec3(0.0, sz.y * 0.93, 0.0);
  float eW = sz.x * (isOpenTing ? 1.62 : 1.54);
  float eD = sz.z * (isOpenTing ? 1.62 : 1.54);
  float ridgeHalf = isOpenTing ? 0.0 : max(eW - eD * 0.90, 0.0);
  float rx = max(abs(rp.x) - ridgeHalf, 0.0) / max(eW - ridgeHalf, 1e-3);
  float rz = abs(rp.z) / eD;
  float rE = max(rx, rz);
  float cL = max(length(vec2(rx, rz)) - 0.80, 0.0);
  float eaveFlare = (0.15 * rE * rE + 0.88 * cL * cL) * sz.y;
  float uRoof = max(1.0 - rE, 0.0);
  float roofTop = sz.y * (isOpenTing ? 1.04 : 0.96) * (0.18 * uRoof + 0.82 * uRoof * uRoof * uRoof) + eaveFlare;
  float roofBot = eaveFlare - 0.030;
  float dRoof = max(max(abs(rp.x) - eW, abs(rp.z) - eD), max(rp.y - roofTop, roofBot - rp.y)) * 0.62;
  if (dRoof < res.x) res = vec2(dRoof, 8.0);

  // Slender gilded bronze-gold pagoda cha finial crowning pagoda crowns & open viewing pavilions
  if (flags > 1.5) {
    float finBase = sz.y * (isOpenTing ? 1.88 : 1.86);
    float finH = isOpenTing ? 0.18 : 0.34;
    float dFinial = sdCapsule(hp, vec3(0.0, finBase, 0.0), vec3(0.0, finBase + finH, 0.0), 0.018);
    if (dFinial < res.x) res = vec2(dFinial, 3.0);
  }
  return res;
}

// Unified slender arched chasm bridge & organic S-curved rock-hugging mountain trail SDF
// Stairs bend gently in screen-space S-curves & sag along natural contours so they NEVER read as straight white graph edges!
vec2 sdBridgeOrStair(vec3 p, vec3 a, vec3 b, float curveAmt, float w, bool isBridge) {
  vec3 ba = b - a;
  float len = max(length(ba), 1e-4);
  float t = dot(p - a, ba) / (len * len);
  float tc = clamp(t, 0.0, 1.0);
  vec3 c = a + ba * tc;
  float arc = 4.0 * tc * (1.0 - tc);
  vec3 fwd = normalize(vec3(ba.x, 0.0, ba.z) + vec3(1e-4, 0.0, 0.0));
  vec3 right = vec3(-fwd.z, 0.0, fwd.x);
  if (isBridge) {
    c.y += arc * curveAmt;
  } else {
    float sBend = sin(tc * TAU) * curveAmt * 0.48;
    c += right * sBend;
    c.y -= arc * 0.055;
    c.z -= arc * abs(curveAmt) * 0.68;
  }

  vec3 dp = p - c;
  if (dot(dp, dp) > 1.10) return vec2(sqrt(dot(dp, dp)) - 0.65, 6.0);

  float dx = abs(dot(dp, right));
  float dy = dp.y;
  float dz = isBridge ? (abs(t - tc) * len) : abs(dot(dp, fwd));

  if (isBridge) {
    float thick = mix(0.140, 0.054, arc);
    float dDeck = length(max(vec3(dx - w, abs(dy + thick * 0.5) - thick * 0.5, dz), 0.0)) - 0.014;
    float rx = abs(dx - w * 0.94);
    float dTopRail = length(max(vec3(rx - 0.011, abs(dy - 0.088) - 0.011, dz), 0.0)) - 0.006;
    float postPhase = abs(fract(tc * 10.0) - 0.5) * (len / 10.0);
    float dPost = length(max(vec3(rx - 0.011, abs(dy - 0.045) - 0.045, max(dz, postPhase - 0.014)), 0.0)) - 0.006;
    float dRail = min(dTopRail, dPost) * 0.85;
    return (dRail < dDeck * 0.85) ? vec2(dRail, 9.0) : vec2(dDeck * 0.85, 6.0);
  }
  float dDeck = length(max(vec3(dx - w, abs(dy + 0.022) - 0.030, dz - 0.025), 0.0)) - 0.010;
  float dCurb = length(max(vec3(abs(dx - w) - 0.012, abs(dy - 0.024) - 0.020, dz - 0.025), 0.0)) - 0.007;
  return vec2(min(dDeck, dCurb) * 0.82, 10.0);
}

// Regal Chinese Long dragon body: 2-step analytical tangent projection, supple taper, fine dorsal crest & ribbon tail plume
vec2 evalDragonBody(vec3 q, float u, float t) {
  vec3 dS;
  vec3 s0 = spineWithDerivLocal(u, t, dS);
  float du1 = clamp(dot(q - s0, dS) / max(dot(dS, dS), 1e-5), -0.056, 0.056);
  u = clamp(u + du1, 0.0, 1.0);
  s0 = spineWithDerivLocal(u, t, dS);
  float du2 = clamp(dot(q - s0, dS) / max(dot(dS, dS), 1e-5), -0.024, 0.024);
  float uRef = clamp(u + du2, 0.0, 1.0);
  s0 += dS * (uRef - u);
  u = uRef;

  vec3 T = normalize(-dS);
  vec3 U = normalize(vec3(0.0, 1.0, 0.0) - T * T.y);
  vec3 R = cross(U, T);

  vec3 rel = q - s0;
  float lx = dot(rel, R);
  float ly = dot(rel, U);
  float lz = dot(rel, T);

  // Poised slender neck -> muscular chest -> supple waist -> fine calligraphic whip tail
  float neckCurve = mix(0.152, 0.238, smoothstep(0.0, 0.12, u));
  float bodyTaper = mix(1.0, 0.16, smoothstep(0.30, 0.99, u));
  float ribPulse = 1.0 + 0.036 * sin(u * 72.0);
  float rBody = neckCurve * bodyTaper * ribPulse;

  float dBody = length(vec3(lx * 1.06, ly * 0.94, lz)) - rBody;
  vec2 res = vec2(dBody * 0.80, 2.0);

  // Sleek, continuous, low-profile scalloped jade-gold silk dorsal ribbon crest (ZERO chunky triangular dinosaur spikes!)
  float finMask = smoothstep(0.015, 0.055, u) * smoothstep(0.94, 0.80, u);
  if (finMask > 0.01) {
    float scallop = 0.68 + 0.32 * abs(sin(u * 165.0));
    float finMinY = rBody * 0.62;
    float finMaxY = rBody * (0.96 + 0.30 * scallop * finMask);
    float finW = 0.013 * smoothstep(0.015, 0.050, u) * mix(0.45, 1.0, finMask);
    float dFin = length(vec3(lx * 1.25, clamp(ly, finMinY, finMaxY) - ly, lz)) - finW;
    if (dFin * 0.78 < res.x) {
      // Jade silk fin base tipped delicately with champagne-gold along its outer scalloped rim!
      float isRim = step(rBody * (0.90 + 0.22 * scallop * finMask), ly);
      res = vec2(dFin * 0.78, (isRim > 0.5) ? 3.0 : 2.0);
    }
  }

  // Flowing feathered emerald-gold calligraphic ribbon tail plume (u = 0.85..1.0)
  float plumeEnv = smoothstep(0.85, 0.945, u) * smoothstep(1.0, 0.972, u);
  if (plumeEnv > 0.01) {
    float featherWave = 0.70 + 0.30 * sin(u * 175.0);
    float pH = (0.21 * plumeEnv) * featherWave;
    float dPlumeUp = length(vec3(lx * 1.55, clamp(ly, 0.0, pH) - ly, lz)) - (0.022 * plumeEnv + 0.010);
    float dPlumeDn = length(vec3(lx * 1.55, clamp(ly, -pH * 0.75, 0.0) - ly, lz)) - (0.018 * plumeEnv + 0.009);
    float dPlume = min(dPlumeUp, dPlumeDn) * 0.78;
    if (dPlume < res.x) res = vec2(dPlume, (abs(ly) > pH * 0.52) ? 3.0 : 2.0);
  }
  return res;
}

// 4 graceful tucked 4-clawed swimming dragon limbs with swept elbow flame tufts
vec2 evalDragonLimb(vec3 p, vec3 pos, vec3 rightV, vec3 upV, vec3 fwdV) {
  vec3 dp = p - pos;
  if (dot(dp, dp) > 0.92) return vec2(9.0, 2.0);
  vec3 lp = vec3(dot(dp, rightV), dot(dp, upV), dot(dp, fwdV));
  vec3 sp = vec3(abs(lp.x), lp.y, lp.z);
  float dUpper = sdCapsule(sp, vec3(0.15, -0.04, 0.04), vec3(0.27, -0.14, -0.22), 0.052);
  float dFore = sdCapsule(sp, vec3(0.27, -0.14, -0.22), vec3(0.30, -0.21, 0.06), 0.040);
  float dTuft = sdCapsule(sp, vec3(0.27, -0.14, -0.22), vec3(0.35, -0.09, -0.46), 0.025);
  float dLimb = smin(smin(dUpper, dFore, 0.042), dTuft, 0.032) * 0.84;
  vec3 cp = vec3(abs(sp.x - 0.31), sp.y + 0.21, sp.z - 0.05);
  float dC0 = sdCapsule(cp, vec3(0.0, 0.0, 0.0), vec3(0.0, -0.02, 0.19), 0.020);
  float dC1 = sdCapsule(cp, vec3(0.0, 0.0, 0.0), vec3(0.09, -0.01, 0.15), 0.017);
  float dClaw = min(dC0, dC1) * 0.84;
  return (dClaw < dLimb) ? vec2(dClaw, 3.0) : vec2(dLimb, 2.0);
}

// Full 3D Mythic Jade Dragon SDF (exact 3D nearest-turn selection + swept-back branched antlers & silky whiskers!)
vec2 mapDragon(vec3 p, float t) {
  vec3 q = vec3(p.x - SPIRE_C.x, p.y, p.z - SPIRE_C.y);
  float rXZ = length(q.xz);
  float dShell = length(vec2(max(abs(rXZ - 3.95) - 2.40, 0.0), max(abs(q.y - 7.05) - 3.45, 0.0)));
  if (dShell > 0.16) return vec2(dShell + 0.08, 2.0);

  float phi = safeAtan(q.z, q.x);
  float dPhi0 = mod(gHeadAng - phi + 0.45, TAU) - 0.45;
  float uA = clamp(dPhi0 / DRAGON_ARC, 0.0, 1.0);
  float uB = clamp((dPhi0 + TAU) / DRAGON_ARC, 0.0, 1.0);
  float aA = gHeadAng - uA * DRAGON_ARC;
  float aB = gHeadAng - uB * DRAGON_ARC;
  float rA = mix(3.58, 4.40, uA) + 0.24 * cos(aA * 2.0 - 0.50) + 0.30 * sin(uA * 18.5 - t * 1.85);
  float rB = mix(3.58, 4.40, uB) + 0.24 * cos(aB * 2.0 - 0.50) + 0.30 * sin(uB * 18.5 - t * 1.85);
  float yA = mix(8.18, 5.82, uA) + 0.26 * sin(aA - 0.45) + (0.36 + 0.16 * uA) * sin(uA * 21.5 - t * 2.05 + 0.60) + ((uA < 0.14) ? 0.14 : 0.0);
  float yB = mix(8.18, 5.82, uB) + 0.26 * sin(aB - 0.45) + (0.36 + 0.16 * uB) * sin(uB * 21.5 - t * 2.05 + 0.60);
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

  // REGAL SCULPTED CHINESE LONG DRAGON HEAD (elongated noble snout, upturned nose tip, fierce recessed eyes, clean swept whiskers & antlers)
  vec3 hd = p - gHeadPos;
  if (dot(hd, hd) < 9.6) {
    vec3 hp = vec3(dot(hd, gHeadRight), dot(hd, gHeadUp), dot(hd, gHeadFwd));
    float sx = abs(hp.x);
    vec3 sp = vec3(sx, hp.y, hp.z);

    // Sculpted regal cranium & angular reptilian cheekbones
    float dSkull = sdEllipsoid(hp - vec3(0.0, 0.13, 0.06), vec3(0.28, 0.21, 0.44));
    float dCheek = sdCapsule(sp, vec3(0.15, 0.02, 0.52), vec3(0.29, 0.05, -0.06), 0.088);

    // Sleek, elongated imperial dragon upper snout (proud graceful length + sculpted upturned Chinese dragon nose scroll!)
    float snT = clamp((hp.z - 0.16) / 1.56, 0.0, 1.0);
    float snY = 0.092 - 0.024 * sin(snT * PI) + 0.048 * pow(snT, 3.0);
    float snR = mix(0.168, 0.096, snT) + 0.028 * smoothstep(0.76, 1.0, snT);
    float dSnout = (length(vec3(hp.x * 0.88, (hp.y - snY) * 1.28, hp.z - (0.16 + 1.56 * snT))) - snR) * 0.80;
    // Sculpted flared nostrils & subtle upturned nose crest at snout tip
    float dNostril = sdEllipsoid(sp - vec3(0.088, 0.145, 1.62), vec3(0.058, 0.054, 0.085));

    // Sleek, slightly parted lower jaw tapering cleanly to a noble pointed chin (clear mouth separation!)
    float jT = clamp((hp.z - 0.14) / 1.38, 0.0, 1.0);
    float jY = mix(-0.075, -0.145, jT) + 0.032 * smoothstep(0.75, 1.0, jT);
    float dJaw = (length(vec3(hp.x * 0.96, (hp.y - jY) * 1.35, hp.z - (0.14 + 1.38 * jT))) - mix(0.096, 0.052, jT)) * 0.82;

    // Fierce swept brow ridges arching sharply over the recessed eyes
    float dBrow = sdCapsule(sp, vec3(0.10, 0.25, 0.08), vec3(0.23, 0.285, 0.68), 0.060);

    // Sleek, tapered silk mane hugging the neck cleanly (no splayed blunt sausage tips from behind!)
    float mT = clamp((-0.02 - hp.z) / 1.32, 0.0, 1.0);
    float maneWave = 0.042 * sin(hp.z * 4.4 + t * 3.2) * mT;
    float dManeCrown = (length(vec3(hp.x, hp.y - (0.22 + 0.03 * mT + maneWave), hp.z - (-0.02 - 1.32 * mT))) - mix(0.072, 0.015, mT)) * 0.82;
    float dManeSide  = (length(vec3(sx - (0.20 + 0.06 * mT), hp.y - (0.07 - 0.03 * mT - maneWave * 0.8), hp.z - (-0.02 - 1.18 * mT))) - mix(0.060, 0.014, mT)) * 0.82;
    float dManeRuff  = (length(vec3(sx - (0.17 + 0.05 * mT), hp.y - (-0.04 - 0.04 * mT + maneWave * 0.6), hp.z - (0.04 - 0.94 * mT))) - mix(0.048, 0.012, mT)) * 0.82;
    float dMane = smin(smin(dManeCrown, dManeSide, 0.060), dManeRuff, 0.050);

    float dMuzzle = smin(smin(dSnout, dNostril, 0.040), dCheek, 0.072);
    float dHeadJade = smin(smin(smin(dSkull, dMuzzle, 0.078), dBrow, 0.050), smin(dJaw, dMane, 0.060), 0.045) * 0.84;
    if (dHeadJade < res.x + 0.15) {
      float mHead = smin(res.x, dHeadJade, 0.11);
      res = (dHeadJade < res.x) ? vec2(mHead, 2.0) : vec2(mHead, res.y);
    }

    // Ultra-sleek, slender, aerodynamically swept-back S-arched Golden Stag Antlers (delicate tapered forks)
    float az = clamp(-0.04 - hp.z, 0.0, 1.62);
    float aN = az * 0.617;
    float antX = 0.11 + 0.25 * aN - 0.035 * sin(aN * 3.2);
    float antY = 0.21 + 0.11 * sin(aN * 2.0) + 0.07 * aN;
    float dAntCurve = (length(vec3(sx - antX, hp.y - antY, hp.z - (-0.04 - az))) - mix(0.025, 0.010, aN)) * 0.78;
    float dTine1 = sdCapsule(sp, vec3(0.20, 0.28, -0.56), vec3(0.31, 0.39, -1.04), 0.012);
    float dTine2 = sdCapsule(sp, vec3(0.27, 0.32, -0.98), vec3(0.37, 0.42, -1.46), 0.010);

    // Fine calligraphic Golden Whiskers emerging cleanly beside the snout tip, flaring WIDE clear of the cheek & streaming back
    float wz = clamp(1.50 - hp.z, 0.0, 2.65);
    float wNorm = wz * 0.377;
    float wFlare = smoothstep(0.0, 0.22, wNorm);
    float wX = 0.12 + 0.36 * wFlare + 0.50 * wNorm + 0.14 * sin(wz * 2.2 - t * 2.7) * wFlare;
    float wY = 0.04 - 0.20 * wFlare - 0.06 * wz + 0.11 * sin(wz * 2.0 - t * 2.9 + 0.6) * wFlare;
    float dWhisker = (length(vec3(sx - wX, hp.y - wY, hp.z - (1.50 - wz))) - mix(0.017, 0.008, wNorm)) * 0.70;
    // Subtle delicate chin tuft swept smoothly back under the throat (never a chunky chin brick)
    float bT = clamp((0.88 - hp.z) / 0.88, 0.0, 1.0);
    float dBeard = (length(vec3(hp.x, hp.y - (-0.155 - 0.14 * bT), hp.z - (0.88 - 0.88 * bT))) - mix(0.022, 0.008, bT)) * 0.80;

    float dHeadGold = min(min(dAntCurve, min(dTine1, dTine2)), min(dWhisker, dBeard)) * 0.84;
    if (dHeadGold < res.x) res = vec2(dHeadGold, 3.0);

    // Sharp slanted jewel eyes tucked cleanly beneath the sculpted brow ridges
    float dEye = sdEllipsoid(sp - vec3(0.205, 0.165, 0.56), vec3(0.058, 0.062, 0.095));
    if (dEye < res.x) res = vec2(dEye, 4.0);
  }

  return res;
}

// Multi-Pinnacle Asymmetric Song-Dynasty / Huangshan Karst Spires (sharp pointed peaks + visible flanking crag teeth!)
const vec4 SPIRE_CH[11] = vec4[11](
  vec4( -0.12,  6.30, 10.95, 3.45), // 0: Central Jade Emperor Main Pinnacle (razor-sharp monarch spire!)
  vec4( -2.02,  5.68,  8.05, 2.02), // 1: Central Upper-Left Pagoda Crag Spire
  vec4(  2.10,  5.55,  6.55, 2.06), // 2: Central East Monastery Crag Shoulder
  vec4(  1.42,  6.65,  9.55, 1.75), // 3: Central Upper-Right Jagged Summit Tooth
  vec4(  0.08,  4.38,  3.65, 1.96), // 4: Central Lower Front Pilgrimage Buttress
  vec4( -7.35,  8.25, 10.25, 3.48), // 5: West Main Crag Pinnacle (sharp pointed summit!)
  vec4( -5.65,  5.70,  6.85, 2.68), // 6: West Inner Village Bluff Spire (solid rock behind all west cottages!)
  vec4( -9.65,  8.95,  8.85, 2.48), // 7: West Outer Jagged Shoulder Pinnacle (flanking crag needle)
  vec4(  7.35,  7.95, 10.45, 3.12), // 8: East Sheer Sword-Pinnacle Main Peak (sharp pointed summit!)
  vec4(  5.75,  5.72,  6.65, 2.32), // 9: East Inner Hermitage Crag Spire
  vec4(  9.45,  8.75,  8.75, 2.48)  // 10: East Outer Flanking Crag Pinnacle (breaks single-cone silhouette!)
);
const vec4 SPIRE_RS[11] = vec4[11](
  vec4(0.20,  0.380,  0.925, 0.0), vec4(0.18, -0.572, -0.820, 0.0),
  vec4(0.22,  0.640, -0.768, 0.0), vec4(0.16, -0.540,  0.842, 0.0),
  vec4(0.28,  0.280, -0.960, 0.0), vec4(0.20, -0.500,  0.866, 0.0),
  vec4(0.24,  0.660,  0.751, 0.0), vec4(0.18,  0.880, -0.475, 0.0),
  vec4(0.18, -0.350, -0.937, 0.0), vec4(0.24, -0.650,  0.760, 0.0),
  vec4(0.18,  0.780,  0.626, 0.0)
);
// 15 rock-seated buildings (flags=1.0 cottages/halls + flags=3.0 open-pillared viewing ting pavilions) + 3 upper pagoda tiers!
const vec4 HOUSE_POS_F[18] = vec4[18](
  vec4(-4.76, 1.50, 4.18, 3.0), // 0: West Lower Bridgehead Open Viewing Pavilion (ting)
  vec4(-5.62, 2.00, 4.74, 1.0), // 1: West Terraced Cottage (well separated from #2, solidly backed by Spire 6!)
  vec4(-4.96, 2.50, 4.66, 1.0), // 2: West Courtyard Teahouse
  vec4(-4.78, 3.50, 4.94, 1.0), // 3: West Grand Bridgehead Hall
  vec4(-5.58, 4.50, 5.58, 1.0), // 4: West Bluff 2-Tier Watch-Pavilion (tier 1)
  vec4(-2.58, 2.00, 4.24, 3.0), // 5: Central Lower-West Ravine Open Bridgehead Pavilion (ting)
  vec4( 0.12, 1.50, 3.30, 1.0), // 6: Central Lower Cliff Gatehouse (perched above valley cloud sea)
  vec4(-0.15, 2.50, 3.56, 3.0), // 7: Central Wayside Open-Pillared Cliff Pavilion (ting)
  vec4(-2.18, 3.50, 4.28, 1.0), // 8: Central West-Gorge Bridge Gatehouse
  vec4( 0.45, 3.50, 4.38, 1.0), // 9: Central Mid-Cliff Hanging Monastery Hall
  vec4( 1.98, 4.00, 4.74, 1.0), // 10: Central East-Waterfall Monastery Hall
  vec4(-0.82, 4.50, 5.64, 3.0), // 11: Central Upper Cloud-Terrace Viewing Pavilion (ting)
  vec4(-1.98, 5.50, 4.90, 1.0), // 12: Soaring Off-Center 3-Tier Summit Cloud Pagoda (tier 1)
  vec4( 5.92, 3.50, 5.18, 1.0), // 13: East Precipice Pine-Mist Tea Cottage
  vec4( 5.42, 4.50, 5.70, 3.0), // 14: East High Immortal-Bridge Open Tea-Pavilion (ting)
  vec4(-5.58, 5.00, 5.58, 2.0), // 15: West Bluff Watch-Pavilion (tier 2 + gilded spire)
  vec4(-1.98, 6.00, 4.90, 0.0), // 16: Summit Cloud Pagoda (tier 2)
  vec4(-1.98, 6.50, 4.90, 2.0)  // 17: Summit Cloud Pagoda (tier 3 + gilded spire in summit mist!)
);
const vec4 HOUSE_SZ_YAW[18] = vec4[18](
  vec4(0.30, 0.28, 0.28,  0.14), vec4(0.36, 0.27, 0.26,  0.12),
  vec4(0.44, 0.29, 0.28, -0.18), vec4(0.46, 0.31, 0.30,  0.22),
  vec4(0.35, 0.30, 0.34,  0.10), vec4(0.30, 0.28, 0.28, -0.16),
  vec4(0.40, 0.30, 0.28,  0.08), vec4(0.31, 0.29, 0.29, -0.12),
  vec4(0.38, 0.29, 0.28, -0.20), vec4(0.46, 0.31, 0.29,  0.18),
  vec4(0.45, 0.32, 0.30,  0.22), vec4(0.32, 0.29, 0.30, -0.15),
  vec4(0.38, 0.32, 0.37,  0.10), vec4(0.38, 0.28, 0.27, -0.18),
  vec4(0.34, 0.30, 0.32, -0.22), vec4(0.25, 0.26, 0.25,  0.10),
  vec4(0.29, 0.28, 0.28,  0.10), vec4(0.21, 0.24, 0.21,  0.10)
);
// Unified 20-entry span table: 0..2 = 3 Slender Arched Chasm Bridges, 3..19 = 17 S-Curved Mossy Cliff Stair Trails!
// ZERO dead-end bottom stubs! Long climbs split across rock switchback ledges so paths curve organically around the mountain!
const vec4 SPAN_A[20] = vec4[20](
  vec4(-4.38, 3.50, 4.92, 0.40), // 0: West Chasm Arch Bridge (y=3.50)
  vec4(-4.48, 1.54, 4.18, 0.32), // 1: Low Misty West-Ravine Footbridge (y=1.54 -> 2.00 ting pavilion)
  vec4( 2.38, 4.00, 4.72, 0.48), // 2: High Eastern Immortal's Arch Bridge (y=4.00 -> 4.50 open tea-pavilion)
  vec4(-4.76, 1.50, 4.16, 0.16), // 3: West Low Bridge Ting -> West Terraced Cottage
  vec4(-5.62, 2.00, 4.70, 0.16), // 4: West Terraced Cottage -> West Courtyard Teahouse
  vec4(-4.96, 2.50, 4.62, 0.16), // 5: West Courtyard Teahouse -> Mid-West Rock Switchback
  vec4(-5.34, 3.00, 4.82, 0.16), // 6: Mid-West Rock Switchback -> West Grand Bridgehead Hall
  vec4(-4.78, 3.50, 4.88, 0.18), // 7: West Bridgehead Hall -> Bluff Rock Switchback
  vec4(-5.25, 4.00, 5.20, 0.18), // 8: Bluff Rock Switchback -> West Bluff 2-Tier Watch-Pavilion
  vec4( 0.12, 1.50, 3.26, 0.16), // 9: Central Cliff Gatehouse -> Wayside Open Cliff Pavilion
  vec4(-2.58, 2.00, 4.18, 0.22), // 10: Low Ravine Bridge Ting -> Wayside Open Cliff Pavilion
  vec4(-0.15, 2.50, 3.50, 0.24), // 11: Wayside Pavilion -> Mid-Center Cliff Switchback
  vec4(-1.28, 3.00, 4.12, 0.22), // 12: Mid-Center Cliff Switchback -> West Bridge Gatehouse
  vec4(-0.15, 2.50, 3.50, 0.20), // 13: Wayside Pavilion -> Mid-Cliff Hanging Monastery Hall
  vec4( 0.45, 3.50, 4.32, 0.18), // 14: Mid-Cliff Hanging Hall -> East-Waterfall Monastery Hall
  vec4( 0.45, 3.50, 4.32, 0.24), // 15: Mid-Cliff Hanging Hall -> Upper Cloud-Terrace Pavilion
  vec4(-2.18, 3.50, 4.22, 0.26), // 16: West Bridge Gatehouse -> Upper-West Crag Switchback
  vec4(-1.46, 5.00, 5.14, 0.22), // 17: Upper-West Crag Switchback -> 3-Tier Summit Cloud Pagoda
  vec4(-0.82, 4.50, 5.54, 0.22), // 18: Upper Cloud-Terrace Pavilion -> Upper-West Crag Switchback
  vec4( 5.92, 3.50, 5.10, 0.34)  // 19: East Pine-Mist Cottage -> winding climb -> High Open Tea-Pavilion
);
const vec4 SPAN_B[20] = vec4[20](
  vec4(-2.52, 3.50, 4.26, 0.110), vec4(-2.86, 2.00, 4.22, 0.098),
  vec4( 5.08, 4.50, 5.68, 0.112), vec4(-5.62, 2.00, 4.70, 0.072),
  vec4(-4.96, 2.50, 4.62, 0.072), vec4(-5.34, 3.00, 4.82, 0.072),
  vec4(-4.78, 3.50, 4.88, 0.074), vec4(-5.25, 4.00, 5.20, 0.072),
  vec4(-5.58, 4.50, 5.52, 0.072), vec4(-0.15, 2.50, 3.50, 0.076),
  vec4(-0.15, 2.50, 3.50, 0.072), vec4(-1.28, 3.00, 4.12, 0.074),
  vec4(-2.18, 3.50, 4.22, 0.074), vec4( 0.45, 3.50, 4.32, 0.076),
  vec4( 1.98, 4.00, 4.68, 0.074), vec4(-0.82, 4.50, 5.54, 0.074),
  vec4(-1.46, 5.00, 5.14, 0.072), vec4(-1.98, 5.50, 4.86, 0.076),
  vec4(-1.46, 5.00, 5.14, 0.074), vec4( 5.42, 4.50, 5.60, 0.074)
);

// Unified 3D Scene SDF: 11 Asymmetric Huangshan Spires + 8 Twisted Pines + 15 Houses/Pagodas + 3 Bridges + 17 Stairs + Dragon!
vec2 mapScene(vec3 p) {
  float t = uTime;
  int z0 = loopZero();

  vec2 res = vec2((p.y + 1.85 - vnoise2(p.xz * 0.22) * 0.45) * 0.85, 1.0);

  // 1. Asymmetric Sculptural Huangshan Massifs (11 craggy spires via ONE fast const-table loop!)
  vec2 dc = p.xz - SPIRE_C;
  float dc2 = dot(dc, dc);
  bool inCenter = dc2 < 27.5;
  bool rightSpur = dc.x >= 0.0;
  bool rightSide = p.x >= 0.0;
  float dCenter = inCenter ? 99.0 : max(length(dc) - 4.55, 0.14);
  float dFlank = 99.0;

  int kStart = inCenter ? 0 : 3;
  int flankOff = rightSide ? 5 : 2;
  for (int k = z0; k < 6; k++) {
    if (k < kStart) continue;
    int idx = (k == 0) ? 0 :
              (k == 1) ? (rightSpur ? 2 : 1) :
              (k == 2) ? ((p.y > 4.65 || p.z > 5.85) ? 3 : 4) : (k + flankOff);
    vec4 ch = SPIRE_CH[idx];
    vec4 rs = SPIRE_RS[idx];
    float dK = sdKarstSpire(p, ch.xy, ch.z, ch.w, rs.x, rs.yz);
    if (k < 3) {
      dCenter = (k == 0) ? dK : smin(dCenter, dK, 0.46);
    } else {
      dFlank = (k == 3) ? dK : smin(dFlank, dK, 0.38);
    }
  }
  float dMtns = min(dCenter, dFlank);
  if (dMtns < res.x) res = vec2(dMtns, 1.0);

  // 2. Four Open-Gorge Lateral Cliffside Bonsai Pines (deep rock-embedded crooked dark trunks + jagged needle tufts; ZERO floating pads!)
  vec3 pineAnchor = inCenter
    ? (rightSpur ? vec3( 2.55, 4.85, 5.25) : vec3(-2.86, 4.65, 5.65))
    : (rightSide ? vec3( 5.18, 5.25, 6.10) : vec3(-5.05, 4.95, 6.10));
  vec3 pineP = p - pineAnchor;
  if (dot(pineP, pineP) < 1.85) {
    pineP.x *= inCenter ? (rightSpur ? 1.0 : -1.0) : (rightSide ? -1.0 : 1.0);
    // Crooked forked bonsai trunk extending 0.72 deep into the sheer gorge granite wall!
    float dTr0 = sdCapsule(pineP, vec3(-0.72, -0.26, 0.08), vec3(0.10, 0.04, 0.02), 0.072);
    float dTr1 = sdCapsule(pineP, vec3( 0.10,  0.04, 0.02), vec3(0.46, 0.17, -0.03), 0.050);
    float dTr2 = sdCapsule(pineP, vec3( 0.04,  0.02, 0.02), vec3(0.32, -0.09, 0.04), 0.040);
    float dTrunk = smin(smin(dTr0, dTr1, 0.045), dTr2, 0.035);
    // Jagged, star-indented irregular pine needle tufts (breaks oval pancake silhouette into spiky conifer needles!)
    float jag = 0.038 * abs(sin(pineP.x * 23.0 + pineP.y * 14.0)) - 0.022 * cos(pineP.x * 31.0 - pineP.z * 19.0);
    float dPad1 = sdEllipsoid(pineP - vec3(0.48,  0.19, -0.03), vec3(0.24, 0.068, 0.18)) + jag;
    float dPad2 = sdEllipsoid(pineP - vec3(0.22,  0.28,  0.04), vec3(0.19, 0.060, 0.15)) + jag;
    float dPad3 = sdEllipsoid(pineP - vec3(0.36, -0.08,  0.05), vec3(0.18, 0.054, 0.14)) + jag;
    float dCanopy = min(min(dPad1, dPad2), dPad3) * 0.80;
    if (dTrunk * 0.84 < res.x) res = vec2(dTrunk * 0.84, 9.0);
    if (dCanopy < res.x) res = vec2(dCanopy, 5.0);
  }

  // 3, 4 & 5. Unified Architectural Loop: 15 Grounded Houses/Pagodas (0..17) + 3 Bridges (18..20) + 17 Stairs (21..37)!
  if (p.y > 0.15 && p.y < 7.65 && abs(p.x) < 7.6 && p.z > 2.1 && p.z < 7.2) {
    for (int idx = z0; idx < 38; idx++) {
      if (idx < 18) {
        vec4 hpF = HOUSE_POS_F[idx];
        if (abs(p.x - hpF.x) > 0.92 || abs(p.z - hpF.z) > 0.92 || p.y < hpF.y - 0.44 || p.y > hpF.y + 1.05) continue;
        vec4 hsY = HOUSE_SZ_YAW[idx];
        vec2 hYaw = vec2(sqrt(1.0 - hsY.w * hsY.w), hsY.w);
        vec2 dh = sdChineseHouseTier(p, hpF.xyz, hsY.xyz, hYaw, hpF.w);
        if (dh.x < res.x) res = dh;
      } else {
        int si = idx - 18;
        vec4 sA = SPAN_A[si];
        vec4 sB = SPAN_B[si];
        bool isBr = (si < 3);
        vec3 bMin = min(sA.xyz, sB.xyz) - vec3(0.34, 0.24, isBr ? 0.34 : 0.38);
        vec3 bMax = max(sA.xyz, sB.xyz) + vec3(0.34, isBr ? 0.82 : 0.22, 0.34);
        if (any(lessThan(p, bMin)) || any(greaterThan(p, bMax))) continue;
        vec2 dSp = sdBridgeOrStair(p, sA.xyz, sB.xyz, sA.w, sB.w, isBr);
        if (dSp.x < res.x) res = dSp;
      }
    }
  }

  // 6. Hero Mythic Jade Dragon
  vec2 drg = mapDragon(p, t);
  if (drg.x < res.x) res = drg;

  return res;
}

// Mysterious Overcast Shan-Shui Mountain Daylight Sky (ZERO sun & ZERO moon!) + subtle cloud-break shafts & summit cloud bands
vec3 evalDaylightBackdrop(vec3 rd, float t, out float bgDens, out float bgDist, out float bgMat, out vec3 bgViewN) {
  int z0 = loopZero();
  float h = clamp(rd.y, 0.0, 1.0);
  // Moody, enigmatic slate-celadon overcast sky so luminous silver-pearl summit clouds & misty shafts glow mysteriously
  vec3 zenith = vec3(0.345, 0.495, 0.525);
  vec3 midSky = vec3(0.565, 0.695, 0.705);
  vec3 horiz  = vec3(0.815, 0.885, 0.880);

  vec3 col = mix(horiz, midSky, smoothstep(0.0, 0.25, h));
  col = mix(col, zenith, smoothstep(0.20, 0.68, h));

  float cloudMask = 0.0;
  if (rd.y > 0.005) {
    vec2 cUv = vec2(rd.x / max(rd.y + 0.22, 0.13), rd.z / max(rd.y + 0.22, 0.13)) * vec2(0.55, 0.95) + vec2(-t * 0.022, t * 0.006);
    float rawC = fbm2(cUv) * 0.68 + vnoise2(cUv * 2.4 + vec2(3.7, 1.9)) * 0.32;
    // Silky horizontal Song-dynasty summit cloud scarves drifting behind & across the upper mountain peaks
    float hiScarf = exp(-pow((rd.y - 0.34 - 0.03 * sin(rd.x * 3.0 - t * 0.08)) * 7.5, 2.0));
    float midScarfBg = exp(-pow((rd.y - 0.21 + 0.025 * cos(rd.x * 2.5 + t * 0.07)) * 8.0, 2.0));
    cloudMask = clamp(
      smoothstep(0.42, 0.76, rawC) * smoothstep(0.01, 0.14, rd.y) * smoothstep(0.74, 0.24, rd.y) * 0.65
      + smoothstep(0.32, 0.68, rawC) * (hiScarf * 0.86 + midScarfBg * 0.72),
      0.0, 1.0
    );
    vec3 cloudCol = mix(vec3(0.72, 0.83, 0.84), vec3(0.93, 0.97, 0.96), smoothstep(0.34, 0.76, rawC));
    col = mix(col, cloudCol, cloudMask * 0.84);

    // Subtle ghostly diagonal overcast cloud-break rays filtering softly from upper-left (no sun disc!)
    float rayCoord = rd.x * 3.1 - rd.y * 1.45 - t * 0.04;
    float rayBand = smoothstep(0.42, 0.86, 0.5 + 0.5 * sin(rayCoord * 2.6 + sin(rayCoord * 1.3))) * smoothstep(0.04, 0.42, rd.y) * smoothstep(0.78, 0.28, rd.y);
    float rayPulse = smoothstep(0.30, 0.76, vnoise2(vec2(rayCoord * 1.6, 1.8)));
    col += vec3(0.11, 0.15, 0.15) * rayBand * rayPulse * 0.65;
  }

  bgMat = 0.0;
  bgDist = 62.0;
  bgViewN = vec3(0.0, 0.0, 1.0);
  bgDens = clamp(0.04 + 0.11 * smoothstep(0.36, 0.0, h) + cloudMask * 0.18, 0.04, 0.34);

  float az = safeAtan(rd.x, max(rd.z, 0.08));
  float centerDip = 1.0 - 0.34 * exp(-az * az * 7.5);

  // Three receding sharp jagged Guilin / Huangshan karst silhouettes veiled in ghostly valley AND summit mist
  for (int L = z0; L < 3; L++) {
    float lf = float(L);
    float freq = 2.9 + lf * 0.9;
    float ph = (L == 0) ? 0.45 : (L == 1) ? -1.50 : 2.10;
    float baseY = 0.07 - lf * 0.05;
    float amp1 = 0.198 - lf * 0.020;
    float amp2 = 0.112 - lf * 0.017;
    float peakY = (baseY + amp1 * pow(1.0 - abs(sin(az * freq + ph)), 1.95 + lf * 0.12)
                + amp2 * pow(1.0 - abs(cos(az * freq * 2.04 - 1.1 + lf * 0.7)), 2.3 + lf * 0.1)
                + (vnoise2(vec2(az * (14.0 + lf * 4.0), 2.3 + lf * 4.5)) - 0.5) * (0.042 - lf * 0.006))
                * max(centerDip, 0.48 - lf * 0.05);
    if (rd.y < peakY) {
      float ridgeTex = vnoise2(vec2(az * (20.0 + lf * 5.0), rd.y * 28.0));
      float valleyMist = smoothstep(peakY - 0.01, -0.06 - lf * 0.02, rd.y);
      float peakMistBand = exp(-pow((rd.y - (peakY - 0.035)) * 26.0, 2.0)) * smoothstep(0.32, 0.70, vnoise2(vec2(az * 7.5 - t * 0.08, lf * 3.1)));
      vec3 cDark = mix(vec3(0.46, 0.61, 0.63), vec3(0.15, 0.31, 0.34), lf * 0.5);
      vec3 cLit  = mix(vec3(0.60, 0.73, 0.74), vec3(0.27, 0.44, 0.46), lf * 0.5);
      vec3 cMist = mix(vec3(0.79, 0.88, 0.88), vec3(0.74, 0.84, 0.85), lf * 0.5);
      vec3 mtnC = mix(cDark, cLit, ridgeTex * 0.55 + 0.22);
      col = mix(mtnC, cMist, clamp(valleyMist * (0.78 - lf * 0.03) + peakMistBand * 0.56, 0.0, 0.90));
      bgDens = clamp(0.16 + lf * 0.05 + (1.0 - valleyMist) * (0.13 + lf * 0.03), 0.10, 0.50);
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

  vec3 ro = vec3(0.0, 2.80, -9.60);
  vec3 ta = vec3(0.0, 4.18, 6.20);
  mat3 cam = buildCamera(ro, ta);
  vec3 rd = normalize(cam * vec3(uv, 1.38));

  // Single-call-site unified raymarch (<=56 steps) + 4-tap tetrahedral normal (fast FXC compile!)
  float dist = 0.0;
  float maxDist = 33.5;
  float matId = 0.0;
  vec3 hitP = ro;
  vec3 nAcc = vec3(0.0);
  int phase = 0;
  for (int i = z0; i < 60; i++) {
    vec3 e = vec3(0.0);
    vec3 sp;
    if (phase == 0) {
      sp = ro + rd * dist;
    } else {
      int ni = phase - 1;
      e = 0.5773 * (2.0 * vec3((((ni + 3) >> 1) & 1), ((ni >> 1) & 1), (ni & 1)) - 1.0);
      sp = hitP + e * 0.015;
    }
    vec2 h = mapScene(sp);
    if (phase == 0) {
      if (h.x < 0.011 + dist * 0.0009) {
        matId = h.y;
        hitP = sp;
        phase = 1;
      } else {
        dist += h.x;
        if (dist > maxDist || i >= 55) break;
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

    // Song-dynasty fupi-cun (axe-cut granite brushstroke) cliff fracturing, vertical joint fissures & stepped ledges!
    float rockStrata = 0.5;
    float rockGrain = 0.5;
    float cliffCrevice = 0.5;
    if (matId < 1.5) {
      vec2 vUvRock = vec2(p.x * 1.55 + p.z * 1.15, p.y * 0.48);
      vec2 hUvRock = vec2(p.x * 0.90 - p.z * 0.70, p.y * 2.85 + p.x * 0.25);
      float vVeins = fbm2(vUvRock);
      float hLedge = fbm2(hUvRock);
      float fineCrag = vnoise2(vec2(p.x * 4.4 + p.z * 3.1, p.y * 2.2));
      float b0 = hLedge * 0.52 + vVeins * 0.48;
      float bx = (vnoise2(vUvRock * 2.8 + vec2(0.12, 0.0)) - vnoise2(vUvRock * 2.8)) * 2.05
               + (vnoise2(vec2(p.x * 5.2, p.y * 1.8) + vec2(0.10, 0.0)) - vnoise2(vec2(p.x * 5.2, p.y * 1.8))) * 1.05;
      float by = (vnoise2(hUvRock * 2.8 + vec2(0.0, 0.12)) - vnoise2(hUvRock * 2.8)) * 2.25;
      n = normalize(n - vec3(bx, by, bx * 0.72));
      rockStrata = b0;
      rockGrain = smoothstep(0.16, 0.80, vVeins * 0.54 + hLedge * 0.28 + fineCrag * 0.18);
      cliffCrevice = smoothstep(0.22, 0.75, vVeins * 0.68 + fineCrag * 0.32);
    }

    viewN = vec3(dot(n, cam[0]), dot(n, cam[1]), dot(n, cam[2]));
    metaDist = dist;

    float diff = clamp(dot(n, skyKey), 0.0, 1.0);
    float rimDiff = clamp(dot(n, skyRim), 0.0, 1.0);
    float skyDiff = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
    float mistBounce = clamp(-n.y * 0.5 + 0.5, 0.0, 1.0);
    float fresnel = pow(clamp(1.0 - max(dot(n, -rd), 0.0), 0.0, 1.0), 2.2);

    if (matId < 1.5) {
      // Sculptural blue-green mineral & Huangshan granite cliffs, mossy emerald ledges & multi-stream waterfalls!
      float mossNoise = fbm2(p.xz * 1.75 + vec2(p.y * 0.36));
      float moss = smoothstep(0.18, 0.60, n.y) * smoothstep(0.24, 0.66, mossNoise + 0.16) * smoothstep(9.8, 7.2, p.y);
      float cliffPine = smoothstep(0.34, 0.70, n.y) * smoothstep(0.36, 0.74, vnoise2(p.xz * 3.8)) * smoothstep(0.8, 2.8, p.y);
      float streak = smoothstep(0.16, 0.78, vnoise2(vec2(p.x * 3.2 + p.z * 2.3, p.y * 0.34)));

      vec3 rockShadow = vec3(0.038, 0.088, 0.118);
      vec3 rockSlate  = vec3(0.155, 0.270, 0.298);
      vec3 rockLight  = vec3(0.42, 0.54, 0.54);
      vec3 albedo = mix(rockShadow, rockSlate, rockGrain * 0.82 + 0.10);
      albedo = mix(albedo, rockLight, smoothstep(0.45, 0.78, rockStrata) * 0.68);
      albedo *= (0.62 + 0.40 * cliffCrevice) * (0.72 + 0.30 * streak);
      albedo = mix(albedo, vec3(0.050, 0.245, 0.175), moss * 0.78);
      albedo = mix(albedo, vec3(0.025, 0.145, 0.105), cliffPine * 0.86);

      vec3 lit = albedo * (vec3(0.42, 0.56, 0.59) * skyDiff + vec3(0.92, 0.98, 0.97) * diff * 0.92);
      lit += vec3(0.48, 0.68, 0.70) * mistBounce * 0.16;
      lit += vec3(0.68, 0.86, 0.88) * fresnel * (0.18 + 0.28 * rimDiff);

      // Enigmatic high-altitude orographic summit mist veil kissing upper crag crevices (y = 6.4..9.8)
      float summitWisp = exp(-pow((p.y - 7.75 - 0.45 * sin(p.x * 0.35 - t * 0.14)) * 0.72, 2.0))
                       * smoothstep(0.32, 0.72, vnoise2(vec2(p.x * 0.55 - t * 0.11, p.y * 0.75 + p.z * 0.35)));
      lit = mix(lit, vec3(0.79, 0.88, 0.89), summitWisp * 0.46);

      // Three asymmetric braided silver-silk waterfalls spilling down real cliff gullies into misty pools!
      float wfWave = 0.048 * sin(p.y * 2.1 + p.z * 0.7);
      // 1: Twin-thread East Monastery Cascade (below East Monastery Hall x~2.15)
      float wf1 = (exp(-pow((p.x - 2.12 + wfWave) * 14.0, 2.0)) + 0.65 * exp(-pow((p.x - 2.30 - wfWave * 0.7) * 18.0, 2.0)))
                * smoothstep(3.98, 3.65, p.y) * smoothstep(0.45, 1.85, p.y) * step(p.z, 5.6);
      // 2: High Sheer East Sword-Precipice Waterfall (x~7.05)
      float wf2 = exp(-pow((p.x - 7.05 + wfWave) * 12.5, 2.0)) * smoothstep(6.25, 5.75, p.y) * smoothstep(0.55, 2.0, p.y) * step(p.z, 8.2);
      // 3: Tiered West Hamlet Ravine Cascade (x~-5.30)
      float wf3 = exp(-pow((p.x + 5.32 - wfWave) * 13.5, 2.0)) * smoothstep(3.45, 3.10, p.y) * smoothstep(0.45, 1.75, p.y) * step(p.z, 5.6);
      float wfMask = clamp((wf1 + wf2 + wf3) * smoothstep(0.64, 0.06, geoN.y), 0.0, 1.0);
      if (wfMask > 0.02) {
        float streakFlow = 0.50 + 0.50 * vnoise2(vec2(p.x * 28.0, p.y * 2.8 + t * 3.9));
        float foam = 0.74 + 0.26 * sin(p.y * 11.5 + t * 5.4);
        vec3 wfCol = mix(vec3(0.75, 0.89, 0.89), vec3(0.97, 1.00, 0.99), foam * streakFlow);
        lit = mix(lit, wfCol, wfMask * (0.60 + 0.36 * streakFlow));
      }

      float aerial = 1.0 - exp(-max(0.0, dist - 13.0) * 0.052);
      vec3 hazeCol = mix(vec3(0.67, 0.79, 0.80), vec3(0.80, 0.88, 0.88), smoothstep(13.0, 30.0, dist));
      col = mix(lit, hazeCol, aerial * 0.80);
      metaMat = (wfMask > 0.30) ? 0.25 : 0.50;
      asciiDens = clamp(0.22 + (1.0 - diff) * 0.28 + (1.0 - rockGrain) * 0.22 + moss * 0.10 - summitWisp * 0.08, 0.14, 0.76);
    } else if (matId < 2.5) {
      // Mythic Jade Dragon: iridescent overlapping emerald scales + pale celadon-cream ribbed ventral scutes!
      vec3 q = vec3(p.x - SPIRE_C.x, p.y, p.z - SPIRE_C.y);
      float ang = safeAtan(q.z, q.x);
      float scA = sin(ang * 26.0 + q.y * 9.0);
      float scB = sin(q.y * 18.0 - ang * 10.2);
      float scales = smoothstep(0.15, 0.75, abs(scA * scB));
      float scaleGroove = smoothstep(0.0, 0.24, abs(scA * scB));

      float belly = smoothstep(-0.16, -0.62, n.y);
      float scutePlate = smoothstep(0.08, 0.34, fract(ang * 15.0 + q.y * 3.8));
      vec3 bellyCol = mix(vec3(0.48, 0.62, 0.50), vec3(0.86, 0.92, 0.78), scutePlate);

      vec3 groovePine  = vec3(0.010, 0.145, 0.112);
      vec3 vibrantJade = vec3(0.036, 0.485, 0.315);
      vec3 sunlitJade  = vec3(0.22, 0.86, 0.58);
      vec3 scaleCol = mix(groovePine, vibrantJade, 0.24 + 0.76 * scaleGroove);
      scaleCol = mix(scaleCol, sunlitJade, scales * (0.30 + 0.46 * diff));

      // Dedicated sculptural facial planes on the dragon head (crisp snout ridge, brow, dark eye socket & mouth parting)
      vec3 hdSh = p - gHeadPos;
      float headDist2 = dot(hdSh, hdSh);
      float headMask = 1.0 - smoothstep(2.2, 4.4, headDist2);
      if (headMask > 0.01) {
        vec3 hpS = vec3(dot(hdSh, gHeadRight), dot(hdSh, gHeadUp), dot(hdSh, gHeadFwd));
        float hScale = smoothstep(0.12, 0.72, abs(sin(hpS.z * 24.0) * sin(hpS.x * 26.0 + hpS.y * 18.0)));
        vec3 headJade = mix(vec3(0.018, 0.27, 0.18), vec3(0.08, 0.65, 0.42), 0.35 + 0.65 * hScale);
        // Sunlit celadon-jade bridge along snout top & arched brow ridges
        float bridgeHi = smoothstep(0.18, 0.02, abs(hpS.x)) * smoothstep(0.05, 0.22, hpS.y) * smoothstep(0.08, 0.52, hpS.z);
        float browHi = smoothstep(0.13, 0.02, length(vec2(abs(hpS.x) - 0.19, hpS.y - 0.28))) * smoothstep(0.05, 0.72, hpS.z);
        headJade = mix(headJade, vec3(0.36, 0.94, 0.68), clamp(bridgeHi * 0.58 + browHi * 0.52, 0.0, 0.76));
        // Deep emerald-obsidian contrast in eye sockets, mouth crease, and flared nostril dimples
        vec3 eyeOff = vec3(abs(hpS.x) - 0.205, hpS.y - 0.165, hpS.z - 0.56);
        float socketShade = exp(-dot(eyeOff, eyeOff) * 32.0);
        float mouthCrease = smoothstep(0.38, 0.72, hpS.z) * smoothstep(0.055, 0.0, abs(hpS.y + 0.028));
        vec3 nostOff = vec3(abs(hpS.x) - 0.095, hpS.y - 0.145, hpS.z - 1.66);
        float nostShade = exp(-dot(nostOff, nostOff) * 140.0);
        headJade *= 1.0 - clamp(socketShade * 0.74 + mouthCrease * 0.72 + nostShade * 0.64, 0.0, 0.82);
        // Deeper pine-teal richness on the flowing mane locks behind the skull
        float maneMask = smoothstep(0.05, -0.22, hpS.z);
        headJade = mix(headJade, vec3(0.012, 0.22, 0.16), maneMask * 0.52);
        scaleCol = mix(scaleCol, headJade, headMask);
      }

      vec3 albedo = mix(scaleCol, bellyCol, belly * (0.82 - 0.42 * headMask));

      vec3 halfV = normalize(skyKey - rd);
      float spec = pow(max(dot(n, halfV), 0.0), 32.0);
      vec3 lit = albedo * (vec3(0.40, 0.58, 0.56) * skyDiff + vec3(0.94, 0.99, 0.98) * diff * 0.94 + vec3(0.45, 0.66, 0.64) * mistBounce * 0.62);
      lit += vec3(0.42, 0.96, 0.76) * spec * (0.52 + 0.36 * scales);
      // Ethereal wet-jade mystical aura sheen catching the mountain mist along the dragon's silhouette
      lit += vec3(0.36, 0.92, 0.80) * fresnel * (0.20 + 0.26 * rimDiff);
      lit = mix(lit, vec3(0.010, 0.17, 0.13), fresnel * 0.20);

      float dFog = 1.0 - exp(-max(0.0, dist - 12.6) * 0.050);
      col = mix(lit, vec3(0.70, 0.82, 0.83), dFog * 0.54);
      metaMat = 0.75;
      asciiDens = clamp(0.40 + (1.0 - diff) * 0.22 + (1.0 - scaleGroove) * 0.16 + fresnel * 0.14 - belly * 0.12, 0.32, 0.84);
    } else if (matId < 3.5) {
      // Burnished Imperial Gold swept antlers, calligraphic whiskers, dorsal crest, claws, tail ribbon & pagoda finials
      vec3 goldShadow = vec3(0.35, 0.23, 0.05);
      vec3 goldMid    = vec3(0.84, 0.64, 0.20);
      vec3 goldHi     = vec3(1.00, 0.92, 0.55);
      vec3 halfV = normalize(skyKey - rd);
      float spec = pow(max(dot(n, halfV), 0.0), 34.0);
      vec3 lit = mix(goldShadow, goldMid, 0.34 + 0.66 * diff) + goldHi * spec * 0.64;
      lit = mix(lit, vec3(0.28, 0.18, 0.03), fresnel * 0.22);

      float dFog = 1.0 - exp(-max(0.0, dist - 13.5) * 0.036);
      col = mix(lit, vec3(0.77, 0.85, 0.81), dFog * 0.32);
      metaMat = 0.75;
      asciiDens = clamp(0.50 + (1.0 - diff) * 0.20 + fresnel * 0.14, 0.42, 0.84);
    } else if (matId < 4.5) {
      // Fierce glowing imperial amber-gold dragon eyes with crisp vertical slit pupil & specular glint
      vec3 hdE = p - gHeadPos;
      vec3 hpE = vec3(dot(hdE, gHeadRight), dot(hdE, gHeadUp), dot(hdE, gHeadFwd));
      vec2 eLocal = vec2(hpE.z - 0.57, hpE.y - 0.165);
      float slit = smoothstep(0.014, 0.028, abs(eLocal.x)) + smoothstep(0.044, 0.058, abs(eLocal.y));
      float irisRim = smoothstep(0.022, 0.084, length(eLocal));
      vec3 irisCol = mix(vec3(1.00, 0.90, 0.36), vec3(0.86, 0.44, 0.06), irisRim);
      col = mix(vec3(0.05, 0.04, 0.02), irisCol, clamp(slit, 0.0, 1.0));
      float eSpec = smoothstep(0.026, 0.007, length(eLocal - vec2(0.020, 0.020)));
      col += vec3(0.95, 0.98, 0.92) * eSpec * 0.55;
      metaMat = 1.0;
      asciiDens = 0.92;
    } else if (matId < 5.5) {
      // Feathery layered Huangshan cliffside pine canopies (emerald-jade sunlit needles over deep conifer shadow)
      float needles = vnoise2(p.xy * 7.5 + vec2(p.z * 4.5));
      vec3 pineDark = vec3(0.026, 0.135, 0.082);
      vec3 pineLit  = vec3(0.115, 0.350, 0.205);
      vec3 lit = mix(pineDark, pineLit, diff * 0.60 + needles * 0.40) * (0.58 + 0.46 * skyDiff);
      lit += vec3(0.38, 0.58, 0.48) * fresnel * 0.16;
      float pFog = 1.0 - exp(-max(0.0, dist - 14.0) * 0.044);
      col = mix(lit, vec3(0.75, 0.85, 0.83), pFog * 0.58);
      metaMat = 0.75;
      asciiDens = clamp(0.42 + (1.0 - diff) * 0.24 + needles * 0.14, 0.34, 0.78);
    } else if (matId < 6.5) {
      // Slender carved cliffstone arches, thin veranda slabs & mossy rock corbels (harmonized with cliff granite!)
      float course = smoothstep(0.04, 0.14, fract(p.y * 9.5));
      float blockJ = smoothstep(0.04, 0.12, fract((p.x + p.z) * 5.4 + floor(p.y * 9.5) * 0.5));
      float mortar = 0.72 + 0.28 * course * blockJ;
      float rockVar = vnoise2(p.xy * 4.6 + vec2(p.z * 2.4));
      vec3 stoneCol = mix(vec3(0.28, 0.36, 0.35), vec3(0.58, 0.64, 0.61), rockVar * 0.65 + 0.25) * mortar;
      float mossBlend = smoothstep(0.30, 0.72, vnoise2(p.xz * 3.4)) * smoothstep(0.35, -0.35, n.y);
      stoneCol = mix(stoneCol, vec3(0.12, 0.28, 0.20), mossBlend * 0.48);
      vec3 lit = stoneCol * (0.56 + 0.54 * diff + 0.18 * skyDiff);
      float aFog = 1.0 - exp(-max(0.0, dist - 14.8) * 0.042);
      col = mix(lit, vec3(0.75, 0.85, 0.83), aFog * 0.56);
      metaMat = 0.50;
      asciiDens = clamp(0.34 + (1.0 - diff) * 0.22 + (1.0 - mortar) * 0.14, 0.24, 0.74);
    } else if (matId < 7.5) {
      // Aged warm parchment-limestone facades (NEVER stark white stickers!), prominent dark-cedar columns & deep eave shadows!
      float hy = fract(p.y * 2.0) * 0.50;
      float bayPhase = abs(fract((p.x + p.z) * 3.6) - 0.5);
      float colBeam = smoothstep(0.075, 0.135, bayPhase);
      float sillAndEave = smoothstep(0.036, 0.058, hy) * smoothstep(0.265, 0.220, hy);
      float timber = colBeam * sillAndEave;
      float mullion = 0.48 + 0.52 * smoothstep(0.025, 0.065, abs(fract((p.x + p.z) * 10.8) - 0.5));
      float winBandX = smoothstep(0.19, 0.12, bayPhase);
      float winBandY = smoothstep(0.095, 0.125, hy) * smoothstep(0.205, 0.175, hy);
      float isWin = winBandX * winBandY * step(abs(n.y), 0.42);
      float eaveAO = mix(0.44, 0.98, smoothstep(0.255, 0.155, hy));
      float stoneTone = 0.90 + 0.10 * vnoise2(p.xy * 6.0 + p.z * 3.0);
      vec3 plaster = vec3(0.64, 0.63, 0.58) * stoneTone * (0.60 + 0.42 * diff) * eaveAO;
      vec3 darkWood = vec3(0.16, 0.095, 0.065) * (0.52 + 0.46 * diff);
      vec3 lit = mix(darkWood, plaster, timber);
      // Warm sanctuary lanterns glowing softly through the cool mountain mist (+ localized golden window scatter)
      float winHalo = smoothstep(0.26, 0.10, bayPhase) * smoothstep(0.06, 0.14, hy) * smoothstep(0.24, 0.16, hy) * step(abs(n.y), 0.42);
      vec3 warmLantern = vec3(1.00, 0.74, 0.28) * (0.76 + 0.28 * mullion);
      lit += vec3(0.24, 0.15, 0.04) * winHalo * 0.65;
      lit = mix(lit, warmLantern, isWin * 0.86);
      float aFog = 1.0 - exp(-max(0.0, dist - 14.4) * 0.044);
      col = mix(lit, vec3(0.70, 0.82, 0.83), aFog * (isWin > 0.35 ? 0.18 : 0.56));
      metaMat = (isWin > 0.48) ? 1.0 : 0.75;
      asciiDens = clamp(0.32 + (1.0 - timber) * 0.24 + isWin * 0.24, 0.22, 0.78);
    } else if (matId < 8.5) {
      // Sweeping concave Song-dynasty glazed blue-slate / ink-indigo tiled roofs with crisp celadon ridge highlights!
      float ribs = 0.68 + 0.32 * sin((p.x - p.z) * 38.0);
      vec3 tileDark = vec3(0.075, 0.135, 0.175);
      vec3 tileLit  = vec3(0.25, 0.36, 0.41);
      vec3 lit = mix(tileDark, tileLit, diff * 0.64 + ribs * 0.36) * (0.72 + 0.42 * skyDiff);
      float ridgeRim = smoothstep(0.72, 0.96, n.y) * 0.14 + fresnel * 0.34;
      lit += vec3(0.66, 0.78, 0.79) * ridgeRim;
      float aFog = 1.0 - exp(-max(0.0, dist - 14.8) * 0.040);
      col = mix(lit, vec3(0.75, 0.85, 0.83), aFog * 0.50);
      metaMat = 0.50;
      asciiDens = clamp(0.48 + (1.0 - diff) * 0.24, 0.38, 0.82);
    } else if (matId < 9.5) {
      // Aged dark-cedar columns & pine bark (dark espresso on pines/pavilions, muted antique cinnabar on chasm bridges!)
      bool isPineBark = (p.y > 4.60 && abs(p.x) > 2.35 && abs(p.x) < 5.45);
      vec3 woodBase = isPineBark
        ? mix(vec3(0.11, 0.08, 0.06), vec3(0.24, 0.18, 0.13), 0.35 + 0.65 * diff)
        : mix(vec3(0.22, 0.10, 0.08), vec3(0.44, 0.17, 0.13), 0.36 + 0.64 * diff);
      float bridgeLamp = isPineBark ? 0.0 : smoothstep(0.04, 0.01, abs(fract(p.x * 0.85) - 0.5)) * step(0.45, n.y) * step(p.y, 4.8);
      woodBase = mix(woodBase, vec3(0.95, 0.74, 0.34), bridgeLamp * 0.68);
      float aFog = 1.0 - exp(-max(0.0, dist - 14.8) * 0.038);
      col = mix(woodBase, vec3(0.76, 0.85, 0.83), aFog * 0.46);
      metaMat = 0.75;
      asciiDens = clamp(0.48 + (1.0 - diff) * 0.22, 0.38, 0.80);
    } else {
      // Weathered mossy cliff-stone mountain trails (harmonized into the dark mountain rock, NEVER bright white ruler bars!)
      float stepPhase = fract(p.y * 16.0);
      float isTread = smoothstep(0.28, 0.44, stepPhase);
      float rockTex = vnoise2(p.xz * 5.2 + p.y * 2.1);
      vec3 riserCol = vec3(0.14, 0.22, 0.21);
      vec3 treadCol = mix(vec3(0.32, 0.41, 0.38), vec3(0.46, 0.54, 0.50), rockTex);
      vec3 stepCol = mix(riserCol, treadCol, isTread);
      float mossEdge = smoothstep(0.35, 0.75, rockTex);
      stepCol = mix(stepCol, vec3(0.10, 0.28, 0.19), mossEdge * 0.34);
      float lanternSpot = smoothstep(0.045, 0.012, abs(fract(p.y * 1.20) - 0.5)) * smoothstep(0.11, 0.025, abs(fract(p.x * 1.15) - 0.5)) * step(n.y, 0.45);
      vec3 lit = stepCol * (0.56 + 0.52 * diff + 0.18 * skyDiff);
      lit = mix(lit, vec3(0.94, 0.74, 0.34), lanternSpot * 0.68);
      float aFog = 1.0 - exp(-max(0.0, dist - 14.8) * 0.044);
      col = mix(lit, vec3(0.75, 0.85, 0.83), aFog * 0.54);
      metaMat = 0.50;
      asciiDens = clamp(0.32 + (1.0 - isTread) * 0.22 + (1.0 - diff) * 0.18, 0.24, 0.74);
    }
  } else {
    col = evalDaylightBackdrop(rd, t, asciiDens, metaDist, metaMat, viewN);
  }

  // Multi-layered 3D volumetric daytime clouds: valley cloud sea + gorge mist + UNMISTAKABLE LUMINOUS SUMMIT CLOUD SCARVES!
  float mistEnd = min(hitDist, 28.0);
  float mistStart = 3.4;
  if (mistEnd > mistStart) {
    float stepLen = (mistEnd - mistStart) / 10.0;
    vec3 mistAcc = vec3(0.0);
    float trans = 1.0;
    for (int i = z0; i < 10; i++) {
      float sd = mistStart + (float(i) + 0.5) * stepLen;
      vec3 vp = ro + rd * sd;
      if (vp.y < 10.9) {
        // 1. Thick billowing valley cloud sea rolling below the lowest cliff gatehouses & pavilions (y < 2.20)
        float valleyWave = 0.48 * sin(vp.x * 0.26 + vp.z * 0.18 - t * 0.14);
        float lowSea = smoothstep(2.18 + valleyWave, -0.30, vp.y) * 1.65;

        // 2. Delicate mid-gorge mist ribbons threading under the arched chasm bridges & softly veiling slopes
        float centerPart = 0.36 + 0.64 * smoothstep(2.2, 5.4, length(vp.xz - vec2(-0.1, 4.4)));
        float scarfMod = smoothstep(0.22, 0.86, 0.5 + 0.5 * cos(vp.x * 0.28 + vp.z * 0.18 - t * 0.15));
        float scarfY = 3.35 + 0.55 * sin(vp.x * 0.24 - vp.z * 0.16 + t * 0.12);
        float midScarf = exp(-pow((vp.y - scarfY) * 1.28, 2.0)) * scarfMod * centerPart * 1.02;

        // 3. LUMINOUS, SILKY SILVER-PEARL SUMMIT CLOUD SCARVES curling mysteriously across & around upper peaks & pagoda
        vec2 dP0 = vp.xz - vec2(-0.12, 5.80);
        vec2 dPL = vp.xz - vec2(-7.35, 7.90);
        vec2 dPR = vp.xz - vec2( 7.35, 7.60);
        float nearPeak = max(exp(-dot(dP0, dP0) * 0.036), max(exp(-dot(dPL, dPL) * 0.032), exp(-dot(dPR, dPR) * 0.034)));
        float wispMod1 = smoothstep(0.16, 0.82, 0.5 + 0.5 * sin(vp.x * 0.34 - vp.z * 0.18 - t * 0.14));
        float wispMod2 = smoothstep(0.20, 0.84, 0.5 + 0.5 * cos(vp.x * 0.38 + vp.z * 0.22 + t * 0.12));
        float sumY1 = 7.05 + 0.38 * sin(vp.x * 0.26 + vp.z * 0.16 - t * 0.13);
        float sumY2 = 8.95 + 0.34 * cos(vp.x * 0.30 - vp.z * 0.18 + t * 0.11);
        float collar1 = exp(-pow((vp.y - sumY1) * 1.95, 2.0)) * (0.48 + 1.95 * nearPeak) * (0.40 + 0.80 * wispMod1);
        float collar2 = exp(-pow((vp.y - sumY2) * 2.15, 2.0)) * (0.50 + 2.05 * nearPeak) * (0.38 + 0.84 * wispMod2);
        float summitMist = (collar1 * 2.15 + collar2 * 2.25) * smoothstep(0.4, 3.2, vp.z);

        // Horizontally stretched calligraphic cloud strata noise for silky Song-dynasty mist ribbons
        vec3 mp = vp * vec3(0.14, 0.72, 0.16) + vec3(-t * 0.14, 0.0, t * 0.04);
        float cn = vnoise3(mp) * 0.62 + vnoise2(mp.xz * 2.35 + vec2(mp.y * 1.45, 4.3)) * 0.38;
        float lowPuff = smoothstep(0.34, 0.72, cn);
        float hiPuff  = smoothstep(0.36, 0.68, cn);
        float dens = lowPuff * (lowSea + midScarf) + hiPuff * summitMist;

        if (dens > 0.008) {
          float isHi = smoothstep(5.4, 7.2, vp.y);
          float puffTop = smoothstep(0.36, 0.76, cn + 0.16 * sin(vp.y * 2.1)) * 0.65 + isHi * 0.35;
          // Cool enigmatic slate-celadon cloud undersides & luminous silver-pearl sunlit mist tops
          vec3 mistDark = mix(vec3(0.58, 0.72, 0.74), vec3(0.68, 0.81, 0.83), isHi);
          vec3 mistLit  = mix(vec3(0.88, 0.94, 0.94), vec3(0.95, 0.99, 0.98), isHi);
          vec3 localMist = mix(mistDark, mistLit, clamp(puffTop, 0.0, 1.0));

          float a = 1.0 - exp(-dens * stepLen * 0.45);
          mistAcc += trans * a * localMist;
          trans *= (1.0 - a);
        }
      }
    }
    float mistAlpha = 1.0 - trans;
    // Dragon materializes sharply in foreground and ghosts ethereally into summit clouds as it orbits behind the peak
    float archVeil = mix(0.60, 0.86, smoothstep(5.2, 6.8, hitP.y));
    float veil = isDragonHit ? mix(0.22, 0.90, smoothstep(11.8, 19.6, hitDist)) : (isArchHit ? archVeil : 1.0);
    float mixAmt = mistAlpha * veil;
    col = col * (1.0 - mixAmt) + mistAcc * veil;
    if (!isDragonHit && mixAmt > 0.24) {
      asciiDens = mix(asciiDens, clamp(0.07 + mixAmt * 0.22, 0.06, 0.32), smoothstep(0.24, 0.72, mixAmt));
      if (matId > 0.5 && mixAmt > 0.58) {
        metaMat = 0.25;
        metaDist = max(metaDist, mix(metaDist, 36.0, smoothstep(0.58, 0.88, mixAmt)));
      }
    }
  }

  // Delicate pinpoint ethereal jade-gold spirit sparks drifting softly through the upper sanctuary mist
  float moteAlt = smoothstep(-0.08, 0.16, uv.y) * smoothstep(0.46, 0.22, uv.y);
  if (moteAlt > 0.01) {
    vec2 mUv = uv * vec2(17.0, 12.0) + vec2(-t * 0.16, -t * 0.08);
    vec2 mCell = floor(mUv);
    vec2 mFrac = fract(mUv) - 0.5;
    float mSeed = hash12(mCell);
    if (mSeed > 0.82) {
      vec2 mOff = (vec2(hash12(mCell + 13.1), hash12(mCell + 29.7)) - 0.5) * 0.62;
      float mPulse = 0.35 + 0.65 * sin(t * (1.5 + mSeed * 2.4) + mSeed * 31.0);
      float d2 = dot(mFrac - mOff, mFrac - mOff);
      float mCore = exp(-d2 * 340.0);
      float mHalo = exp(-d2 * 78.0) * 0.22;
      vec3 mCol = mix(vec3(0.56, 0.98, 0.88), vec3(1.00, 0.86, 0.52), step(0.92, mSeed));
      col += mCol * (mCore * 0.34 + mHalo * 0.22) * mPulse * moteAlt;
    }
  }

  // Soft ghostly diagonal overcast light-veils filtering gently through the upper clouds across the sanctuary
  float veilAxis = uv.x * 2.5 - uv.y * 1.15 - t * 0.025;
  float veilRay = smoothstep(0.55, 0.94, 0.5 + 0.5 * sin(veilAxis * 3.1 + sin(veilAxis * 1.4)))
                * smoothstep(-0.22, 0.28, uv.y) * smoothstep(0.62, 0.16, uv.y);
  col += vec3(0.065, 0.095, 0.095) * veilRay;

  // Subtle enigmatic atmospheric edge framing (keeps central mountain sanctuary luminous while edges feel vast & deep)
  float edgeVig = 1.0 - 0.15 * clamp(dot(uv * vec2(0.75, 0.95), uv * vec2(0.75, 0.95)), 0.0, 1.4);
  col *= edgeVig;

  // Eye-comfortable mysterious misty daylight tone curve (silky ceiling ~0.86 prevents white-screen fatigue!)
  float peak = max(col.r, max(col.g, col.b));
  float mapped = (peak * 0.86) / (0.86 + 0.14 * peak);
  col = (peak > 1e-4) ? col * (mapped / peak) : col;
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = clamp(mix(vec3(lum), col, 1.14), 0.0, 0.88);
  outColor = vec4(col, asciiDens);
  outMeta = packMeta(viewN, metaDist, metaMat);
}
`;

/* ==========================================================================
   SCENE 5: 3D KYOTO RAIN ALLEYWAY & YASAKA PAGODA (kyoto)
   True 3D-perspective Pontocho/Ninenzaka rainy night lane with receding
   2-story machiya townhouses, projecting curved kawara tiled eaves, bold
   kumiko shoji screens, swaying noren curtains, restrained Japanese neon
   blade signs (sakura-rose & electric cyan), 8 receding chochin lanterns,
   overhead power cables, mossy Kasuga stone lantern, swaying bamboo,
   5-tier Yasaka Pagoda, glistening neon/lantern wet flagstones & rain.
   ========================================================================== */

const FRAG_KYOTO = GLSL_COMMON + `
const float ALLEY_W = 2.65;

// Sweeping upturned Kyoto curved roof profile (used for distant Yasaka Pagoda)
float kyotoRoofMask(vec2 p, vec2 c, float halfW, float ridgeH, float lift, out float tileShade) {
  float dx = p.x - c.x;
  float ax = abs(dx);
  float u = ax / max(halfW, 1e-4);
  float insideX = step(u, 1.05);
  float sori = lift * pow(clamp(u, 0.0, 1.05), 2.35);
  float topY = c.y + ridgeH * (1.0 - smoothstep(0.0, 1.0, u)) + sori * 0.65;
  float botY = c.y - 0.009 + sori;
  float m = insideX * smoothstep(botY - 0.0035, botY + 0.0018, p.y) * smoothstep(topY + 0.0035, topY - 0.0025, p.y);
  float ribs = 0.5 + 0.5 * sin(dx * 190.0);
  float vert = clamp((p.y - botY) / max(topY - botY, 0.004), 0.0, 1.0);
  tileShade = mix(0.32, 0.96, ribs) * mix(0.68, 1.18, vert);
  return m;
}

// Stylized Japanese vertical neon calligraphy strokes inside a dark-framed projecting kanban sign
float neonKanjiGlyph(vec2 cellUv, float style) {
  vec2 q = cellUv - 0.5;
  float hTop = smoothstep(0.095, 0.035, abs(q.y - 0.25)) * smoothstep(0.36, 0.28, abs(q.x));
  float hMid = smoothstep(0.090, 0.035, abs(q.y + 0.01)) * smoothstep(0.30, 0.22, abs(q.x));
  float hBot = smoothstep(0.095, 0.035, abs(q.y + 0.27)) * smoothstep(0.38, 0.30, abs(q.x));
  float vCtr = smoothstep(0.095, 0.035, abs(q.x)) * smoothstep(0.36, 0.28, abs(q.y));
  float boxL = smoothstep(0.085, 0.030, abs(abs(q.x) - 0.23)) * smoothstep(0.28, 0.20, abs(q.y));
  float diag = smoothstep(0.095, 0.035, abs(q.x * 0.85 + q.y * 0.65)) * smoothstep(0.34, 0.24, length(q));
  float g0 = max(max(hTop, hBot), max(vCtr, hMid));
  float g1 = max(max(hTop, hBot), max(boxL, hMid));
  float g2 = max(max(hTop, vCtr), max(diag, hBot * 0.85));
  return (style < 0.5) ? g0 : ((style < 1.5) ? g1 : g2);
}

// Evaluates a 3D projecting vertical neon blade sign (tsukidashi kanban)
vec3 evalNeonBladeSign(vec2 uvL, float signSeed, vec3 neonCol, float t, out float mask, out float densOut) {
  vec2 inBox = step(vec2(0.0), uvL) * step(uvL, vec2(1.0));
  mask = inBox.x * inBox.y;
  if (mask < 0.5) {
    densOut = 0.0;
    return vec3(0.0);
  }

  // Calm atmospheric neon hum (subtle micro-shimmer on deeper sign only, zero harsh strobing)
  float hum = 0.94 + 0.06 * sin(t * 2.1 + signSeed * 4.3);
  if (signSeed > 1.5 && signSeed < 2.5) {
    float flickWave = sin(t * 17.0) * sin(t * 7.3 + 1.1);
    hum *= (flickWave > 0.92) ? 0.74 : 1.0;
  }

  // Sleek dark anodized housing edge + crisp thin neon tube border frame
  float edgeDist = min(min(uvL.x, 1.0 - uvL.x), min(uvL.y, 1.0 - uvL.y));
  float rimTube = smoothstep(0.065, 0.025, abs(edgeDist - 0.070));
  float innerFace = smoothstep(0.11, 0.15, edgeDist);

  // 3 cleanly separated vertical calligraphic neon glyphs inside the dark housing
  float ySpan = clamp((uvL.y - 0.14) / 0.72, 0.0, 0.999);
  float rowIdx = floor(ySpan * 3.0);
  float rowF = fract(ySpan * 3.0);
  float rowGap = smoothstep(0.06, 0.14, rowF) * smoothstep(0.94, 0.86, rowF);
  vec2 cellUv = vec2(clamp((uvL.x - 0.16) / 0.68, 0.0, 1.0), rowF);
  float glyphMask = neonKanjiGlyph(cellUv, mod(rowIdx + signSeed, 3.0)) * innerFace * rowGap;

  float tube = clamp(max(rimTube * 0.88, glyphMask), 0.0, 1.0);
  vec3 housing = vec3(0.050, 0.040, 0.052) + neonCol * (0.12 * innerFace);
  vec3 hotCore = mix(neonCol, vec3(1.00, 0.96, 0.94), 0.36);
  vec3 col = mix(housing, hotCore * 1.24, tube) * hum;
  densOut = mix(0.20, 0.84, tube);
  return col;
}

// Evaluates rich 2-story Kyoto machiya townhouse facade in true 3D wall coordinates (z along alley, y height)
vec3 evalMachiyaFacade(
  float side, float z, float y, float roofH, float bayId, float bayU, float t,
  out float densOut, out float matOut
) {
  float bayRand = hash12(vec2(bayId + 3.1, side * 5.7 + 11.3));
  float bayRand2 = hash12(vec2(bayId * 2.3 + 7.4, side * 9.1));
  float flicker = 0.95 + 0.05 * sin(t * 2.5 + bayId * 1.9 + side);

  // Dark yakisugi charred cedar siding base + vertical wooden plank seams
  float plank = 0.80 + 0.20 * sin(z * 26.0 + bayId);
  vec3 darkCedar = vec3(0.112, 0.080, 0.072) * plank;
  vec3 warmCedar = vec3(0.185, 0.128, 0.102) * plank;
  vec3 shikkuiPlaster = vec3(0.285, 0.242, 0.218) * (0.90 + 0.10 * vnoise2(vec2(z * 4.2, y * 4.2)));

  // Vertical structural corner posts (hashira) & horizontal tie beams (nuki / kamoi)
  float cornerPost = 1.0 - smoothstep(0.045, 0.075, min(bayU, 1.0 - bayU));
  float midPost = 1.0 - smoothstep(0.028, 0.052, abs(bayU - 0.52));
  float lintelBeam = 1.0 - smoothstep(0.045, 0.085, abs(y - 2.12));
  float sillBeam = 1.0 - smoothstep(0.040, 0.078, abs(y - 2.56));
  float upperBeam = 1.0 - smoothstep(0.045, 0.082, abs(y - (roofH - 0.14)));

  vec3 col = darkCedar;
  float dens = 0.28 + 0.08 * plank;
  matOut = 0.60;

  if (y < 2.22) {
    // --- GROUND FLOOR: Shopfronts, glowing shoji doors, wooden koshi slats & swaying noren curtains ---
    float wainscot = smoothstep(0.46, 0.40, y);
    float inBayX = smoothstep(0.07, 0.11, bayU) * smoothstep(0.93, 0.89, bayU);
    float inWinY = smoothstep(0.42, 0.48, y) * smoothstep(2.08, 2.02, y);
    float doorZone = inBayX * inWinY;

    // Alternating shopfront style: tea-house shoji + noren vs traditional slatted koshi lattice
    bool hasNoren = (mod(bayId + (side > 0.0 ? 1.0 : 0.0), 2.0) < 0.5);

    if (doorZone > 0.01) {
      vec2 duv = vec2((bayU - 0.09) / 0.82, (y - 0.45) / 1.60);
      // Warm glowing interior paper with cozy hearth gradient + faint human/bonsai interior shadow
      vec2 glowC = (duv - vec2(0.50, 0.36)) * vec2(1.15, 1.30);
      float paperLum = 0.38 + 0.62 * exp(-dot(glowC, glowC) * 1.45);
      float interiorShadow = smoothstep(0.18, 0.05, length((duv - vec2(0.32 + 0.32 * bayRand, 0.30)) * vec2(1.6, 0.9))) * 0.36;
      vec3 shojiWarm = mix(vec3(0.58, 0.24, 0.10), vec3(1.02, 0.72, 0.34), clamp(paperLum - interiorShadow, 0.0, 1.0)) * flicker;

      if (hasNoren) {
        // Bold readable kumiko wooden grid (thick enough to show clean bars & mullions in ASCII!)
        vec2 gCell = fract(duv * vec2(4.0, 3.0));
        float barX = 1.0 - smoothstep(0.08, 0.14, min(gCell.x, 1.0 - gCell.x));
        float barY = 1.0 - smoothstep(0.09, 0.15, min(gCell.y, 1.0 - gCell.y));
        float bar = clamp(max(barX, barY), 0.0, 1.0);
        vec3 doorCol = mix(shojiWarm, vec3(0.085, 0.058, 0.048), bar * 0.90);
        float doorDens = mix(0.62 + 0.20 * paperLum, 0.24, bar);

        // Swaying split fabric noren entrance curtain across top of doorway (y = 1.44..2.06)
        float norenSway = sin(t * 1.35 + z * 0.9 + duv.x * 3.1) * 0.025 * (1.0 - smoothstep(0.60, 0.98, duv.y));
        float norenBot = 0.58 + 0.03 * sin((duv.x + norenSway) * 9.4);
        float inNoren = smoothstep(norenBot - 0.02, norenBot + 0.02, duv.y) * smoothstep(0.99, 0.95, duv.y)
                      * smoothstep(0.05, 0.09, duv.x) * smoothstep(0.95, 0.91, duv.x);
        // 3 cloth curtain flaps separated by crisp vertical slits
        float flapU = fract((duv.x - 0.07 + norenSway) * 3.5);
        float slit = 1.0 - smoothstep(0.03, 0.075, min(flapU, 1.0 - flapU));
        float norenMask = inNoren * (1.0 - slit * 0.92);
        if (norenMask > 0.01) {
          // Indigo-slate or deep vermilion-plum noren cloth with subtle ivory circular kamon crest
          vec3 norenBase = (bayRand > 0.45) ? vec3(0.11, 0.17, 0.26) : vec3(0.32, 0.10, 0.12);
          float crestDist = length((vec2(flapU, (duv.y - norenBot) / max(0.98 - norenBot, 0.1)) - vec2(0.5, 0.52)) * vec2(1.0, 1.3));
          float kamonRing = smoothstep(0.07, 0.02, abs(crestDist - 0.16));
          vec3 norenCol = mix(norenBase, vec3(0.86, 0.76, 0.60), kamonRing * 0.72);
          doorCol = mix(doorCol, norenCol, norenMask);
          doorDens = mix(doorDens, 0.36 + kamonRing * 0.36, norenMask);
        }
        col = mix(col, doorCol, doorZone);
        dens = mix(dens, doorDens, doorZone);
      } else {
        // Traditional Kyoto vertical koshi cedar lattice slats with warm interior glow bleeding through
        float slatPhase = fract(duv.x * 11.0);
        float slatWood = 1.0 - smoothstep(0.16, 0.28, min(slatPhase, 1.0 - slatPhase));
        float crossRail = 1.0 - smoothstep(0.04, 0.08, abs(duv.y - 0.48));
        float lattice = clamp(max(slatWood * 0.88, crossRail), 0.0, 1.0);
        vec3 koshiCol = mix(shojiWarm * 0.92, vec3(0.095, 0.064, 0.052), lattice);
        col = mix(col, koshiCol, doorZone);
        dens = mix(dens, mix(0.68, 0.26, lattice), doorZone);
      }
    }

    // Wainscot stonework & warm timber shadow under projecting hisashi eave
    if (wainscot > 0.01) {
      float baseStone = 0.84 + 0.16 * vnoise2(vec2(z * 6.0, y * 9.0));
      col = mix(col, vec3(0.11, 0.092, 0.085) * baseStone, wainscot * 0.85);
    }
    float eaveShadow = mix(0.56, 1.0, smoothstep(2.22, 1.72, y));
    col *= eaveShadow;
  } else {
    // --- SECOND STORY: Smoked shikkui plaster, timber posts, mushiko-mado vents & 2F shoji balconies ---
    col = mix(warmCedar, shikkuiPlaster, 0.68);
    dens = 0.32 + 0.06 * vnoise2(vec2(z * 5.0, y * 5.0));

    float winTop = min(roofH - 0.32, 3.92);
    float in2fX = smoothstep(0.14, 0.18, bayU) * smoothstep(0.86, 0.82, bayU);
    float in2fY = smoothstep(2.74, 2.80, y) * smoothstep(winTop + 0.04, winTop - 0.02, y);
    float win2f = in2fX * in2fY;

    if (win2f > 0.01) {
      vec2 wuv = vec2((bayU - 0.16) / 0.68, clamp((y - 2.77) / max(winTop - 2.77, 0.3), 0.0, 1.0));
      bool lit2f = (bayRand2 > 0.32);
      vec2 gCell2 = fract(wuv * vec2(4.0, 2.0));
      float bar2 = clamp(max(
        1.0 - smoothstep(0.08, 0.14, min(gCell2.x, 1.0 - gCell2.x)),
        1.0 - smoothstep(0.10, 0.16, min(gCell2.y, 1.0 - gCell2.y))
      ), 0.0, 1.0);

      // Wooden veranda balustrade railing across lower 32% of upstairs window
      float railTop = 1.0 - smoothstep(0.035, 0.065, abs(wuv.y - 0.32));
      float spindles = step(wuv.y, 0.32) * (1.0 - smoothstep(0.14, 0.24, abs(fract(wuv.x * 9.0) - 0.5)));
      float railing = clamp(max(railTop, spindles * 0.85), 0.0, 1.0);

      vec3 paneCol;
      float paneDens;
      if (lit2f) {
        float lum2 = 0.45 + 0.55 * exp(-dot((wuv - vec2(0.5, 0.45)) * 1.3, (wuv - vec2(0.5, 0.45)) * 1.3));
        vec3 warm2 = (bayRand > 0.68)
          ? mix(vec3(0.62, 0.24, 0.22), vec3(0.98, 0.64, 0.42), lum2)
          : mix(vec3(0.56, 0.26, 0.11), vec3(0.96, 0.68, 0.34), lum2);
        paneCol = mix(warm2 * flicker * 0.88, vec3(0.085, 0.060, 0.052), max(bar2 * 0.88, railing * 0.92));
        paneDens = mix(0.56 + 0.22 * lum2, 0.24, max(bar2, railing));
      } else {
        // Unlit misty evening blue-slate reflective shoji / mushiko-mado wooden lattice
        float mushiko = 1.0 - smoothstep(0.14, 0.24, abs(fract(wuv.x * 7.0) - 0.5));
        paneCol = mix(vec3(0.095, 0.098, 0.135), vec3(0.055, 0.044, 0.042), max(mushiko * 0.85, railing));
        paneDens = mix(0.28, 0.20, max(mushiko, railing));
      }
      col = mix(col, paneCol, win2f);
      dens = mix(dens, paneDens, win2f);
    }

    // Subtle upper roof overhang shadow
    float topShadow = mix(0.52, 1.0, smoothstep(roofH, roofH - 0.55, y));
    col *= topShadow;
  }

  // Timber columns & horizontal beams unify the facade
  float timberFrame = clamp(max(max(cornerPost, midPost * step(2.22, y) * 0.75), max(lintelBeam, max(sillBeam, upperBeam))), 0.0, 1.0);
  col = mix(col, vec3(0.068, 0.048, 0.042), timberFrame * 0.88);
  dens = mix(dens, 0.24, timberFrame * 0.72);

  // Subtle wet neon & lantern bounce spill on the damp wooden facade
  float nearRose = step(side, 0.0) * exp(-dot(vec2((z - 4.25) * 0.68, (y - 3.12) * 0.85), vec2((z - 4.25) * 0.68, (y - 3.12) * 0.85)));
  float nearCyan = step(0.0, side) * exp(-dot(vec2((z - 5.85) * 0.65, (y - 3.04) * 0.85), vec2((z - 5.85) * 0.65, (y - 3.04) * 0.85)));
  float nearCoral = step(side, 0.0) * exp(-dot(vec2((z - 8.75) * 0.72, (y - 2.78) * 0.90), vec2((z - 8.75) * 0.72, (y - 2.78) * 0.90)));
  col += vec3(0.56, 0.10, 0.26) * nearRose * 0.52;
  col += vec3(0.06, 0.44, 0.50) * nearCyan * 0.48;
  col += vec3(0.50, 0.18, 0.06) * nearCoral * 0.40;

  // Warm lantern underglow repeating along ground-floor eaves
  float lanGlow = exp(-pow((y - 1.92) * 1.45, 2.0)) * (0.45 + 0.55 * pow(0.5 + 0.5 * cos(z * 2.45 + (side > 0.0 ? 1.2 : 0.0)), 2.0));
  col += vec3(0.32, 0.15, 0.055) * lanGlow;

  // Subtle rain wetness streaks running down timber & plaster
  float rainSheen = smoothstep(0.62, 0.95, vnoise2(vec2(z * 14.0, y * 1.8 - t * 0.45))) * 0.06;
  col += vec3(0.22, 0.20, 0.24) * rainSheen;

  densOut = clamp(dens + (nearRose + nearCyan) * 0.16, 0.16, 0.88);
  return col;
}

// Fine diagonal Kyoto rain sheet layer
float rainLayer(vec2 uv, float scaleX, float scaleY, float speed, float seed, float t) {
  vec2 p = vec2(uv.x + uv.y * 0.17, uv.y);
  vec2 g = vec2(p.x * scaleX, p.y * scaleY + t * speed);
  vec2 cell = floor(g);
  vec2 f = fract(g);
  float rnd = hash12(cell + vec2(seed * 17.3, seed * 31.7));
  if (rnd < 0.70) return 0.0;
  float xOff = 0.18 + 0.64 * hash12(cell + vec2(9.1, seed * 11.4));
  float streakW = smoothstep(0.080, 0.014, abs(f.x - xOff));
  float yFade = smoothstep(0.02, 0.26, f.y) * smoothstep(0.98, 0.36, f.y);
  return streakW * yFade * (0.45 + 0.55 * hash12(cell + vec2(3.7, 21.9)));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  // Offset slightly rightward so the alley vanishing corridor & both neon flanks frame the main pane beside the left sidebar
  uv.x -= 0.08;
  float t = uTime;
  int z0 = loopZero();

  // True 3D eye-level camera looking slightly upward down the wet Kyoto lantern alley toward Yasaka Pagoda
  vec3 ro = vec3(0.0, 1.42, -0.25);
  vec3 ta = vec3(-0.02, 2.26, 10.50);
  mat3 cam = buildCamera(ro, ta);
  vec3 rd = normalize(cam * vec3(uv, 1.24));

  float horizonY = -0.097;

  // =========================================================================
  // 1. RAIN-WASHED NIGHT SKY, VEILED MOON, HIGASHIYAMA HILLS & YASAKA PAGODA
  // =========================================================================
  float skyH = clamp((uv.y - horizonY) / (0.52 - horizonY), 0.0, 1.0);
  vec3 col = mix(vec3(0.36, 0.21, 0.175), vec3(0.145, 0.135, 0.210), smoothstep(0.0, 0.45, skyH));
  col = mix(col, vec3(0.072, 0.072, 0.128), smoothstep(0.42, 1.0, skyH));

  // Layered drifting rain clouds catching cool moonlight & warm Kyoto city-glow
  vec2 cloudDrift = vec2(t * 0.016, -t * 0.004);
  float cloudA = fbm2(uv * vec2(2.6, 4.2) + cloudDrift);
  float cloudB = fbm2(uv * vec2(4.8, 7.2) - cloudDrift * 0.7 + vec2(4.1, 2.7));
  vec2 moonPos = vec2(0.11, 0.34);
  float moonDist = length((uv - moonPos) * vec2(0.86, 1.0));
  float moonHalo = exp(-moonDist * moonDist * 4.6) * (0.60 + 0.40 * cloudA);
  float moonDisc = smoothstep(0.048, 0.016, moonDist) * (0.58 + 0.42 * cloudA);
  col += vec3(0.30, 0.32, 0.40) * moonHalo * smoothstep(horizonY, horizonY + 0.20, uv.y);
  col += vec3(0.70, 0.68, 0.60) * moonDisc;
  col += mix(vec3(0.12, 0.105, 0.148), vec3(0.22, 0.175, 0.165), 1.0 - skyH) * smoothstep(0.30, 0.78, cloudA * 0.65 + cloudB * 0.35);

  vec3 viewN = vec3(0.0, 0.0, 1.0);
  float tBest = 80.0;
  float metaMat = 0.05;
  float asciiDens = clamp(0.15 + cloudA * 0.20 + moonHalo * 0.34 + moonDisc * 0.42, 0.10, 0.66);

  // Layered Higashiyama forested mountain silhouettes behind the alley
  float farRidge = horizonY + 0.23 + 0.068 * sin(uv.x * 2.5 + 0.8) + 0.036 * fbm2(vec2(uv.x * 4.2, 1.7));
  if (uv.y < farRidge && uv.y >= horizonY - 0.02) {
    float hNorm = clamp((farRidge - uv.y) / 0.26, 0.0, 1.0);
    float crestRim = smoothstep(0.024, 0.0, farRidge - uv.y);
    vec3 ridgeCol = mix(vec3(0.195, 0.168, 0.215), vec3(0.105, 0.090, 0.115), hNorm);
    ridgeCol += vec3(0.28, 0.28, 0.34) * crestRim * 0.65;
    float mistV = smoothstep(0.0, 0.38, (uv.y - horizonY) / 0.25);
    col = mix(vec3(0.34, 0.21, 0.165), ridgeCol, 0.26 + 0.68 * mistV);
    tBest = 46.0;
    metaMat = 0.42;
    asciiDens = 0.28 + 0.16 * hNorm + crestRim * 0.18;
  }

  float midRidge = horizonY + 0.14 + 0.044 * sin(uv.x * 3.8 - 0.9) + 0.024 * fbm2(vec2(uv.x * 6.5, 4.3));
  if (uv.y < midRidge && uv.y >= horizonY - 0.02) {
    float hNorm = clamp((midRidge - uv.y) / 0.16, 0.0, 1.0);
    float townGlow = exp(-pow(uv.x + 0.01, 2.0) * 5.2) * (1.0 - hNorm * 0.65) * 0.78;
    vec3 ridgeCol = mix(vec3(0.15, 0.12, 0.138), vec3(0.088, 0.072, 0.082), hNorm);
    ridgeCol += vec3(0.84, 0.40, 0.19) * townGlow;
    col = mix(col, ridgeCol, 0.90);
    tBest = 34.0;
    metaMat = 0.46;
    asciiDens = 0.34 + 0.14 * hNorm + townGlow * 0.24;
  }

  // Luminous golden-amber temple hill haze framing the iconic Yasaka Pagoda down the alley corridor
  vec2 pagCenter = vec2(-0.015, horizonY + 0.18);
  vec2 dpHalo = (uv - pagCenter) * vec2(3.5, 2.4);
  float pagHalo = exp(-dot(dpHalo, dpHalo));
  col += vec3(0.62, 0.34, 0.19) * pagHalo * smoothstep(horizonY - 0.04, horizonY + 0.04, uv.y);

  // 5-Tiered Yasaka Pagoda (Hokan-ji) rising prominently in the open alley center corridor
  vec2 pagBase = vec2(-0.015, horizonY + 0.015);
  if (abs(uv.x - pagBase.x) < 0.22 && uv.y >= horizonY - 0.01 && uv.y < 0.48) {
    float pagMask = 0.0;
    float pagRoof = 0.0;
    float pagTrim = 0.0;
    float pagWin = 0.0;
    float pagSpire = 0.0;
    for (int tier = z0; tier < 5; tier++) {
      float ft = float(tier);
      float tierY = pagBase.y + 0.052 + ft * 0.058;
      float halfW = 0.130 - ft * 0.014;
      float wallW = halfW * 0.56;
      float wallM = step(abs(uv.x - pagBase.x), wallW) * step(tierY - 0.052, uv.y) * step(uv.y, tierY);
      pagMask = max(pagMask, wallM);

      // Crisp white shikkui plaster trim band just under each upturned pagoda eave
      float trimBand = step(abs(uv.x - pagBase.x), wallW * 0.96)
                     * smoothstep(tierY - 0.017, tierY - 0.012, uv.y)
                     * smoothstep(tierY - 0.002, tierY - 0.006, uv.y);
      pagTrim = max(pagTrim, trimBand);

      // Warm golden sanctuary bays glowing brightly on each pagoda tier
      float wC = smoothstep(0.012, 0.003, abs(uv.x - pagBase.x)) * smoothstep(0.014, 0.004, abs(uv.y - (tierY - 0.026)));
      float wL = smoothstep(0.010, 0.003, abs(uv.x - (pagBase.x - wallW * 0.42))) * smoothstep(0.012, 0.004, abs(uv.y - (tierY - 0.026)));
      float wR = smoothstep(0.010, 0.003, abs(uv.x - (pagBase.x + wallW * 0.42))) * smoothstep(0.012, 0.004, abs(uv.y - (tierY - 0.026)));
      pagWin = max(pagWin, max(wC, max(wL, wR)) * (0.80 + 0.20 * sin(t * 1.3 + ft * 2.1)));

      float tSh;
      float rM = kyotoRoofMask(uv, vec2(pagBase.x, tierY), halfW, 0.028 - ft * 0.0015, 0.021, tSh);
      if (rM > 0.01) {
        pagMask = max(pagMask, rM);
        pagRoof = max(pagRoof, tSh * rM);
      }
    }
    // Tall bronze sorin spire with 9 sacred rings & moonlit jewel tip
    float spireY = pagBase.y + 0.336;
    float spireM = smoothstep(0.0048, 0.0010, abs(uv.x - pagBase.x)) * step(spireY, uv.y) * step(uv.y, spireY + 0.102);
    float rings = smoothstep(0.0110, 0.0025, abs(uv.x - pagBase.x)) * step(spireY + 0.016, uv.y) * step(uv.y, spireY + 0.074)
                * step(0.40, fract((uv.y - spireY) * 140.0));
    pagSpire = max(spireM, rings);
    pagMask = max(pagMask, pagSpire);

    if (pagMask > 0.01) {
      vec3 pagCol = mix(vec3(0.115, 0.090, 0.108), vec3(0.46, 0.36, 0.31), pagRoof * 0.88);
      pagCol = mix(pagCol, vec3(0.84, 0.74, 0.64), pagTrim * 0.82);
      pagCol = mix(pagCol, vec3(0.76, 0.66, 0.56), pagSpire * 0.72);
      pagCol += vec3(1.28, 0.82, 0.32) * pagWin * 1.05;
      float pagMist = smoothstep(horizonY, horizonY + 0.13, uv.y);
      pagCol = mix(vec3(0.36, 0.22, 0.155), pagCol, 0.42 + 0.58 * pagMist);
      col = mix(col, pagCol, pagMask * 0.96);
      tBest = 24.0;
      metaMat = 0.58;
      viewN = normalize(vec3((uv.x - pagBase.x) * 3.5, 0.38, 0.82));
      asciiDens = mix(asciiDens, 0.52 + pagRoof * 0.28 + pagTrim * 0.24 + pagSpire * 0.28 + pagWin * 0.36, pagMask);
    }
  }

  // Distant Ninenzaka temple stairs & subtle crimson torii gate closing the far end of the alley (z = 16.5)
  if (rd.z > 0.05) {
    float tEnd = (16.5 - ro.z) / rd.z;
    vec3 pEnd = ro + rd * tEnd;
    if (abs(pEnd.x) < ALLEY_W + 0.2 && pEnd.y >= 0.0 && pEnd.y < 3.4) {
      // Wet temple stone steps climbing gently out of the alley floor (y = 0..1.15)
      if (pEnd.y < 1.15) {
        float stepRow = fract(pEnd.y * 5.5);
        float tread = smoothstep(0.18, 0.35, stepRow);
        vec3 stCol = mix(vec3(0.11, 0.088, 0.084), vec3(0.24, 0.185, 0.155), tread);
        stCol += vec3(0.36, 0.19, 0.095) * exp(-pEnd.x * pEnd.x * 0.65) * 0.55;
        col = mix(col, stCol, 0.88);
        tBest = tEnd;
        metaMat = 0.54;
        viewN = normalize(vec3(0.0, 0.45, 0.88));
        asciiDens = 0.36 + tread * 0.22;
      }
      // Subtle distant vermilion torii temple gate posts & double lintel at top of stairs
      float postL = smoothstep(0.11, 0.05, abs(pEnd.x + 1.05)) * step(0.95, pEnd.y) * step(pEnd.y, 2.75);
      float postR = smoothstep(0.11, 0.05, abs(pEnd.x - 1.05)) * step(0.95, pEnd.y) * step(pEnd.y, 2.75);
      float beam1 = smoothstep(0.08, 0.03, abs(pEnd.y - 2.38)) * step(abs(pEnd.x), 1.32);
      float beam2 = smoothstep(0.10, 0.04, abs(pEnd.y - (2.74 + 0.06 * pEnd.x * pEnd.x))) * step(abs(pEnd.x), 1.54);
      float torii = clamp(max(max(postL, postR), max(beam1, beam2)), 0.0, 1.0);
      if (torii > 0.01) {
        vec3 toriiCol = mix(vec3(0.36, 0.11, 0.095), vec3(0.54, 0.18, 0.13), smoothstep(1.0, 2.8, pEnd.y));
        col = mix(col, toriiCol, torii * 0.82);
        tBest = min(tBest, tEnd - 0.1);
        metaMat = 0.60;
        asciiDens = max(asciiDens, 0.54 * torii);
      }
    }
  }

  // =========================================================================
  // 2. OVERHEAD SAGGING UTILITY / POWER WIRES ACROSS THE RAINY SKY
  // =========================================================================
  if (uv.y > horizonY + 0.05 && abs(uv.x) < 0.65) {
    for (int w = z0; w < 4; w++) {
      float fw = float(w);
      float wz = 3.2 + fw * 2.55;
      float tW = (wz - ro.z) / max(rd.z, 0.05);
      if (tW > 0.5 && tW < tBest) {
        vec3 pw = ro + rd * tW;
        if (abs(pw.x) < ALLEY_W + 0.1) {
          float sag = 0.24 + 0.07 * sin(fw * 2.1);
          float tilt = (w == 1 || w == 3) ? -0.09 : 0.08;
          float wireY = 3.85 + 0.18 * sin(fw * 1.7) + pw.x * tilt - sag * (1.0 - (pw.x * pw.x) / (ALLEY_W * ALLEY_W));
          float wireThick = 0.016 + 0.0028 * wz;
          float wireM = smoothstep(wireThick, wireThick * 0.28, abs(pw.y - wireY));
          if (wireM > 0.01) {
            vec3 wireCol = vec3(0.28, 0.26, 0.34);
            float bead = smoothstep(0.88, 0.98, sin(pw.x * 16.0 + fw * 3.1));
            vec3 beadTint = (pw.x < 0.0) ? vec3(0.98, 0.38, 0.62) : vec3(0.28, 0.92, 1.00);
            wireCol += mix(vec3(0.65, 0.48, 0.34), beadTint, 0.60) * bead * 0.55;
            col = mix(col, wireCol, wireM * 0.88);
            tBest = tW;
            metaMat = 0.56;
            asciiDens = max(asciiDens, 0.50 * wireM);
          }
        }
      }
    }
  }

  // =========================================================================
  // 3. RAIN-SLICKED PERSPECTIVE FLAGSTONE & COBBLESTONE ALLEY FLOOR (y = 0)
  // =========================================================================
  if (rd.y < -0.002) {
    float tG = -ro.y / rd.y;
    vec3 pG = ro + rd * tG;
    if (tG > 0.5 && tG < tBest && pG.z > 0.8 && pG.z < 16.8 && abs(pG.x) <= ALLEY_W + 0.12) {
      float gx = pG.x;
      float gz = pG.z;
      float ax = abs(gx);
      float depthFade = exp(-gz * 0.095);

      // Center Kyoto granite flagstones (|x| < 0.82), side wet river-cobbles, gutter & raised curb
      float isCenter = smoothstep(0.86, 0.78, ax);
      float isCurb = smoothstep(2.18, 2.26, ax);
      float gutter = exp(-pow((ax - 2.16) * 18.0, 2.0));

      float cRow = floor(gz * 1.35);
      float cCol = gx * 1.45 + mod(cRow, 2.0) * 0.5;
      vec2 cTile = fract(vec2(cCol, gz * 1.35));
      float cGrout = 1.0 - smoothstep(0.025, 0.060, min(min(cTile.x, 1.0 - cTile.x), min(cTile.y, 1.0 - cTile.y)));
      float cTone = hash12(vec2(floor(cCol), cRow));

      float sRow = floor(gz * 3.6);
      float sCol = gx * 3.8 + mod(sRow, 2.0) * 0.5;
      vec2 sTile = fract(vec2(sCol, gz * 3.6));
      float sGrout = 1.0 - smoothstep(0.04, 0.10, min(min(sTile.x, 1.0 - sTile.x), min(sTile.y, 1.0 - sTile.y)));
      float sTone = hash12(vec2(floor(sCol) + 19.0, sRow));

      float grout = mix(sGrout, cGrout, isCenter);
      float stoneTone = mix(sTone, cTone, isCenter);
      float stoneGrain = vnoise2(vec2(gx * 4.8, gz * 4.8));
      float puddleMask = smoothstep(0.34, 0.68, fbm2(vec2(gx * 0.65, gz * 0.35)));

      vec3 wetStone = mix(vec3(0.095, 0.082, 0.092), vec3(0.195, 0.162, 0.160), stoneTone * 0.55 + stoneGrain * 0.45);
      wetStone = mix(wetStone, vec3(0.225, 0.188, 0.172), isCenter * 0.30 + isCurb * 0.34);
      wetStone *= (1.0 - grout * 0.54 * depthFade) * (1.0 - gutter * 0.55);

      // 8 expanding concentric raindrop ripples across the wet alley puddles
      float ripWave = 0.0;
      float ripRing = 0.0;
      for (int r = z0; r < 8; r++) {
        float fr = float(r);
        float speed = 0.46 + 0.065 * fr;
        float life = fract(t * speed + fr * 0.291);
        float cycle = floor(t * speed + fr * 0.291);
        vec2 rPos = vec2(
          (hash12(vec2(cycle, fr * 6.7 + 1.1)) - 0.5) * 3.8,
          2.1 + hash12(vec2(cycle + 11.3, fr * 4.9)) * 9.8
        );
        float dR = length(vec2(gx - rPos.x, gz - rPos.y));
        float rad = life * 0.56;
        float ring = exp(-pow((dR - rad) * 14.5, 2.0)) * (1.0 - life) * smoothstep(0.0, 0.10, life);
        ripWave += sin((dR - rad) * 34.0) * ring;
        ripRing += ring;
      }

      float rx = gx + ripWave * 0.095 + (stoneGrain - 0.5) * 0.045;
      float shimmer = 0.78 + 0.22 * sin(gz * 7.5 - t * 2.5 + ripWave * 5.0);
      float wetGloss = mix(0.55, 1.08, puddleMask) * mix(0.45, 1.0, smoothstep(1.8, 9.5, gz));

      // Warm golden-amber lantern & shoji reflections streaming down both sides of the wet lane
      float warmSideL = exp(-pow((rx + 2.05) / (0.68 + gz * 0.045), 2.0));
      float warmSideR = exp(-pow((rx - 2.05) / (0.68 + gz * 0.045), 2.0));
      float lanPulseL = 0.62 + 0.38 * sin(gz * 1.95) * sin(gz * 1.95);
      float lanPulseR = 0.62 + 0.38 * cos(gz * 1.85) * cos(gz * 1.85);
      vec3 warmRef = vec3(1.12, 0.58, 0.20) * (warmSideL * lanPulseL + warmSideR * lanPulseR) * shimmer * 0.88;

      // Subtle warm pagoda & town glow down the damp center granite slabs
      float centerRef = exp(-pow((rx + 0.04) / (0.72 + gz * 0.04), 2.0)) * smoothstep(2.0, 11.5, gz);
      warmRef += vec3(0.68, 0.40, 0.22) * centerRef * 0.44;

      // RESTRAINED NEON PUDDLE REFLECTIONS: Sakura-rose (left) + Electric Kyoto Cyan (right) + Coral/Violet accents
      float refRose = exp(-pow((rx + 1.48) / (0.48 + gz * 0.032), 2.0))
                    * smoothstep(1.6, 4.4, gz) * smoothstep(10.5, 4.4, gz) * (0.78 + 0.22 * sin(gz * 9.0 - t * 2.8));
      float refCyan = exp(-pow((rx - 1.42) / (0.50 + gz * 0.034), 2.0))
                    * smoothstep(2.2, 5.8, gz) * smoothstep(12.2, 5.8, gz) * (0.78 + 0.22 * cos(gz * 8.4 - t * 2.4));
      float refCoral = exp(-pow((rx + 1.55) / 0.56, 2.0)) * smoothstep(4.5, 8.6, gz) * smoothstep(14.0, 8.6, gz);
      float refViolet = exp(-pow((rx - 1.52) / 0.56, 2.0)) * smoothstep(6.5, 10.6, gz) * smoothstep(15.5, 10.6, gz);

      vec3 neonRef = vec3(1.24, 0.24, 0.58) * refRose * 1.05
                   + vec3(0.16, 1.02, 1.12) * refCyan * 1.00
                   + vec3(1.12, 0.40, 0.16) * refCoral * 0.54
                   + vec3(0.62, 0.38, 1.16) * refViolet * 0.46;

      vec3 totalRef = (warmRef * 1.08 + neonRef) * wetGloss;
      vec3 skyRef = vec3(0.19, 0.18, 0.25) * mix(0.32, 0.78, puddleMask) * smoothstep(1.8, 12.0, gz);

      vec3 groundCol = wetStone + skyRef * 0.54 + totalRef;
      vec3 ringCol = mix(vec3(0.84, 0.78, 0.76), normalize(totalRef + vec3(0.05)) * 1.24, clamp(length(totalRef) * 0.9, 0.0, 1.0));
      groundCol += ringCol * ripRing * 1.12 * depthFade;

      groundCol += (vec3(0.55, 0.32, 0.16) + neonRef * 0.45) * gutter * 0.45 * depthFade;

      float laneFog = 1.0 - exp(-max(0.0, gz - 5.2) * 0.085);
      groundCol = mix(groundCol, vec3(0.24, 0.155, 0.135), laneFog * 0.58);

      col = groundCol;
      tBest = tG;
      metaMat = 0.24;
      viewN = normalize(vec3(ripWave * 0.30, 0.94, 0.18));
      asciiDens = clamp(0.20 + length(totalRef) * 0.52 + ripRing * 0.58 + grout * 0.10, 0.16, 0.92);
    }
  }

  // =========================================================================
  // 4. LEFT & RIGHT 3D RECEDING MACHIYA FACADES + PROJECTING TILED EAVES
  // =========================================================================
  for (int s = z0; s < 2; s++) {
    float side = (s == 0) ? -1.0 : 1.0;

    // 4a. Main 2-story machiya wall plane (x = side * ALLEY_W)
    if (rd.x * side > 1e-4) {
      float tW = (side * ALLEY_W - ro.x) / rd.x;
      if (tW > 0.4 && tW < tBest) {
        vec3 pw = ro + rd * tW;
        if (pw.z >= 1.2 && pw.z <= 16.4 && pw.y >= 0.0) {
          float bayLen = 2.45;
          float bayPos = (pw.z - 1.2) / bayLen;
          float bayId = floor(bayPos);
          float bayU = fract(bayPos);
          float roofH = 4.30 + 0.78 * hash12(vec2(bayId * 1.7 + 2.0, side * 3.1));

          if (pw.y <= roofH) {
            float fDens, fMat;
            vec3 fCol = evalMachiyaFacade(side, pw.z, pw.y, roofH, bayId, bayU, t, fDens, fMat);
            float fogW = 1.0 - exp(-max(0.0, pw.z - 4.8) * 0.072);
            fCol = mix(fCol, vec3(0.24, 0.155, 0.135), fogW * 0.62);
            col = fCol;
            tBest = tW;
            metaMat = fMat;
            viewN = normalize(vec3(-side * 0.92, 0.08, 0.36));
            asciiDens = fDens;
          }
        }
      }
    }

    // 4b. Projecting 3D mid-story sloped kawara hisashi eave awning (juts 0.52m into alley!)
    vec3 nHis = normalize(vec3(-side * 0.72, 1.0, 0.0));
    float denH = dot(rd, nHis);
    if (abs(denH) > 1e-4) {
      vec3 p0His = vec3(side * (ALLEY_W - 0.52), 2.18, 0.0);
      float tH = dot(p0His - ro, nHis) / denH;
      if (tH > 0.4 && tH < tBest) {
        vec3 ph = ro + rd * tH;
        float ax = abs(ph.x);
        if (ph.x * side > 0.0 && ph.z >= 1.2 && ph.z <= 16.3 && ax >= ALLEY_W - 0.52 && ax <= ALLEY_W + 0.04) {
          float isUnder = step(0.0, denH);
          float tileRib = 0.5 + 0.5 * sin(ph.z * 20.0);
          float edgeLip = smoothstep(ALLEY_W - 0.44, ALLEY_W - 0.52, ax);
          vec3 roofCol;
          if (isUnder > 0.5) {
            float rafter = 0.72 + 0.28 * sin(ph.z * 16.0);
            roofCol = vec3(0.10, 0.070, 0.058) * rafter + vec3(0.32, 0.15, 0.06) * (0.4 + 0.6 * edgeLip);
          } else {
            roofCol = mix(vec3(0.095, 0.085, 0.105), vec3(0.28, 0.24, 0.25), tileRib * 0.80);
            float nRose = step(side, 0.0) * exp(-pow((ph.z - 4.25) * 0.70, 2.0));
            float nCyan = step(0.0, side) * exp(-pow((ph.z - 5.85) * 0.65, 2.0));
            roofCol += vec3(0.75, 0.16, 0.38) * nRose * 0.65 + vec3(0.10, 0.64, 0.72) * nCyan * 0.60;
            roofCol += vec3(0.36, 0.22, 0.14) * edgeLip * 0.55;
          }
          float fogH = 1.0 - exp(-max(0.0, ph.z - 4.8) * 0.072);
          col = mix(roofCol, vec3(0.24, 0.155, 0.135), fogH * 0.60);
          tBest = tH;
          metaMat = 0.62;
          viewN = normalize(isUnder > 0.5 ? -nHis : nHis);
          asciiDens = clamp(0.42 + tileRib * 0.28 + edgeLip * 0.18, 0.26, 0.84);
        }
      }
    }

    // 4c. Projecting 3D upper roofline kawara eave (stepped per townhouse bay!)
    vec3 nTop = normalize(vec3(-side * 0.78, 1.0, 0.0));
    float denT = dot(rd, nTop);
    if (abs(denT) > 1e-4 && rd.x * side > 1e-4) {
      float tApprox = (side * (ALLEY_W - 0.28) - ro.x) / rd.x;
      float zApprox = clamp(ro.z + rd.z * max(tApprox, 1.2), 1.2, 16.2);
      float bayIdT = floor((zApprox - 1.2) / 2.45);
      float roofHT = 4.30 + 0.78 * hash12(vec2(bayIdT * 1.7 + 2.0, side * 3.1));
      vec3 p0Top = vec3(side * (ALLEY_W - 0.58), roofHT - 0.10, 0.0);
      float tT = dot(p0Top - ro, nTop) / denT;
      if (tT > 0.4 && tT < tBest) {
        vec3 pt = ro + rd * tT;
        float axT = abs(pt.x);
        if (pt.x * side > 0.0 && pt.z >= 1.2 && pt.z <= 16.3 && axT >= ALLEY_W - 0.58 && axT <= ALLEY_W + 0.08) {
          float tileRibT = 0.5 + 0.5 * sin(pt.z * 18.0);
          float rimT = smoothstep(ALLEY_W - 0.46, ALLEY_W - 0.58, axT);
          vec3 topCol = mix(vec3(0.085, 0.075, 0.095), vec3(0.24, 0.21, 0.24), tileRibT * 0.78);
          topCol += vec3(0.32, 0.24, 0.20) * rimT * 0.60;
          float fogT = 1.0 - exp(-max(0.0, pt.z - 5.0) * 0.070);
          col = mix(topCol, vec3(0.22, 0.15, 0.145), fogT * 0.58);
          tBest = tT;
          metaMat = 0.62;
          viewN = normalize(denT > 0.0 ? -nTop : nTop);
          asciiDens = clamp(0.40 + tileRibT * 0.26 + rimT * 0.20, 0.24, 0.82);
        }
      }
    }
  }

  // =========================================================================
  // 5. FOUR RESTRAINED 3D PROJECTING NEON BLADE SIGNS (TSUKIDASHI KANBAN)
  // =========================================================================
  vec3 neonHaloAcc = vec3(0.0);
  if (rd.z > 0.05) {
    for (int n = z0; n < 4; n++) {
      // 0: Left Sakura-Rose | 1: Right Electric Cyan | 2: Left Coral-Amber | 3: Right Wisteria-Violet
      float sz = (n == 0) ? 4.25 : ((n == 1) ? 5.85 : ((n == 2) ? 8.75 : 10.90));
      float sSide = (n == 0 || n == 2) ? -1.0 : 1.0;
      float wSign = (n < 2) ? 0.58 : 0.48;
      float hSign = (n < 2) ? 1.06 : 0.84;
      float yBot = (n == 0) ? 2.58 : ((n == 1) ? 2.50 : ((n == 2) ? 2.34 : 2.26));
      vec3 nCol = (n == 0) ? vec3(1.28, 0.22, 0.56)
                : (n == 1) ? vec3(0.14, 1.06, 1.16)
                : (n == 2) ? vec3(1.24, 0.42, 0.16)
                           : vec3(0.66, 0.40, 1.22);

      float tS = (sz - ro.z) / rd.z;
      if (tS > 0.5) {
        vec3 ps = ro + rd * tS;
        float xOuter = sSide * (ALLEY_W - 0.06);
        float xInner = sSide * (ALLEY_W - 0.06 - wSign);
        float xMin = min(xOuter, xInner);
        float xMax = max(xOuter, xInner);

        // Soft volumetric misty neon halo in rainy night air
        vec2 cSign = vec2(0.5 * (xMin + xMax), yBot + 0.5 * hSign);
        vec2 dHalo = (ps.xy - cSign) / vec2(wSign * 1.45, hSign * 1.05);
        float haloF = exp(-dot(dHalo, dHalo) * 1.95) * (n < 2 ? 0.34 : 0.24) * exp(-sz * 0.04);
        if (tS < tBest + 1.4) {
          neonHaloAcc += nCol * haloF;
        }

        // Exact 3D sign blade + wall-mount iron brackets
        if (tS < tBest) {
          vec2 uvS = vec2((ps.x - xMin) / max(xMax - xMin, 1e-4), (ps.y - yBot) / hSign);
          float sMask, sDens;
          vec3 sCol = evalNeonBladeSign(uvS, float(n), nCol, t, sMask, sDens);
          if (sMask > 0.5) {
            float fogS = 1.0 - exp(-max(0.0, sz - 5.0) * 0.060);
            col = mix(sCol, vec3(0.24, 0.155, 0.14), fogS * 0.36);
            tBest = tS;
            metaMat = 0.66;
            viewN = vec3(0.0, 0.0, 1.0);
            asciiDens = sDens;
          } else {
            float brX = step(min(xOuter, xOuter + sSide * 0.14), ps.x) * step(ps.x, max(xOuter, xOuter + sSide * 0.14));
            float brY = smoothstep(0.045, 0.015, abs(ps.y - (yBot + 0.18))) + smoothstep(0.045, 0.015, abs(ps.y - (yBot + hSign - 0.18)));
            if (brX * clamp(brY, 0.0, 1.0) > 0.5) {
              col = vec3(0.06, 0.05, 0.055);
              tBest = tS;
              metaMat = 0.60;
              asciiDens = 0.32;
            }
          }
        }
      }
    }
  }

  // =========================================================================
  // 6. EIGHT RECEDING SWAYING KYOTO CHOCHIN PAPER LANTERNS IN 3D SPACE
  // =========================================================================
  vec3 lanternHaloAcc = vec3(0.0);
  if (rd.z > 0.05) {
    for (int i = z0; i < 8; i++) {
      float fi = float(i);
      float lSide = (mod(fi, 2.0) < 0.5) ? -1.0 : 1.0;
      float row = floor(fi * 0.5);
      float lz = (lSide < 0.0 ? 2.65 : 3.35) + row * 2.55;
      float lx = lSide * (ALLEY_W - 0.42);
      float anchorY = 2.18;
      float sway = sin(t * 0.92 + fi * 1.7) * 0.044 + sin(t * 1.65 + fi * 2.9) * 0.012;
      vec2 rad = vec2(0.165, 0.275);
      vec2 center = vec2(lx + sway, anchorY - 0.10 - rad.y);

      float tL = (lz - ro.z) / rd.z;
      if (tL > 0.5) {
        vec3 pl = ro + rd * tL;
        vec2 dl = pl.xy - center;
        float flick = 0.94 + 0.06 * sin(t * 3.1 + fi * 2.3);

        // Warm misty lantern halo
        float r2 = dot(dl * vec2(1.15, 0.95), dl * vec2(1.15, 0.95));
        float hGlow = (exp(-r2 * 4.2) * 0.34 + exp(-r2 * 0.85) * 0.12) * flick * exp(-lz * 0.055);
        if (tL < tBest + 0.9) {
          lanternHaloAcc += vec3(1.00, 0.52, 0.19) * hGlow;
        }

        if (tL < tBest) {
          float cordT = clamp((anchorY - pl.y) / 0.14, 0.0, 1.0);
          float cordX = abs(pl.x - mix(lx, center.x, cordT));
          float cordM = smoothstep(0.014, 0.004, cordX) * step(center.y + rad.y * 0.82, pl.y) * step(pl.y, anchorY);

          vec2 q = dl / rad;
          float ell = length(q);
          float bodyM = smoothstep(1.06, 0.90, ell);
          float caps = clamp(
            smoothstep(0.72, 0.80, q.y) * smoothstep(0.70, 0.52, abs(q.x)) +
            smoothstep(-0.72, -0.80, q.y) * smoothstep(0.64, 0.46, abs(q.x)),
            0.0, 1.0
          ) * bodyM;

          float maskL = max(bodyM, cordM);
          if (maskL > 0.02) {
            float ribs = 0.82 + 0.18 * smoothstep(0.15, 0.55, abs(sin(q.y * 18.0)));
            float core = exp(-dot(q * vec2(1.1, 0.85), q * vec2(1.1, 0.85)) * 1.45);
            vec3 edgePaper = (mod(fi, 3.0) < 1.5) ? vec3(0.98, 0.22, 0.11) : vec3(0.95, 0.52, 0.18);
            vec3 rice = mix(edgePaper, vec3(1.08, 0.88, 0.52), clamp(core * 1.18, 0.0, 1.0)) * ribs * flick;
            vec3 lCol = mix(vec3(0.08, 0.055, 0.048), mix(rice, vec3(0.08, 0.055, 0.048), caps), bodyM);
            float fogL = 1.0 - exp(-max(0.0, lz - 5.0) * 0.055);
            col = mix(col, mix(lCol, vec3(0.28, 0.17, 0.13), fogL * 0.35), maskL);
            tBest = tL;
            metaMat = 0.68;
            viewN = normalize(vec3(q.x * 0.7, q.y * 0.4, 0.85));
            asciiDens = max(asciiDens, (0.86 - caps * 0.45) * maskL);
          }
        }
      }
    }
  }

  // =========================================================================
  // 7. FOREGROUND DETAILS: MOSSY STONE TORO (RIGHT), BAMBOO (LEFT), STEAM & EAVES
  // =========================================================================
  // 7a. Carved Mossy Kasuga Stone Garden Lantern beside right foreground curb (z = 3.55, x = 1.74)
  if (rd.z > 0.05) {
    float tToro = (3.55 - ro.z) / rd.z;
    if (tToro > 0.5 && tToro < tBest) {
      vec3 pt = ro + rd * tToro;
      float dx = pt.x - 1.74;
      float dy = pt.y;
      if (abs(dx) < 0.45 && dy >= 0.0 && dy < 1.38) {
        float ped = smoothstep(0.18, 0.15, abs(dx)) * step(0.0, dy) * step(dy, 0.16);
        float post = smoothstep(0.085, 0.065, abs(dx)) * step(0.14, dy) * step(dy, 0.66);
        float plat = smoothstep(0.22, 0.19, abs(dx)) * step(0.62, dy) * step(dy, 0.74);
        float chmb = smoothstep(0.16, 0.13, abs(dx)) * step(0.72, dy) * step(dy, 1.00);
        float roofU = abs(dx) / 0.30;
        float rTop = 1.00 + 0.22 * (1.0 - smoothstep(0.0, 1.0, roofU)) + 0.05 * roofU * roofU;
        float rBot = 0.98 + 0.05 * roofU * roofU;
        float cap = step(roofU, 1.05) * smoothstep(rBot - 0.02, rBot + 0.01, dy) * smoothstep(rTop + 0.02, rTop - 0.01, dy);
        float fin = smoothstep(0.065, 0.025, length(vec2(dx, dy - 1.24)));
        float sMask = clamp(max(max(ped, post), max(max(plat, chmb), max(cap, fin))), 0.0, 1.0);

        float fDist = length(vec2(dx * 1.15, dy - 0.86));
        float fFlick = 0.90 + 0.10 * sin(t * 4.5 + 1.2);
        float fWin = smoothstep(0.095, 0.035, abs(dx)) * smoothstep(0.11, 0.04, abs(dy - 0.86));
        lanternHaloAcc += vec3(1.02, 0.56, 0.20) * exp(-fDist * fDist * 6.5) * 0.28 * fFlick;

        if (sMask > 0.02) {
          float gran = 0.84 + 0.16 * vnoise2(pt.xy * 18.0);
          vec3 sCol = vec3(0.26, 0.225, 0.205) * gran;
          sCol = mix(sCol, vec3(0.16, 0.30, 0.16), cap * smoothstep(1.04, 1.18, dy) * 0.68);
          sCol += vec3(0.85, 0.45, 0.15) * exp(-fDist * fDist * 22.0) * 0.65 * fFlick;
          vec3 fire = mix(vec3(1.10, 0.62, 0.18), vec3(1.36, 1.16, 0.78), smoothstep(0.10, 0.015, fDist)) * fFlick;
          sCol = mix(sCol, fire, fWin * 0.95);
          col = mix(col, sCol, sMask);
          tBest = tToro;
          metaMat = 0.66;
          viewN = normalize(vec3(dx * 4.0, 0.22, 0.90));
          asciiDens = max(asciiDens, (0.54 + fWin * 0.34) * sMask);
        }
      }
    }
  }

  // 7b. Swaying Rain-Drenched Kyoto Bamboo Cluster framing left foreground courtyard edge (z = 2.45)
  if (rd.z > 0.05 && uv.x < -0.26) {
    float tBam = (2.45 - ro.z) / rd.z;
    if (tBam > 0.5 && tBam < tBest) {
      vec3 pb = ro + rd * tBam;
      if (pb.y >= 0.0 && pb.y < 3.6 && pb.x < -1.45 && pb.x > -2.75) {
        for (int b = z0; b < 4; b++) {
          float fb = float(b);
          float hF = clamp(pb.y / 3.4, 0.0, 1.0);
          float bSway = sin(t * 0.68 + fb * 1.8) * 0.055 * hF * hF;
          float bx = -2.02 - fb * 0.17 + (0.10 + 0.06 * sin(fb * 2.5)) * hF + bSway;
          float sw = mix(0.036, 0.020, hF);
          float dB = abs(pb.x - bx);
          float stalkM = smoothstep(sw + 0.010, sw * 0.42, dB);
          if (stalkM > 0.02) {
            float node = smoothstep(0.06, 0.01, abs(fract(pb.y * 2.6 + fb * 0.37) - 0.5));
            float rim = smoothstep(-0.2, 1.0, (pb.x - bx) / max(sw, 1e-4));
            vec3 bamCol = mix(vec3(0.075, 0.165, 0.120), vec3(0.18, 0.33, 0.21), rim * 0.78);
            bamCol += vec3(0.45, 0.18, 0.24) * rim * 0.42;
            bamCol *= (1.0 - node * 0.35);
            col = mix(col, bamCol, stalkM * 0.92);
            tBest = tBam;
            metaMat = 0.54;
            asciiDens = max(asciiDens, (0.48 + rim * 0.24) * stalkM);
          }
          // Feathery wet bamboo leaves catching warm lantern & rose neon glow
          float leafBand = smoothstep(0.24, 0.45, hF);
          if (leafBand > 0.01 && dB < 0.24) {
            vec2 lp = vec2((pb.x - bx) * 9.5, pb.y * 6.5 + fb * 2.7);
            float lw = sin(lp.x * 2.2 + lp.y * 1.4 + sin(t * 0.9 + fb) * 0.4) * cos(lp.y * 2.4 - lp.x * 1.1);
            float lm = smoothstep(0.38, 0.76, lw) * smoothstep(0.24, 0.03, dB) * leafBand;
            if (lm > 0.02) {
              float lfRim = smoothstep(-0.2, 0.8, (pb.x - bx) * 4.0);
              vec3 lfCol = vec3(0.11, 0.25, 0.16) + vec3(0.28, 0.12, 0.14) * lfRim;
              col = mix(col, lfCol, lm * 0.74);
              tBest = min(tBest, tBam);
              asciiDens = max(asciiDens, 0.46 * lm);
            }
          }
        }
      }
    }
  }

  // 7c. Subtle warm steam wisps drifting gently from left foreground ramen/tea doorway
  vec2 steamUv = uv - vec2(-0.46, -0.02);
  float steamEnv = exp(-dot(steamUv * vec2(5.2, 4.0), steamUv * vec2(5.2, 4.0)));
  if (steamEnv > 0.02) {
    float sNoise = fbm2(vec2(steamUv.x * 11.0 + sin(t * 0.7 + steamUv.y * 8.0) * 0.6, steamUv.y * 9.0 - t * 0.48));
    float steam = smoothstep(0.42, 0.80, sNoise) * steamEnv * 0.24;
    col += vec3(0.95, 0.72, 0.54) * steam;
  }

  // Add volumetric lantern & restrained neon rain-mist halos
  col += (lanternHaloAcc * 1.15 + neonHaloAcc * 1.10) * smoothstep(horizonY - 0.06, horizonY + 0.05, uv.y);

  // 7d. Upper-right wet Japanese maple (Momiji) overhanging silhouette & upper-left cedar eave corner
  float eaveL = 0.46 + (uv.x + 0.58) * 0.28;
  float topMaskL = smoothstep(eaveL - 0.008, eaveL + 0.004, uv.y) * step(uv.x, -0.28);
  if (topMaskL > 0.01) {
    float raf = 0.72 + 0.28 * sin(uv.x * 110.0);
    vec3 sof = vec3(0.085, 0.062, 0.056) * raf;
    float lip = smoothstep(0.022, 0.0, abs(uv.y - eaveL));
    sof += vec3(0.56, 0.22, 0.30) * lip;
    col = mix(col, sof, topMaskL * 0.95);
    tBest = 1.6;
    metaMat = 0.64;
    asciiDens = mix(asciiDens, 0.42 + lip * 0.36, topMaskL);
  }

  // Delicate overhanging wet crimson-copper Momiji maple branch silhouette in upper-right corner
  if (uv.x > 0.24 && uv.y > 0.22) {
    float swayM = sin(t * 0.75) * 0.008 * smoothstep(0.75, 0.26, uv.x);
    float branchY = 0.45 - (0.78 - uv.x) * 0.26 + 0.022 * sin(uv.x * 9.0) + swayM;
    float branchM = smoothstep(0.008, 0.002, abs(uv.y - branchY)) * smoothstep(0.24, 0.38, uv.x);
    vec2 mUv = vec2((uv.x - 0.48) * 18.0, (uv.y - branchY) * 22.0);
    float mCluster = smoothstep(0.32, 0.76, sin(mUv.x * 1.9 + mUv.y * 1.1) * cos(mUv.y * 2.1 - mUv.x * 1.3))
                   * exp(-pow((uv.y - (branchY - 0.03)) * 12.0, 2.0)) * smoothstep(0.24, 0.42, uv.x);
    float momiji = clamp(max(branchM, mCluster * 0.90), 0.0, 1.0);
    if (momiji > 0.02) {
      vec3 mCol = mix(vec3(0.11, 0.045, 0.052), vec3(0.46, 0.14, 0.14), mCluster);
      mCol += vec3(0.10, 0.42, 0.48) * smoothstep(0.42, 0.26, uv.y) * 0.35;
      col = mix(col, mCol, momiji * 0.88);
      tBest = min(tBest, 1.8);
      metaMat = 0.56;
      asciiDens = max(asciiDens, 0.54 * momiji);
    }
  }

  // =========================================================================
  // 8. MULTI-DEPTH SLANTED RAIN LIT BY AMBER LANTERNS & SUBTLE NEON
  // =========================================================================
  float rFar = rainLayer(uv, 44.0, 7.6, 2.9, 1.0, t) * 0.38;
  float rMid = rainLayer(uv, 26.0, 5.0, 4.3, 2.0, t) * 0.66;
  float rNear = rainLayer(uv, 15.0, 3.3, 5.8, 3.0, t) * 0.82;
  float rainTotal = (rFar + rMid + rNear) * (1.0 - topMaskL * 0.92);

  if (rainTotal > 0.01) {
    float warmW = clamp(length(lanternHaloAcc) * 2.4 + pagHalo * 0.55, 0.0, 1.0);
    float neonW = clamp(length(neonHaloAcc) * 2.8, 0.0, 1.0);
    vec3 rainTint = vec3(0.78, 0.80, 0.88);
    rainTint = mix(rainTint, vec3(1.24, 0.92, 0.54), warmW * 0.72);
    rainTint = mix(rainTint, normalize(neonHaloAcc + vec3(0.05)) * 1.32, neonW * 0.68);
    col += rainTint * rainTotal * 0.78;
    if (rainTotal > 0.20) {
      viewN = normalize(vec3(0.92, -0.35, 0.2));
      metaMat = 0.50;
      asciiDens = max(asciiDens, clamp(0.54 + rainTotal * 0.46, 0.0, 0.92));
    }
  }

  // Gentle vignette keeps central translucent message boxes effortless to read
  float vig = 1.0 - 0.16 * clamp(dot(uv * vec2(0.68, 0.88), uv * vec2(0.68, 0.88)), 0.0, 1.4);
  col *= vig;
  col = vibrantTone(col, 1.18);
  outColor = vec4(col, asciiDens);
  outMeta = packMeta(viewN, tBest, metaMat);
}
`;

/* ==========================================================================
   PASS 2: CLEAN NORMAL- & DEPTH-AWARE ASCII COMPOSITOR (WITH 320ms CROSSFADE)
   ========================================================================== */

const FRAG_ASCII_POST = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uScene;
uniform sampler2D uMeta;
uniform sampler2D uAtlas;
uniform sampler2D uPrevFrame;
uniform vec2 uGrid;
uniform float uAtlasCount;
uniform vec3 uBaseBg;
uniform float uLightMode;
uniform float uCrossfade;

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
    // Rich sunlit coastal & misty celadon mountain daylight (zero 5-tap blur smearing!)
    bool isCeladon = (uBaseBg.g > uBaseBg.b);
    vec3 crispScene = texture(uScene, vUv).rgb;
    vec3 volBg = mix(uBaseBg, crispScene, isCeladon ? 0.91 : 0.88) * (isCeladon ? 0.96 : 0.95);
    float colLum = dot(col, vec3(0.299, 0.587, 0.114));
    vec3 glyphCol;
    float inkAlpha;
    if (mat > 0.90 || colLum > 0.75) {
      // Preserve Beach's warm cream-gold sun/foam while keeping Dragon's cool silver-celadon mist & lanterns crisp
      vec3 hiTint = isCeladon ? vec3(0.90, 0.95, 0.93) : vec3(0.95, 0.92, 0.82);
      glyphCol = mix(col, hiTint, isCeladon ? 0.36 : 0.42);
      inkAlpha = mask * clamp(0.30 + dVal * 0.38, 0.0, 0.70) * (isCeladon ? 0.88 : 1.0);
    } else {
      // Calm harmonious sunlit ink (extra-delicate brushwork on Jade Dragon roofs, steps & summit mist)
      vec3 satInk = mix(vec3(colLum), col, 1.24) * mix(0.68, 0.80, prox);
      glyphCol = clamp(satInk * edgeBoost, 0.0, 0.92);
      inkAlpha = mask * clamp(0.22 + dVal * 0.36, 0.0, 0.58) * (isCeladon ? mix(0.84, 0.96, clamp(edgeMag, 0.0, 1.0)) : 1.0);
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

  if (uCrossfade > 0.001) {
    vec3 prevRgb = texture(uPrevFrame, vUv).rgb;
    finalRgb = mix(finalRgb, prevRgb, uCrossfade);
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
  kyoto: hexToVec3(SCENE_PALETTES.kyoto.canvas),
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
  if (!ctx) return { hasContext: false, resize() {}, render() {}, destroy() {} };
  let W = 0;
  let H = 0;
  return {
    hasContext: true,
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
  reducedMotion = false
} = {}) {
  if (!container || typeof document === 'undefined' || typeof window === 'undefined') {
    return NOOP_CONTROLLER;
  }

  let currentScene = VALID_SCENES.has(scene) ? scene : 'milkyway';
  let currentOpacity = clamp(Number.isFinite(opacity) ? opacity : 0.9, 0, 1);
  let paused = false;
  let userReduced = Boolean(reducedMotion);
  const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let osReduced = Boolean(mq && mq.matches);
  const isReduced = () => userReduced || osReduced;

  const canvas = document.createElement('canvas');
  canvas.className = 'at-ascii-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.setAttribute('data-ag-atelier-owned', '1');
  const syncCanvasOpacityTransition = () => {
    canvas.style.transition = isReduced()
      ? 'none'
      : `opacity ${SCENE_CROSSFADE_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
  };
  syncCanvasOpacityTransition();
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
  let fadePrevFbo = null;
  let fadePrevTex = null;
  let fadePrevW = 0;
  let fadePrevH = 0;
  let dummyPrevTex = null;
  let fadeActive = false;
  let fadeStartMs = 0;
  let fadeMix = 0;
  let offClearTimer = 0;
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
    prevTexBound: null,
    postGridCols: -1,
    postGridRows: -1,
    postScene: '',
    postCrossfade: -1
  };

  function resetGlState() {
    glState.vaoBound = false;
    glState.fbo = undefined;
    glState.program = null;
    glState.vpW = -1;
    glState.vpH = -1;
    glState.texturesDirty = true;
    glState.prevTexBound = null;
    glState.postGridCols = -1;
    glState.postGridRows = -1;
    glState.postScene = '';
    glState.postCrossfade = -1;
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
    dragon: FRAG_DRAGON,
    kyoto: FRAG_KYOTO
  };

  function cancelCrossfade() {
    fadeActive = false;
    fadeStartMs = 0;
    fadeMix = 0;
  }

  function clearOffTimer() {
    if (offClearTimer) {
      window.clearTimeout(offClearTimer);
      offClearTimer = 0;
    }
  }

  function ensureDummyPrevTex() {
    if (!gl || contextLost) return null;
    if (dummyPrevTex) return dummyPrevTex;
    dummyPrevTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, dummyPrevTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    glState.prevTexBound = dummyPrevTex;
    return dummyPrevTex;
  }

  function ensureFadePrevTarget() {
    if (!gl || contextLost || canvas.width < 1 || canvas.height < 1) return false;
    if (fadePrevFbo && fadePrevTex && fadePrevW === canvas.width && fadePrevH === canvas.height) {
      return true;
    }
    if (fadePrevTex) {
      gl.deleteTexture(fadePrevTex);
      fadePrevTex = null;
    }
    if (fadePrevFbo) {
      gl.deleteFramebuffer(fadePrevFbo);
      fadePrevFbo = null;
    }
    fadePrevW = canvas.width;
    fadePrevH = canvas.height;
    // Always allocate on TEXTURE3 (never clobbering TEXTURE0..2 color/meta/atlas) and unbind before FBO attach
    gl.activeTexture(gl.TEXTURE3);
    fadePrevTex = createRenderTexture(gl, fadePrevW, fadePrevH, gl.LINEAR);
    gl.bindTexture(gl.TEXTURE_2D, ensureDummyPrevTex());
    glState.prevTexBound = dummyPrevTex;
    fadePrevFbo = gl.createFramebuffer();
    glState.fbo = undefined;
    bindFboCached(fadePrevFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fadePrevTex, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    bindFboCached(null);
    glState.texturesDirty = true;
    return true;
  }

  function bindPrevTexture(tex) {
    if (glState.prevTexBound !== tex) {
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      glState.prevTexBound = tex;
    }
  }

  function setCrossfadeUniform(val) {
    if (!postEntry || !postEntry.uniforms) return;
    if (Math.abs(glState.postCrossfade - val) > 0.0005) {
      gl.uniform1f(postEntry.uniforms.uCrossfade, val);
      glState.postCrossfade = val;
    }
  }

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
        uPrevFrame: gl.getUniformLocation(entry.prog, 'uPrevFrame'),
        uGrid: gl.getUniformLocation(entry.prog, 'uGrid'),
        uAtlasCount: gl.getUniformLocation(entry.prog, 'uAtlasCount'),
        uBaseBg: gl.getUniformLocation(entry.prog, 'uBaseBg'),
        uLightMode: gl.getUniformLocation(entry.prog, 'uLightMode'),
        uCrossfade: gl.getUniformLocation(entry.prog, 'uCrossfade')
      };
      useProgramCached(entry.prog);
      gl.uniform1i(entry.uniforms.uScene, 0);
      gl.uniform1i(entry.uniforms.uMeta, 1);
      gl.uniform1i(entry.uniforms.uAtlas, 2);
      gl.uniform1i(entry.uniforms.uPrevFrame, 3);
      gl.uniform1f(entry.uniforms.uAtlasCount, ATLAS_COUNT);
      gl.uniform1f(entry.uniforms.uCrossfade, 0.0);
      glState.postCrossfade = 0.0;
    } else {
      entry.uniforms = {
        uRes: gl.getUniformLocation(entry.prog, 'uRes'),
        uTime: gl.getUniformLocation(entry.prog, 'uTime')
      };
      entry.lastW = -1;
      entry.lastH = -1;
      // Tiny 1x1 offscreen warmup draw primes D3D11 PSO before the user switches scenes
      if (fbo && vao) {
        bindVaoCached();
        bindFboCached(fbo);
        setViewportCached(1, 1);
        useProgramCached(entry.prog);
        gl.uniform2f(entry.uniforms.uRes, 2, 2);
        gl.uniform1f(entry.uniforms.uTime, 1.0);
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
      uPrevFrame: gl.getUniformLocation(postEntry.prog, 'uPrevFrame'),
      uGrid: gl.getUniformLocation(postEntry.prog, 'uGrid'),
      uAtlasCount: gl.getUniformLocation(postEntry.prog, 'uAtlasCount'),
      uBaseBg: gl.getUniformLocation(postEntry.prog, 'uBaseBg'),
      uLightMode: gl.getUniformLocation(postEntry.prog, 'uLightMode'),
      uCrossfade: gl.getUniformLocation(postEntry.prog, 'uCrossfade')
    };
    useProgramCached(postEntry.prog);
    gl.uniform1i(postEntry.uniforms.uScene, 0);
    gl.uniform1i(postEntry.uniforms.uMeta, 1);
    gl.uniform1i(postEntry.uniforms.uAtlas, 2);
    gl.uniform1i(postEntry.uniforms.uPrevFrame, 3);
    gl.uniform1f(postEntry.uniforms.uAtlasCount, ATLAS_COUNT);
    gl.uniform1f(postEntry.uniforms.uCrossfade, 0.0);
    glState.postCrossfade = 0.0;
    ensureDummyPrevTex();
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
        if (entry && !parallelExt && !document.hidden && !paused) {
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

    // Crisp 3D raymarch FBO (960x540 ceiling keeps sweeping feiyan eaves, slender bridges, carved steps, pines & palms razor-sharp on 2K monitors)
    fboW = Math.min(960, Math.max(cols, Math.round(W * 0.42)));
    fboH = Math.min(540, Math.max(rows, Math.round(H * 0.42)));

    if (colorTex) gl.deleteTexture(colorTex);
    if (metaTex) gl.deleteTexture(metaTex);
    if (fbo) gl.deleteFramebuffer(fbo);

    gl.activeTexture(gl.TEXTURE0);
    colorTex = createRenderTexture(gl, fboW, fboH, gl.LINEAR);
    gl.activeTexture(gl.TEXTURE1);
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
    glState.prevTexBound = null;
    glState.postGridCols = -1;
    glState.postGridRows = -1;
    if (fadePrevTex && (fadePrevW !== canvas.width || fadePrevH !== canvas.height)) {
      cancelCrossfade();
      gl.deleteTexture(fadePrevTex);
      fadePrevTex = null;
      if (fadePrevFbo) {
        gl.deleteFramebuffer(fadePrevFbo);
        fadePrevFbo = null;
      }
      fadePrevW = 0;
      fadePrevH = 0;
      glState.prevTexBound = null;
    }
  }

  const glReady = initWebGL();
  if (!glReady) {
    fallback = createFallback2D(canvas, () => ({ scene: currentScene }));
  }

  function resize() {
    const r = container.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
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
      cols = Math.max(1, Math.floor(W / 12));
      rows = Math.max(1, Math.floor(H / 16));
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

  function drawPostPass(targetFbo, sceneName, mixPrev, prevTexToBind) {
    const pu = postEntry.uniforms;
    bindVaoCached();
    bindFboCached(targetFbo);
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

    bindPrevTexture(prevTexToBind || ensureDummyPrevTex());

    if (glState.postGridCols !== cols || glState.postGridRows !== rows) {
      gl.uniform2f(pu.uGrid, cols, rows);
      glState.postGridCols = cols;
      glState.postGridRows = rows;
    }

    if (glState.postScene !== sceneName) {
      const bg3 = SCENE_BG_VEC3[sceneName] || SCENE_BG_VEC3.milkyway;
      gl.uniform3f(pu.uBaseBg, bg3[0], bg3[1], bg3[2]);
      gl.uniform1f(pu.uLightMode, (sceneName === 'beach' || sceneName === 'dragon') ? 1.0 : 0.0);
      glState.postScene = sceneName;
    }

    setCrossfadeUniform(mixPrev);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function captureOutgoingSceneSnapshot(sceneName, t) {
    if (!glReady || contextLost || !postEntry || !postEntry.ready || !fbo || !atlasTex) return false;
    if (sceneName === 'off' || W <= 0 || H <= 0) return false;
    const prevEntry = sceneEntries[sceneName];
    if (!prevEntry || !prevEntry.ready) return false;
    if (!ensureFadePrevTarget()) return false;

    const su = prevEntry.uniforms;
    bindVaoCached();
    bindFboCached(fbo);
    setViewportCached(fboW, fboH);
    useProgramCached(prevEntry.prog);
    if (prevEntry.lastW !== fboW || prevEntry.lastH !== fboH) {
      gl.uniform2f(su.uRes, fboW, fboH);
      prevEntry.lastW = fboW;
      prevEntry.lastH = fboH;
    }
    gl.uniform1f(su.uTime, t);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Render outgoing ASCII composite into fadePrevFbo while binding dummyPrevTex (zero feedback loop)
    drawPostPass(fadePrevFbo, sceneName, 0.0, ensureDummyPrevTex());
    bindFboCached(null);
    return true;
  }

  function renderFrame(t, nowMs) {
    if (currentScene === 'off' || W <= 0 || H <= 0) {
      cancelCrossfade();
      if (glReady && !contextLost) {
        clearWithSceneBase('off');
      } else if (fallback) {
        fallback.render(t);
      }
      return true;
    }

    if (!glReady || contextLost) {
      cancelCrossfade();
      if (fallback) fallback.render(t);
      return true;
    }

    const entry = kickCompileScene(currentScene);
    if (!entry || !postEntry || !postEntry.ready || !fbo || !atlasTex) return false;
    if (!pollProgramReady(entry, false)) {
      // While the new shader compiles in background, hold the captured previous scene cleanly instead of flashing blank
      if (fadeActive && fadePrevTex) {
        drawPostPass(null, currentScene, 1.0, fadePrevTex);
      } else {
        clearWithSceneBase(currentScene);
      }
      return false;
    }

    const su = entry.uniforms;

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
    gl.uniform1f(su.uTime, t);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Compute smooth cubic ease-out crossfade weight (1.0 = outgoing scene -> 0.0 = incoming scene over 320ms)
    let mixPrev = 0.0;
    if (fadeActive && fadePrevTex && !isReduced()) {
      const clockNow = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : performance.now();
      if (!fadeStartMs) {
        fadeStartMs = clockNow;
      }
      const p = clamp((clockNow - fadeStartMs) / SCENE_CROSSFADE_MS, 0, 1);
      if (p >= 1) {
        cancelCrossfade();
        mixPrev = 0.0;
      } else {
        const eased = 1 - Math.pow(1 - p, 3);
        mixPrev = 1 - eased;
        fadeMix = mixPrev;
      }
    } else if (fadeActive) {
      cancelCrossfade();
    }

    // Pass 2: Normal- & Depth-Aware ASCII Post-Process (+ optional GPU crossfade) -> Screen
    drawPostPass(null, currentScene, mixPrev, mixPrev > 0.001 ? fadePrevTex : ensureDummyPrevTex());
    return true;
  }

  /* =============================== Loop =============================== */
  let raf = 0;
  let lastNow = 0;
  let simT = 9.4;

  function frame(now) {
    raf = 0;
    if (destroyed) return;
    if (document.hidden || currentScene === 'off' || contextLost || paused) {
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

    if (!waitingCompile && !fadeActive && lastNow && (now - lastNow) < (minInterval - 2)) {
      raf = window.requestAnimationFrame(frame);
      return;
    }
    const dt = lastNow ? Math.min(0.14, (now - lastNow) / 1000) : 0;
    lastNow = now;
    if (!isReduced()) {
      simT += dt;
    }
    const painted = renderFrame(simT, now);
    if (isReduced() && painted && !fadeActive) {
      return;
    }
    raf = window.requestAnimationFrame(frame);
  }

  function start() {
    if (destroyed || raf) return;
    if (document.hidden || currentScene === 'off' || contextLost || paused) return;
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
    cancelCrossfade();
    clearOffTimer();
    fadePrevTex = null;
    fadePrevFbo = null;
    dummyPrevTex = null;
    fadePrevW = 0;
    fadePrevH = 0;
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
      if (!document.hidden && currentScene !== 'off' && !contextLost && !paused) {
        start();
      }
    }
  };
  window.addEventListener('blur', onBlur);
  window.addEventListener('focus', onFocus);

  const onMq = (e) => {
    osReduced = e.matches;
    syncCanvasOpacityTransition();
    if (isReduced()) cancelCrossfade();
    stop();
    start();
  };
  if (mq && typeof mq.addEventListener === 'function') mq.addEventListener('change', onMq);

  let ro = null;
  if (typeof ResizeObserver === 'function') {
    ro = new ResizeObserver(() => {
      if (destroyed || paused) return;
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resizeTimer = 0;
        if (destroyed || paused) return;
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
      const prevScene = currentScene;
      clearOffTimer();
      syncCanvasOpacityTransition();

      // World -> Off: let compositor smoothly fade canvas opacity to 0 over 320ms before clearing
      if (s === 'off') {
        cancelCrossfade();
        currentScene = 'off';
        stop();
        canvas.style.opacity = '0';
        if (isReduced() || paused || prevScene === 'off') {
          renderFrame(simT);
        } else {
          offClearTimer = window.setTimeout(() => {
            offClearTimer = 0;
            if (!destroyed && currentScene === 'off') {
              renderFrame(simT);
            }
          }, SCENE_CROSSFADE_MS + 30);
        }
        return;
      }

      // World -> World GPU crossfade (320ms cubic ease-out, zero motion when Still mode / reduced-motion is on)
      const canGpuCrossfade =
        !isReduced() &&
        !paused &&
        !document.hidden &&
        glReady &&
        !contextLost &&
        prevScene !== 'off' &&
        W > 0 &&
        H > 0;

      if (canGpuCrossfade) {
        const nowMs = performance.now();
        const midEarlyFade = fadeActive && fadePrevTex && fadeStartMs > 0 && (nowMs - fadeStartMs) < 110;
        if (midEarlyFade) {
          // Rapid scene hopping: keep the initial outgoing frame and start a clean 320ms dissolve to the final target
          fadeStartMs = 0;
          fadeMix = 1.0;
        } else if (captureOutgoingSceneSnapshot(prevScene, simT)) {
          fadeActive = true;
          fadeStartMs = 0;
          fadeMix = 1.0;
        } else {
          cancelCrossfade();
        }
      } else {
        cancelCrossfade();
      }

      currentScene = s;
      canvas.style.opacity = String(currentOpacity);
      kickCompileScene(currentScene);
      if (paused) {
        stop();
        return;
      }
      const nowMs = performance.now();
      const painted = renderFrame(simT, nowMs);
      if (isReduced() && painted) {
        stop();
        return;
      }
      lastNow = painted ? nowMs : 0;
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
    setPaused(next) {
      const p = Boolean(next);
      if (p === paused) return;
      paused = p;
      if (resizeTimer) {
        window.clearTimeout(resizeTimer);
        resizeTimer = 0;
      }
      if (paused) {
        stop();
        return;
      }
      if (!destroyed && !document.hidden && !contextLost) {
        resize();
        if (currentScene !== 'off') {
          const painted = renderFrame(simT);
          if (!isReduced() || !painted) {
            lastNow = painted ? performance.now() : 0;
            start();
          }
        }
      }
    },
    setReducedMotion(next) {
      userReduced = Boolean(next);
      syncCanvasOpacityTransition();
      if (isReduced()) cancelCrossfade();
      stop();
      if (!paused) start();
    },
    refresh() {
      if (resizeTimer) {
        window.clearTimeout(resizeTimer);
        resizeTimer = 0;
      }
      if (paused) return;
      const r = container.getBoundingClientRect();
      if (r.width >= 1 && r.height >= 1) {
        W = 0;
        resize();
      }
      renderFrame(simT);
    },
    getDebugInfo() {
      const renderer = destroyed
        ? 'none'
        : (glReady && !contextLost ? 'webgl2' : (fallback && fallback.hasContext ? '2d' : 'none'));
      const reduced = isReduced();
      const hidden = typeof document !== 'undefined' && Boolean(document.hidden);
      const active = !destroyed && !paused && !hidden && !contextLost && currentScene !== 'off' && !reduced;
      return {
        renderer,
        scene: currentScene,
        paused,
        reducedMotion: reduced,
        width: W,
        height: H,
        cols,
        rows,
        parallelCompile: Boolean(parallelExt),
        targetFps: active ? (windowFocused ? ACTIVE_FPS : BLURRED_FPS) : 0,
        crossfading: fadeActive,
        crossfadeDurationMs: SCENE_CROSSFADE_MS
      };
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      cancelCrossfade();
      clearOffTimer();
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
        if (fadePrevFbo) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, fadePrevFbo);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        }
        for (let unit = 0; unit < 4; unit += 1) {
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
        if (fadePrevTex) { gl.deleteTexture(fadePrevTex); fadePrevTex = null; }
        if (dummyPrevTex) { gl.deleteTexture(dummyPrevTex); dummyPrevTex = null; }
        if (fadePrevFbo) { gl.deleteFramebuffer(fadePrevFbo); fadePrevFbo = null; }
        if (fbo) { gl.deleteFramebuffer(fbo); fbo = null; }
        if (vao) { gl.deleteVertexArray(vao); vao = null; }
        fadePrevW = 0;
        fadePrevH = 0;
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
