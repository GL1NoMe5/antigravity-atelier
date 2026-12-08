/**
 * Antigravity Atelier v5 — Fast 3D Volumetric WebGL2 ASCII Worlds
 *
 * Pure browser ESM, zero external dependencies, zero network access.
 *
 * Performance & Stability Architecture:
 *   - Uniform-guarded loop bounds (`int z = min(int(uRes.x), 0)`) prevent ANGLE/D3D11
 *     FXC static loop unrolling on Windows, cutting shader compile time from ~10s to <40ms.
 *   - Uses `KHR_parallel_shader_compile` + staggered idle pre-warming so all 3 worlds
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

const VALID_SCENES = new Set(['milkyway', 'underwater', 'beach', 'off']);
const RENDERABLE_SCENES = Object.freeze(['milkyway', 'underwater', 'beach']);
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
      // Sun core, soft clouds, surf foam & sail stay warm sunlit cream-gold (never blinding #FFF)
      glyphCol = mix(col, vec3(0.95, 0.92, 0.82), 0.46);
      inkAlpha = mask * clamp(0.34 + dVal * 0.40, 0.0, 0.74);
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
    milkyway: FRAG_MILKYWAY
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

    // Crisp 3D raymarch FBO (600x340 ceiling keeps Beach palms, sailboat & waves sharp on 2K monitors)
    fboW = Math.min(600, Math.max(cols, Math.round(W * 0.26)));
    fboH = Math.min(340, Math.max(rows, Math.round(H * 0.26)));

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
      gl.uniform1f(pu.uLightMode, currentScene === 'beach' ? 1.0 : 0.0);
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
