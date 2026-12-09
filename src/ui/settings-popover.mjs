/**
 * Antigravity Atelier v0.4 — Compact macOS-Style Settings Popover
 *
 * Pure browser ESM control with brand lockup, dynamic filled range tracks,
 * HiDPI museum-grade live scene mini-thumbnails with offscreen static layer
 * caching (scene drives UI palette tokens automatically), flat control rows,
 * and 2-step 1-click stock restore.
 */

import { DEFAULT_CONFIG, sanitizeConfig } from '../config/schema.mjs';
import { createIcon, createLogoMark } from './icons.mjs';

const SCENE_CARDS = Object.freeze([
  { id: 'underwater', label: 'Underwater', fullLabel: 'Underwater' },
  { id: 'beach', label: 'Beach', fullLabel: 'Beach' },
  { id: 'milkyway', label: 'Milky Way', fullLabel: 'Milky Way' },
  { id: 'dragon', label: 'Jade Dragon', fullLabel: 'Jade Dragon' }
]);

const THUMB_W = 224;
const THUMB_H = 140;
const THUMB_FRAME_MS = 1000 / 12;

// Precomputed deterministic scene details (zero per-frame allocations)
const UNDERWATER_JELLIES = Object.freeze([
  Object.freeze({ rx: 0.27, ry: 0.44, dx: 3.5, dy: 2.6, fx: 0.55, fy: 1.3, s: 1, phase: 0 }),
  Object.freeze({ rx: 0.80, ry: 0.55, dx: 2.5, dy: 2.0, fx: 0.50, fy: 1.25, s: 0.62, phase: 2.2 })
]);

const UNDERWATER_BUBBLES = Object.freeze([
  [28, 118, 1.35, 9.5, 0.3],
  [54, 86, 0.95, 7.2, 1.4],
  [82, 124, 1.15, 8.8, 2.5],
  [108, 68, 0.85, 6.6, 3.8],
  [132, 108, 1.45, 10.4, 0.9],
  [158, 92, 0.9, 7.8, 4.2],
  [184, 116, 1.2, 8.4, 2.1],
  [202, 74, 0.85, 6.8, 5.1],
  [44, 52, 0.8, 6.2, 3.1],
  [146, 46, 1.05, 8.0, 1.7]
]);

const BEACH_LEFT_FRONDS = Object.freeze([
  [-2.45, 25, '#1D7443'],
  [-1.75, 29, '#2A8A4E'],
  [-0.95, 31, '#3D9C56'],
  [-0.25, 33, '#25824A'],
  [0.35, 28, '#3B9A54'],
  [0.95, 24, '#1B6D40']
]);

const BEACH_RIGHT_FRONDS = Object.freeze([
  [2.85, 27, '#1D7443'],
  [2.35, 30, '#369452'],
  [1.82, 25, '#25824A']
]);

// Static background stars baked into offscreen cache
const MILKYWAY_STATIC_STARS = Object.freeze([
  [28, 36, '#B8DCFF', 0.8, 0.72], [46, 12, '#FDE6A8', 0.95, 0.78], [74, 10, '#B8DCFF', 0.85, 0.74],
  [102, 18, '#F5F7FF', 0.95, 0.76], [128, 14, '#D9CCFF', 1.0, 0.74], [166, 40, '#B8DCFF', 0.9, 0.70],
  [194, 24, '#FDE6A8', 1.0, 0.76], [214, 38, '#B8DCFF', 0.85, 0.68], [22, 54, '#D9CCFF', 0.85, 0.70],
  [42, 46, '#F5F7FF', 0.75, 0.66], [84, 60, '#F5F7FF', 0.8, 0.68], [96, 48, '#B8DCFF', 0.95, 0.74],
  [112, 64, '#F5F7FF', 0.85, 0.70], [150, 48, '#F5F7FF', 0.9, 0.72], [172, 56, '#D9CCFF', 0.85, 0.68],
  [204, 58, '#B8DCFF', 0.8, 0.66], [54, 68, '#F5F7FF', 0.7, 0.64], [124, 28, '#FDE6A8', 0.75, 0.72],
  [160, 10, '#B8DCFF', 0.8, 0.70], [92, 16, '#F5F7FF', 0.75, 0.72]
]);

// Hero twinkling pinpoint stars rendered dynamically
const MILKYWAY_TWINKLE_STARS = Object.freeze([
  [14, 14, '#F5F7FF', 1.15, 0.2], [60, 26, '#F5F7FF', 1.05, 3.4], [88, 34, '#FDE6A8', 1.2, 0.8],
  [116, 44, '#F5F7FF', 1.3, 1.9], [140, 32, '#FDE6A8', 1.25, 0.5], [154, 20, '#F5F7FF', 1.15, 3.8],
  [178, 16, '#F5F7FF', 1.2, 1.1], [208, 12, '#F5F7FF', 1.1, 3.1], [66, 52, '#FDE6A8', 1.0, 1.6],
  [134, 54, '#FDE6A8', 1.05, 4.1], [190, 46, '#F5F7FF', 0.95, 5.4], [34, 20, '#F5F7FF', 0.75, 2.0],
  [182, 34, '#FDE6A8', 0.85, 1.2], [106, 36, '#D9CCFF', 0.9, 5.2]
]);

const ALPINE_PINES_LEFT = Object.freeze([
  [6, 98, 17, 7], [15, 100, 21, 8.5], [25, 103, 18, 7.5], [35, 105, 15, 6.5],
  [44, 107, 13, 6], [53, 111, 11, 5.2], [62, 114, 9, 4.5]
]);

const ALPINE_PINES_RIGHT = Object.freeze([
  [162, 114, 10, 4.8], [171, 111, 13, 5.8], [181, 107, 16, 6.8], [192, 104, 19, 7.8],
  [203, 101, 22, 8.8], [214, 98, 19, 8]
]);

const DRAGON_SAMPLES = 72;
const DRAGON_SPINE = Array.from({ length: DRAGON_SAMPLES + 1 }, () => ({
  x: 0,
  y: 0,
  z: 0,
  r: 0,
  tx: 0,
  ty: 0,
  px: 0,
  py: 0
}));

let instanceCounter = 0;

function formatPercent(unitValue) {
  return `${Math.round(unitValue * 100)}%`;
}

function sceneStatusLabel(sceneId) {
  if (sceneId === 'off') return 'Off';
  const match = SCENE_CARDS.find((card) => card.id === sceneId);
  return match ? match.fullLabel : sceneId;
}

function getTargetThumbDpr() {
  if (typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)) {
    return Math.min(2, Math.max(1, window.devicePixelRatio));
  }
  return 1;
}

function syncRangeTrack(input, pct) {
  const clamped = Math.min(100, Math.max(0, Math.round(pct)));
  input.value = String(clamped);
  input.style.setProperty('--at-range-pct', `${clamped}%`);
  input.setAttribute('aria-valuetext', `${clamped}%`);
}

function drawSubtleAsciiVeil(ctx, w, h, alpha = 0.04) {
  ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
  for (let y = 6; y < h; y += 8) {
    for (let x = 6; x < w; x += 8) {
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

/* ---------- Scene 1: Underwater (Static Cache + Dynamic Accents) ---------- */

function drawUnderwaterStatic(ctx, w, h) {
  // Deep tranquil pelagic teal gradient
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#0C3A4E');
  bg.addColorStop(0.36, '#072434');
  bg.addColorStop(0.74, '#041520');
  bg.addColorStop(1, '#020B12');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Soft overhead Snell's window glow
  const snellX = w * 0.54;
  const topGlow = ctx.createRadialGradient(snellX, -4, 6, snellX, 6, w * 0.62);
  topGlow.addColorStop(0, 'rgba(134, 242, 248, 0.46)');
  topGlow.addColorStop(0.42, 'rgba(54, 186, 198, 0.18)');
  topGlow.addColorStop(1, 'rgba(4, 15, 24, 0)');
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, w, h * 0.78);

  // Sculpted natural 3D reef arch silhouette in mid-distance
  const archGrad = ctx.createLinearGradient(0, h * 0.34, 0, h * 0.92);
  archGrad.addColorStop(0, '#13475C');
  archGrad.addColorStop(0.55, '#0B2F40');
  archGrad.addColorStop(1, '#061B26');
  ctx.fillStyle = archGrad;
  ctx.beginPath();
  ctx.moveTo(w * 0.14, h * 0.92);
  ctx.bezierCurveTo(w * 0.16, h * 0.40, w * 0.36, h * 0.30, w * 0.51, h * 0.31);
  ctx.bezierCurveTo(w * 0.67, h * 0.32, w * 0.84, h * 0.42, w * 0.86, h * 0.92);
  ctx.lineTo(w * 0.72, h * 0.92);
  ctx.bezierCurveTo(w * 0.71, h * 0.54, w * 0.61, h * 0.43, w * 0.51, h * 0.43);
  ctx.bezierCurveTo(w * 0.40, h * 0.43, w * 0.29, h * 0.54, w * 0.28, h * 0.92);
  ctx.closePath();
  ctx.fill();

  // Sunlit caustic rim highlight along upper crest of the reef arch
  ctx.strokeStyle = 'rgba(116, 232, 238, 0.34)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(w * 0.26, h * 0.46);
  ctx.bezierCurveTo(w * 0.37, h * 0.31, w * 0.63, h * 0.31, w * 0.74, h * 0.46);
  ctx.stroke();

  // Calm seabed canyon slopes + soft central caustic floor
  const bedGrad = ctx.createLinearGradient(0, h * 0.72, 0, h);
  bedGrad.addColorStop(0, '#092330');
  bedGrad.addColorStop(0.55, '#061923');
  bedGrad.addColorStop(1, '#030E15');
  ctx.fillStyle = bedGrad;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.74);
  ctx.quadraticCurveTo(w * 0.25, h * 0.86, w * 0.50, h * 0.84);
  ctx.quadraticCurveTo(w * 0.76, h * 0.82, w, h * 0.73);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  const floorCaustic = ctx.createRadialGradient(w * 0.52, h * 0.90, 2, w * 0.52, h * 0.90, 44);
  floorCaustic.addColorStop(0, 'rgba(92, 224, 228, 0.16)');
  floorCaustic.addColorStop(1, 'rgba(6, 20, 30, 0)');
  ctx.fillStyle = floorCaustic;
  ctx.fillRect(w * 0.24, h * 0.76, w * 0.56, h * 0.24);

  // Calm outer coral glows & sculpted coral silhouettes on lower flanks
  const coralGlowR = ctx.createRadialGradient(w * 0.88, h * 0.86, 2, w * 0.88, h * 0.86, 30);
  coralGlowR.addColorStop(0, 'rgba(248, 122, 150, 0.56)');
  coralGlowR.addColorStop(0.52, 'rgba(238, 146, 86, 0.24)');
  coralGlowR.addColorStop(1, 'rgba(248, 122, 150, 0)');
  ctx.fillStyle = coralGlowR;
  ctx.fillRect(w * 0.66, h * 0.62, w * 0.34, h * 0.38);

  const coralGlowL = ctx.createRadialGradient(w * 0.12, h * 0.87, 2, w * 0.12, h * 0.87, 26);
  coralGlowL.addColorStop(0, 'rgba(174, 118, 248, 0.50)');
  coralGlowL.addColorStop(0.55, 'rgba(67, 208, 200, 0.20)');
  coralGlowL.addColorStop(1, 'rgba(174, 118, 248, 0)');
  ctx.fillStyle = coralGlowL;
  ctx.fillRect(0, h * 0.64, w * 0.32, h * 0.36);

  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(245, 134, 154, 0.62)';
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.moveTo(w * 0.88, h * 0.96);
  ctx.quadraticCurveTo(w * 0.86, h * 0.84, w * 0.82, h * 0.77);
  ctx.moveTo(w * 0.88, h * 0.92);
  ctx.quadraticCurveTo(w * 0.91, h * 0.83, w * 0.94, h * 0.78);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(178, 128, 246, 0.56)';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(w * 0.12, h * 0.96);
  ctx.quadraticCurveTo(w * 0.15, h * 0.85, w * 0.18, h * 0.79);
  ctx.moveTo(w * 0.11, h * 0.92);
  ctx.quadraticCurveTo(w * 0.08, h * 0.84, w * 0.06, h * 0.80);
  ctx.stroke();

  drawSubtleAsciiVeil(ctx, w, h, 0.04);
}

function drawUnderwaterDynamic(ctx, w, h, t) {
  // Gentle rippled caustic surface arcs
  ctx.strokeStyle = 'rgba(148, 244, 248, 0.28)';
  ctx.lineWidth = 1.1;
  for (let r = 0; r < 2; r += 1) {
    const ry = 4.5 + r * 4.5;
    ctx.beginPath();
    ctx.moveTo(w * 0.24, ry + Math.sin(t * 1.1 + r) * 1.2);
    ctx.quadraticCurveTo(w * 0.54, ry - 2.6 + Math.cos(t * 0.9 + r) * 1.4, w * 0.84, ry + Math.sin(t * 1.2 + r + 1) * 1.2);
    ctx.stroke();
  }

  // Soft angled sunlit water shafts drifting gently through the water column
  for (let i = 0; i < 4; i += 1) {
    const shift = Math.sin(t * 0.55 + i * 1.45) * 4.5;
    const xTop = w * (0.20 + i * 0.19) + shift;
    const widthTop = 10 + (i % 2) * 5;
    const widthBot = 28 + (i % 2) * 8;
    const slant = 28;
    const ray = ctx.createLinearGradient(xTop, 0, xTop + slant, h * 0.86);
    const peakAlpha = i === 1 || i === 2 ? 0.15 : 0.095;
    ray.addColorStop(0, `rgba(130, 242, 248, ${peakAlpha})`);
    ray.addColorStop(0.55, `rgba(67, 208, 200, ${(peakAlpha * 0.42).toFixed(3)})`);
    ray.addColorStop(1, 'rgba(4, 18, 28, 0)');
    ctx.fillStyle = ray;
    ctx.beginPath();
    ctx.moveTo(xTop, 0);
    ctx.lineTo(xTop + widthTop, 0);
    ctx.lineTo(xTop + slant + widthBot, h * 0.88);
    ctx.lineTo(xTop + slant, h * 0.88);
    ctx.closePath();
    ctx.fill();
  }

  // Graceful gliding manta ray silhouette in open upper-right pelagic space
  const mx = w * 0.71 + Math.sin(t * 0.42) * 5;
  const my = h * 0.29 + Math.cos(t * 0.52) * 2.2;
  const flap = Math.sin(t * 1.55) * 2.4;
  ctx.save();
  ctx.translate(mx, my);
  ctx.rotate(-0.14 + Math.sin(t * 0.42) * 0.04);

  ctx.strokeStyle = 'rgba(72, 188, 206, 0.55)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(3, 1.5);
  ctx.quadraticCurveTo(13, 3.5 + flap * 0.35, 22, 5.2 - flap * 0.3);
  ctx.stroke();

  const mantaGrad = ctx.createLinearGradient(-16, -6, 10, 8);
  mantaGrad.addColorStop(0, '#1B5A78');
  mantaGrad.addColorStop(0.65, '#0E3850');
  mantaGrad.addColorStop(1, '#267896');
  ctx.fillStyle = mantaGrad;
  ctx.beginPath();
  ctx.moveTo(-11, -1);
  ctx.quadraticCurveTo(-5, -8.5 - flap * 0.5, 4, -10.5 - flap);
  ctx.quadraticCurveTo(2.5, -2.5, 5.5, 1.5);
  ctx.quadraticCurveTo(0, 6.5 + flap * 0.55, -8.5, 8.2 + flap * 0.65);
  ctx.quadraticCurveTo(-8.5, 2.5, -11, -1);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(130, 240, 246, 0.55)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-10.5, -0.5);
  ctx.quadraticCurveTo(-4.5, -7.8 - flap * 0.5, 3.6, -9.8 - flap);
  ctx.stroke();
  ctx.restore();

  // Luminous delicate jellyfish (primary left + subtle distant right companion)
  for (let i = 0; i < UNDERWATER_JELLIES.length; i += 1) {
    const spec = UNDERWATER_JELLIES[i];
    const jx = w * spec.rx + (i === 0 ? Math.sin(t * spec.fx) : Math.cos(t * spec.fx)) * spec.dx;
    const jy = h * spec.ry + Math.sin(t * spec.fy + spec.phase) * spec.dy;
    const pulse = Math.sin(t * 1.3 + spec.phase);
    const r = 9.5 * spec.s * (1 + 0.06 * pulse);

    const aura = ctx.createRadialGradient(jx, jy, 1, jx, jy, r * 2.3);
    aura.addColorStop(0, 'rgba(202, 166, 255, 0.36)');
    aura.addColorStop(0.48, 'rgba(84, 224, 238, 0.16)');
    aura.addColorStop(1, 'rgba(6, 20, 30, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(jx, jy, r * 2.3, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(176, 232, 252, 0.46)';
    ctx.lineWidth = 0.8 * spec.s;
    for (let k = -1.5; k <= 1.5; k += 1) {
      const tx = jx + k * 2.4 * spec.s;
      const sway = Math.sin(t * 1.7 + k + spec.phase) * 2.6 * spec.s;
      ctx.beginPath();
      ctx.moveTo(tx, jy + 1.5 * spec.s);
      ctx.quadraticCurveTo(tx + sway, jy + 10 * spec.s, tx - sway * 0.6, jy + 19 * spec.s);
      ctx.stroke();
    }

    const bellGrad = ctx.createRadialGradient(jx, jy - r * 0.35, 0.8, jx, jy, r * 1.15);
    bellGrad.addColorStop(0, 'rgba(238, 218, 255, 0.92)');
    bellGrad.addColorStop(0.58, 'rgba(172, 128, 248, 0.68)');
    bellGrad.addColorStop(1, 'rgba(84, 224, 238, 0.56)');
    ctx.fillStyle = bellGrad;
    ctx.beginPath();
    ctx.moveTo(jx - r, jy + 1.5 * spec.s);
    ctx.bezierCurveTo(jx - r, jy - r * 1.15, jx + r, jy - r * 1.15, jx + r, jy + 1.5 * spec.s);
    ctx.quadraticCurveTo(jx, jy + 3.2 * spec.s, jx - r, jy + 1.5 * spec.s);
    ctx.closePath();
    ctx.fill();
  }

  // Two slender swaying emerald kelp fronds framing outer edges
  const kelpSw = Math.sin(t * 0.85) * 3.2;
  ctx.strokeStyle = 'rgba(42, 168, 128, 0.56)';
  ctx.lineWidth = 2.0;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(11, h);
  ctx.bezierCurveTo(8 + kelpSw * 0.4, h * 0.78, 16 - kelpSw * 0.5, h * 0.60, 12 + kelpSw, h * 0.42);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(w - 11, h);
  ctx.bezierCurveTo(w - 8 - kelpSw * 0.4, h * 0.80, w - 16 + kelpSw * 0.5, h * 0.62, w - 12 - kelpSw, h * 0.45);
  ctx.stroke();

  // Subtle rising micro-bubbles
  for (let i = 0; i < UNDERWATER_BUBBLES.length; i += 1) {
    const [bx0, by0, br, speed, phase] = UNDERWATER_BUBBLES[i];
    const span = h - 18;
    const by = h - 8 - (((h - 8 - by0) + t * speed) % span);
    const bx = bx0 + Math.sin(t * 1.15 + phase) * 2.2;
    ctx.strokeStyle = 'rgba(168, 242, 248, 0.45)';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(226, 252, 255, 0.65)';
    ctx.beginPath();
    ctx.arc(bx - br * 0.3, by - br * 0.3, Math.max(0.35, br * 0.28), 0, Math.PI * 2);
    ctx.fill();
  }
}

/* ---------- Scene 2: Beach (Static Cache + Dynamic Accents) ---------- */

function drawBeachStatic(ctx, w, h) {
  const horizonY = h * 0.54;

  // Soft eye-comfortable daylight azure-to-coastal-mist sky (zero harsh white glare)
  const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
  sky.addColorStop(0, '#3684C6');
  sky.addColorStop(0.50, '#6AB5DC');
  sky.addColorStop(1, '#BCDDE4');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, horizonY + 1);

  // Luminous high zenith sun with delicate warm champagne-gold halo
  const sunX = w * 0.67;
  const sunY = h * 0.19;
  const sunHalo = ctx.createRadialGradient(sunX, sunY, 3, sunX, sunY, 48);
  sunHalo.addColorStop(0, 'rgba(250, 240, 198, 0.78)');
  sunHalo.addColorStop(0.30, 'rgba(246, 228, 166, 0.36)');
  sunHalo.addColorStop(0.68, 'rgba(220, 232, 226, 0.10)');
  sunHalo.addColorStop(1, 'rgba(130, 196, 228, 0)');
  ctx.fillStyle = sunHalo;
  ctx.beginPath();
  ctx.arc(sunX, sunY, 48, 0, Math.PI * 2);
  ctx.fill();

  const sunDisc = ctx.createRadialGradient(sunX, sunY, 1, sunX, sunY, 7.6);
  sunDisc.addColorStop(0, '#F8EFCA');
  sunDisc.addColorStop(0.75, '#F3E3AD');
  sunDisc.addColorStop(1, 'rgba(243, 227, 173, 0.15)');
  ctx.fillStyle = sunDisc;
  ctx.beginPath();
  ctx.arc(sunX, sunY, 7.6, 0, Math.PI * 2);
  ctx.fill();

  // Distant tropical island silhouette on left horizon veiled in coastal mist
  const islGrad = ctx.createLinearGradient(0, h * 0.39, 0, horizonY);
  islGrad.addColorStop(0, '#3C8B6C');
  islGrad.addColorStop(0.65, '#4F9A7C');
  islGrad.addColorStop(1, '#92C2B6');
  ctx.fillStyle = islGrad;
  ctx.beginPath();
  ctx.moveTo(w * 0.04, horizonY + 1);
  ctx.quadraticCurveTo(w * 0.16, h * 0.38, w * 0.25, h * 0.47);
  ctx.quadraticCurveTo(w * 0.30, h * 0.44, w * 0.37, horizonY + 1);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(224, 212, 178, 0.72)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(w * 0.06, horizonY + 0.3);
  ctx.lineTo(w * 0.36, horizonY + 0.3);
  ctx.stroke();

  // Vivid sapphire-to-turquoise-to-emerald lagoon
  const sea = ctx.createLinearGradient(0, horizonY, 0, h * 0.84);
  sea.addColorStop(0, '#1B6DA8');
  sea.addColorStop(0.38, '#1D9CB8');
  sea.addColorStop(0.76, '#30C2BA');
  sea.addColorStop(1, '#5CD3C5');
  ctx.fillStyle = sea;
  ctx.fillRect(0, horizonY, w, h * 0.32);

  // Curved warm linen shoreline sand
  const sandGrad = ctx.createLinearGradient(0, h * 0.74, 0, h);
  sandGrad.addColorStop(0, '#BEA987');
  sandGrad.addColorStop(0.24, '#DFCCA6');
  sandGrad.addColorStop(1, '#CEB584');
  ctx.fillStyle = sandGrad;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.77);
  ctx.bezierCurveTo(w * 0.30, h * 0.72, w * 0.68, h * 0.84, w, h * 0.77);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  // Left curved palm trunk anchored cleanly into foreground sand
  const crownLx = 33;
  const crownLy = h * 0.30;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#7A593A';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(9, h * 1.02);
  ctx.quadraticCurveTo(17, h * 0.62, crownLx, crownLy);
  ctx.stroke();

  ctx.strokeStyle = '#A07C54';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(10.2, h * 1.02);
  ctx.quadraticCurveTo(18.2, h * 0.62, crownLx + 0.8, crownLy);
  ctx.stroke();

  drawSubtleAsciiVeil(ctx, w, h, 0.03);
}

function drawBeachCloud(ctx, cx, cy, scale) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  ctx.beginPath();
  ctx.moveTo(-24, 5);
  ctx.bezierCurveTo(-24, -2, -16, -5, -10, -3);
  ctx.bezierCurveTo(-6, -12, 8, -13, 13, -4);
  ctx.bezierCurveTo(20, -5, 25, 0, 24, 5);
  ctx.closePath();

  const cGrad = ctx.createLinearGradient(0, -12, 0, 6);
  cGrad.addColorStop(0, 'rgba(240, 244, 242, 0.88)');
  cGrad.addColorStop(0.68, 'rgba(226, 235, 236, 0.76)');
  cGrad.addColorStop(1, 'rgba(182, 210, 222, 0.52)');
  ctx.fillStyle = cGrad;
  ctx.fill();
  ctx.restore();
}

function drawBeachDynamic(ctx, w, h, t) {
  const horizonY = h * 0.54;
  const sunX = w * 0.67;

  // Airy sculpted coastal cumulus clouds drifting gently
  const drift = Math.sin(t * 0.35) * 4.5;
  drawBeachCloud(ctx, w * 0.32 + drift, h * 0.24, 0.92);
  drawBeachCloud(ctx, w * 0.49 - drift * 0.6, h * 0.33, 0.56);

  // Two distant soaring coastal seagulls
  ctx.strokeStyle = 'rgba(34, 72, 102, 0.54)';
  ctx.lineWidth = 0.95;
  ctx.lineCap = 'round';
  for (let g = 0; g < 2; g += 1) {
    const gx = w * (0.46 + g * 0.10) + Math.sin(t * 0.55 + g * 2) * 3;
    const gy = h * (0.16 + g * 0.05) + Math.cos(t * 0.9 + g) * 1;
    const wingY = Math.sin(t * 3.2 + g * 2.1) * 1.1;
    const span = 4.2 - g * 0.9;
    ctx.beginPath();
    ctx.moveTo(gx - span, gy + wingY);
    ctx.quadraticCurveTo(gx - span * 0.45, gy - 1.9, gx, gy + 0.4);
    ctx.quadraticCurveTo(gx + span * 0.45, gy - 1.9, gx + span, gy + wingY);
    ctx.stroke();
  }

  // Delicate sun reflection glint across the turquoise lagoon
  for (let row = 0; row < 6; row += 1) {
    const ry = horizonY + 4 + row * 4.6;
    const rw = 18 - row * 1.8 + Math.sin(t * 2.0 + row * 1.1) * 2.6;
    const alpha = (0.56 - row * 0.075).toFixed(2);
    ctx.fillStyle = `rgba(246, 236, 196, ${alpha})`;
    ctx.fillRect(sunX - rw * 0.5 + Math.sin(t + row) * 1.2, ry, rw, 1.3);
  }

  // Crisp white sailboat gliding gently across the right lagoon
  const boatX = w * 0.76 + Math.sin(t * 0.45) * 3.2;
  const boatY = horizonY + 5.5 + Math.sin(t * 1.4) * 0.55;
  ctx.fillStyle = 'rgba(232, 240, 238, 0.24)';
  ctx.fillRect(boatX - 5.5, boatY + 1.5, 11.5, 1.2);
  ctx.fillStyle = '#EFF1EB';
  ctx.beginPath();
  ctx.moveTo(boatX + 0.4, boatY - 14.5);
  ctx.lineTo(boatX + 7.2, boatY - 2.2);
  ctx.lineTo(boatX + 0.4, boatY - 2.2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#DCE6E8';
  ctx.beginPath();
  ctx.moveTo(boatX - 0.6, boatY - 11.5);
  ctx.lineTo(boatX - 5.2, boatY - 2.4);
  ctx.lineTo(boatX - 0.6, boatY - 2.4);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#1E4C72';
  ctx.beginPath();
  ctx.moveTo(boatX - 6.2, boatY - 1.5);
  ctx.lineTo(boatX + 7.2, boatY - 1.5);
  ctx.lineTo(boatX + 5.0, boatY + 1.4);
  ctx.lineTo(boatX - 4.4, boatY + 1.4);
  ctx.closePath();
  ctx.fill();

  // Frothy dual-ribbon pearl-cream surf foam breathing gently along shoreline
  const waveShift = Math.sin(t * 1.15) * 1.8;
  ctx.strokeStyle = 'rgba(238, 243, 241, 0.46)';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.755 + waveShift * 0.5);
  ctx.bezierCurveTo(w * 0.30, h * 0.705 - waveShift * 0.4, w * 0.68, h * 0.825 + waveShift * 0.4, w, h * 0.755 - waveShift * 0.3);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(242, 246, 244, 0.88)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.772 + waveShift * 0.35);
  ctx.bezierCurveTo(w * 0.30, h * 0.722 - waveShift * 0.35, w * 0.68, h * 0.842 + waveShift * 0.35, w, h * 0.772 - waveShift * 0.25);
  ctx.stroke();

  // Graceful swaying flanking palm fronds
  const sway = Math.sin(t * 0.9) * 1.6;
  const crownLx = 33;
  const crownLy = h * 0.30;
  ctx.lineCap = 'round';
  for (let i = 0; i < BEACH_LEFT_FRONDS.length; i += 1) {
    const [ang, len, color] = BEACH_LEFT_FRONDS[i];
    const a = ang + sway * 0.025;
    const midX = crownLx + Math.cos(a) * len * 0.56;
    const midY = crownLy + Math.sin(a) * len * 0.44 - 3.5;
    const endX = crownLx + Math.cos(a) * len;
    const endY = crownLy + Math.sin(a) * len * 0.72 + 5.5;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(crownLx, crownLy);
    ctx.quadraticCurveTo(midX, midY, endX, endY);
    ctx.stroke();
  }

  const crownRx = w - 2;
  const crownRy = h * 0.24;
  for (let i = 0; i < BEACH_RIGHT_FRONDS.length; i += 1) {
    const [ang, len, color] = BEACH_RIGHT_FRONDS[i];
    const a = ang - sway * 0.025;
    const midX = crownRx + Math.cos(a) * len * 0.55;
    const midY = crownRy + Math.sin(a) * len * 0.36 - 2.5;
    const endX = crownRx + Math.cos(a) * len;
    const endY = crownRy + Math.sin(a) * len * 0.65 + 4.5;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(crownRx, crownRy);
    ctx.quadraticCurveTo(midX, midY, endX, endY);
    ctx.stroke();
  }
}

/* ---------- Scene 3: Milky Way (Static Cache + Dynamic Accents) ---------- */

function drawMilkyWayStatic(ctx, w, h) {
  // Deep obsidian alpine night sky
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#03040A');
  sky.addColorStop(0.52, '#080C1B');
  sky.addColorStop(0.80, '#0F1730');
  sky.addColorStop(1, '#070A16');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Sweeping diagonal golden-iris Milky Way band with sculpted dark dust lane
  ctx.save();
  ctx.translate(w * 0.53, h * 0.38);
  ctx.rotate(-0.46);

  const outerBand = ctx.createRadialGradient(8, 0, 6, 8, 0, w * 0.62);
  outerBand.addColorStop(0, 'rgba(154, 130, 242, 0.32)');
  outerBand.addColorStop(0.45, 'rgba(176, 108, 212, 0.18)');
  outerBand.addColorStop(0.75, 'rgba(66, 146, 224, 0.10)');
  outerBand.addColorStop(1, 'rgba(5, 7, 16, 0)');
  ctx.save();
  ctx.scale(1.15, 0.36);
  ctx.fillStyle = outerBand;
  ctx.beginPath();
  ctx.arc(8, 0, w * 0.62, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const coreGrad = ctx.createRadialGradient(18, 0, 2, 18, 0, 48);
  coreGrad.addColorStop(0, 'rgba(248, 220, 162, 0.62)');
  coreGrad.addColorStop(0.42, 'rgba(184, 152, 246, 0.28)');
  coreGrad.addColorStop(1, 'rgba(8, 11, 24, 0)');
  ctx.save();
  ctx.scale(1.25, 0.52);
  ctx.fillStyle = coreGrad;
  ctx.beginPath();
  ctx.arc(16, 0, 48, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const riftGrad = ctx.createLinearGradient(-w * 0.52, 0, w * 0.52, 0);
  riftGrad.addColorStop(0, 'rgba(5, 6, 14, 0)');
  riftGrad.addColorStop(0.22, 'rgba(5, 6, 14, 0.62)');
  riftGrad.addColorStop(0.55, 'rgba(5, 6, 14, 0.74)');
  riftGrad.addColorStop(0.84, 'rgba(5, 6, 14, 0.54)');
  riftGrad.addColorStop(1, 'rgba(5, 6, 14, 0)');
  ctx.fillStyle = riftGrad;
  ctx.beginPath();
  ctx.moveTo(-w * 0.52, 0);
  ctx.quadraticCurveTo(-w * 0.10, -4.6, w * 0.52, -0.5);
  ctx.quadraticCurveTo(w * 0.12, 4.4, -w * 0.52, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Delicate crescent moon in upper-left sky (true dual-arc crescent)
  const moonX = w * 0.18;
  const moonY = h * 0.20;
  const moonHalo = ctx.createRadialGradient(moonX, moonY, 1.5, moonX, moonY, 19);
  moonHalo.addColorStop(0, 'rgba(154, 180, 248, 0.26)');
  moonHalo.addColorStop(0.55, 'rgba(116, 140, 224, 0.08)');
  moonHalo.addColorStop(1, 'rgba(6, 8, 20, 0)');
  ctx.fillStyle = moonHalo;
  ctx.beginPath();
  ctx.arc(moonX, moonY, 19, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(moonX, moonY);
  ctx.rotate(0.38);
  const rOuter = 5.0;
  const rInner = 5.1;
  const dOffset = 2.1;
  const ix = (rOuter * rOuter - rInner * rInner + dOffset * dOffset) / (2 * dOffset);
  const iy = Math.sqrt(Math.max(0, rOuter * rOuter - ix * ix));
  const aOuter = Math.atan2(iy, ix);
  const aInner = Math.atan2(iy, ix - dOffset);
  ctx.fillStyle = '#F7F2E2';
  ctx.beginPath();
  ctx.arc(0, 0, rOuter, -aOuter, aOuter, true);
  ctx.arc(dOffset, 0, rInner, aInner, -aInner, false);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Calm background starfield baked into static layer
  for (let i = 0; i < MILKYWAY_STATIC_STARS.length; i += 1) {
    const [sx, sy, col, rad, alpha] = MILKYWAY_STATIC_STARS[i];
    ctx.globalAlpha = alpha;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(sx, sy, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Far moonlit alpine mountain ridge
  ctx.fillStyle = '#111834';
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.64);
  ctx.lineTo(w * 0.15, h * 0.53);
  ctx.lineTo(w * 0.30, h * 0.67);
  ctx.lineTo(w * 0.44, h * 0.62);
  ctx.lineTo(w * 0.56, h * 0.68);
  ctx.lineTo(w * 0.71, h * 0.52);
  ctx.lineTo(w * 0.85, h * 0.61);
  ctx.lineTo(w, h * 0.55);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(164, 182, 240, 0.24)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.64);
  ctx.lineTo(w * 0.15, h * 0.53);
  ctx.lineTo(w * 0.30, h * 0.67);
  ctx.moveTo(w * 0.56, h * 0.68);
  ctx.lineTo(w * 0.71, h * 0.52);
  ctx.lineTo(w * 0.85, h * 0.61);
  ctx.stroke();

  // Tranquil mountain lake (tarn) sitting in the valley basin
  const lakeY = h * 0.75;
  const lakeGrad = ctx.createLinearGradient(0, lakeY, 0, h);
  lakeGrad.addColorStop(0, '#101836');
  lakeGrad.addColorStop(0.50, '#0A1026');
  lakeGrad.addColorStop(1, '#060916');
  ctx.fillStyle = lakeGrad;
  ctx.fillRect(0, lakeY, w, h - lakeY);

  const reflGrad = ctx.createRadialGradient(w * 0.54, h * 0.86, 2, w * 0.54, h * 0.86, 46);
  reflGrad.addColorStop(0, 'rgba(196, 174, 242, 0.20)');
  reflGrad.addColorStop(0.55, 'rgba(128, 120, 218, 0.10)');
  reflGrad.addColorStop(1, 'rgba(8, 11, 24, 0)');
  ctx.fillStyle = reflGrad;
  ctx.fillRect(w * 0.28, lakeY, w * 0.50, h - lakeY);

  // Foreground dark alpine V-canyon flanks framing the lake
  ctx.fillStyle = '#070A16';
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.65);
  ctx.lineTo(w * 0.22, h * 0.72);
  ctx.lineTo(w * 0.38, lakeY);
  ctx.lineTo(w * 0.24, h);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(w, h);
  ctx.lineTo(w, h * 0.64);
  ctx.lineTo(w * 0.78, h * 0.72);
  ctx.lineTo(w * 0.64, lakeY);
  ctx.lineTo(w * 0.78, h);
  ctx.closePath();
  ctx.fill();

  // Crisp layered alpine pine silhouettes along both slopes
  ctx.fillStyle = '#04060E';
  const drawPine = (px, py, ph, pw) => {
    ctx.beginPath();
    ctx.moveTo(px, py - ph);
    ctx.lineTo(px + pw * 0.45, py - ph * 0.46);
    ctx.lineTo(px + pw * 0.26, py - ph * 0.46);
    ctx.lineTo(px + pw * 0.62, py);
    ctx.lineTo(px - pw * 0.62, py);
    ctx.lineTo(px - pw * 0.26, py - ph * 0.46);
    ctx.lineTo(px - pw * 0.45, py - ph * 0.46);
    ctx.closePath();
    ctx.fill();
  };
  for (let i = 0; i < ALPINE_PINES_LEFT.length; i += 1) {
    const [px, py, ph, pw] = ALPINE_PINES_LEFT[i];
    drawPine(px, py, ph, pw);
  }
  for (let i = 0; i < ALPINE_PINES_RIGHT.length; i += 1) {
    const [px, py, ph, pw] = ALPINE_PINES_RIGHT[i];
    drawPine(px, py, ph, pw);
  }

  // Crisp glowing A-frame stargazer tent on left shoreline ledge
  const tentX = w * 0.285;
  const tentY = lakeY + 0.5;
  const tentGrad = ctx.createLinearGradient(tentX, tentY - 9, tentX, tentY);
  tentGrad.addColorStop(0, '#F5A64A');
  tentGrad.addColorStop(0.65, '#FFE099');
  tentGrad.addColorStop(1, '#F6B65C');
  ctx.fillStyle = tentGrad;
  ctx.beginPath();
  ctx.moveTo(tentX, tentY - 9.2);
  ctx.lineTo(tentX + 6.4, tentY);
  ctx.lineTo(tentX - 6.4, tentY);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(42, 22, 10, 0.42)';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(tentX, tentY - 9.0);
  ctx.lineTo(tentX, tentY);
  ctx.stroke();

  drawSubtleAsciiVeil(ctx, w, h, 0.04);
}

function drawMilkyWayDynamic(ctx, w, h, t) {
  // Whisper of right-sky aurora borealis cleanly above distant peaks
  for (let c = 0; c < 3; c += 1) {
    const ax = w * (0.71 + c * 0.085) + Math.sin(t * 0.45 + c * 1.6) * 3.5;
    const ayTop = h * (0.16 + c * 0.03);
    const ayBot = h * (0.48 + c * 0.015);
    const aGrad = ctx.createLinearGradient(ax, ayBot, ax + 6, ayTop);
    aGrad.addColorStop(0, 'rgba(42, 224, 184, 0)');
    aGrad.addColorStop(0.32, 'rgba(46, 224, 184, 0.22)');
    aGrad.addColorStop(0.72, 'rgba(132, 114, 244, 0.12)');
    aGrad.addColorStop(1, 'rgba(132, 114, 244, 0)');
    ctx.fillStyle = aGrad;
    ctx.beginPath();
    ctx.moveTo(ax - 7, ayBot);
    ctx.quadraticCurveTo(ax + Math.sin(t * 0.6 + c) * 4, (ayTop + ayBot) * 0.5, ax + 3, ayTop);
    ctx.lineTo(ax + 12, ayTop + 4);
    ctx.quadraticCurveTo(ax + 8 + Math.sin(t * 0.6 + c) * 4, (ayTop + ayBot) * 0.5, ax + 5, ayBot);
    ctx.closePath();
    ctx.fill();
  }

  // Hero twinkling pinpoint stars
  for (let i = 0; i < MILKYWAY_TWINKLE_STARS.length; i += 1) {
    const [sx, sy, col, rad, phase] = MILKYWAY_TWINKLE_STARS[i];
    const alpha = 0.48 + 0.52 * Math.sin(t * 1.45 + phase);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(sx, sy, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Quiet periodic shooting star in upper-right sky
  const meteorPhase = (t * 0.14) % 1;
  if (meteorPhase < 0.18) {
    const u = meteorPhase / 0.18;
    const headX = w * 0.88 - u * 44;
    const headY = h * 0.12 + u * 18;
    const tailX = headX + 14;
    const tailY = headY - 5.8;
    const mAlpha = Math.sin(u * Math.PI) * 0.72;
    const mGrad = ctx.createLinearGradient(headX, headY, tailX, tailY);
    mGrad.addColorStop(0, `rgba(240, 246, 255, ${mAlpha.toFixed(3)})`);
    mGrad.addColorStop(1, 'rgba(180, 204, 255, 0)');
    ctx.strokeStyle = mGrad;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(headX, headY);
    ctx.lineTo(tailX, tailY);
    ctx.stroke();
  }

  // Flickering campfire glow + shimmering reflections in the tranquil mountain lake
  const lakeY = h * 0.75;
  const flicker = 0.88 + 0.12 * Math.sin(t * 6.4) * Math.cos(t * 3.7);
  const tentX = w * 0.285;
  const fireX = w * 0.345;
  const fireY = lakeY + 1.5;

  const campHalo = ctx.createRadialGradient(fireX - 4, fireY - 2, 1, fireX - 4, fireY - 2, 24);
  campHalo.addColorStop(0, `rgba(255, 178, 86, ${(0.34 * flicker).toFixed(3)})`);
  campHalo.addColorStop(0.55, `rgba(232, 108, 42, ${(0.14 * flicker).toFixed(3)})`);
  campHalo.addColorStop(1, 'rgba(8, 10, 20, 0)');
  ctx.fillStyle = campHalo;
  ctx.beginPath();
  ctx.arc(fireX - 4, fireY - 2, 24, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = `rgba(255, 226, 152, ${(0.95 * flicker).toFixed(3)})`;
  ctx.beginPath();
  ctx.arc(fireX, fireY - 1.2, 1.55, 0, Math.PI * 2);
  ctx.fill();

  for (let row = 0; row < 6; row += 1) {
    const ry = lakeY + 3.5 + row * 4.4;
    const wave = Math.sin(t * 2.4 + row * 1.3) * 1.4;
    const rw = (9.5 - row * 1.1) * flicker;
    const alpha = (0.48 - row * 0.065) * flicker;
    ctx.fillStyle = `rgba(252, 166, 78, ${Math.max(0.06, alpha).toFixed(3)})`;
    ctx.fillRect(fireX - rw * 0.55 + wave, ry, rw, 1.35);
    if (row < 4) {
      ctx.fillStyle = `rgba(248, 194, 112, ${(alpha * 0.55).toFixed(3)})`;
      ctx.fillRect(tentX - 3.6 - wave * 0.5, ry + 1.1, 7.2 - row * 0.8, 1.0);
    }
  }
}

/* ---------- Scene 4: Jade Dragon (Misty Daylight Mountains, Village, Bridges, Stairs & Mythic Dragon) ---------- */

function drawSoftCloudPuff(ctx, cx, cy, rx, ry, r, g, b, alpha) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / rx);
  const grad = ctx.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
  grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`);
  grad.addColorStop(0.54, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.48).toFixed(3)})`);
  grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawChineseHouse(ctx, cx, baseY, bw, bh, tiers = 1) {
  const halfW = bw * 0.5;

  // Carved stone terrace plinth rooted into mountain rock
  ctx.fillStyle = '#2B4B43';
  ctx.fillRect(cx - halfW - 1.6, baseY - 0.8, bw + 3.2, 2.8);
  ctx.fillStyle = 'rgba(218, 232, 225, 0.52)';
  ctx.fillRect(cx - halfW - 1.6, baseY - 1.0, bw + 3.2, 0.65);

  // Warm stone/plaster walls (lit left face, shaded right face)
  const wallTop = baseY - bh;
  ctx.fillStyle = '#E5DCC6';
  ctx.fillRect(cx - halfW, wallTop, bw * 0.60, bh);
  ctx.fillStyle = '#BFB498';
  ctx.fillRect(cx + halfW - bw * 0.40, wallTop, bw * 0.40, bh);

  // Dark timber corner columns & eave beam
  ctx.fillStyle = '#24322E';
  ctx.fillRect(cx - halfW + 0.5, wallTop, 0.8, bh);
  ctx.fillRect(cx + halfW - 1.3, wallTop, 0.8, bh);
  ctx.fillRect(cx - halfW, wallTop, bw, 0.9);

  // Cozy warm amber lantern window glow
  const glowX = cx - bw * 0.08;
  const glowY = wallTop + bh * 0.56;
  const lanternHalo = ctx.createRadialGradient(glowX, glowY, 0.2, glowX, glowY, 3.6);
  lanternHalo.addColorStop(0, 'rgba(255, 206, 108, 0.72)');
  lanternHalo.addColorStop(0.55, 'rgba(244, 168, 64, 0.22)');
  lanternHalo.addColorStop(1, 'rgba(244, 168, 64, 0)');
  ctx.fillStyle = lanternHalo;
  ctx.beginPath();
  ctx.arc(glowX, glowY, 3.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFCE70';
  ctx.fillRect(glowX - 0.95, glowY - 0.85, 1.9, 1.7);

  // Graceful upturned dark charcoal-slate pagoda roof (concave swept eaves)
  const drawTierRoof = (ry, rw, rh) => {
    const hw = rw * 0.5;
    ctx.fillStyle = '#192B29';
    ctx.beginPath();
    ctx.moveTo(cx - hw - 2.8, ry - 0.9);
    ctx.quadraticCurveTo(cx - hw * 0.58, ry + 0.65, cx - hw * 0.24, ry - rh);
    ctx.lineTo(cx + hw * 0.24, ry - rh);
    ctx.quadraticCurveTo(cx + hw * 0.58, ry + 0.65, cx + hw + 2.8, ry - 0.9);
    ctx.quadraticCurveTo(cx, ry + 1.15, cx - hw - 2.8, ry - 0.9);
    ctx.closePath();
    ctx.fill();

    // Subtle cool silver-slate roof ridge highlight
    ctx.strokeStyle = 'rgba(204, 224, 218, 0.58)';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(cx - hw * 0.26, ry - rh + 0.2);
    ctx.lineTo(cx + hw * 0.26, ry - rh + 0.2);
    ctx.stroke();
  };

  drawTierRoof(wallTop + 0.6, bw, Math.max(2.6, bh * 0.48));

  if (tiers >= 2) {
    const upperW = bw * 0.68;
    const upperH = bh * 0.62;
    const upperTop = wallTop - bh * 0.36 - upperH;
    ctx.fillStyle = '#5B2E26';
    ctx.fillRect(cx - upperW * 0.44, upperTop, upperW * 0.88, upperH);
    ctx.fillStyle = '#FFD47C';
    ctx.fillRect(cx - 0.9, upperTop + upperH * 0.36, 1.8, 1.6);
    drawTierRoof(upperTop + 0.5, upperW + 1.4, 3.1);

    // Delicate gilded spire finial
    ctx.strokeStyle = '#DFAD42';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(cx, upperTop - 2.4);
    ctx.lineTo(cx, upperTop - 5.2);
    ctx.stroke();
  }
}

function drawStoneStairPath(ctx, points) {
  if (points.length < 2) return;

  // Carved stone mountain path bed anchored tightly to cliffside
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(14, 38, 33, 0.62)';
  ctx.lineWidth = 2.9;
  ctx.beginPath();
  for (let i = 0; i < points.length; i += 1) {
    const [px, py] = points[i];
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  ctx.strokeStyle = 'rgba(176, 198, 190, 0.42)';
  ctx.lineWidth = 1.65;
  ctx.stroke();

  // Crisp repeating horizontal limestone stair treads & shadowed risers
  for (let seg = 0; seg < points.length - 1; seg += 1) {
    const [x0, y0] = points[seg];
    const [x1, y1] = points[seg + 1];
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(3, Math.floor(dist / 2.05));
    for (let k = 0; k <= steps; k += 1) {
      const f = k / steps;
      const sx = x0 + (x1 - x0) * f;
      const sy = y0 + (y1 - y0) * f;
      ctx.fillStyle = 'rgba(12, 34, 29, 0.68)';
      ctx.fillRect(sx - 1.3, sy + 0.3, 2.6, 0.7);
      ctx.fillStyle = 'rgba(226, 237, 231, 0.90)';
      ctx.fillRect(sx - 1.25, sy - 0.45, 2.5, 0.78);
    }
  }
  ctx.restore();
}

function drawMountainBridge(ctx, x0, y0, x1, y1, archLift) {
  const midX = (x0 + x1) * 0.5;
  const midY = (y0 + y1) * 0.5 - archLift;

  ctx.save();
  ctx.lineCap = 'round';

  // Sculpted stone arch masonry underside
  ctx.strokeStyle = '#1D3B35';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(x0, y0 + 1.6);
  ctx.quadraticCurveTo(midX, midY + 1.5, x1, y1 + 1.6);
  ctx.stroke();

  // Sunlit pale-stone bridge walkway deck
  ctx.strokeStyle = '#DCE8E2';
  ctx.lineWidth = 1.45;
  ctx.beginPath();
  ctx.moveTo(x0, y0 + 0.35);
  ctx.quadraticCurveTo(midX, midY + 0.25, x1, y1 + 0.35);
  ctx.stroke();

  // Dark timber top railing + vertical balusters
  ctx.strokeStyle = '#1B2E2B';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(x0, y0 - 1.9);
  ctx.quadraticCurveTo(midX, midY - 2.0, x1, y1 - 1.9);
  const posts = 6;
  for (let i = 0; i <= posts; i += 1) {
    const u = i / posts;
    const inv = 1 - u;
    const bx = inv * inv * x0 + 2 * inv * u * midX + u * u * x1;
    const by = inv * inv * y0 + 2 * inv * u * midY + u * u * y1;
    ctx.moveTo(bx, by + 0.35);
    ctx.lineTo(bx, by - 2.1);
  }
  ctx.stroke();

  // Tiny warm amber gateway lantern glints
  ctx.fillStyle = '#FFCE72';
  ctx.beginPath();
  ctx.arc(x0 + 1.1, y0 - 2.2, 0.95, 0, Math.PI * 2);
  ctx.arc(x1 - 1.1, y1 - 2.2, 0.95, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawDragonStatic(ctx, w, h) {
  // Bright luminous overcast silver-celadon daylight sky (zero sun or moon disc)
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#7EA9A2');
  sky.addColorStop(0.32, '#A7C8C1');
  sky.addColorStop(0.66, '#CEE1DB');
  sky.addColorStop(0.88, '#E4F0EC');
  sky.addColorStop(1, '#DAEAE5');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Silky radial-gradient high overcast cloud veils (zero hard-edged ovals)
  drawSoftCloudPuff(ctx, w * 0.22, h * 0.14, 72, 16, 245, 252, 249, 0.44);
  drawSoftCloudPuff(ctx, w * 0.76, h * 0.17, 78, 17, 244, 251, 248, 0.40);
  drawSoftCloudPuff(ctx, w * 0.48, h * 0.27, 94, 18, 240, 249, 246, 0.34);

  // Far atmospheric Guilin karst ranges dissolving softly into mountain mist
  const farGrad = ctx.createLinearGradient(0, h * 0.22, 0, h * 0.88);
  farGrad.addColorStop(0, '#80A8A0');
  farGrad.addColorStop(0.55, '#9EC0B9');
  farGrad.addColorStop(1, '#D5E6E1');
  ctx.fillStyle = farGrad;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.44);
  ctx.lineTo(w * 0.06, h * 0.28);
  ctx.lineTo(w * 0.12, h * 0.41);
  ctx.lineTo(w * 0.22, h * 0.25);
  ctx.lineTo(w * 0.31, h * 0.44);
  ctx.lineTo(w * 0.36, h * 0.37);
  ctx.lineTo(w * 0.43, h * 0.56);
  ctx.lineTo(w * 0.64, h * 0.54);
  ctx.lineTo(w * 0.71, h * 0.34);
  ctx.lineTo(w * 0.79, h * 0.23);
  ctx.lineTo(w * 0.87, h * 0.40);
  ctx.lineTo(w * 0.94, h * 0.27);
  ctx.lineTo(w, h * 0.40);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  // Deep dreamy valley mist bank separating far and midground mountain ranges
  const farMist = ctx.createLinearGradient(0, h * 0.42, 0, h * 0.88);
  farMist.addColorStop(0, 'rgba(238, 248, 245, 0)');
  farMist.addColorStop(0.45, 'rgba(238, 248, 245, 0.58)');
  farMist.addColorStop(1, 'rgba(226, 240, 236, 0.42)');
  ctx.fillStyle = farMist;
  ctx.fillRect(0, h * 0.42, w, h * 0.46);

  // Midground terraced karst mountain shoulders supporting left & right villages solidly
  const midGrad = ctx.createLinearGradient(0, h * 0.34, 0, h);
  midGrad.addColorStop(0, '#39665B');
  midGrad.addColorStop(0.52, '#4F7B71');
  midGrad.addColorStop(0.84, '#88ACA4');
  midGrad.addColorStop(1, '#CCE0DA');
  ctx.fillStyle = midGrad;

  // Broad terraced left village mountain (solidly under every house & staircase)
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.42);
  ctx.lineTo(w * 0.06, h * 0.36);
  ctx.lineTo(w * 0.13, h * 0.46);
  ctx.lineTo(w * 0.21, h * 0.43);
  ctx.lineTo(w * 0.25, h * 0.60);
  ctx.lineTo(w * 0.26, h * 0.68);
  ctx.lineTo(w * 0.31, h * 0.82);
  ctx.lineTo(w * 0.36, h);
  ctx.closePath();
  ctx.fill();

  // Broad terraced right village mountain (solidly under every house & staircase)
  ctx.beginPath();
  ctx.moveTo(w, h);
  ctx.lineTo(w, h * 0.39);
  ctx.lineTo(w * 0.93, h * 0.33);
  ctx.lineTo(w * 0.86, h * 0.45);
  ctx.lineTo(w * 0.79, h * 0.41);
  ctx.lineTo(w * 0.75, h * 0.59);
  ctx.lineTo(w * 0.74, h * 0.68);
  ctx.lineTo(w * 0.69, h * 0.83);
  ctx.lineTo(w * 0.64, h);
  ctx.closePath();
  ctx.fill();

  // Cliff facets, rock strata & mossy benches on flanking mountains
  ctx.strokeStyle = 'rgba(13, 36, 31, 0.34)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(w * 0.07, h * 0.41);
  ctx.lineTo(w * 0.12, h * 0.68);
  ctx.moveTo(w * 0.19, h * 0.47);
  ctx.lineTo(w * 0.22, h * 0.74);
  ctx.moveTo(w * 0.88, h * 0.40);
  ctx.lineTo(w * 0.82, h * 0.68);
  ctx.moveTo(w * 0.79, h * 0.45);
  ctx.lineTo(w * 0.76, h * 0.74);
  ctx.stroke();

  // Slender silver waterfall tucked cleanly inside right cliff gorge (below ridge crest)
  const wfRight = ctx.createLinearGradient(0, h * 0.50, 0, h * 0.76);
  wfRight.addColorStop(0, 'rgba(238, 251, 248, 0.76)');
  wfRight.addColorStop(1, 'rgba(238, 251, 248, 0.06)');
  ctx.strokeStyle = wfRight;
  ctx.lineWidth = 1.45;
  ctx.beginPath();
  ctx.moveTo(w * 0.85, h * 0.50);
  ctx.quadraticCurveTo(w * 0.845, h * 0.63, w * 0.855, h * 0.76);
  ctx.stroke();

  // Soft diffused daylight rim highlights along flanking karst crags
  ctx.strokeStyle = 'rgba(232, 246, 242, 0.46)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(w * 0.06, h * 0.36);
  ctx.lineTo(w * 0.13, h * 0.46);
  ctx.moveTo(w * 0.21, h * 0.43);
  ctx.lineTo(w * 0.25, h * 0.60);
  ctx.moveTo(w * 0.79, h * 0.41);
  ctx.lineTo(w * 0.75, h * 0.59);
  ctx.stroke();

  // Left village winding pathways & carved stone steps (100% grounded on mountain slope)
  drawStoneStairPath(ctx, [[16, 75], [25, 80], [34, 86], [49, 89]]);
  drawStoneStairPath(ctx, [[14, 97], [24, 91], [34, 86]]);
  drawStoneStairPath(ctx, [[14, 98], [22, 108], [15, 118], [26, 127]]);

  // Left terraced mountain village cluster (3 traditional Chinese houses)
  drawChineseHouse(ctx, 16, 74, 12.5, 6.4, 1);
  drawChineseHouse(ctx, 35, 86, 13.5, 6.8, 1);
  drawChineseHouse(ctx, 14, 97, 14.5, 7.2, 1);

  // Right village winding pathways & carved stone steps (100% grounded on mountain slope)
  drawStoneStairPath(ctx, [[206, 73], [195, 79], [185, 85], [171, 88]]);
  drawStoneStairPath(ctx, [[208, 96], [196, 90], [186, 85]]);
  drawStoneStairPath(ctx, [[208, 97], [200, 107], [207, 117], [196, 126]]);

  // Right terraced mountain village cluster (3 traditional Chinese houses)
  drawChineseHouse(ctx, 206, 72, 12.5, 6.4, 1);
  drawChineseHouse(ctx, 185, 85, 13.5, 6.8, 1);
  drawChineseHouse(ctx, 208, 96, 14.5, 7.2, 1);

  drawSubtleAsciiVeil(ctx, w, h, 0.025);
}

function drawDragonPeak(ctx, w, h) {
  const cx = w * 0.51;

  // Monumental craggy terraced Huangshan/Zhangjiajie central sacred mountain
  const peakGrad = ctx.createLinearGradient(cx - 52, h * 0.07, cx + 56, h);
  peakGrad.addColorStop(0, '#3C6C60');
  peakGrad.addColorStop(0.26, '#295348');
  peakGrad.addColorStop(0.58, '#1C4038');
  peakGrad.addColorStop(0.84, '#2B554C');
  peakGrad.addColorStop(1, '#58837A');
  ctx.fillStyle = peakGrad;

  ctx.beginPath();
  ctx.moveTo(cx - 66, h);
  ctx.lineTo(cx - 57, h * 0.78);
  ctx.lineTo(cx - 47, h * 0.62);
  ctx.lineTo(cx - 50, h * 0.53);
  ctx.lineTo(cx - 38, h * 0.42);
  ctx.lineTo(cx - 31, h * 0.44);
  ctx.lineTo(cx - 25, h * 0.34);
  ctx.lineTo(cx - 19, h * 0.22);
  ctx.lineTo(cx - 11, h * 0.17);
  ctx.lineTo(cx - 7, h * 0.10);
  ctx.lineTo(cx - 1, h * 0.07);
  ctx.lineTo(cx + 5, h * 0.12);
  ctx.lineTo(cx + 12, h * 0.18);
  ctx.lineTo(cx + 17, h * 0.25);
  ctx.lineTo(cx + 22, h * 0.34);
  ctx.lineTo(cx + 34, h * 0.38);
  ctx.lineTo(cx + 40, h * 0.52);
  ctx.lineTo(cx + 50, h * 0.60);
  ctx.lineTo(cx + 58, h * 0.78);
  ctx.lineTo(cx + 67, h);
  ctx.closePath();
  ctx.fill();

  // Chiseled dark pine-slate shadow cliff face & craggy terraced ledges
  ctx.fillStyle = 'rgba(10, 31, 27, 0.42)';
  ctx.beginPath();
  ctx.moveTo(cx - 1, h * 0.07);
  ctx.lineTo(cx + 5, h * 0.12);
  ctx.lineTo(cx + 12, h * 0.18);
  ctx.lineTo(cx + 17, h * 0.25);
  ctx.lineTo(cx + 22, h * 0.34);
  ctx.lineTo(cx + 34, h * 0.38);
  ctx.lineTo(cx + 40, h * 0.52);
  ctx.lineTo(cx + 50, h * 0.60);
  ctx.lineTo(cx + 58, h * 0.78);
  ctx.lineTo(cx + 67, h);
  ctx.lineTo(cx + 7, h);
  ctx.lineTo(cx + 11, h * 0.64);
  ctx.lineTo(cx + 5, h * 0.34);
  ctx.lineTo(cx + 2, h * 0.17);
  ctx.closePath();
  ctx.fill();

  // Carved vertical rock strata & stepped horizontal cliff shelves
  ctx.strokeStyle = 'rgba(9, 28, 24, 0.36)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(cx - 12, h * 0.21);
  ctx.lineTo(cx - 17, h * 0.48);
  ctx.moveTo(cx - 31, h * 0.46);
  ctx.lineTo(cx - 39, h * 0.75);
  ctx.moveTo(cx + 13, h * 0.24);
  ctx.lineTo(cx + 21, h * 0.56);
  ctx.moveTo(cx + 32, h * 0.43);
  ctx.lineTo(cx + 40, h * 0.74);
  ctx.moveTo(cx - 26, h * 0.37);
  ctx.lineTo(cx - 7, h * 0.36);
  ctx.moveTo(cx + 10, h * 0.41);
  ctx.lineTo(cx + 34, h * 0.40);
  ctx.stroke();

  // Slender silver mountain waterfall tumbling from upper-right rock cleft into mist
  const wfCenter = ctx.createLinearGradient(0, h * 0.38, 0, h * 0.72);
  wfCenter.addColorStop(0, 'rgba(238, 252, 248, 0.80)');
  wfCenter.addColorStop(0.75, 'rgba(218, 244, 238, 0.54)');
  wfCenter.addColorStop(1, 'rgba(218, 244, 238, 0.04)');
  ctx.strokeStyle = wfCenter;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx + 17, h * 0.39);
  ctx.quadraticCurveTo(cx + 16, h * 0.55, cx + 18, h * 0.72);
  ctx.stroke();

  // Lush mossy pine-green ledges tucked into craggy rock benches
  ctx.fillStyle = '#225E46';
  ctx.beginPath();
  ctx.ellipse(cx - 36, h * 0.44, 7.5, 2.3, -0.18, 0, Math.PI * 2);
  ctx.ellipse(cx + 30, h * 0.40, 7.2, 2.2, 0.16, 0, Math.PI * 2);
  ctx.ellipse(cx - 15, h * 0.24, 5.4, 1.8, -0.12, 0, Math.PI * 2);
  ctx.ellipse(cx - 42, h * 0.63, 7.2, 2.2, -0.10, 0, Math.PI * 2);
  ctx.ellipse(cx + 42, h * 0.62, 6.8, 2.1, 0.12, 0, Math.PI * 2);
  ctx.fill();

  // Soft diffused overcast daylight rim along summit and left crags
  ctx.strokeStyle = 'rgba(226, 245, 239, 0.56)';
  ctx.lineWidth = 1.05;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 50, h * 0.53);
  ctx.lineTo(cx - 38, h * 0.42);
  ctx.lineTo(cx - 31, h * 0.44);
  ctx.lineTo(cx - 25, h * 0.34);
  ctx.lineTo(cx - 19, h * 0.22);
  ctx.lineTo(cx - 11, h * 0.17);
  ctx.lineTo(cx - 7, h * 0.10);
  ctx.lineTo(cx - 1, h * 0.07);
  ctx.stroke();

  // Sculpted gnarled Huangshan cliff pines perched on rocky crags
  const drawCliffPine = (px, py, dir) => {
    ctx.strokeStyle = '#122E26';
    ctx.lineWidth = 1.1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px - dir * 1, py + 1.5);
    ctx.quadraticCurveTo(px + dir * 3.5, py - 2.4, px + dir * 7.2, py - 2.6);
    ctx.stroke();
    ctx.fillStyle = '#184E3A';
    ctx.beginPath();
    ctx.ellipse(px + dir * 7.3, py - 3.6, 5.0, 1.65, dir * 0.12, 0, Math.PI * 2);
    ctx.ellipse(px + dir * 2.6, py - 4.6, 3.4, 1.25, -dir * 0.08, 0, Math.PI * 2);
    ctx.fill();
  };
  drawCliffPine(cx - 38, h * 0.42, -1);
  drawCliffPine(cx + 34, h * 0.38, 1);

  // Grand zig-zagging carved stone stairways & switchbacks across the central massif
  drawStoneStairPath(ctx, [[cx - 4, 105], [cx - 20, 97], [cx - 33, 91], [cx - 35, 86]]);
  drawStoneStairPath(ctx, [[cx + 2, 105], [cx + 16, 97], [cx + 28, 90], [cx + 30, 84]]);
  drawStoneStairPath(ctx, [[cx - 30, 85], [cx - 15, 77], [cx + 3, 74], [cx + 20, 79], [cx + 28, 83]]);
  drawStoneStairPath(ctx, [[cx + 3, 74], [cx - 12, 66], [cx - 1, 59], [cx - 19, 53]]);
  drawStoneStairPath(ctx, [[cx - 4, 106], [cx - 13, 116], [cx - 2, 123]]);

  // Iconic 2-tier mountain cliffside pavilion perched on high rock terrace
  drawChineseHouse(ctx, cx - 19, h * 0.37, 12.5, 6.0, 2);

  // Central terraced village houses flanking bridge landings & lower courtyard
  drawChineseHouse(ctx, cx - 31, h * 0.62, 12.5, 6.4, 1);
  drawChineseHouse(ctx, cx + 28, h * 0.60, 12.5, 6.4, 1);
  drawChineseHouse(ctx, cx - 4, h * 0.76, 14.5, 7.2, 1);
}

function drawDragonMistRibbon(ctx, cx, cy, rx, ry, alpha) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / rx);
  const grad = ctx.createRadialGradient(0, 0, rx * 0.06, 0, 0, rx);
  grad.addColorStop(0, `rgba(244, 251, 249, ${alpha.toFixed(3)})`);
  grad.addColorStop(0.52, `rgba(218, 237, 231, ${(alpha * 0.58).toFixed(3)})`);
  grad.addColorStop(1, 'rgba(206, 228, 222, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawDragonLimb(ctx, pt, isFront, isFore, t) {
  const angle = Math.atan2(pt.ty, pt.tx);
  const flipY = pt.tx < 0 ? -1 : 1;
  const swim = Math.sin(t * 2.2 + (isFore ? 0 : 2.1)) * 0.14;
  const sc = (isFront ? 0.96 : 0.80) * (isFore ? 1.0 : 0.86);

  ctx.save();
  ctx.translate(pt.x, pt.y);
  ctx.rotate(angle + swim);
  ctx.scale(sc, sc * flipY);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Swept-back emerald leg tucked organically along lower flank
  ctx.strokeStyle = isFront ? '#085E38' : '#1E6A4E';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(0, pt.r * 0.42);
  ctx.quadraticCurveTo(-3.2, pt.r * 0.42 + 2.8, 0.8, pt.r * 0.42 + 4.4);
  ctx.stroke();

  ctx.strokeStyle = isFront ? '#24C779' : '#359870';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // Tiny flared emerald elbow tuft
  ctx.strokeStyle = isFront ? '#62F2AC' : '#58B08E';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(-2.5, pt.r * 0.42 + 2.3);
  ctx.lineTo(-5.4, pt.r * 0.42 + 3.1);
  ctx.stroke();

  // Three crisp fanned ivory-gold dragon claws
  const pawX = 1.0;
  const pawY = pt.r * 0.42 + 4.4;
  ctx.strokeStyle = isFront ? '#F2D586' : 'rgba(202, 180, 118, 0.65)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(pawX, pawY);
  ctx.lineTo(pawX + 2.6, pawY - 0.5);
  ctx.moveTo(pawX, pawY);
  ctx.lineTo(pawX + 2.4, pawY + 0.9);
  ctx.moveTo(pawX, pawY);
  ctx.lineTo(pawX + 1.1, pawY + 2.0);
  ctx.stroke();
  ctx.restore();
}

function drawDragonBodyRun(ctx, startIdx, endIdx, isFront) {
  if (endIdx - startIdx < 1) return;

  // 1. Subtle deep-pine atmospheric grounding shadow (razor-sharp contrast over bright mist)
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = isFront ? 'rgba(5, 48, 30, 0.26)' : 'rgba(14, 64, 46, 0.16)';
  ctx.lineWidth = isFront ? 9.8 : 8.2;
  ctx.beginPath();
  for (let i = startIdx; i <= endIdx; i += 1) {
    const p = DRAGON_SPINE[i];
    if (i === startIdx) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.stroke();

  // 2. Sculpted tapered body ribbon (deep imperial forest-emerald outline & shadow)
  ctx.fillStyle = isFront ? '#065231' : '#146243';
  ctx.beginPath();
  for (let i = startIdx; i <= endIdx; i += 1) {
    const p = DRAGON_SPINE[i];
    const ox = p.x + p.px * p.r;
    const oy = p.y + p.py * p.r;
    if (i === startIdx) ctx.moveTo(ox, oy);
    else ctx.lineTo(ox, oy);
  }
  for (let i = endIdx; i >= startIdx; i -= 1) {
    const p = DRAGON_SPINE[i];
    ctx.lineTo(p.x - p.px * p.r, p.y - p.py * p.r);
  }
  ctx.closePath();
  ctx.fill();

  // 3. Vivid sunlit imperial-jade upper torso fill
  ctx.fillStyle = isFront ? '#1AC272' : '#2FA673';
  ctx.beginPath();
  for (let i = startIdx; i <= endIdx; i += 1) {
    const p = DRAGON_SPINE[i];
    const hr = p.r * 0.66;
    const ox = p.x + p.px * hr;
    const oy = p.y - p.r * 0.22 + p.py * hr;
    if (i === startIdx) ctx.moveTo(ox, oy);
    else ctx.lineTo(ox, oy);
  }
  for (let i = endIdx; i >= startIdx; i -= 1) {
    const p = DRAGON_SPINE[i];
    const hr = p.r * 0.66;
    ctx.lineTo(p.x - p.px * hr, p.y - p.r * 0.22 - p.py * hr);
  }
  ctx.closePath();
  ctx.fill();

  if (!isFront) return;

  // 4. Crisp daylight celadon-mint specular sheen along upper flank
  ctx.strokeStyle = 'rgba(138, 250, 196, 0.84)';
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  for (let i = startIdx; i <= endIdx; i += 1) {
    const p = DRAGON_SPINE[i];
    const sx = p.x;
    const sy = p.y - p.r * 0.44;
    if (i === startIdx) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.stroke();

  // 5. Pale celadon-cream ventral belly plates (scutes)
  ctx.strokeStyle = 'rgba(232, 238, 212, 0.82)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  for (let i = startIdx; i <= endIdx; i += 1) {
    const p = DRAGON_SPINE[i];
    const bx = p.x;
    const by = p.y + p.r * 0.48;
    if (i === startIdx) ctx.moveTo(bx, by);
    else ctx.lineTo(bx, by);
  }
  ctx.stroke();

  // Subtle emerald scale chevrons & belly scute cross-lines
  ctx.strokeStyle = 'rgba(5, 58, 34, 0.38)';
  ctx.lineWidth = 0.68;
  ctx.beginPath();
  const scaleStart = Math.max(startIdx, 2);
  const scaleEnd = Math.min(endIdx, DRAGON_SAMPLES - 3);
  for (let i = scaleStart; i <= scaleEnd; i += 2) {
    const p = DRAGON_SPINE[i];
    ctx.moveTo(p.x - p.tx * 0.75, p.y - p.r * 0.34);
    ctx.lineTo(p.x + p.tx * 0.55, p.y + p.r * 0.14);
    ctx.lineTo(p.x - p.tx * 0.65, p.y + p.r * 0.58);
  }
  ctx.stroke();

  // 6. Crisp serrated antique-gold dorsal fin crest along front coils
  ctx.strokeStyle = '#D9A436';
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  for (let i = scaleStart; i <= scaleEnd; i += 2) {
    const p = DRAGON_SPINE[i];
    const baseY = p.y - p.r * 0.72;
    const tipX = p.x - p.tx * 2.4;
    const tipY = baseY - (1.8 + p.r * 0.34);
    ctx.moveTo(p.x + p.tx * 0.8, baseY + 0.4);
    ctx.lineTo(tipX, tipY);
  }
  ctx.stroke();
}

function drawDragonHead(ctx, head, t, isFront) {
  const angle = Math.atan2(head.ty, head.tx);
  const flipY = head.tx < 0 ? -1 : 1;
  const scale = isFront ? 1.04 : 0.84;

  ctx.save();
  ctx.translate(head.x, head.y);
  ctx.rotate(angle);
  ctx.scale(scale, scale * flipY);

  // Swept-back gracefully curved & branched stag-like golden antlers (strictly above brow, zero tangle)
  ctx.lineCap = 'round';
  ctx.strokeStyle = isFront ? '#C99024' : 'rgba(164, 134, 72, 0.72)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-1.8, -3.0);
  ctx.bezierCurveTo(-5.8, -7.2, -10.4, -8.2, -14.8, -7.0);
  ctx.moveTo(-6.6, -6.4);
  ctx.quadraticCurveTo(-8.4, -9.2, -11.0, -10.2);
  ctx.moveTo(-0.2, -2.6);
  ctx.bezierCurveTo(-4.0, -6.0, -8.2, -6.2, -11.4, -5.0);
  ctx.stroke();

  // Lush swept-back emerald-teal mane collar blending smoothly into neck
  ctx.strokeStyle = isFront ? '#0B7B4A' : '#2C8662';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(-3.0, -2.2);
  ctx.quadraticCurveTo(-8.2, -4.0, -12.4, -2.0);
  ctx.moveTo(-3.4, 0.3);
  ctx.quadraticCurveTo(-8.6, 0.6, -12.2, 1.5);
  ctx.moveTo(-2.8, 2.4);
  ctx.quadraticCurveTo(-7.6, 5.0, -11.2, 3.6);
  ctx.stroke();

  // Sculpted mythic dragon cranium, reptilian brow & elongated upturned snout + open jaw
  const headGrad = ctx.createLinearGradient(-4, -4, 10, 4);
  headGrad.addColorStop(0, isFront ? '#075E38' : '#1E6C4E');
  headGrad.addColorStop(0.52, isFront ? '#1CC474' : '#359B70');
  headGrad.addColorStop(1, isFront ? '#72F5B4' : '#60BA94');
  ctx.fillStyle = headGrad;
  ctx.beginPath();
  ctx.moveTo(-5.0, -3.2);
  ctx.quadraticCurveTo(0.4, -5.0, 4.8, -2.8);
  ctx.lineTo(10.6, -2.7);
  ctx.quadraticCurveTo(12.0, -1.5, 10.0, 0.5);
  ctx.lineTo(4.0, 1.2);
  ctx.lineTo(8.5, 2.7);
  ctx.quadraticCurveTo(4.2, 4.5, -2.8, 3.5);
  ctx.quadraticCurveTo(-5.6, 1.2, -5.0, -3.2);
  ctx.closePath();
  ctx.fill();

  // Crisp deep-emerald contour line along brow, snout & jaw for bright-sky clarity
  ctx.strokeStyle = isFront ? 'rgba(4, 48, 28, 0.78)' : 'rgba(20, 66, 50, 0.45)';
  ctx.lineWidth = 0.65;
  ctx.stroke();

  // Fierce glowing amber-gold eye framed by sculpted dark brow ridge
  ctx.fillStyle = isFront ? '#052E1B' : '#1E523E';
  ctx.beginPath();
  ctx.ellipse(2.2, -1.4, 1.8, 1.15, -0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = isFront ? '#FFE47A' : '#D9C074';
  ctx.beginPath();
  ctx.ellipse(2.35, -1.35, 1.2, 0.75, -0.22, 0, Math.PI * 2);
  ctx.fill();

  // Delicate animated golden whisker tendrils sweeping cleanly forward-down-and-back below snout
  const wave1 = Math.sin(t * 2.8) * 1.8;
  const wave2 = Math.cos(t * 2.5 + 1.1) * 1.6;
  ctx.strokeStyle = isFront ? '#D49C2B' : 'rgba(176, 146, 78, 0.56)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(9.0, -0.3);
  ctx.bezierCurveTo(13.6, 1.4 + wave1 * 0.4, 7.6, 6.2 - wave1 * 0.6, -4.4, 5.4 + wave1 * 0.5);
  ctx.moveTo(8.0, 0.7);
  ctx.bezierCurveTo(11.8, 4.0 + wave2 * 0.4, 5.2, 8.6 - wave2 * 0.6, -6.2, 7.2 + wave2 * 0.5);
  ctx.stroke();

  ctx.restore();
}

function drawDragonTailTuft(ctx, tail, isFront) {
  const angle = Math.atan2(-tail.ty, -tail.tx);
  ctx.save();
  ctx.translate(tail.x, tail.y);
  ctx.rotate(angle);
  ctx.lineCap = 'round';

  // Feathered emerald-jade & antique-gold tail plume fan
  ctx.strokeStyle = isFront ? '#0B864E' : '#2C8662';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(4.8, -3.4, 9.6, -2.2);
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(5.8, -0.4, 11.0, 0.2);
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(4.6, 3.0, 9.0, 3.2);
  ctx.stroke();

  ctx.strokeStyle = isFront ? '#E2AF3E' : 'rgba(182, 152, 82, 0.52)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(1.2, 0);
  ctx.quadraticCurveTo(5.8, -1.6, 10.2, -0.8);
  ctx.moveTo(1.2, 0);
  ctx.quadraticCurveTo(5.2, 1.4, 9.4, 1.6);
  ctx.stroke();
  ctx.restore();
}

function drawDragonPass(ctx, isFront, t) {
  ctx.save();
  if (!isFront) {
    ctx.globalAlpha = 0.88;
  }

  // Partition continuous runs on this depth side with generous overlap at z=0 for seamless edge wraps
  let runStart = -1;
  for (let i = 0; i <= DRAGON_SAMPLES; i += 1) {
    const visible = isFront ? DRAGON_SPINE[i].z >= -0.04 : DRAGON_SPINE[i].z <= 0.14;
    if (visible && runStart < 0) {
      runStart = i;
    } else if (!visible && runStart >= 0) {
      drawDragonBodyRun(ctx, runStart, i - 1, isFront);
      runStart = -1;
    }
  }
  if (runStart >= 0) {
    drawDragonBodyRun(ctx, runStart, DRAGON_SAMPLES, isFront);
  }

  // Tucked swimming fore & hind limbs along torso on matching depth side
  const forePt = DRAGON_SPINE[Math.round(DRAGON_SAMPLES * 0.16)];
  if ((isFront && forePt.z > 0.10) || (!isFront && forePt.z <= -0.10)) {
    drawDragonLimb(ctx, forePt, isFront, true, t);
  }
  const hindPt = DRAGON_SPINE[Math.round(DRAGON_SAMPLES * 0.56)];
  if ((isFront && hindPt.z > 0.10) || (!isFront && hindPt.z <= -0.10)) {
    drawDragonLimb(ctx, hindPt, isFront, false, t);
  }

  const tail = DRAGON_SPINE[DRAGON_SAMPLES];
  if ((isFront && tail.z > 0) || (!isFront && tail.z <= 0)) {
    drawDragonTailTuft(ctx, tail, isFront);
  }

  const head = DRAGON_SPINE[0];
  if ((isFront && head.z > 0) || (!isFront && head.z <= 0)) {
    drawDragonHead(ctx, head, t, isFront);
  }

  ctx.restore();
}

function drawDragonDynamic(ctx, w, h, t) {
  const cx = w * 0.51;
  const thetaHead = 0.84 + (t - 1.4) * 0.52;

  // Populate reusable 3D sinuous swimming spine weaving fluidly around the monumental central mountain
  for (let i = 0; i <= DRAGON_SAMPLES; i += 1) {
    const s = i / DRAGON_SAMPLES;
    const theta = thetaHead - s * Math.PI * 2.95;
    const z = Math.sin(theta);
    const orbitRx = 45 + s * 24 + Math.sin(s * 11.5 - t * 2.1) * 4.2 + Math.sin(s * 5.2 - t * 1.3) * 2.2;
    const yBase = h * (0.21 + s * 0.51);
    const waveY = Math.sin(s * 17.5 - t * 2.4) * 7.4 + Math.cos(theta) * 2.4;

    const pt = DRAGON_SPINE[i];
    pt.x = cx + Math.cos(theta) * orbitRx;
    pt.y = yBase + waveY;
    pt.z = z;

    // Muscular forebody tapering fluidly into a graceful long whip tail
    const bodyTaper = s < 0.14
      ? 2.8 + (s / 0.14) * 1.7
      : 4.5 * Math.pow(1 - (s - 0.14) / 0.86, 0.78) + 0.85;
    pt.r = bodyTaper * (0.87 + 0.13 * z);
  }

  // Compute smooth unit tangents (tail -> head) and continuous ribbon normals
  for (let i = 0; i <= DRAGON_SAMPLES; i += 1) {
    const prev = DRAGON_SPINE[Math.max(0, i - 1)];
    const next = DRAGON_SPINE[Math.min(DRAGON_SAMPLES, i + 1)];
    const dx = prev.x - next.x;
    const dy = prev.y - next.y;
    const len = Math.hypot(dx, dy) || 1;
    const pt = DRAGON_SPINE[i];
    pt.tx = dx / len;
    pt.ty = dy / len;
    pt.px = -pt.ty;
    pt.py = pt.tx;
  }

  const mistDrift = Math.sin(t * 0.44) * 6.5;

  // Layer 1: Dragon coils passing BEHIND the central massif
  drawDragonPass(ctx, false, t);

  // Layer 2: Dreamy chasm mist pockets directly beneath the bridges (softens rear coils + silhouettes arches)
  drawDragonMistRibbon(ctx, w * 0.28 - mistDrift * 0.5, h * 0.69, 44, 15, 0.58);
  drawDragonMistRibbon(ctx, w * 0.74 + mistDrift * 0.5, h * 0.68, 44, 15, 0.56);

  // Layer 3: Monumental craggy terraced central mountain + cliff pavilion + village houses + stairs
  drawDragonPeak(ctx, w, h);

  // Layer 4: Graceful arched mountain bridges spanning the misty chasms between the villages
  drawMountainBridge(ctx, 48, 89, 79, 86, 6.2);
  drawMountainBridge(ctx, 145, 84, 172, 88, 6.2);

  // Layer 5: Billowing daytime cloud-sea & drifting mid-slope mist ribbons
  drawDragonMistRibbon(ctx, w * 0.27 + mistDrift, h * 0.82, 52, 14, 0.56);
  drawDragonMistRibbon(ctx, w * 0.75 - mistDrift * 0.85, h * 0.80, 52, 14, 0.54);
  drawDragonMistRibbon(ctx, w * 0.51 + mistDrift * 0.5, h * 0.90, 72, 15, 0.52);

  // Layer 6: Fluid emerald-jade dragon coils, limbs, gilded spine & head sweeping IN FRONT
  drawDragonPass(ctx, true, t);

  // Layer 7: Subtle low foreground karst framing & billowing valley cloud sea
  const fgGrad = ctx.createLinearGradient(0, h * 0.86, 0, h);
  fgGrad.addColorStop(0, '#2B5349');
  fgGrad.addColorStop(1, '#58847A');
  ctx.fillStyle = fgGrad;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.88);
  ctx.lineTo(w * 0.11, h * 0.93);
  ctx.lineTo(w * 0.20, h);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(w, h);
  ctx.lineTo(w, h * 0.87);
  ctx.lineTo(w * 0.89, h * 0.93);
  ctx.lineTo(w * 0.80, h);
  ctx.closePath();
  ctx.fill();

  // Lush billowing foreground cloud sea softly veiling lower mountain feet
  drawDragonMistRibbon(ctx, w * 0.24 - mistDrift * 0.7, h * 0.96, 76, 16, 0.78);
  drawDragonMistRibbon(ctx, w * 0.76 + mistDrift * 0.6, h * 0.96, 76, 16, 0.76);
  drawDragonMistRibbon(ctx, w * 0.50 - mistDrift * 0.5, h * 0.99, 98, 17, 0.82);
}

function drawSceneStatic(ctx, sceneId, w, h) {
  if (sceneId === 'underwater') {
    drawUnderwaterStatic(ctx, w, h);
  } else if (sceneId === 'beach') {
    drawBeachStatic(ctx, w, h);
  } else if (sceneId === 'dragon') {
    drawDragonStatic(ctx, w, h);
  } else {
    drawMilkyWayStatic(ctx, w, h);
  }
}

function drawSceneDynamic(ctx, sceneId, w, h, timeSec) {
  if (sceneId === 'underwater') {
    drawUnderwaterDynamic(ctx, w, h, timeSec);
  } else if (sceneId === 'beach') {
    drawBeachDynamic(ctx, w, h, timeSec);
  } else if (sceneId === 'dragon') {
    drawDragonDynamic(ctx, w, h, timeSec);
  } else {
    drawMilkyWayDynamic(ctx, w, h, timeSec);
  }
}

function renderThumbCanvas(canvas, sceneId, timeSec, staticCanvas) {
  if (!canvas || typeof canvas.getContext !== 'function') return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const scaleX = canvas.width / THUMB_W;
  const scaleY = canvas.height / THUMB_H;

  ctx.save();
  if (staticCanvas && typeof ctx.drawImage === 'function') {
    // 1:1 HiDPI blit of cached static background layer (zero resampling cost)
    if (typeof ctx.setTransform === 'function') {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    ctx.drawImage(staticCanvas, 0, 0);
    if (typeof ctx.setTransform === 'function') {
      ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    }
  } else {
    if (typeof ctx.setTransform === 'function') {
      ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    }
    drawSceneStatic(ctx, sceneId, THUMB_W, THUMB_H);
  }
  drawSceneDynamic(ctx, sceneId, THUMB_W, THUMB_H, timeSec);
  ctx.restore();
}

/**
 * Mounts the settings trigger and macOS-style popover panel.
 * @param {object} options
 * @param {HTMLElement} options.mountEl
 * @param {Partial<typeof DEFAULT_CONFIG>} [options.config]
 * @param {(nextConfig: typeof DEFAULT_CONFIG, patch: Record<string, unknown>) => void} [options.onConfigChange]
 * @param {() => void} [options.onUninstall]
 * @returns {{ updateConfig: (nextConfig: Partial<typeof DEFAULT_CONFIG>) => void, open: () => void, close: () => void, destroy: () => void }}
 */
export function createSettingsPopover({
  mountEl,
  config,
  onConfigChange,
  onUninstall
} = {}) {
  if (!mountEl || typeof mountEl.appendChild !== 'function') {
    throw new TypeError('createSettingsPopover requires a valid DOM mountEl');
  }

  instanceCounter += 1;
  const uid = `at-settings-${instanceCounter}`;

  let currentConfig = sanitizeConfig(config || DEFAULT_CONFIG);
  let lastActiveScene =
    currentConfig.asciiScene !== 'off' ? currentConfig.asciiScene : DEFAULT_CONFIG.asciiScene;
  let isOpen = false;
  let destroyed = false;

  let rafId = 0;
  let lastThumbPaintAt = 0;
  let simTime = 1.4;
  let activeThumbDpr = getTargetThumbDpr();
  let thumbsInitialized = false;

  const mediaReduce = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

  const staticThumbCaches = new Map();

  function isMotionReduced() {
    return Boolean(currentConfig.reducedMotion || (mediaReduce && mediaReduce.matches));
  }

  function ensureStaticThumbCache(sceneId, dpr) {
    const pixelW = Math.round(THUMB_W * dpr);
    const pixelH = Math.round(THUMB_H * dpr);
    let entry = staticThumbCaches.get(sceneId);
    if (entry && entry.dpr === dpr && entry.canvas.width === pixelW && entry.canvas.height === pixelH) {
      return entry.canvas;
    }
    const offscreen = entry ? entry.canvas : document.createElement('canvas');
    offscreen.width = pixelW;
    offscreen.height = pixelH;
    const offCtx = typeof offscreen.getContext === 'function' ? offscreen.getContext('2d') : null;
    if (!offCtx) {
      return null;
    }
    offCtx.save();
    if (typeof offCtx.setTransform === 'function') {
      offCtx.setTransform(pixelW / THUMB_W, 0, 0, pixelH / THUMB_H, 0, 0);
    }
    drawSceneStatic(offCtx, sceneId, THUMB_W, THUMB_H);
    offCtx.restore();
    entry = { canvas: offscreen, dpr };
    staticThumbCaches.set(sceneId, entry);
    return offscreen;
  }

  const supportsNativePopover =
    typeof HTMLElement !== 'undefined' &&
    Object.hasOwn(HTMLElement.prototype, 'popover') &&
    typeof document.createElement('div').showPopover === 'function';
  const supportsInvokerCommands =
    supportsNativePopover &&
    typeof HTMLButtonElement !== 'undefined' &&
    'commandForElement' in HTMLButtonElement.prototype;
  const anchorName = `--${uid}-anchor`;

  const root = document.createElement('div');
  root.className = 'at-settings-root';
  root.setAttribute('data-ag-atelier-owned', '1');

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'at-settings-trigger';
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', `${uid}-dialog`);
  trigger.setAttribute('aria-label', 'Atelier Settings');
  if (supportsNativePopover) {
    trigger.style.setProperty('anchor-name', anchorName);
  }
  if (supportsInvokerCommands) {
    trigger.setAttribute('commandfor', `${uid}-dialog`);
    trigger.setAttribute('command', 'toggle-popover');
  }
  trigger.appendChild(createIcon('settings', { size: 15 }));
  const triggerText = document.createElement('span');
  triggerText.textContent = 'Settings';
  trigger.appendChild(triggerText);

  const popover = document.createElement('div');
  popover.id = `${uid}-dialog`;
  popover.className = 'at-popover';
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', 'Antigravity Atelier Settings');
  popover.setAttribute('aria-hidden', 'true');
  popover.dataset.open = 'false';
  if (supportsNativePopover) {
    popover.setAttribute('popover', 'auto');
    popover.style.setProperty('position-anchor', anchorName);
  }

  // Header brand lockup
  const header = document.createElement('div');
  header.className = 'at-popover-header';
  const brand = document.createElement('div');
  brand.className = 'at-popover-brand';
  brand.appendChild(createLogoMark({ size: 15, className: 'at-popover-logo' }));
  const title = document.createElement('h3');
  title.className = 'at-popover-title';
  title.textContent = 'Antigravity Atelier';
  brand.appendChild(title);
  const meta = document.createElement('span');
  meta.className = 'at-popover-meta';
  meta.textContent = 'v0.4.0';
  header.appendChild(brand);
  header.appendChild(meta);
  popover.appendChild(header);

  // Section 1: Scene picker (drives palette automatically)
  const sceneSection = document.createElement('div');
  sceneSection.className = 'at-scene-section';

  const sceneHead = document.createElement('div');
  sceneHead.className = 'at-scene-head';
  const sceneTitle = document.createElement('span');
  sceneTitle.className = 'at-scene-title';
  sceneTitle.textContent = 'Scene & Palette';
  const sceneActiveName = document.createElement('span');
  sceneActiveName.className = 'at-scene-active-name';
  sceneHead.appendChild(sceneTitle);
  sceneHead.appendChild(sceneActiveName);

  const sceneGrid = document.createElement('div');
  sceneGrid.className = 'at-scene-grid';

  const sceneCards = new Map();
  const sceneCanvases = new Map();
  const initialPixelW = Math.round(THUMB_W * activeThumbDpr);
  const initialPixelH = Math.round(THUMB_H * activeThumbDpr);

  for (const cardSpec of SCENE_CARDS) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'at-scene-card';
    card.dataset.scene = cardSpec.id;

    const thumbWrap = document.createElement('div');
    thumbWrap.className = 'at-scene-thumb-wrap';

    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.className = 'at-scene-thumb';
    thumbCanvas.width = initialPixelW;
    thumbCanvas.height = initialPixelH;
    thumbCanvas.setAttribute('aria-hidden', 'true');
    thumbWrap.appendChild(thumbCanvas);

    const cardLabel = document.createElement('span');
    cardLabel.className = 'at-scene-card-label';
    cardLabel.textContent = cardSpec.label;

    card.appendChild(thumbWrap);
    card.appendChild(cardLabel);
    card.addEventListener('click', () => {
      lastActiveScene = cardSpec.id;
      commitPatch({ asciiScene: cardSpec.id });
    });

    sceneCards.set(cardSpec.id, card);
    sceneCanvases.set(cardSpec.id, thumbCanvas);
    sceneGrid.appendChild(card);
  }

  sceneSection.appendChild(sceneHead);
  sceneSection.appendChild(sceneGrid);
  popover.appendChild(sceneSection);

  // Section 2: Clean macOS-style control rows
  const settingList = document.createElement('div');
  settingList.className = 'at-setting-list';

  // Row 1: Live background toggle
  const bgRow = document.createElement('div');
  bgRow.className = 'at-setting-row';
  const bgLabel = document.createElement('span');
  bgLabel.className = 'at-setting-label';
  bgLabel.textContent = 'Live background';
  const bgControl = document.createElement('div');
  bgControl.className = 'at-setting-control';
  const bgSwitch = document.createElement('button');
  bgSwitch.type = 'button';
  bgSwitch.className = 'at-switch';
  bgSwitch.setAttribute('role', 'switch');
  bgSwitch.setAttribute('aria-label', 'Toggle live background');
  const bgSwitchThumb = document.createElement('span');
  bgSwitchThumb.className = 'at-switch-thumb';
  bgSwitchThumb.setAttribute('aria-hidden', 'true');
  bgSwitch.appendChild(bgSwitchThumb);
  bgSwitch.addEventListener('click', () => {
    const nextScene = currentConfig.asciiScene === 'off' ? lastActiveScene : 'off';
    commitPatch({ asciiScene: nextScene });
  });
  bgControl.appendChild(bgSwitch);
  bgRow.appendChild(bgLabel);
  bgRow.appendChild(bgControl);

  // Row 2: Background opacity
  const opacityRow = document.createElement('div');
  opacityRow.className = 'at-setting-row';
  const opacityLabel = document.createElement('label');
  opacityLabel.className = 'at-setting-label';
  opacityLabel.htmlFor = `${uid}-ascii-opacity`;
  opacityLabel.textContent = 'Background opacity';
  const opacityControl = document.createElement('div');
  opacityControl.className = 'at-setting-control';
  const opacityRange = document.createElement('input');
  opacityRange.id = `${uid}-ascii-opacity`;
  opacityRange.type = 'range';
  opacityRange.className = 'at-range';
  opacityRange.min = '0';
  opacityRange.max = '100';
  opacityRange.step = '1';
  opacityRange.addEventListener('input', () => {
    const pct = Number(opacityRange.value);
    syncRangeTrack(opacityRange, pct);
    commitPatch({ asciiOpacity: Math.min(1, Math.max(0, pct / 100)) });
  });
  const opacityValue = document.createElement('span');
  opacityValue.className = 'at-setting-value';
  opacityControl.appendChild(opacityRange);
  opacityControl.appendChild(opacityValue);
  opacityRow.appendChild(opacityLabel);
  opacityRow.appendChild(opacityControl);

  // Row 3: Message boxes toggle
  const msgBoxesRow = document.createElement('div');
  msgBoxesRow.className = 'at-setting-row';
  const msgBoxesLabel = document.createElement('span');
  msgBoxesLabel.id = `${uid}-message-boxes-label`;
  msgBoxesLabel.className = 'at-setting-label';
  msgBoxesLabel.textContent = 'Message boxes';
  const msgBoxesControl = document.createElement('div');
  msgBoxesControl.className = 'at-setting-control';
  const msgBoxesSwitch = document.createElement('button');
  msgBoxesSwitch.type = 'button';
  msgBoxesSwitch.className = 'at-switch';
  msgBoxesSwitch.dataset.setting = 'messageBoxes';
  msgBoxesSwitch.setAttribute('role', 'switch');
  msgBoxesSwitch.setAttribute('aria-labelledby', msgBoxesLabel.id);
  const msgBoxesSwitchThumb = document.createElement('span');
  msgBoxesSwitchThumb.className = 'at-switch-thumb';
  msgBoxesSwitchThumb.setAttribute('aria-hidden', 'true');
  msgBoxesSwitch.appendChild(msgBoxesSwitchThumb);
  msgBoxesSwitch.addEventListener('click', () => {
    commitPatch({ messageBoxes: !currentConfig.messageBoxes });
  });
  msgBoxesControl.appendChild(msgBoxesSwitch);
  msgBoxesRow.appendChild(msgBoxesLabel);
  msgBoxesRow.appendChild(msgBoxesControl);

  // Row 4: Box opacity slider (50% = balanced default frosted look, 100% = near-opaque)
  const msgBoxOpacityRow = document.createElement('div');
  msgBoxOpacityRow.className = 'at-setting-row';
  const msgBoxOpacityLabel = document.createElement('label');
  msgBoxOpacityLabel.className = 'at-setting-label';
  msgBoxOpacityLabel.htmlFor = `${uid}-message-box-opacity`;
  msgBoxOpacityLabel.textContent = 'Box opacity';
  const msgBoxOpacityControl = document.createElement('div');
  msgBoxOpacityControl.className = 'at-setting-control';
  const msgBoxOpacityRange = document.createElement('input');
  msgBoxOpacityRange.id = `${uid}-message-box-opacity`;
  msgBoxOpacityRange.type = 'range';
  msgBoxOpacityRange.className = 'at-range';
  msgBoxOpacityRange.dataset.setting = 'messageBoxOpacity';
  msgBoxOpacityRange.min = '0';
  msgBoxOpacityRange.max = '100';
  msgBoxOpacityRange.step = '1';
  msgBoxOpacityRange.addEventListener('input', () => {
    const pct = Number(msgBoxOpacityRange.value);
    syncRangeTrack(msgBoxOpacityRange, pct);
    commitPatch({ messageBoxOpacity: Math.min(1, Math.max(0, pct / 100)) });
  });
  const msgBoxOpacityValue = document.createElement('span');
  msgBoxOpacityValue.className = 'at-setting-value';
  msgBoxOpacityControl.appendChild(msgBoxOpacityRange);
  msgBoxOpacityControl.appendChild(msgBoxOpacityValue);
  msgBoxOpacityRow.appendChild(msgBoxOpacityLabel);
  msgBoxOpacityRow.appendChild(msgBoxOpacityControl);

  // Row 5: Effort effects toggle
  const effortRow = document.createElement('div');
  effortRow.className = 'at-setting-row';
  const effortLabel = document.createElement('span');
  effortLabel.className = 'at-setting-label';
  effortLabel.textContent = 'Effort effects';
  const effortControl = document.createElement('div');
  effortControl.className = 'at-setting-control';
  const effortSwitch = document.createElement('button');
  effortSwitch.type = 'button';
  effortSwitch.className = 'at-switch';
  effortSwitch.setAttribute('role', 'switch');
  effortSwitch.setAttribute('aria-label', 'Toggle effort effects');
  const effortSwitchThumb = document.createElement('span');
  effortSwitchThumb.className = 'at-switch-thumb';
  effortSwitchThumb.setAttribute('aria-hidden', 'true');
  effortSwitch.appendChild(effortSwitchThumb);
  effortSwitch.addEventListener('click', () => {
    commitPatch({ effortSlider: !currentConfig.effortSlider });
  });
  effortControl.appendChild(effortSwitch);
  effortRow.appendChild(effortLabel);
  effortRow.appendChild(effortControl);

  // Row 4: Effect intensity
  const spillRow = document.createElement('div');
  spillRow.className = 'at-setting-row';
  const spillLabel = document.createElement('label');
  spillLabel.className = 'at-setting-label';
  spillLabel.htmlFor = `${uid}-effort-spill`;
  spillLabel.textContent = 'Effect intensity';
  const spillControl = document.createElement('div');
  spillControl.className = 'at-setting-control';
  const spillRange = document.createElement('input');
  spillRange.id = `${uid}-effort-spill`;
  spillRange.type = 'range';
  spillRange.className = 'at-range';
  spillRange.min = '0';
  spillRange.max = '100';
  spillRange.step = '1';
  spillRange.addEventListener('input', () => {
    const pct = Number(spillRange.value);
    syncRangeTrack(spillRange, pct);
    commitPatch({ effortSpill: Math.min(1, Math.max(0, pct / 100)) });
  });
  const spillValue = document.createElement('span');
  spillValue.className = 'at-setting-value';
  spillControl.appendChild(spillRange);
  spillControl.appendChild(spillValue);
  spillRow.appendChild(spillLabel);
  spillRow.appendChild(spillControl);

  settingList.appendChild(bgRow);
  settingList.appendChild(opacityRow);
  settingList.appendChild(msgBoxesRow);
  settingList.appendChild(msgBoxOpacityRow);
  settingList.appendChild(effortRow);
  settingList.appendChild(spillRow);
  popover.appendChild(settingList);

  // Footer: Quiet 1-Click Uninstall & Restore with 2-step inline confirm
  const footer = document.createElement('div');
  footer.className = 'at-popover-footer';

  const dangerBtn = document.createElement('button');
  dangerBtn.type = 'button';
  dangerBtn.className = 'at-danger-btn';
  dangerBtn.dataset.action = 'request-uninstall';
  dangerBtn.appendChild(createIcon('revert', { size: 15 }));
  const dangerLabel = document.createElement('span');
  dangerLabel.textContent = 'Uninstall & restore stock';
  dangerBtn.appendChild(dangerLabel);

  const confirmBox = document.createElement('div');
  confirmBox.className = 'at-confirm-box';
  confirmBox.hidden = true;

  const confirmText = document.createElement('p');
  confirmText.className = 'at-confirm-text';
  confirmText.textContent = 'Restore stock Antigravity UI?';

  const confirmActions = document.createElement('div');
  confirmActions.className = 'at-confirm-actions';

  const confirmYesBtn = document.createElement('button');
  confirmYesBtn.type = 'button';
  confirmYesBtn.className = 'at-btn-danger-solid';
  confirmYesBtn.dataset.action = 'confirm-uninstall';
  confirmYesBtn.textContent = 'Yes, restore';

  const confirmCancelBtn = document.createElement('button');
  confirmCancelBtn.type = 'button';
  confirmCancelBtn.className = 'at-btn-ghost';
  confirmCancelBtn.dataset.action = 'cancel-uninstall';
  confirmCancelBtn.textContent = 'Cancel';

  confirmActions.appendChild(confirmYesBtn);
  confirmActions.appendChild(confirmCancelBtn);
  confirmBox.appendChild(confirmText);
  confirmBox.appendChild(confirmActions);

  footer.appendChild(dangerBtn);
  footer.appendChild(confirmBox);
  popover.appendChild(footer);

  root.appendChild(trigger);
  root.appendChild(popover);

  function renderAllThumbs(timeSec) {
    const nextDpr = getTargetThumbDpr();
    if (nextDpr !== activeThumbDpr) {
      activeThumbDpr = nextDpr;
      const nextW = Math.round(THUMB_W * activeThumbDpr);
      const nextH = Math.round(THUMB_H * activeThumbDpr);
      for (const canvas of sceneCanvases.values()) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
    }
    for (const [id, canvas] of sceneCanvases) {
      const staticCache = ensureStaticThumbCache(id, activeThumbDpr);
      renderThumbCanvas(canvas, id, timeSec, staticCache);
    }
    thumbsInitialized = true;
  }

  function stopThumbLoop() {
    if (rafId && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(rafId);
    }
    rafId = 0;
  }

  function tickThumbs(now) {
    rafId = 0;
    if (destroyed || !isOpen || isMotionReduced() || document.hidden) {
      return;
    }
    if (now - lastThumbPaintAt >= THUMB_FRAME_MS) {
      const dt = lastThumbPaintAt ? Math.min(0.15, (now - lastThumbPaintAt) / 1000) : 0.083;
      simTime += dt;
      lastThumbPaintAt = now;
      renderAllThumbs(simTime);
    }
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      rafId = window.requestAnimationFrame(tickThumbs);
    }
  }

  function syncThumbLoop() {
    if (!thumbsInitialized || isOpen || getTargetThumbDpr() !== activeThumbDpr) {
      renderAllThumbs(simTime);
    }
    if (
      isOpen &&
      !destroyed &&
      !isMotionReduced() &&
      !document.hidden &&
      typeof window !== 'undefined' &&
      typeof window.requestAnimationFrame === 'function'
    ) {
      if (!rafId) {
        lastThumbPaintAt = 0;
        rafId = window.requestAnimationFrame(tickThumbs);
      }
    } else {
      stopThumbLoop();
    }
  }

  function resetConfirm() {
    confirmBox.hidden = true;
    dangerBtn.hidden = false;
  }

  function renderConfig() {
    if (currentConfig.asciiScene !== 'off') {
      lastActiveScene = currentConfig.asciiScene;
    }

    sceneActiveName.textContent = sceneStatusLabel(currentConfig.asciiScene);
    for (const [id, card] of sceneCards) {
      const active = id === currentConfig.asciiScene;
      card.classList.toggle('is-active', active);
      card.setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    const bgEnabled = currentConfig.asciiScene !== 'off';
    bgSwitch.classList.toggle('is-on', bgEnabled);
    bgSwitch.setAttribute('aria-checked', bgEnabled ? 'true' : 'false');

    const opacityPct = Math.round(currentConfig.asciiOpacity * 100);
    syncRangeTrack(opacityRange, opacityPct);
    opacityRange.disabled = !bgEnabled;
    opacityRow.classList.toggle('is-disabled', !bgEnabled);
    opacityValue.textContent = formatPercent(currentConfig.asciiOpacity);

    const msgBoxesEnabled = Boolean(currentConfig.messageBoxes);
    msgBoxesSwitch.classList.toggle('is-on', msgBoxesEnabled);
    msgBoxesSwitch.setAttribute('aria-checked', msgBoxesEnabled ? 'true' : 'false');

    const msgBoxOpacityPct = Math.round(currentConfig.messageBoxOpacity * 100);
    syncRangeTrack(msgBoxOpacityRange, msgBoxOpacityPct);
    msgBoxOpacityRange.disabled = !msgBoxesEnabled;
    msgBoxOpacityRow.classList.toggle('is-disabled', !msgBoxesEnabled);
    msgBoxOpacityValue.textContent = formatPercent(currentConfig.messageBoxOpacity);

    const sliderEnabled = currentConfig.effortSlider;
    effortSwitch.classList.toggle('is-on', sliderEnabled);
    effortSwitch.setAttribute('aria-checked', sliderEnabled ? 'true' : 'false');

    const spillPct = Math.round(currentConfig.effortSpill * 100);
    syncRangeTrack(spillRange, spillPct);
    spillRange.disabled = !sliderEnabled;
    spillRow.classList.toggle('is-disabled', !sliderEnabled);
    spillValue.textContent = formatPercent(currentConfig.effortSpill);

    syncThumbLoop();
  }

  function commitPatch(patch) {
    if (destroyed) return;
    currentConfig = sanitizeConfig({ ...currentConfig, ...patch });
    renderConfig();
    if (typeof onConfigChange === 'function') {
      onConfigChange({ ...currentConfig }, { ...patch });
    }
  }

  function syncOpenState(nextOpen) {
    isOpen = Boolean(nextOpen);
    popover.classList.toggle('is-open', isOpen);
    popover.dataset.open = isOpen ? 'true' : 'false';
    popover.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
    trigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    if (!isOpen) {
      resetConfirm();
    }
    syncThumbLoop();
  }

  function setOpen(nextOpen) {
    if (destroyed) return;
    const wantOpen = Boolean(nextOpen);
    if (supportsNativePopover && popover.isConnected) {
      try {
        const currentlyOpen = popover.matches(':popover-open');
        if (wantOpen && !currentlyOpen) {
          popover.showPopover();
        } else if (!wantOpen && currentlyOpen) {
          popover.hidePopover();
        }
      } catch {
        // Fallback cleanly if popover cannot be toggled in detached state.
      }
    }
    syncOpenState(wantOpen);
  }

  function handlePopoverToggle(event) {
    if (destroyed) return;
    const nextOpen = event && event.newState === 'open';
    syncOpenState(nextOpen);
  }

  function handleTriggerClick() {
    if (supportsInvokerCommands) return;
    setOpen(!isOpen);
  }

  function handleDocumentPointerDown(event) {
    if (supportsNativePopover || !isOpen || destroyed) return;
    if (!root.contains(event.target)) {
      setOpen(false);
    }
  }

  function handleDocumentKeydown(event) {
    if (supportsNativePopover || !isOpen || destroyed) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      trigger.focus();
    }
  }

  function handleVisibilityChange() {
    syncThumbLoop();
  }

  function handleMotionPreferenceChange() {
    syncThumbLoop();
  }

  function handleRequestUninstall() {
    dangerBtn.hidden = true;
    confirmBox.hidden = false;
    confirmCancelBtn.focus();
  }

  function handleCancelUninstall() {
    resetConfirm();
    dangerBtn.focus();
  }

  function handleConfirmUninstall() {
    if (destroyed) return;
    resetConfirm();
    setOpen(false);
    if (typeof onUninstall === 'function') {
      onUninstall();
    }
  }

  if (!supportsInvokerCommands) {
    trigger.addEventListener('click', handleTriggerClick);
  }
  if (supportsNativePopover) {
    popover.addEventListener('toggle', handlePopoverToggle);
  }
  dangerBtn.addEventListener('click', handleRequestUninstall);
  confirmCancelBtn.addEventListener('click', handleCancelUninstall);
  confirmYesBtn.addEventListener('click', handleConfirmUninstall);
  if (!supportsNativePopover) {
    document.addEventListener('pointerdown', handleDocumentPointerDown);
    document.addEventListener('keydown', handleDocumentKeydown);
  }
  document.addEventListener('visibilitychange', handleVisibilityChange);
  if (mediaReduce && typeof mediaReduce.addEventListener === 'function') {
    mediaReduce.addEventListener('change', handleMotionPreferenceChange);
  }

  renderConfig();
  mountEl.appendChild(root);

  return {
    updateConfig(nextConfig) {
      if (destroyed) return;
      currentConfig = sanitizeConfig({ ...currentConfig, ...(nextConfig || {}) });
      renderConfig();
    },
    open() {
      setOpen(true);
    },
    close() {
      setOpen(false);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopThumbLoop();
      if (supportsNativePopover) {
        try {
          if (popover.isConnected && popover.matches(':popover-open')) {
            popover.hidePopover();
          }
        } catch {}
        popover.removeEventListener('toggle', handlePopoverToggle);
      } else {
        document.removeEventListener('pointerdown', handleDocumentPointerDown);
        document.removeEventListener('keydown', handleDocumentKeydown);
      }
      if (!supportsInvokerCommands) {
        trigger.removeEventListener('click', handleTriggerClick);
      }
      dangerBtn.removeEventListener('click', handleRequestUninstall);
      confirmCancelBtn.removeEventListener('click', handleCancelUninstall);
      confirmYesBtn.removeEventListener('click', handleConfirmUninstall);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (mediaReduce && typeof mediaReduce.removeEventListener === 'function') {
        mediaReduce.removeEventListener('change', handleMotionPreferenceChange);
      }
      for (const entry of staticThumbCaches.values()) {
        if (entry && entry.canvas) {
          entry.canvas.width = 0;
          entry.canvas.height = 0;
        }
      }
      staticThumbCaches.clear();
      for (const canvas of sceneCanvases.values()) {
        canvas.width = 0;
        canvas.height = 0;
      }
      sceneCanvases.clear();
      root.remove();
    }
  };
}
