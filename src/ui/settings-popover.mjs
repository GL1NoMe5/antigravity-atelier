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
  { id: 'dragon', label: 'Jade Dragon', fullLabel: 'Jade Dragon' },
  { id: 'kyoto', label: 'Kyoto Rain', fullLabel: 'Kyoto Rain' }
]);

const SOUND_MODES = Object.freeze([
  { id: 'off', label: 'Off' },
  { id: 'focused', label: 'Focused' },
  { id: 'full', label: 'Full' }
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

const DRAGON_SAMPLES = 84;
const DRAGON_SPINE = Array.from({ length: DRAGON_SAMPLES + 1 }, () => ({
  x: 0,
  y: 0,
  z: 0,
  r: 0,
  tx: 0,
  ty: 0,
  px: 0,
  py: 0,
  ux: 0,
  uy: -1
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

/* ---------- Scene 4: Jade Dragon (Misty Daylight Peaks, Asymmetric Sanctuary, Bridges, Stairs & Mythic Dragon) ---------- */

function drawSoftCloudPuff(ctx, cx, cy, rx, ry, r, g, b, alpha) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / rx);
  const grad = ctx.createRadialGradient(0, 0, rx * 0.06, 0, 0, rx);
  grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`);
  grad.addColorStop(0.50, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.50).toFixed(3)})`);
  grad.addColorStop(0.80, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.16).toFixed(3)})`);
  grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCurlingMistBand(ctx, x0, y0, cx1, cy1, cx2, cy2, x1, y1, thickness, alpha) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Wide feathery silver-white mist veil fading gently at both ends
  const veilGrad = ctx.createLinearGradient(x0, y0, x1, y1);
  veilGrad.addColorStop(0, 'rgba(238, 248, 246, 0)');
  veilGrad.addColorStop(0.22, `rgba(240, 249, 247, ${(alpha * 0.55).toFixed(3)})`);
  veilGrad.addColorStop(0.52, `rgba(246, 252, 250, ${(alpha * 0.68).toFixed(3)})`);
  veilGrad.addColorStop(0.80, `rgba(236, 246, 243, ${(alpha * 0.45).toFixed(3)})`);
  veilGrad.addColorStop(1, 'rgba(232, 244, 240, 0)');
  ctx.strokeStyle = veilGrad;
  ctx.lineWidth = thickness;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.bezierCurveTo(cx1, cy1, cx2, cy2, x1, y1);
  ctx.stroke();

  // Inner luminous silk cloud core ribbon
  const coreGrad = ctx.createLinearGradient(x0, y0, x1, y1);
  coreGrad.addColorStop(0, 'rgba(250, 254, 253, 0)');
  coreGrad.addColorStop(0.26, `rgba(250, 254, 253, ${(alpha * 0.72).toFixed(3)})`);
  coreGrad.addColorStop(0.54, `rgba(252, 255, 254, ${alpha.toFixed(3)})`);
  coreGrad.addColorStop(0.82, `rgba(244, 251, 249, ${(alpha * 0.52).toFixed(3)})`);
  coreGrad.addColorStop(1, 'rgba(240, 249, 246, 0)');
  ctx.strokeStyle = coreGrad;
  ctx.lineWidth = thickness * 0.46;
  ctx.beginPath();
  ctx.moveTo(x0, y0 - thickness * 0.08);
  ctx.bezierCurveTo(
    cx1,
    cy1 - thickness * 0.14,
    cx2,
    cy2 - thickness * 0.12,
    x1,
    y1 - thickness * 0.06
  );
  ctx.stroke();

  // Soft billowing cloud wisps anchored along the curling arc
  const mx1 = 0.125 * x0 + 0.375 * cx1 + 0.375 * cx2 + 0.125 * x1;
  const my1 = 0.125 * y0 + 0.375 * cy1 + 0.375 * cy2 + 0.125 * y1;
  const mx2 = 0.422 * x0 + 0.422 * cx1 + 0.141 * cx2 + 0.016 * x1;
  const my2 = 0.422 * y0 + 0.422 * cy1 + 0.141 * cy2 + 0.016 * y1;
  drawSoftCloudPuff(ctx, mx1, my1, thickness * 1.45, thickness * 0.56, 248, 253, 251, alpha * 0.62);
  drawSoftCloudPuff(ctx, mx2, my2, thickness * 1.15, thickness * 0.48, 242, 250, 248, alpha * 0.46);
  ctx.restore();
}

function drawHuangshanPine(ctx, px, py, dir, scale = 1) {
  ctx.save();
  ctx.translate(px, py);
  ctx.scale(scale, scale);
  ctx.lineCap = 'round';

  // Gnarled wind-sculpted trunk rooted cleanly into rock fissure
  ctx.strokeStyle = '#153129';
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  ctx.moveTo(-dir * 0.8, 1.8);
  ctx.bezierCurveTo(dir * 1.2, -1.6, dir * 3.8, -2.5, dir * 7.6, -2.2);
  ctx.moveTo(dir * 1.6, -0.8);
  ctx.quadraticCurveTo(dir * 2.4, -3.5, dir * 4.4, -4.4);
  ctx.stroke();

  // Layered asymmetric feathery pine needle pads (dark underside + jade-moss crest)
  const pads = [
    [dir * 7.8, -2.9, 4.4, 1.25, dir * 0.10],
    [dir * 4.5, -4.7, 3.6, 1.15, -dir * 0.08],
    [dir * 1.6, -3.6, 2.7, 0.95, dir * 0.14],
    [dir * 10.2, -1.9, 2.6, 0.90, dir * 0.18]
  ];
  ctx.fillStyle = '#144433';
  for (let i = 0; i < pads.length; i += 1) {
    const [cx, cy, rx, ry, rot] = pads[i];
    ctx.beginPath();
    ctx.ellipse(cx, cy + 0.35, rx, ry, rot, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#256B50';
  for (let i = 0; i < pads.length; i += 1) {
    const [cx, cy, rx, ry, rot] = pads[i];
    ctx.beginPath();
    ctx.ellipse(cx - dir * 0.25, cy - 0.15, rx * 0.80, ry * 0.68, rot, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawChineseHouse(ctx, cx, baseY, bw, bh, tiers = 1) {
  const halfW = bw * 0.5;
  const wallTop = baseY - bh;

  ctx.save();

  // Grounded tapered cliff-hugging stone/timber ledge blended naturally into rock (no boxy slab)
  const ledgeGrad = ctx.createLinearGradient(cx, baseY - 0.8, cx, baseY + 3.6);
  ledgeGrad.addColorStop(0, '#2C5147');
  ledgeGrad.addColorStop(0.55, '#20423A');
  ledgeGrad.addColorStop(1, 'rgba(28, 60, 52, 0)');
  ctx.fillStyle = ledgeGrad;
  ctx.beginPath();
  ctx.moveTo(cx - halfW - 1.3, baseY - 0.4);
  ctx.lineTo(cx + halfW + 1.3, baseY - 0.4);
  ctx.lineTo(cx + halfW * 0.72, baseY + 3.4);
  ctx.lineTo(cx - halfW * 0.72, baseY + 3.4);
  ctx.closePath();
  ctx.fill();

  // Subtle slender timber stilt-brackets tucking terrace cleanly onto rock slope
  ctx.strokeStyle = 'rgba(24, 42, 37, 0.78)';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(cx - halfW * 0.78, baseY - 0.2);
  ctx.lineTo(cx - halfW * 0.56, baseY + 2.2);
  ctx.moveTo(cx + halfW * 0.78, baseY - 0.2);
  ctx.lineTo(cx + halfW * 0.56, baseY + 2.2);
  ctx.stroke();

  // Delicate weathered stone terrace rim highlight
  ctx.strokeStyle = 'rgba(214, 230, 224, 0.48)';
  ctx.lineWidth = 0.55;
  ctx.beginPath();
  ctx.moveTo(cx - halfW - 1.1, baseY - 0.45);
  ctx.lineTo(cx + halfW + 1.1, baseY - 0.45);
  ctx.stroke();

  // Refined ivory-limestone walls (lit left face, soft shaded right face)
  ctx.fillStyle = '#ECE4D2';
  ctx.fillRect(cx - halfW, wallTop, bw * 0.58, bh);
  ctx.fillStyle = '#C7BBA3';
  ctx.fillRect(cx - halfW + bw * 0.58, wallTop, bw * 0.42, bh);

  // Slender dark cedar corner columns, mid timber post & eave lintel
  ctx.fillStyle = '#293430';
  ctx.fillRect(cx - halfW + 0.35, wallTop, 0.65, bh);
  ctx.fillRect(cx + halfW - 1.0, wallTop, 0.65, bh);
  ctx.fillRect(cx - halfW, wallTop, bw, 0.72);
  if (tiers >= 2) {
    // Delicate warm cedar gallery balcony rail
    ctx.fillStyle = '#6B392F';
    ctx.fillRect(cx - halfW - 0.5, baseY - 1.25, bw + 1.0, 0.55);
  }

  // Soft warm honey-amber lantern glint & delicate mullioned window
  const glowX = cx - bw * 0.08;
  const glowY = wallTop + bh * 0.55;
  const lanternHalo = ctx.createRadialGradient(glowX, glowY, 0.15, glowX, glowY, 3.8);
  lanternHalo.addColorStop(0, 'rgba(255, 212, 124, 0.68)');
  lanternHalo.addColorStop(0.45, 'rgba(242, 168, 72, 0.24)');
  lanternHalo.addColorStop(1, 'rgba(242, 168, 72, 0)');
  ctx.fillStyle = lanternHalo;
  ctx.beginPath();
  ctx.arc(glowX, glowY, 3.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FCD078';
  ctx.fillRect(glowX - 0.85, glowY - 0.75, 1.7, 1.5);
  // Subtle dark lattice mullion cross so it reads as a window rather than a yellow block
  ctx.fillStyle = 'rgba(46, 36, 26, 0.48)';
  ctx.fillRect(glowX - 0.12, glowY - 0.75, 0.25, 1.5);

  // Ultra-delicate sweeping concave upturned Chinese feiyan roof
  const drawFeiyanRoof = (ry, rw, rh) => {
    const hw = rw * 0.5;
    const tipOut = hw + Math.min(3.5, 2.1 + rw * 0.12);
    const tipUp = ry - 1.25;

    // Deep charcoal-slate tiled roof body with sweeping concave eaves
    const roofGrad = ctx.createLinearGradient(cx, ry - rh, cx, ry + 1.0);
    roofGrad.addColorStop(0, '#273D3D');
    roofGrad.addColorStop(0.55, '#192B2C');
    roofGrad.addColorStop(1, '#122021');
    ctx.fillStyle = roofGrad;
    ctx.beginPath();
    ctx.moveTo(cx - tipOut, tipUp);
    ctx.quadraticCurveTo(cx - hw * 0.64, ry + 0.55, cx - hw * 0.22, ry - rh);
    ctx.lineTo(cx + hw * 0.22, ry - rh);
    ctx.quadraticCurveTo(cx + hw * 0.64, ry + 0.55, cx + tipOut, tipUp);
    ctx.quadraticCurveTo(cx + hw * 0.45, ry + 0.95, cx, ry + 0.78);
    ctx.quadraticCurveTo(cx - hw * 0.45, ry + 0.95, cx - tipOut, tipUp);
    ctx.closePath();
    ctx.fill();

    // Fine luminous silver-celadon crest along roof spine & delicate upturned horn tips
    ctx.strokeStyle = 'rgba(210, 228, 224, 0.62)';
    ctx.lineWidth = 0.55;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - hw * 0.26, ry - rh + 0.15);
    ctx.lineTo(cx + hw * 0.26, ry - rh + 0.15);
    ctx.moveTo(cx - tipOut, tipUp);
    ctx.quadraticCurveTo(cx - hw * 0.75, ry + 0.2, cx - hw * 0.46, ry - rh * 0.35);
    ctx.moveTo(cx + tipOut, tipUp);
    ctx.quadraticCurveTo(cx + hw * 0.75, ry + 0.2, cx + hw * 0.46, ry - rh * 0.35);
    ctx.stroke();
  };

  drawFeiyanRoof(wallTop + 0.55, bw, Math.max(2.3, bh * 0.46));

  let topRoofY = wallTop - Math.max(2.3, bh * 0.46) + 0.55;
  let curW = bw;
  let curH = bh;

  for (let tier = 2; tier <= tiers; tier += 1) {
    const nextW = curW * 0.70;
    const nextH = curH * 0.66;
    const nextTop = topRoofY - nextH + 0.35;

    // Warm muted cinnabar-cedar upper pavilion chamber
    ctx.fillStyle = '#6A382E';
    ctx.fillRect(cx - nextW * 0.42, nextTop, nextW * 0.84, nextH);
    ctx.fillStyle = '#4B261F';
    ctx.fillRect(cx + nextW * 0.08, nextTop, nextW * 0.34, nextH);

    // Subtle warm lantern shimmer inside upper gallery
    const tGlowY = nextTop + nextH * 0.52;
    const tHalo = ctx.createRadialGradient(cx, tGlowY, 0.1, cx, tGlowY, 2.6);
    tHalo.addColorStop(0, 'rgba(255, 214, 130, 0.62)');
    tHalo.addColorStop(1, 'rgba(242, 168, 72, 0)');
    ctx.fillStyle = tHalo;
    ctx.beginPath();
    ctx.arc(cx, tGlowY, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FDD684';
    ctx.fillRect(cx - 0.65, tGlowY - 0.55, 1.3, 1.1);

    const roofH = Math.max(2.1, 2.75 - (tier - 2) * 0.35);
    drawFeiyanRoof(nextTop + 0.45, nextW + 0.9, roofH);
    topRoofY = nextTop + 0.45 - roofH;
    curW = nextW;
    curH = nextH;
  }

  if (tiers >= 2) {
    // Delicate slender antique-gold pagoda spire finial
    ctx.strokeStyle = '#DFB04A';
    ctx.lineWidth = 0.72;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, topRoofY + 0.2);
    ctx.lineTo(cx, topRoofY - (tiers >= 3 ? 3.8 : 2.9));
    ctx.stroke();

    ctx.fillStyle = '#F5D682';
    ctx.beginPath();
    ctx.arc(cx, topRoofY - (tiers >= 3 ? 1.8 : 1.3), 0.55, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawStoneStairPath(ctx, points, lanternIndices = null) {
  if (points.length < 2) return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Sleek dark carved rock curb hugging the natural cliff contour
  ctx.strokeStyle = 'rgba(14, 38, 33, 0.56)';
  ctx.lineWidth = 2.15;
  ctx.beginPath();
  for (let i = 0; i < points.length; i += 1) {
    const [px, py] = points[i];
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  // Pale weathered stone path ribbon
  ctx.strokeStyle = 'rgba(188, 208, 201, 0.46)';
  ctx.lineWidth = 1.25;
  ctx.stroke();

  // Crisp delicate limestone stair treads & shadowed risers
  for (let seg = 0; seg < points.length - 1; seg += 1) {
    const [x0, y0] = points[seg];
    const [x1, y1] = points[seg + 1];
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(3, Math.floor(dist / 1.95));
    for (let k = 0; k <= steps; k += 1) {
      const f = k / steps;
      const sx = x0 + (x1 - x0) * f;
      const sy = y0 + (y1 - y0) * f;
      ctx.fillStyle = 'rgba(13, 34, 30, 0.60)';
      ctx.fillRect(sx - 0.95, sy + 0.25, 1.9, 0.55);
      ctx.fillStyle = 'rgba(232, 241, 236, 0.88)';
      ctx.fillRect(sx - 0.92, sy - 0.36, 1.84, 0.62);
    }
  }

  // Optional subtle warm honey-amber switchback stone lantern glints
  if (lanternIndices) {
    for (let i = 0; i < lanternIndices.length; i += 1) {
      const pt = points[lanternIndices[i]];
      if (!pt) continue;
      const [lx, ly] = pt;
      const halo = ctx.createRadialGradient(lx, ly - 1.4, 0.1, lx, ly - 1.4, 2.4);
      halo.addColorStop(0, 'rgba(255, 214, 130, 0.65)');
      halo.addColorStop(1, 'rgba(244, 174, 76, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(lx, ly - 1.4, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FCE09A';
      ctx.beginPath();
      ctx.arc(lx, ly - 1.4, 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

function drawMountainBridge(ctx, x0, y0, x1, y1, archLift) {
  const midX = (x0 + x1) * 0.5;
  const midY = (y0 + y1) * 0.5 - archLift;

  ctx.save();
  ctx.lineCap = 'round';

  // Slender stone arch masonry underside & abutments rooted into cliff rock
  ctx.strokeStyle = '#1E3C37';
  ctx.lineWidth = 1.85;
  ctx.beginPath();
  ctx.moveTo(x0, y0 + 1.35);
  ctx.quadraticCurveTo(midX, midY + 1.25, x1, y1 + 1.35);
  ctx.stroke();

  // Sunlit pale limestone curved walkway deck
  ctx.strokeStyle = '#E2ECE7';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(x0, y0 + 0.35);
  ctx.quadraticCurveTo(midX, midY + 0.22, x1, y1 + 0.35);
  ctx.stroke();

  // Airy slender cinnabar-cedar handrail & fine vertical balusters
  ctx.strokeStyle = '#6C362D';
  ctx.lineWidth = 0.68;
  ctx.beginPath();
  ctx.moveTo(x0, y0 - 1.55);
  ctx.quadraticCurveTo(midX, midY - 1.72, x1, y1 - 1.55);
  ctx.stroke();

  ctx.strokeStyle = '#263834';
  ctx.lineWidth = 0.55;
  ctx.beginPath();
  const posts = 7;
  for (let i = 0; i <= posts; i += 1) {
    const u = i / posts;
    const inv = 1 - u;
    const bx = inv * inv * x0 + 2 * inv * u * midX + u * u * x1;
    const by = inv * inv * y0 + 2 * inv * u * midY + u * u * y1;
    ctx.moveTo(bx, by + 0.25);
    ctx.lineTo(bx, by - 1.75);
  }
  ctx.stroke();

  // Delicate soft honey-amber gateway lantern glints at both abutments
  const drawBridgeLantern = (lx, ly) => {
    const glow = ctx.createRadialGradient(lx, ly, 0.1, lx, ly, 2.6);
    glow.addColorStop(0, 'rgba(255, 214, 128, 0.72)');
    glow.addColorStop(1, 'rgba(242, 168, 72, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(lx, ly, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FCD884';
    ctx.beginPath();
    ctx.arc(lx, ly, 0.65, 0, Math.PI * 2);
    ctx.fill();
  };
  drawBridgeLantern(x0 + 1.0, y0 - 1.9);
  drawBridgeLantern(x1 - 1.0, y1 - 1.9);

  ctx.restore();
}

function drawDragonStatic(ctx, w, h) {
  // Bright luminous overcast silver-celadon daylight sky (zero sun or moon disc)
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#7DA7A1');
  sky.addColorStop(0.28, '#A6C8C1');
  sky.addColorStop(0.58, '#CEE2DC');
  sky.addColorStop(0.84, '#E3F0EC');
  sky.addColorStop(1, '#DBEBE6');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Silky high-altitude overcast cloud washes (zero hard-edged ovals, zero sun/moon)
  drawSoftCloudPuff(ctx, w * 0.18, h * 0.11, 78, 17, 246, 253, 250, 0.44);
  drawSoftCloudPuff(ctx, w * 0.78, h * 0.14, 84, 18, 244, 251, 248, 0.42);
  drawSoftCloudPuff(ctx, w * 0.48, h * 0.22, 102, 20, 242, 250, 247, 0.36);

  // Asymmetric distant Song-dynasty Guilin karst spires dissolving softly into mist
  const farGrad = ctx.createLinearGradient(0, h * 0.18, 0, h * 0.88);
  farGrad.addColorStop(0, '#7CA49D');
  farGrad.addColorStop(0.48, '#9BBDB6');
  farGrad.addColorStop(1, '#D6E7E2');
  ctx.fillStyle = farGrad;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.40);
  ctx.lineTo(w * 0.05, h * 0.29);
  ctx.lineTo(w * 0.10, h * 0.38);
  ctx.lineTo(w * 0.16, h * 0.21);
  ctx.lineTo(w * 0.23, h * 0.34);
  ctx.lineTo(w * 0.28, h * 0.31);
  ctx.lineTo(w * 0.35, h * 0.54);
  ctx.lineTo(w * 0.65, h * 0.53);
  ctx.lineTo(w * 0.72, h * 0.35);
  ctx.lineTo(w * 0.78, h * 0.19);
  ctx.lineTo(w * 0.84, h * 0.32);
  ctx.lineTo(w * 0.89, h * 0.27);
  ctx.lineTo(w * 0.96, h * 0.37);
  ctx.lineTo(w, h * 0.33);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  // Translucent high-altitude mist ribbons curling softly across far mountain summits
  drawCurlingMistBand(ctx, -6, h * 0.26, w * 0.12, h * 0.21, w * 0.24, h * 0.30, w * 0.38, h * 0.25, 11, 0.56);
  drawCurlingMistBand(ctx, w * 0.64, h * 0.27, w * 0.75, h * 0.20, w * 0.87, h * 0.28, w + 8, h * 0.22, 12, 0.58);

  // Dreamy atmospheric valley mist bank separating far ranges from midground sanctuary peaks
  const farMist = ctx.createLinearGradient(0, h * 0.40, 0, h * 0.90);
  farMist.addColorStop(0, 'rgba(238, 248, 245, 0)');
  farMist.addColorStop(0.46, 'rgba(238, 248, 245, 0.62)');
  farMist.addColorStop(1, 'rgba(226, 241, 237, 0.46)');
  ctx.fillStyle = farMist;
  ctx.fillRect(0, h * 0.40, w, h * 0.50);

  // Asymmetric left sanctuary mountain (taller cascading cliffside hamlet)
  const leftMtnGrad = ctx.createLinearGradient(0, h * 0.30, w * 0.34, h);
  leftMtnGrad.addColorStop(0, '#366359');
  leftMtnGrad.addColorStop(0.48, '#4A776D');
  leftMtnGrad.addColorStop(0.82, '#85AAA2');
  leftMtnGrad.addColorStop(1, '#CBE0DA');
  ctx.fillStyle = leftMtnGrad;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.36);
  ctx.lineTo(w * 0.07, h * 0.30);
  ctx.lineTo(w * 0.13, h * 0.40);
  ctx.lineTo(w * 0.19, h * 0.38);
  ctx.lineTo(w * 0.24, h * 0.51);
  ctx.lineTo(w * 0.25, h * 0.58);
  ctx.lineTo(w * 0.28, h * 0.74);
  ctx.lineTo(w * 0.34, h);
  ctx.closePath();
  ctx.fill();

  // Asymmetric right sanctuary mountain (lower serene misty tea-pavilion hermitage)
  const rightMtnGrad = ctx.createLinearGradient(w, h * 0.37, w * 0.64, h);
  rightMtnGrad.addColorStop(0, '#3D6A60');
  rightMtnGrad.addColorStop(0.50, '#537F75');
  rightMtnGrad.addColorStop(0.84, '#8BB0A8');
  rightMtnGrad.addColorStop(1, '#CFE2DC');
  ctx.fillStyle = rightMtnGrad;
  ctx.beginPath();
  ctx.moveTo(w, h);
  ctx.lineTo(w, h * 0.44);
  ctx.lineTo(w * 0.91, h * 0.38);
  ctx.lineTo(w * 0.85, h * 0.49);
  ctx.lineTo(w * 0.78, h * 0.52);
  ctx.lineTo(w * 0.74, h * 0.65);
  ctx.lineTo(w * 0.72, h * 0.76);
  ctx.lineTo(w * 0.67, h * 0.88);
  ctx.lineTo(w * 0.64, h);
  ctx.closePath();
  ctx.fill();

  // Shaded cliff facets & weathered mineral rock strata on flanking peaks
  ctx.fillStyle = 'rgba(13, 36, 32, 0.28)';
  ctx.beginPath();
  ctx.moveTo(w * 0.07, h * 0.30);
  ctx.lineTo(w * 0.13, h * 0.40);
  ctx.lineTo(w * 0.19, h * 0.38);
  ctx.lineTo(w * 0.24, h * 0.51);
  ctx.lineTo(w * 0.28, h * 0.74);
  ctx.lineTo(w * 0.16, h * 0.72);
  ctx.lineTo(w * 0.11, h * 0.46);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(12, 34, 30, 0.32)';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(w * 0.05, h * 0.39);
  ctx.lineTo(w * 0.10, h * 0.66);
  ctx.moveTo(w * 0.18, h * 0.43);
  ctx.lineTo(w * 0.22, h * 0.70);
  ctx.moveTo(w * 0.89, h * 0.44);
  ctx.lineTo(w * 0.83, h * 0.72);
  ctx.moveTo(w * 0.78, h * 0.56);
  ctx.lineTo(w * 0.74, h * 0.80);
  ctx.stroke();

  // Mossy cushions & graceful twisted Huangshan cliff pines on flanking crags
  ctx.fillStyle = '#245F48';
  ctx.beginPath();
  ctx.ellipse(w * 0.07, h * 0.33, 5.2, 1.5, -0.14, 0, Math.PI * 2);
  ctx.ellipse(w * 0.20, h * 0.41, 5.0, 1.5, 0.12, 0, Math.PI * 2);
  ctx.ellipse(w * 0.90, h * 0.41, 5.5, 1.6, 0.16, 0, Math.PI * 2);
  ctx.fill();
  drawHuangshanPine(ctx, w * 0.21, h * 0.41, 1, 0.88);
  drawHuangshanPine(ctx, w * 0.90, h * 0.39, -1, 0.90);

  // Slender braided silver waterfall tucked inside right notched gorge
  const wfRight = ctx.createLinearGradient(0, h * 0.50, 0, h * 0.82);
  wfRight.addColorStop(0, 'rgba(240, 252, 249, 0.80)');
  wfRight.addColorStop(0.75, 'rgba(222, 245, 240, 0.45)');
  wfRight.addColorStop(1, 'rgba(222, 245, 240, 0.04)');
  ctx.strokeStyle = wfRight;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(w * 0.855, h * 0.50);
  ctx.quadraticCurveTo(w * 0.848, h * 0.65, w * 0.86, h * 0.82);
  ctx.stroke();

  // Soft diffused overcast daylight rim along craggy silhouettes
  ctx.strokeStyle = 'rgba(232, 246, 242, 0.46)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.36);
  ctx.lineTo(w * 0.07, h * 0.30);
  ctx.lineTo(w * 0.13, h * 0.40);
  ctx.moveTo(w * 0.19, h * 0.38);
  ctx.lineTo(w * 0.24, h * 0.51);
  ctx.moveTo(w * 0.78, h * 0.52);
  ctx.lineTo(w * 0.74, h * 0.65);
  ctx.stroke();

  // Left hamlet winding stone staircases anchored cleanly from valley mist to upper terrace & bridgehead
  drawStoneStairPath(ctx, [[10, 128], [21, 114], [14, 104], [17, 95], [27, 86], [36, 77]], [2, 4]);
  drawStoneStairPath(ctx, [[17, 67], [26, 72], [36, 77], [49, 79]]);

  // Left terraced cliffside hamlet (3 delicate staggered Chinese cottages)
  drawChineseHouse(ctx, 17, 67, 11.2, 4.9, 1);
  drawChineseHouse(ctx, 36, 77, 12.6, 5.2, 1);
  drawChineseHouse(ctx, 16, 95, 13.2, 5.4, 1);

  // Right hermitage winding stone staircase anchored from bridgehead -> lower cottage -> upper tea-pavilion & valley mist
  drawStoneStairPath(ctx, [[173, 92], [182, 92], [193, 85], [189, 79], [201, 74]], [2]);
  drawStoneStairPath(ctx, [[182, 93], [195, 103], [187, 115], [199, 128]]);

  // Right misty tea-pavilion (2-tier hermitage) + quiet lower landing cottage
  drawChineseHouse(ctx, 201, 74, 11.2, 5.0, 2);
  drawChineseHouse(ctx, 182, 92, 11.8, 4.9, 1);

  drawSubtleAsciiVeil(ctx, w, h, 0.022);
}

function drawDragonPeak(ctx, w, h) {
  const cx = w * 0.52;

  // Sculptural asymmetric Huangshan dual-crest sacred massif (tall main granite pinnacle + eastern spur)
  const peakGrad = ctx.createLinearGradient(cx - 50, h * 0.07, cx + 56, h);
  peakGrad.addColorStop(0, '#3C6D62');
  peakGrad.addColorStop(0.24, '#2A554A');
  peakGrad.addColorStop(0.56, '#1D423A');
  peakGrad.addColorStop(0.84, '#2C564D');
  peakGrad.addColorStop(1, '#5D877E');
  ctx.fillStyle = peakGrad;

  ctx.beginPath();
  ctx.moveTo(cx - 64, h);
  ctx.lineTo(cx - 55, h * 0.79);
  ctx.lineTo(cx - 46, h * 0.62);
  ctx.lineTo(cx - 47, h * 0.51);
  ctx.lineTo(cx - 35, h * 0.42);
  ctx.lineTo(cx - 30, h * 0.43);
  ctx.lineTo(cx - 24, h * 0.30);
  ctx.lineTo(cx - 17, h * 0.20);
  ctx.lineTo(cx - 12, h * 0.11);
  ctx.lineTo(cx - 7, h * 0.075);
  ctx.lineTo(cx - 1, h * 0.13);
  ctx.lineTo(cx + 4, h * 0.22);
  ctx.lineTo(cx + 12, h * 0.29);
  ctx.lineTo(cx + 18, h * 0.24);
  ctx.lineTo(cx + 24, h * 0.26);
  ctx.lineTo(cx + 30, h * 0.38);
  ctx.lineTo(cx + 39, h * 0.47);
  ctx.lineTo(cx + 46, h * 0.58);
  ctx.lineTo(cx + 54, h * 0.77);
  ctx.lineTo(cx + 62, h);
  ctx.closePath();
  ctx.fill();

  // Chiseled dark pine-slate eastern shadow faces & stepped karst crevices
  ctx.fillStyle = 'rgba(10, 31, 27, 0.42)';
  ctx.beginPath();
  ctx.moveTo(cx - 7, h * 0.075);
  ctx.lineTo(cx - 1, h * 0.13);
  ctx.lineTo(cx + 4, h * 0.22);
  ctx.lineTo(cx + 12, h * 0.29);
  ctx.lineTo(cx + 18, h * 0.24);
  ctx.lineTo(cx + 24, h * 0.26);
  ctx.lineTo(cx + 30, h * 0.38);
  ctx.lineTo(cx + 39, h * 0.47);
  ctx.lineTo(cx + 46, h * 0.58);
  ctx.lineTo(cx + 54, h * 0.77);
  ctx.lineTo(cx + 62, h);
  ctx.lineTo(cx + 6, h);
  ctx.lineTo(cx + 9, h * 0.62);
  ctx.lineTo(cx + 3, h * 0.35);
  ctx.lineTo(cx - 3, h * 0.17);
  ctx.closePath();
  ctx.fill();

  // Secondary sunlit mineral-jade facet along eastern spur crest
  ctx.fillStyle = 'rgba(128, 174, 162, 0.22)';
  ctx.beginPath();
  ctx.moveTo(cx + 18, h * 0.24);
  ctx.lineTo(cx + 12, h * 0.29);
  ctx.lineTo(cx + 14, h * 0.52);
  ctx.lineTo(cx + 21, h * 0.44);
  ctx.closePath();
  ctx.fill();

  // Weathered vertical granite fractures & natural horizontal cliff shelves
  ctx.strokeStyle = 'rgba(9, 28, 24, 0.36)';
  ctx.lineWidth = 0.78;
  ctx.beginPath();
  ctx.moveTo(cx - 15, h * 0.22);
  ctx.lineTo(cx - 19, h * 0.48);
  ctx.moveTo(cx - 31, h * 0.46);
  ctx.lineTo(cx - 37, h * 0.74);
  ctx.moveTo(cx + 7, h * 0.32);
  ctx.lineTo(cx + 13, h * 0.60);
  ctx.moveTo(cx + 27, h * 0.36);
  ctx.lineTo(cx + 35, h * 0.68);
  ctx.moveTo(cx - 25, h * 0.34);
  ctx.lineTo(cx - 7, h * 0.33);
  ctx.moveTo(cx + 14, h * 0.43);
  ctx.lineTo(cx + 33, h * 0.42);
  ctx.stroke();

  // Silky braided silver waterfall cascading from upper saddle cleft into gorge mist
  const wfCenter = ctx.createLinearGradient(0, h * 0.32, 0, h * 0.76);
  wfCenter.addColorStop(0, 'rgba(242, 253, 250, 0.84)');
  wfCenter.addColorStop(0.70, 'rgba(220, 245, 240, 0.54)');
  wfCenter.addColorStop(1, 'rgba(220, 245, 240, 0.04)');
  ctx.strokeStyle = wfCenter;
  ctx.lineWidth = 1.45;
  ctx.beginPath();
  ctx.moveTo(cx + 12, h * 0.32);
  ctx.quadraticCurveTo(cx + 10.5, h * 0.54, cx + 13.5, h * 0.76);
  ctx.stroke();
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(cx + 14.2, h * 0.36);
  ctx.quadraticCurveTo(cx + 13.2, h * 0.55, cx + 15.2, h * 0.72);
  ctx.stroke();

  // Mossy jade crag ledges tucked organically onto stepped rock shelves
  ctx.fillStyle = '#236149';
  ctx.beginPath();
  ctx.ellipse(cx - 34, h * 0.44, 6.4, 1.9, -0.16, 0, Math.PI * 2);
  ctx.ellipse(cx + 22, h * 0.28, 5.4, 1.6, 0.14, 0, Math.PI * 2);
  ctx.ellipse(cx - 17, h * 0.32, 5.8, 1.7, -0.10, 0, Math.PI * 2);
  ctx.ellipse(cx - 41, h * 0.62, 6.2, 1.8, -0.10, 0, Math.PI * 2);
  ctx.ellipse(cx + 38, h * 0.50, 5.8, 1.7, 0.14, 0, Math.PI * 2);
  ctx.fill();

  // Soft diffused overcast daylight rim along western crags & main pinnacle
  ctx.strokeStyle = 'rgba(228, 246, 240, 0.58)';
  ctx.lineWidth = 0.95;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 47, h * 0.51);
  ctx.lineTo(cx - 35, h * 0.42);
  ctx.lineTo(cx - 30, h * 0.43);
  ctx.lineTo(cx - 24, h * 0.30);
  ctx.lineTo(cx - 17, h * 0.20);
  ctx.lineTo(cx - 12, h * 0.11);
  ctx.lineTo(cx - 7, h * 0.075);
  ctx.moveTo(cx + 12, h * 0.29);
  ctx.lineTo(cx + 18, h * 0.24);
  ctx.lineTo(cx + 24, h * 0.26);
  ctx.stroke();

  // Asymmetric gnarled Huangshan cliff pines clinging to rocky outcrops
  drawHuangshanPine(ctx, cx - 35, h * 0.42, -1, 0.95);
  drawHuangshanPine(ctx, cx + 23, h * 0.26, 1, 0.85);
  drawHuangshanPine(ctx, cx + 39, h * 0.49, 1, 0.80);

  // Graceful continuous sanctuary staircases anchored from summit pagoda -> terraces -> bridges -> valley mist
  drawStoneStairPath(
    ctx,
    [[cx - 16, 44], [cx - 5, 51], [cx - 18, 59], [cx - 10, 66], [cx - 28, 74]],
    [1, 3]
  );
  drawStoneStairPath(
    ctx,
    [[cx - 32, 74], [cx - 19, 83], [cx - 5, 92], [cx + 10, 91], [cx + 25, 89]],
    [1]
  );
  drawStoneStairPath(
    ctx,
    [[cx - 5, 93], [cx - 16, 104], [cx - 4, 114], [cx - 13, 127]],
    [2]
  );

  // Soaring slender 3-tier summit sanctuary pagoda perched on high craggy spur
  drawChineseHouse(ctx, cx - 16, 44, 11.4, 4.7, 3);

  // Asymmetric central terraced sanctuary cottages anchored cleanly at bridgeheads & courtyard
  drawChineseHouse(ctx, cx - 32, 74, 11.2, 4.8, 1);
  drawChineseHouse(ctx, cx + 25, 89, 11.4, 4.8, 1);
  drawChineseHouse(ctx, cx - 5, 92, 13.0, 5.3, 1);
}

function drawDragonMistRibbon(ctx, cx, cy, rx, ry, alpha) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / rx);
  const grad = ctx.createRadialGradient(0, 0, rx * 0.06, 0, 0, rx);
  grad.addColorStop(0, `rgba(244, 251, 249, ${alpha.toFixed(3)})`);
  grad.addColorStop(0.52, `rgba(218, 237, 231, ${(alpha * 0.56).toFixed(3)})`);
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
  const swim = Math.sin(t * 2.1 + (isFore ? 0 : 2.2)) * 0.14;
  const sc = (isFront ? 0.94 : 0.78) * (isFore ? 1.0 : 0.85);

  ctx.save();
  ctx.translate(pt.x, pt.y);
  ctx.rotate(angle + swim);
  ctx.scale(sc, sc * flipY);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Swept-back emerald leg tucked gracefully along lower flank
  ctx.strokeStyle = isFront ? '#075835' : '#1E694D';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(0, pt.r * 0.42);
  ctx.quadraticCurveTo(-3.0, pt.r * 0.42 + 2.7, 0.9, pt.r * 0.42 + 4.3);
  ctx.stroke();

  ctx.strokeStyle = isFront ? '#22C476' : '#359870';
  ctx.lineWidth = 1.0;
  ctx.stroke();

  // Delicate flared emerald elbow tuft
  ctx.strokeStyle = isFront ? '#6AF4B0' : '#58B08E';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(-2.4, pt.r * 0.42 + 2.2);
  ctx.quadraticCurveTo(-4.4, pt.r * 0.42 + 2.4, -5.8, pt.r * 0.42 + 3.2);
  ctx.stroke();

  // Three delicate fanned ivory-gold dragon claws
  const pawX = 1.0;
  const pawY = pt.r * 0.42 + 4.3;
  ctx.strokeStyle = isFront ? '#F4D88B' : 'rgba(202, 180, 118, 0.65)';
  ctx.lineWidth = 0.72;
  ctx.beginPath();
  ctx.moveTo(pawX, pawY);
  ctx.lineTo(pawX + 2.5, pawY - 0.5);
  ctx.moveTo(pawX, pawY);
  ctx.lineTo(pawX + 2.3, pawY + 0.85);
  ctx.moveTo(pawX, pawY);
  ctx.lineTo(pawX + 1.0, pawY + 1.9);
  ctx.stroke();
  ctx.restore();
}

function drawDragonBodyRun(ctx, startIdx, endIdx, isFront) {
  if (endIdx - startIdx < 1) return;

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Tapered atmospheric grounding shadow (scales smoothly from neck to slender whip tail)
  ctx.fillStyle = isFront ? 'rgba(5, 44, 28, 0.22)' : 'rgba(14, 62, 44, 0.13)';
  ctx.beginPath();
  for (let i = startIdx; i <= endIdx; i += 1) {
    const p = DRAGON_SPINE[i];
    const sr = p.r * 1.38 + 0.45;
    const ox = p.x + p.px * sr;
    const oy = p.y + p.py * sr + 0.4;
    if (i === startIdx) ctx.moveTo(ox, oy);
    else ctx.lineTo(ox, oy);
  }
  for (let i = endIdx; i >= startIdx; i -= 1) {
    const p = DRAGON_SPINE[i];
    const sr = p.r * 1.38 + 0.45;
    ctx.lineTo(p.x - p.px * sr, p.y - p.py * sr + 0.4);
  }
  ctx.closePath();
  ctx.fill();

  // 2. Sculpted tapered body silhouette (deep imperial pine-emerald shadow contour)
  ctx.fillStyle = isFront ? '#064D2E' : '#186648';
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

  // 3. Vivid sunlit imperial-jade upper torso fill aligned cleanly to anatomical dorsal normal
  ctx.fillStyle = isFront ? '#17BE6E' : '#31A174';
  ctx.beginPath();
  for (let i = startIdx; i <= endIdx; i += 1) {
    const p = DRAGON_SPINE[i];
    const hr = p.r * 0.68;
    const cx0 = p.x + p.ux * p.r * 0.18;
    const cy0 = p.y + p.uy * p.r * 0.18;
    const ox = cx0 + p.px * hr;
    const oy = cy0 + p.py * hr;
    if (i === startIdx) ctx.moveTo(ox, oy);
    else ctx.lineTo(ox, oy);
  }
  for (let i = endIdx; i >= startIdx; i -= 1) {
    const p = DRAGON_SPINE[i];
    const hr = p.r * 0.68;
    const cx0 = p.x + p.ux * p.r * 0.18;
    const cy0 = p.y + p.uy * p.r * 0.18;
    ctx.lineTo(cx0 - p.px * hr, cy0 - p.py * hr);
  }
  ctx.closePath();
  ctx.fill();

  if (!isFront) return;

  // 4. Luminous celadon-mint specular sheen ribbon along sunlit upper flank
  ctx.strokeStyle = 'rgba(154, 252, 206, 0.82)';
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  for (let i = startIdx; i <= endIdx; i += 1) {
    const p = DRAGON_SPINE[i];
    const sx = p.x + p.ux * p.r * 0.44;
    const sy = p.y + p.uy * p.r * 0.44;
    if (i === startIdx) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.stroke();

  // 5. Tapered pale celadon-cream ventral belly plates (scutes) along underside
  ctx.fillStyle = 'rgba(232, 240, 218, 0.86)';
  ctx.beginPath();
  for (let i = startIdx; i <= endIdx; i += 1) {
    const p = DRAGON_SPINE[i];
    const bx = p.x - p.ux * p.r * 0.46;
    const by = p.y - p.uy * p.r * 0.46;
    const bw = p.r * 0.28;
    const ox = bx + p.ux * bw;
    const oy = by + p.uy * bw;
    if (i === startIdx) ctx.moveTo(ox, oy);
    else ctx.lineTo(ox, oy);
  }
  for (let i = endIdx; i >= startIdx; i -= 1) {
    const p = DRAGON_SPINE[i];
    const bx = p.x - p.ux * p.r * 0.46;
    const by = p.y - p.uy * p.r * 0.46;
    const bw = p.r * 0.28;
    ctx.lineTo(bx - p.ux * bw, by - p.uy * bw);
  }
  ctx.closePath();
  ctx.fill();

  // Subtle overlapping emerald scale chevrons & belly scute rib ticks
  ctx.strokeStyle = 'rgba(5, 56, 33, 0.36)';
  ctx.lineWidth = 0.58;
  ctx.beginPath();
  const scaleStart = Math.max(startIdx, 2);
  const scaleEnd = Math.min(endIdx, DRAGON_SAMPLES - 3);
  for (let i = scaleStart; i <= scaleEnd; i += 2) {
    const p = DRAGON_SPINE[i];
    const topX = p.x + p.ux * p.r * 0.32;
    const topY = p.y + p.uy * p.r * 0.32;
    const midX = p.x + p.tx * 0.55 - p.ux * p.r * 0.10;
    const midY = p.y + p.ty * 0.55 - p.uy * p.r * 0.10;
    const botX = p.x - p.ux * p.r * 0.62;
    const botY = p.y - p.uy * p.r * 0.62;
    ctx.moveTo(topX - p.tx * 0.65, topY - p.ty * 0.65);
    ctx.lineTo(midX, midY);
    ctx.lineTo(botX - p.tx * 0.55, botY - p.ty * 0.55);
  }
  ctx.stroke();

  // 6. Fine flowing serrated antique-gold dorsal crest tapering gracefully along the spine
  ctx.strokeStyle = '#DFAD3D';
  ctx.lineWidth = 0.88;
  ctx.beginPath();
  for (let i = scaleStart; i <= scaleEnd; i += 2) {
    const p = DRAGON_SPINE[i];
    const baseX = p.x + p.ux * p.r * 0.78;
    const baseY = p.y + p.uy * p.r * 0.78;
    const spineH = 1.2 + p.r * 0.42;
    const tipX = baseX + p.ux * spineH - p.tx * (1.5 + p.r * 0.25);
    const tipY = baseY + p.uy * spineH - p.ty * (1.5 + p.r * 0.25);
    ctx.moveTo(baseX + p.tx * 0.65, baseY + p.ty * 0.65);
    ctx.lineTo(tipX, tipY);
  }
  ctx.stroke();
}

function drawDragonHead(ctx, head, t, isFront) {
  const angle = Math.atan2(head.ty, head.tx);
  const flipY = head.tx < 0 ? -1 : 1;
  const scale = isFront ? 1.02 : 0.82;

  ctx.save();
  ctx.translate(head.x, head.y);
  ctx.rotate(angle);
  ctx.scale(scale, scale * flipY);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Sleek aerodynamic backward-swept branched golden stag antlers (low graceful flow, never vertical posts)
  ctx.strokeStyle = isFront ? '#C99226' : 'rgba(166, 136, 76, 0.72)';
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  // Primary sweeping beam flowing cleanly backward
  ctx.moveTo(-1.4, -2.7);
  ctx.bezierCurveTo(-5.8, -5.6, -11.0, -6.2, -16.2, -4.4);
  // Graceful upper tine fork
  ctx.moveTo(-6.8, -5.2);
  ctx.quadraticCurveTo(-9.2, -7.8, -12.4, -7.8);
  // Secondary rear fork tip
  ctx.moveTo(-11.4, -5.5);
  ctx.quadraticCurveTo(-13.6, -7.1, -15.8, -6.6);
  // Far-side companion antler tucked cleanly behind
  ctx.moveTo(0.2, -2.3);
  ctx.bezierCurveTo(-4.0, -4.6, -8.6, -4.8, -12.8, -3.3);
  ctx.stroke();

  if (isFront) {
    ctx.strokeStyle = 'rgba(248, 224, 146, 0.76)';
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.moveTo(-2.6, -3.4);
    ctx.bezierCurveTo(-6.6, -5.8, -11.4, -6.3, -15.8, -4.6);
    ctx.stroke();
  }

  // Lush swept-back emerald-teal mane collar blending fluidly into neck
  ctx.strokeStyle = isFront ? '#0B7B4A' : '#2C8662';
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  ctx.moveTo(-2.8, -2.0);
  ctx.quadraticCurveTo(-8.0, -3.5, -13.0, -1.6);
  ctx.moveTo(-3.2, 0.2);
  ctx.quadraticCurveTo(-8.4, 0.7, -12.8, 1.4);
  ctx.moveTo(-2.6, 2.2);
  ctx.quadraticCurveTo(-7.4, 4.4, -11.6, 3.2);
  ctx.stroke();

  if (isFront) {
    ctx.strokeStyle = 'rgba(104, 240, 178, 0.58)';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(-3.4, -1.4);
    ctx.quadraticCurveTo(-8.2, -2.6, -12.2, -1.0);
    ctx.stroke();
  }

  // Sculpted mythic dragon cranium, sleek brow & elongated upturned snout + parted jaw
  const headGrad = ctx.createLinearGradient(-4, -4, 10, 4);
  headGrad.addColorStop(0, isFront ? '#075B36' : '#1E6B4D');
  headGrad.addColorStop(0.50, isFront ? '#1AC272' : '#359B70');
  headGrad.addColorStop(1, isFront ? '#76F6B8' : '#62BC96');
  ctx.fillStyle = headGrad;
  ctx.beginPath();
  ctx.moveTo(-5.0, -2.9);
  ctx.quadraticCurveTo(0.4, -4.7, 4.8, -2.6);
  ctx.lineTo(10.5, -2.5);
  ctx.quadraticCurveTo(12.0, -1.4, 10.0, 0.4);
  ctx.lineTo(4.0, 1.1);
  ctx.lineTo(8.3, 2.4);
  ctx.quadraticCurveTo(4.2, 4.1, -2.8, 3.2);
  ctx.quadraticCurveTo(-5.5, 1.1, -5.0, -2.9);
  ctx.closePath();
  ctx.fill();

  // Crisp deep-emerald contour for daylight sky legibility
  ctx.strokeStyle = isFront ? 'rgba(4, 46, 27, 0.76)' : 'rgba(20, 66, 50, 0.45)';
  ctx.lineWidth = 0.6;
  ctx.stroke();

  // Fierce glowing amber-gold eye framed by sculpted dark brow ridge
  ctx.fillStyle = isFront ? '#052D1B' : '#1E523E';
  ctx.beginPath();
  ctx.ellipse(2.2, -1.35, 1.75, 1.05, -0.20, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = isFront ? '#FFE67E' : '#D9C074';
  ctx.beginPath();
  ctx.ellipse(2.35, -1.30, 1.15, 0.68, -0.20, 0, Math.PI * 2);
  ctx.fill();

  // Delicate flowing golden whisker tendrils streaming gracefully in double S-waves
  const wave1 = Math.sin(t * 2.6) * 1.6;
  const wave2 = Math.cos(t * 2.3 + 1.0) * 1.5;
  ctx.strokeStyle = isFront ? '#D8A234' : 'rgba(176, 146, 78, 0.56)';
  ctx.lineWidth = 0.78;
  ctx.beginPath();
  ctx.moveTo(9.2, -0.35);
  ctx.bezierCurveTo(13.8, 1.1 + wave1 * 0.35, 7.0, 5.4 - wave1 * 0.55, -5.8, 4.8 + wave1 * 0.45);
  ctx.moveTo(8.1, 0.55);
  ctx.bezierCurveTo(12.0, 3.6 + wave2 * 0.35, 4.8, 7.6 - wave2 * 0.55, -7.6, 6.4 + wave2 * 0.45);
  ctx.stroke();

  ctx.restore();
}

function drawDragonTailTuft(ctx, tail, isFront, t) {
  const angle = Math.atan2(-tail.ty, -tail.tx);
  const flutter = Math.sin(t * 2.4) * 0.08;
  ctx.save();
  ctx.translate(tail.x, tail.y);
  ctx.rotate(angle + flutter);
  ctx.lineCap = 'round';

  // Silky feathered emerald-jade & antique-gold calligraphic tail plume
  ctx.strokeStyle = isFront ? '#097E49' : '#2C8662';
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(3.6, -2.6, 7.6, -3.4, 11.4, -1.6);
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(4.4, -0.6, 8.6, 0.4, 13.0, -0.2);
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(3.4, 2.4, 7.2, 3.2, 10.6, 2.2);
  ctx.stroke();

  ctx.strokeStyle = isFront ? '#5EEBA8' : 'rgba(98, 196, 152, 0.60)';
  ctx.lineWidth = 0.65;
  ctx.beginPath();
  ctx.moveTo(0.8, 0);
  ctx.bezierCurveTo(4.2, -1.5, 8.0, -2.0, 11.2, -0.8);
  ctx.stroke();

  ctx.strokeStyle = isFront ? '#E6B748' : 'rgba(184, 154, 84, 0.54)';
  ctx.lineWidth = 0.78;
  ctx.beginPath();
  ctx.moveTo(1.2, 0);
  ctx.bezierCurveTo(4.8, -1.1, 8.8, -1.1, 12.2, -0.4);
  ctx.moveTo(1.2, 0);
  ctx.bezierCurveTo(4.4, 1.3, 8.0, 1.9, 11.0, 1.4);
  ctx.stroke();
  ctx.restore();
}

function drawDragonPass(ctx, isFront, t) {
  ctx.save();
  if (!isFront) {
    ctx.globalAlpha = 0.86;
  }

  // Partition continuous runs on this depth side with smooth overlap at z=0 for seamless edge wraps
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
  const forePt = DRAGON_SPINE[Math.round(DRAGON_SAMPLES * 0.17)];
  if ((isFront && forePt.z > 0.10) || (!isFront && forePt.z <= -0.10)) {
    drawDragonLimb(ctx, forePt, isFront, true, t);
  }
  const hindPt = DRAGON_SPINE[Math.round(DRAGON_SAMPLES * 0.55)];
  if ((isFront && hindPt.z > 0.10) || (!isFront && hindPt.z <= -0.10)) {
    drawDragonLimb(ctx, hindPt, isFront, false, t);
  }

  const tail = DRAGON_SPINE[DRAGON_SAMPLES];
  if ((isFront && tail.z > 0) || (!isFront && tail.z <= 0)) {
    drawDragonTailTuft(ctx, tail, isFront, t);
  }

  const head = DRAGON_SPINE[0];
  if ((isFront && head.z > 0) || (!isFront && head.z <= 0)) {
    drawDragonHead(ctx, head, t, isFront);
  }

  ctx.restore();
}

function drawDragonDynamic(ctx, w, h, t) {
  const cx = w * 0.52;
  const thetaHead = 0.78 + (t - 1.4) * 0.48;

  // Populate reusable silky 3D calligraphic S-curve spine weaving behind & in front of peak & summit mist
  for (let i = 0; i <= DRAGON_SAMPLES; i += 1) {
    const s = i / DRAGON_SAMPLES;
    const theta = thetaHead - s * Math.PI * 2.85;
    const z = Math.sin(theta);
    const wave1 = Math.sin(s * 14.2 - t * 2.15);
    const wave2 = Math.sin(s * 6.8 - t * 1.25 + 0.85);
    const tailS = s > 0.66 ? (s - 0.66) / 0.34 : 0;
    const tailWhip = tailS * tailS * Math.sin(s * 19.5 - t * 2.55) * 6.2;

    const orbitRx = 39 + s * 27 + wave1 * 4.3 + wave2 * 2.2;
    const yBase = h * (0.19 + s * 0.54);
    const waveY = wave1 * 6.6 + wave2 * 2.6 + Math.cos(theta) * 2.2 + tailWhip;

    const pt = DRAGON_SPINE[i];
    pt.x = cx + Math.cos(theta) * orbitRx;
    pt.y = yBase + waveY;
    pt.z = z;

    // Sleek muscular forebody tapering seamlessly into a graceful flowing whip tail
    const bodyTaper = s < 0.12
      ? 2.35 + (s / 0.12) * 1.65
      : 4.0 * Math.pow(1 - (s - 0.12) / 0.88, 0.84) + 0.62;
    pt.r = bodyTaper * (0.86 + 0.14 * z);
  }

  // Compute smooth unit tangents (tail -> head), ribbon normals, and continuous upright dorsal vectors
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

    const sgn = Math.tanh(-pt.tx * 3.5);
    const rawUx = -pt.ty * sgn;
    const rawUy = pt.tx * sgn - 0.32;
    const uLen = Math.hypot(rawUx, rawUy) || 1;
    pt.ux = rawUx / uLen;
    pt.uy = rawUy / uLen;
  }

  const mistDrift = Math.sin(t * 0.42) * 6.0;
  const summitDrift = Math.cos(t * 0.34) * 5.2;

  // Layer 1: Dragon coils weaving BEHIND the central massif & upper summit mist
  drawDragonPass(ctx, false, t);

  // Layer 2: Ethereal high-altitude cloud bands curling BEHIND the central summit & upper peaks
  drawCurlingMistBand(
    ctx,
    w * 0.16 + summitDrift * 0.6,
    h * 0.21,
    w * 0.35 + summitDrift,
    h * 0.12,
    w * 0.62 - summitDrift * 0.5,
    h * 0.24,
    w * 0.84 + summitDrift * 0.5,
    h * 0.16,
    13,
    0.66
  );
  drawCurlingMistBand(
    ctx,
    w * 0.26 - summitDrift * 0.5,
    h * 0.32,
    w * 0.44,
    h * 0.26,
    w * 0.64,
    h * 0.35,
    w * 0.82 - summitDrift * 0.4,
    h * 0.29,
    12,
    0.58
  );

  // Dreamy chasm mist pockets directly beneath the asymmetric bridges (silhouettes slender arches)
  drawDragonMistRibbon(ctx, w * 0.28 - mistDrift * 0.45, h * 0.62, 42, 14, 0.58);
  drawDragonMistRibbon(ctx, w * 0.73 + mistDrift * 0.45, h * 0.72, 44, 15, 0.58);

  // Layer 3: Sculptural asymmetric central mountain + 3-tier summit pagoda + cottages + grounded stairs
  drawDragonPeak(ctx, w, h);

  // Layer 4: Asymmetric slender arched stone-and-timber chasm bridges at distinct heights
  drawMountainBridge(ctx, 49, 79, 82, 74, 5.6);
  drawMountainBridge(ctx, 143, 89, 173, 92, 5.2);

  // Layer 5: Ethereal curling summit mist weaving gracefully ACROSS the upper peaks & high pagoda collar
  drawCurlingMistBand(
    ctx,
    w * 0.04 + summitDrift * 0.45,
    h * 0.35,
    w * 0.22 + summitDrift * 0.6,
    h * 0.28,
    w * 0.38 + summitDrift * 0.4,
    h * 0.36,
    w * 0.54 + summitDrift * 0.6,
    h * 0.31,
    9.5,
    0.54
  );
  drawCurlingMistBand(
    ctx,
    w * 0.42 - summitDrift * 0.5,
    h * 0.20,
    w * 0.56 - summitDrift * 0.4,
    h * 0.14,
    w * 0.72 - summitDrift * 0.5,
    h * 0.24,
    w * 0.94 - summitDrift * 0.3,
    h * 0.29,
    10.5,
    0.52
  );
  // Mid-slope drifting valley mist cushions
  drawDragonMistRibbon(ctx, w * 0.26 + mistDrift, h * 0.82, 50, 14, 0.54);
  drawDragonMistRibbon(ctx, w * 0.76 - mistDrift * 0.8, h * 0.83, 52, 14, 0.52);
  drawDragonMistRibbon(ctx, w * 0.52 + mistDrift * 0.45, h * 0.91, 74, 15, 0.52);

  // Layer 6: Graceful emerald-jade dragon coils, limbs, gilded dorsal crest, head & tail sweeping IN FRONT
  drawDragonPass(ctx, true, t);

  // Whisper-thin summit mist filament drifting softly in front of upper right peak & dragon shoulder
  drawCurlingMistBand(
    ctx,
    w * 0.50 + summitDrift * 0.4,
    h * 0.32,
    w * 0.65 + summitDrift * 0.5,
    h * 0.27,
    w * 0.78 + summitDrift * 0.3,
    h * 0.35,
    w * 0.95 + summitDrift * 0.4,
    h * 0.31,
    7.5,
    0.34
  );

  // Layer 7: Asymmetric subtle foreground karst framing veiled in lush valley cloud sea
  const fgGrad = ctx.createLinearGradient(0, h * 0.84, 0, h);
  fgGrad.addColorStop(0, '#2B5349');
  fgGrad.addColorStop(1, '#58847A');
  ctx.fillStyle = fgGrad;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.86);
  ctx.lineTo(w * 0.10, h * 0.92);
  ctx.lineTo(w * 0.18, h);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(w, h);
  ctx.lineTo(w, h * 0.90);
  ctx.lineTo(w * 0.91, h * 0.94);
  ctx.lineTo(w * 0.84, h);
  ctx.closePath();
  ctx.fill();

  // Lush billowing valley cloud sea softly veiling lower mountain feet
  drawDragonMistRibbon(ctx, w * 0.23 - mistDrift * 0.65, h * 0.96, 76, 16, 0.78);
  drawDragonMistRibbon(ctx, w * 0.77 + mistDrift * 0.55, h * 0.96, 76, 16, 0.76);
  drawDragonMistRibbon(ctx, w * 0.50 - mistDrift * 0.45, h * 0.99, 98, 17, 0.84);
}

/* ---------- Scene 5: Kyoto Rain (Warm Nocturnal Sanctuary, Pagoda, Shoji & Lanterns) ---------- */

const KYOTO_RAIN_STREAKS = Object.freeze([
  [18, 0.12, 16, 1.05, 0.42], [38, 0.48, 22, 1.35, 0.58], [56, 0.82, 14, 0.92, 0.40],
  [74, 0.26, 20, 1.25, 0.52], [94, 0.64, 15, 0.96, 0.36], [112, 0.08, 18, 1.15, 0.42],
  [132, 0.54, 16, 1.02, 0.44], [150, 0.90, 22, 1.38, 0.60], [168, 0.34, 18, 1.20, 0.56],
  [188, 0.72, 15, 0.98, 0.48], [206, 0.18, 20, 1.28, 0.52], [26, 0.62, 13, 0.88, 0.34],
  [64, 0.44, 17, 1.18, 0.50], [104, 0.78, 13, 0.90, 0.34], [142, 0.22, 19, 1.22, 0.48],
  [178, 0.58, 16, 1.08, 0.54]
]);

function drawKyotoCurvedRoof(ctx, cx, y, halfW, ridgeH, lift, fillStyle, rimStyle) {
  ctx.beginPath();
  ctx.moveTo(cx - halfW, y - lift);
  ctx.quadraticCurveTo(cx - halfW * 0.45, y - ridgeH * 0.42, cx, y - ridgeH);
  ctx.quadraticCurveTo(cx + halfW * 0.45, y - ridgeH * 0.42, cx + halfW, y - lift);
  ctx.quadraticCurveTo(cx + halfW * 0.55, y + 3.2, cx, y + 2.2);
  ctx.quadraticCurveTo(cx - halfW * 0.55, y + 3.2, cx - halfW, y - lift);
  ctx.closePath();
  ctx.fillStyle = fillStyle;
  ctx.fill();
  if (rimStyle) {
    ctx.strokeStyle = rimStyle;
    ctx.lineWidth = 0.85;
    ctx.stroke();
  }
}

function drawKyotoShoji(ctx, x, y, w, h, cols, rows) {
  const glow = ctx.createRadialGradient(x + w * 0.5, y + h * 0.58, 1, x + w * 0.5, y + h * 0.52, Math.max(w, h) * 0.75);
  glow.addColorStop(0, '#FFE09E');
  glow.addColorStop(0.55, '#E99B45');
  glow.addColorStop(1, '#AE4D20');
  ctx.fillStyle = glow;
  ctx.fillRect(x, y, w, h);

  ctx.strokeStyle = '#1D130F';
  ctx.lineWidth = 1.0;
  for (let c = 1; c < cols; c += 1) {
    const lx = x + (w * c) / cols;
    ctx.beginPath();
    ctx.moveTo(lx, y);
    ctx.lineTo(lx, y + h);
    ctx.stroke();
  }
  for (let r = 1; r < rows; r += 1) {
    const ly = y + (h * r) / rows;
    ctx.beginPath();
    ctx.moveTo(x, ly);
    ctx.lineTo(x + w, ly);
    ctx.stroke();
  }
  ctx.lineWidth = 1.4;
  ctx.strokeRect(x, y, w, h);
}

function drawKyotoStatic(ctx, w, h) {
  const horizonY = h * 0.61;

  // Nocturnal rain-washed indigo-plum-to-amber Kyoto sky
  const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
  sky.addColorStop(0, '#090A14');
  sky.addColorStop(0.52, '#1A1621');
  sky.addColorStop(1, '#3A231B');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, horizonY + 1);

  // Soft veiled moonlit rain-cloud break
  const moonGlow = ctx.createRadialGradient(w * 0.58, h * 0.20, 2, w * 0.58, h * 0.20, 44);
  moonGlow.addColorStop(0, 'rgba(226, 224, 212, 0.28)');
  moonGlow.addColorStop(0.45, 'rgba(156, 158, 186, 0.10)');
  moonGlow.addColorStop(1, 'rgba(20, 18, 28, 0)');
  ctx.fillStyle = moonGlow;
  ctx.fillRect(0, 0, w, horizonY);

  // Layered misty Higashiyama ridges
  ctx.fillStyle = '#191620';
  ctx.beginPath();
  ctx.moveTo(0, horizonY);
  ctx.quadraticCurveTo(w * 0.28, h * 0.34, w * 0.50, h * 0.44);
  ctx.quadraticCurveTo(w * 0.76, h * 0.36, w, h * 0.47);
  ctx.lineTo(w, horizonY);
  ctx.closePath();
  ctx.fill();

  // Golden temple-hill mist halo behind the central Yasaka Pagoda
  const pagHalo = ctx.createRadialGradient(w * 0.49, horizonY - 18, 2, w * 0.49, horizonY - 18, 42);
  pagHalo.addColorStop(0, 'rgba(232, 134, 68, 0.34)');
  pagHalo.addColorStop(1, 'rgba(54, 30, 22, 0)');
  ctx.fillStyle = pagHalo;
  ctx.fillRect(w * 0.25, h * 0.14, w * 0.50, horizonY - h * 0.14);

  // Distant 5-tiered Yasaka Kyoto Pagoda centered down the alley corridor
  const pagX = w * 0.49;
  const pagBaseY = horizonY - 2;
  for (let tier = 0; tier < 5; tier += 1) {
    const ty = pagBaseY - 7 - tier * 8.4;
    const hw = 16.5 - tier * 2.0;
    ctx.fillStyle = '#181214';
    ctx.fillRect(pagX - hw * 0.52, ty - 5.5, hw * 1.04, 7.5);
    ctx.fillStyle = 'rgba(218, 196, 174, 0.45)';
    ctx.fillRect(pagX - hw * 0.48, ty - 4.8, hw * 0.96, 1.2);
    ctx.fillStyle = 'rgba(248, 180, 90, 0.78)';
    ctx.fillRect(pagX - 1.3, ty - 3.0, 2.6, 2.8);
    drawKyotoCurvedRoof(ctx, pagX, ty - 4.6, hw, 4.4, 2.3, '#231919', 'rgba(220, 162, 108, 0.26)');
  }
  ctx.strokeStyle = '#382B28';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(pagX, pagBaseY - 49);
  ctx.lineTo(pagX, pagBaseY - 62);
  ctx.stroke();

  // Overhead sagging utility wires slung across the rainy night sky
  ctx.strokeStyle = 'rgba(18, 14, 20, 0.80)';
  ctx.lineWidth = 0.8;
  for (let k = 0; k < 3; k += 1) {
    const wy = h * (0.14 + k * 0.08);
    ctx.beginPath();
    ctx.moveTo(w * 0.20, wy);
    ctx.quadraticCurveTo(w * 0.50, wy + 12 - k * 2, w * 0.80, wy + (k % 2 === 0 ? 3 : -2));
    ctx.stroke();
  }

  // Receding perspective left & right machiya alley facades
  ctx.fillStyle = '#15100F';
  ctx.beginPath();
  ctx.moveTo(0, h * 0.14);
  ctx.lineTo(w * 0.34, h * 0.34);
  ctx.lineTo(w * 0.34, horizonY);
  ctx.lineTo(0, horizonY);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(w, h * 0.16);
  ctx.lineTo(w * 0.66, h * 0.34);
  ctx.lineTo(w * 0.66, horizonY);
  ctx.lineTo(w, horizonY);
  ctx.closePath();
  ctx.fill();

  // Warm shoji shopfronts & upstairs windows on both alley sides
  drawKyotoShoji(ctx, w * 0.03, h * 0.43, w * 0.22, h * 0.17, 4, 3);
  drawKyotoShoji(ctx, w * 0.03, h * 0.23, w * 0.18, h * 0.11, 3, 2);
  drawKyotoShoji(ctx, w * 0.74, h * 0.43, w * 0.23, h * 0.17, 4, 3);
  drawKyotoShoji(ctx, w * 0.78, h * 0.25, w * 0.18, h * 0.10, 3, 2);

  // Swaying indigo noren curtain on left foreground doorway
  ctx.fillStyle = '#1B283C';
  for (let flap = 0; flap < 3; flap += 1) {
    ctx.fillRect(w * 0.05 + flap * 14, h * 0.43, 12, 10);
  }

  // Projecting sloped perspective kawara eaves
  ctx.fillStyle = '#241A19';
  ctx.beginPath();
  ctx.moveTo(0, h * 0.38);
  ctx.lineTo(w * 0.35, h * 0.44);
  ctx.lineTo(w * 0.33, h * 0.47);
  ctx.lineTo(0, h * 0.43);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(w, h * 0.39);
  ctx.lineTo(w * 0.65, h * 0.44);
  ctx.lineTo(w * 0.67, h * 0.47);
  ctx.lineTo(w, h * 0.44);
  ctx.closePath();
  ctx.fill();

  // Restrained vertical Japanese neon blade signs (Sakura-rose left, Electric Cyan right)
  const roseHalo = ctx.createRadialGradient(w * 0.29, h * 0.33, 2, w * 0.29, h * 0.33, 24);
  roseHalo.addColorStop(0, 'rgba(248, 68, 134, 0.52)');
  roseHalo.addColorStop(1, 'rgba(248, 68, 134, 0)');
  ctx.fillStyle = roseHalo;
  ctx.fillRect(w * 0.16, h * 0.16, 56, 52);

  ctx.fillStyle = '#160C12';
  ctx.fillRect(w * 0.27, h * 0.23, 8.5, 22);
  ctx.strokeStyle = '#FF4D8A';
  ctx.lineWidth = 1.3;
  ctx.strokeRect(w * 0.27 + 0.8, h * 0.23 + 0.8, 6.9, 20.4);
  ctx.fillStyle = '#FFD0E2';
  ctx.fillRect(w * 0.27 + 3.0, h * 0.23 + 4.5, 2.5, 3);
  ctx.fillRect(w * 0.27 + 3.0, h * 0.23 + 10, 2.5, 3);
  ctx.fillRect(w * 0.27 + 3.0, h * 0.23 + 15.5, 2.5, 3);

  const cyanHalo = ctx.createRadialGradient(w * 0.70, h * 0.35, 2, w * 0.70, h * 0.35, 22);
  cyanHalo.addColorStop(0, 'rgba(42, 228, 242, 0.48)');
  cyanHalo.addColorStop(1, 'rgba(42, 228, 242, 0)');
  ctx.fillStyle = cyanHalo;
  ctx.fillRect(w * 0.58, h * 0.18, 54, 50);

  ctx.fillStyle = '#0A1519';
  ctx.fillRect(w * 0.68, h * 0.26, 7.8, 19);
  ctx.strokeStyle = '#2CE6F2';
  ctx.lineWidth = 1.25;
  ctx.strokeRect(w * 0.68 + 0.8, h * 0.26 + 0.8, 6.2, 17.4);
  ctx.fillStyle = '#C8FAFF';
  ctx.fillRect(w * 0.68 + 2.7, h * 0.26 + 4, 2.4, 2.5);
  ctx.fillRect(w * 0.68 + 2.7, h * 0.26 + 9, 2.4, 2.5);
  ctx.fillRect(w * 0.68 + 2.7, h * 0.26 + 13.5, 2.4, 2.5);

  // Rain-slicked perspective flagstone alley floor
  const ground = ctx.createLinearGradient(0, horizonY, 0, h);
  ground.addColorStop(0, '#1B1415');
  ground.addColorStop(0.45, '#140F11');
  ground.addColorStop(1, '#0D0A0B');
  ctx.fillStyle = ground;
  ctx.fillRect(0, horizonY, w, h - horizonY);

  // Perspective alley walkway curb lines converging to center vanishing point
  ctx.strokeStyle = 'rgba(255, 214, 174, 0.10)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(w * 0.42, horizonY);
  ctx.lineTo(w * 0.16, h);
  ctx.moveTo(w * 0.58, horizonY);
  ctx.lineTo(w * 0.84, h);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(6, 4, 5, 0.55)';
  for (let row = 1; row <= 5; row += 1) {
    const ry = horizonY + Math.pow(row / 5, 1.72) * (h - horizonY);
    ctx.beginPath();
    ctx.moveTo(0, ry);
    ctx.lineTo(w, ry);
    ctx.stroke();
  }

  // Upper-right Momiji crimson maple corner accent + upper-left cedar eave
  ctx.fillStyle = '#0D0908';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w * 0.24, 0);
  ctx.lineTo(0, h * 0.13);
  ctx.closePath();
  ctx.fill();
}

function drawKyotoDynamic(ctx, w, h, t) {
  const horizonY = h * 0.61;
  const lanterns = [
    [w * 0.26, h * 0.45, 4.0, 6.8, 0.4],
    [w * 0.35, h * 0.47, 2.8, 4.8, 1.9],
    [w * 0.74, h * 0.45, 4.0, 6.8, 3.2],
    [w * 0.65, h * 0.47, 2.8, 4.8, 4.7]
  ];

  // Shimmering vertical amber + subtle sakura-rose & electric-cyan neon reflections on wet flagstones
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, horizonY, w, h - horizonY);
  ctx.clip();

  const roseFlick = 0.90 + 0.10 * Math.sin(t * 2.4);
  const roseRef = ctx.createLinearGradient(0, horizonY, 0, h);
  roseRef.addColorStop(0, `rgba(248, 66, 132, ${(0.38 * roseFlick).toFixed(3)})`);
  roseRef.addColorStop(0.65, `rgba(210, 42, 108, ${(0.18 * roseFlick).toFixed(3)})`);
  roseRef.addColorStop(1, 'rgba(180, 32, 92, 0)');
  ctx.fillStyle = roseRef;
  ctx.beginPath();
  ctx.moveTo(w * 0.26, horizonY);
  ctx.lineTo(w * 0.34, horizonY);
  ctx.lineTo(w * 0.27, h);
  ctx.lineTo(w * 0.11, h);
  ctx.closePath();
  ctx.fill();

  const cyanFlick = 0.90 + 0.10 * Math.cos(t * 2.1);
  const cyanRef = ctx.createLinearGradient(0, horizonY, 0, h);
  cyanRef.addColorStop(0, `rgba(40, 224, 240, ${(0.36 * cyanFlick).toFixed(3)})`);
  cyanRef.addColorStop(0.65, `rgba(24, 168, 192, ${(0.16 * cyanFlick).toFixed(3)})`);
  cyanRef.addColorStop(1, 'rgba(16, 120, 148, 0)');
  ctx.fillStyle = cyanRef;
  ctx.beginPath();
  ctx.moveTo(w * 0.66, horizonY);
  ctx.lineTo(w * 0.74, horizonY);
  ctx.lineTo(w * 0.88, h);
  ctx.lineTo(w * 0.72, h);
  ctx.closePath();
  ctx.fill();

  for (let i = 0; i < lanterns.length; i += 1) {
    const [lx, , rx, , phase] = lanterns[i];
    const sway = Math.sin(t * 0.9 + phase) * 1.2;
    const flick = 0.86 + 0.14 * Math.sin(t * 3.1 + phase * 2.0);
    const refGrad = ctx.createLinearGradient(0, horizonY, 0, h);
    refGrad.addColorStop(0, `rgba(250, 168, 76, ${(0.42 * flick).toFixed(3)})`);
    refGrad.addColorStop(0.55, `rgba(222, 114, 46, ${(0.22 * flick).toFixed(3)})`);
    refGrad.addColorStop(1, 'rgba(180, 78, 30, 0)');
    ctx.fillStyle = refGrad;
    ctx.beginPath();
    ctx.moveTo(lx + sway - rx * 1.1, horizonY);
    ctx.lineTo(lx + sway + rx * 1.1, horizonY);
    ctx.lineTo(lx + sway + rx * 2.8, h);
    ctx.lineTo(lx + sway - rx * 2.8, h);
    ctx.closePath();
    ctx.fill();
  }

  // Expanding concentric raindrop ripples catching amber, rose & cyan glints
  for (let r = 0; r < 5; r += 1) {
    const life = (t * (0.45 + r * 0.08) + r * 0.23) % 1;
    const rx = (0.16 + ((r * 0.19 + Math.floor(t * 0.45 + r * 0.23) * 0.17) % 0.68)) * w;
    const ry = horizonY + 8 + ((r * 10) % 34);
    const rad = 2.5 + life * 12.5;
    const alpha = (1 - life) * Math.min(1, life * 6) * 0.46;
    ctx.strokeStyle = rx < w * 0.38
      ? `rgba(255, 134, 178, ${alpha.toFixed(3)})`
      : rx > w * 0.62
        ? `rgba(116, 236, 246, ${alpha.toFixed(3)})`
        : `rgba(248, 198, 132, ${alpha.toFixed(3)})`;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.ellipse(rx, ry, rad, rad * 0.34, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // Four receding swaying Kyoto paper lanterns (chochin) + volumetric warm halos
  for (let i = 0; i < lanterns.length; i += 1) {
    const [ax, ay, rx, ry, phase] = lanterns[i];
    const sway = Math.sin(t * 0.9 + phase) * 1.3;
    const flick = 0.93 + 0.07 * Math.sin(t * 3.2 + phase * 1.9);
    const cx = ax + sway;
    const cy = ay + ry + 2.5;

    const halo = ctx.createRadialGradient(cx, cy, 1, cx, cy, ry * 4.2);
    halo.addColorStop(0, `rgba(255, 184, 92, ${(0.34 * flick).toFixed(3)})`);
    halo.addColorStop(0.45, `rgba(226, 108, 44, ${(0.13 * flick).toFixed(3)})`);
    halo.addColorStop(1, 'rgba(200, 84, 30, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, ry * 4.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#18110E';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(cx, cy - ry);
    ctx.stroke();

    const bodyGrad = ctx.createRadialGradient(cx, cy, 0.5, cx, cy, ry * 1.15);
    bodyGrad.addColorStop(0, '#FFF0BE');
    bodyGrad.addColorStop(0.5, '#F59B42');
    bodyGrad.addColorStop(1, '#C84820');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#160F0D';
    ctx.fillRect(cx - rx * 0.58, cy - ry - 0.7, rx * 1.16, 1.8);
    ctx.fillRect(cx - rx * 0.52, cy + ry - 1.0, rx * 1.04, 1.6);
  }

  // Slanted Kyoto rain streaks tinted dynamically near lanterns & subtle neon signs
  ctx.lineWidth = 0.85;
  for (let i = 0; i < KYOTO_RAIN_STREAKS.length; i += 1) {
    const [bx, ySeed, len, speed, alpha] = KYOTO_RAIN_STREAKS[i];
    const p = (ySeed + t * speed) % 1;
    const y0 = p * (h + 20) - 16;
    const x0 = ((bx - p * 24) % w + w) % w;
    if (Math.hypot(x0 - w * 0.29, y0 - h * 0.34) < 34) {
      ctx.strokeStyle = `rgba(255, 140, 186, ${(alpha * 0.78).toFixed(3)})`;
    } else if (Math.hypot(x0 - w * 0.70, y0 - h * 0.36) < 34) {
      ctx.strokeStyle = `rgba(118, 240, 248, ${(alpha * 0.76).toFixed(3)})`;
    } else if (Math.hypot(x0 - w * 0.26, y0 - h * 0.52) < 36 || Math.hypot(x0 - w * 0.74, y0 - h * 0.52) < 36) {
      ctx.strokeStyle = `rgba(255, 206, 134, ${(alpha * 0.80).toFixed(3)})`;
    } else {
      ctx.strokeStyle = `rgba(196, 186, 188, ${(alpha * 0.48).toFixed(3)})`;
    }
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 - len * 0.17, y0 + len);
    ctx.stroke();
  }
}

function drawSceneStatic(ctx, sceneId, w, h) {
  if (sceneId === 'underwater') {
    drawUnderwaterStatic(ctx, w, h);
  } else if (sceneId === 'beach') {
    drawBeachStatic(ctx, w, h);
  } else if (sceneId === 'dragon') {
    drawDragonStatic(ctx, w, h);
  } else if (sceneId === 'kyoto') {
    drawKyotoStatic(ctx, w, h);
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
  } else if (sceneId === 'kyoto') {
    drawKyotoDynamic(ctx, w, h, timeSec);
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
 * @param {object} [options.sound]
 * @param {string} [options.version]
 * @param {(nextConfig: typeof DEFAULT_CONFIG, patch: Record<string, unknown>) => void} [options.onConfigChange]
 * @param {() => void} [options.onUninstall]
 * @returns {{ updateConfig: (nextConfig: Partial<typeof DEFAULT_CONFIG>) => void, open: () => void, close: () => void, toggle: () => void, isOpen: () => boolean, destroy: () => void }}
 */
export function createSettingsPopover({
  mountEl,
  config,
  sound,
  version,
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
  let popoverOpen = false;
  let destroyed = false;

  let rafId = 0;
  let lastThumbPaintAt = 0;
  let skipNextRafPaint = false;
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
  const supportsPositionArea =
    supportsNativePopover &&
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('position-area: block-end');
  const needsPopoverPositionFallback = supportsNativePopover && !supportsPositionArea;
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
  if (supportsPositionArea) {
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
    if (supportsPositionArea) {
      popover.style.setProperty('position-anchor', anchorName);
    }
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
  const rawVersion = typeof version === 'string' && version.trim().length > 0 ? version.trim() : '0.4.0';
  meta.textContent = rawVersion.startsWith('v') ? rawVersion : `v${rawVersion}`;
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
      if (sound && typeof sound.playSceneSwitch === 'function') {
        sound.playSceneSwitch(cardSpec.id);
      }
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
    if (sound && typeof sound.playToggle === 'function') {
      sound.playToggle(nextScene !== 'off');
    }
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

  // Row 3: Still mode (freezes 3D backdrop as crisp 0% GPU static frame)
  const stillRow = document.createElement('div');
  stillRow.className = 'at-setting-row';
  const stillLabel = document.createElement('span');
  stillLabel.id = `${uid}-still-mode-label`;
  stillLabel.className = 'at-setting-label';
  stillLabel.textContent = 'Still mode';
  const stillControl = document.createElement('div');
  stillControl.className = 'at-setting-control';
  const stillSwitch = document.createElement('button');
  stillSwitch.type = 'button';
  stillSwitch.className = 'at-switch';
  stillSwitch.dataset.setting = 'reducedMotion';
  stillSwitch.setAttribute('role', 'switch');
  stillSwitch.setAttribute('aria-labelledby', stillLabel.id);
  const stillSwitchThumb = document.createElement('span');
  stillSwitchThumb.className = 'at-switch-thumb';
  stillSwitchThumb.setAttribute('aria-hidden', 'true');
  stillSwitch.appendChild(stillSwitchThumb);
  stillSwitch.addEventListener('click', () => {
    if (currentConfig.asciiScene === 'off') return;
    const nextReduced = !currentConfig.reducedMotion;
    if (sound && typeof sound.playToggle === 'function') {
      sound.playToggle(nextReduced);
    }
    commitPatch({ reducedMotion: nextReduced });
  });
  stillControl.appendChild(stillSwitch);
  stillRow.appendChild(stillLabel);
  stillRow.appendChild(stillControl);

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
    const nextEnabled = !currentConfig.messageBoxes;
    if (sound && typeof sound.playToggle === 'function') {
      sound.playToggle(nextEnabled);
    }
    commitPatch({ messageBoxes: nextEnabled });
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
    const nextEnabled = !currentConfig.effortSlider;
    if (sound && typeof sound.playToggle === 'function') {
      sound.playToggle(nextEnabled);
    }
    commitPatch({ effortSlider: nextEnabled });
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

  // Row 8: 3-way segmented Sound profile control (Off | Focused | Full)
  const soundRow = document.createElement('div');
  soundRow.className = 'at-setting-row at-setting-row-segmented';
  const soundLabel = document.createElement('span');
  soundLabel.id = `${uid}-sound-label`;
  soundLabel.className = 'at-setting-label';
  soundLabel.textContent = 'Sound';
  const soundControl = document.createElement('div');
  soundControl.className = 'at-setting-control';
  const soundGroup = document.createElement('div');
  soundGroup.className = 'at-segmented';
  soundGroup.setAttribute('role', 'radiogroup');
  soundGroup.setAttribute('aria-label', 'Sound effects');
  soundGroup.dataset.setting = 'soundMode';

  const soundModeButtons = new Map();

  function selectSoundMode(mode, { focusButton = false } = {}) {
    let patch;
    if (mode === 'off') {
      patch = { soundEffects: false };
    } else if (mode === 'focused') {
      patch = { soundEffects: true, soundProfile: 'focused' };
    } else {
      patch = { soundEffects: true, soundProfile: 'full' };
    }
    commitPatch(patch);
    if (mode !== 'off' && sound && typeof sound.playToggle === 'function') {
      sound.playToggle(true);
    }
    if (focusButton) {
      const targetBtn = soundModeButtons.get(mode);
      if (targetBtn && typeof targetBtn.focus === 'function') {
        targetBtn.focus();
      }
    }
  }

  for (const modeSpec of SOUND_MODES) {
    const segBtn = document.createElement('button');
    segBtn.type = 'button';
    segBtn.className = 'at-segment-btn';
    segBtn.setAttribute('role', 'radio');
    segBtn.setAttribute('aria-checked', 'false');
    segBtn.dataset.soundMode = modeSpec.id;
    segBtn.tabIndex = -1;
    segBtn.textContent = modeSpec.label;
    segBtn.addEventListener('click', () => {
      selectSoundMode(modeSpec.id);
    });
    soundModeButtons.set(modeSpec.id, segBtn);
    soundGroup.appendChild(segBtn);
  }

  soundGroup.addEventListener('keydown', (event) => {
    const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const order = SOUND_MODES.map((m) => m.id);
    const activeBtn = event.target && typeof event.target.closest === 'function'
      ? event.target.closest('[data-sound-mode]')
      : null;
    const currentMode = activeBtn ? activeBtn.dataset.soundMode : getActiveSoundMode();
    const idx = Math.max(0, order.indexOf(currentMode));
    let nextIdx = idx;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIdx = (idx + 1) % order.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIdx = (idx - 1 + order.length) % order.length;
    } else if (event.key === 'Home') {
      nextIdx = 0;
    } else if (event.key === 'End') {
      nextIdx = order.length - 1;
    }
    selectSoundMode(order[nextIdx], { focusButton: true });
  });

  soundControl.appendChild(soundGroup);
  soundRow.appendChild(soundLabel);
  soundRow.appendChild(soundControl);

  // Row 9: Sound volume slider
  const soundVolRow = document.createElement('div');
  soundVolRow.className = 'at-setting-row';
  const soundVolLabel = document.createElement('label');
  soundVolLabel.className = 'at-setting-label';
  soundVolLabel.htmlFor = `${uid}-sound-volume`;
  soundVolLabel.textContent = 'Sound volume';
  const soundVolControl = document.createElement('div');
  soundVolControl.className = 'at-setting-control';
  const soundVolRange = document.createElement('input');
  soundVolRange.id = `${uid}-sound-volume`;
  soundVolRange.type = 'range';
  soundVolRange.className = 'at-range';
  soundVolRange.dataset.setting = 'soundVolume';
  soundVolRange.min = '0';
  soundVolRange.max = '100';
  soundVolRange.step = '1';
  soundVolRange.addEventListener('input', () => {
    const pct = Number(soundVolRange.value);
    syncRangeTrack(soundVolRange, pct);
    commitPatch({ soundVolume: Math.min(1, Math.max(0, pct / 100)) });
    if (sound && typeof sound.playSliderTick === 'function') {
      sound.playSliderTick(pct / 100, { preview: true });
    }
  });
  const soundVolValue = document.createElement('span');
  soundVolValue.className = 'at-setting-value';
  soundVolControl.appendChild(soundVolRange);
  soundVolControl.appendChild(soundVolValue);
  soundVolRow.appendChild(soundVolLabel);
  soundVolRow.appendChild(soundVolControl);

  // Row 10: Completion chime toggle (disabled when Sound is Off)
  const chimeRow = document.createElement('div');
  chimeRow.className = 'at-setting-row';
  const chimeLabel = document.createElement('span');
  chimeLabel.id = `${uid}-completion-chime-label`;
  chimeLabel.className = 'at-setting-label';
  chimeLabel.textContent = 'Completion chime';
  const chimeControl = document.createElement('div');
  chimeControl.className = 'at-setting-control';
  const chimeSwitch = document.createElement('button');
  chimeSwitch.type = 'button';
  chimeSwitch.className = 'at-switch';
  chimeSwitch.dataset.setting = 'completionChime';
  chimeSwitch.setAttribute('role', 'switch');
  chimeSwitch.setAttribute('aria-labelledby', chimeLabel.id);
  const chimeSwitchThumb = document.createElement('span');
  chimeSwitchThumb.className = 'at-switch-thumb';
  chimeSwitchThumb.setAttribute('aria-hidden', 'true');
  chimeSwitch.appendChild(chimeSwitchThumb);
  chimeSwitch.addEventListener('click', () => {
    if (!currentConfig.soundEffects) return;
    const nextEnabled = !(currentConfig.completionChime !== false);
    commitPatch({ completionChime: nextEnabled });
    if (sound && typeof sound.playToggle === 'function') {
      sound.playToggle(nextEnabled);
    }
  });
  chimeControl.appendChild(chimeSwitch);
  chimeRow.appendChild(chimeLabel);
  chimeRow.appendChild(chimeControl);

  // Row 11: Thinking pulse toggle
  const pulseRow = document.createElement('div');
  pulseRow.className = 'at-setting-row';
  const pulseLabel = document.createElement('span');
  pulseLabel.id = `${uid}-thinking-pulse-label`;
  pulseLabel.className = 'at-setting-label';
  pulseLabel.textContent = 'Thinking pulse';
  const pulseControl = document.createElement('div');
  pulseControl.className = 'at-setting-control';
  const pulseSwitch = document.createElement('button');
  pulseSwitch.type = 'button';
  pulseSwitch.className = 'at-switch';
  pulseSwitch.dataset.setting = 'thinkingPulse';
  pulseSwitch.setAttribute('role', 'switch');
  pulseSwitch.setAttribute('aria-labelledby', pulseLabel.id);
  const pulseSwitchThumb = document.createElement('span');
  pulseSwitchThumb.className = 'at-switch-thumb';
  pulseSwitchThumb.setAttribute('aria-hidden', 'true');
  pulseSwitch.appendChild(pulseSwitchThumb);
  pulseSwitch.addEventListener('click', () => {
    const nextEnabled = !(currentConfig.thinkingPulse !== false);
    if (sound && typeof sound.playToggle === 'function') {
      sound.playToggle(nextEnabled);
    }
    commitPatch({ thinkingPulse: nextEnabled });
  });
  pulseControl.appendChild(pulseSwitch);
  pulseRow.appendChild(pulseLabel);
  pulseRow.appendChild(pulseControl);

  settingList.appendChild(bgRow);
  settingList.appendChild(opacityRow);
  settingList.appendChild(stillRow);
  settingList.appendChild(msgBoxesRow);
  settingList.appendChild(msgBoxOpacityRow);
  settingList.appendChild(effortRow);
  settingList.appendChild(spillRow);
  settingList.appendChild(soundRow);
  settingList.appendChild(soundVolRow);
  settingList.appendChild(chimeRow);
  settingList.appendChild(pulseRow);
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

  const shortcutsHint = document.createElement('div');
  shortcutsHint.className = 'at-popover-shortcuts';
  shortcutsHint.textContent = 'Alt+Shift+A Settings · Alt+Shift+Z Hide';

  footer.appendChild(dangerBtn);
  footer.appendChild(confirmBox);
  footer.appendChild(shortcutsHint);
  popover.appendChild(footer);

  root.appendChild(trigger);
  root.appendChild(popover);

  function getActiveSoundMode() {
    if (!currentConfig.soundEffects) return 'off';
    return currentConfig.soundProfile === 'focused' ? 'focused' : 'full';
  }

  function positionFallbackPopover() {
    if (!needsPopoverPositionFallback || destroyed) return;
    if (typeof window === 'undefined' || typeof trigger.getBoundingClientRect !== 'function') return;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth || (document.documentElement ? document.documentElement.clientWidth : 1024);
    const vh = window.innerHeight || (document.documentElement ? document.documentElement.clientHeight : 768);
    const margin = 12;
    const gap = 8;

    const popW = popover.offsetWidth || Math.min(304, Math.max(200, vw - margin * 2));
    const popH = popover.offsetHeight || 0;

    let right = vw - rect.right;
    const maxRight = Math.max(margin, vw - popW - margin);
    right = Math.min(Math.max(margin, right), maxRight);

    let top = rect.bottom + gap;
    let openUpward = false;
    const spaceBelow = vh - rect.bottom - gap - margin;
    const spaceAbove = rect.top - gap - margin;
    if (popH > 0 && spaceBelow < popH && spaceAbove > spaceBelow) {
      top = Math.max(margin, rect.top - gap - popH);
      openUpward = true;
    } else {
      top = Math.min(Math.max(margin, top), Math.max(margin, vh - Math.max(popH, 120) - margin));
    }

    popover.dataset.positionFallback = 'true';
    popover.style.top = `${Math.round(top)}px`;
    popover.style.right = `${Math.round(right)}px`;
    popover.style.left = 'auto';
    popover.style.bottom = 'auto';
    popover.style.transformOrigin = openUpward ? 'bottom right' : 'top right';
  }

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
    skipNextRafPaint = false;
  }

  function tickThumbs(now) {
    rafId = 0;
    if (destroyed || !popoverOpen || isMotionReduced() || document.hidden) {
      return;
    }
    if (skipNextRafPaint) {
      skipNextRafPaint = false;
      lastThumbPaintAt = now;
    } else if (!lastThumbPaintAt || now - lastThumbPaintAt >= THUMB_FRAME_MS) {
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
    if (destroyed || !popoverOpen) {
      stopThumbLoop();
      return;
    }

    const dprChanged = getTargetThumbDpr() !== activeThumbDpr;
    const needsSyncPaint = !thumbsInitialized || dprChanged;
    if (needsSyncPaint) {
      renderAllThumbs(simTime);
    }

    if (
      !isMotionReduced() &&
      !document.hidden &&
      typeof window !== 'undefined' &&
      typeof window.requestAnimationFrame === 'function'
    ) {
      if (!rafId) {
        lastThumbPaintAt = 0;
        skipNextRafPaint = needsSyncPaint;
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

    const stillEnabled = Boolean(currentConfig.reducedMotion);
    stillSwitch.classList.toggle('is-on', stillEnabled);
    stillSwitch.setAttribute('aria-checked', stillEnabled ? 'true' : 'false');
    stillSwitch.disabled = !bgEnabled;
    stillRow.classList.toggle('is-disabled', !bgEnabled);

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

    const soundEnabled = Boolean(currentConfig.soundEffects);
    const activeSoundMode = getActiveSoundMode();
    for (const [modeId, btn] of soundModeButtons) {
      const checked = modeId === activeSoundMode;
      btn.classList.toggle('is-active', checked);
      btn.setAttribute('aria-checked', checked ? 'true' : 'false');
      btn.tabIndex = checked ? 0 : -1;
    }

    const soundVolPct = Math.round(currentConfig.soundVolume * 100);
    syncRangeTrack(soundVolRange, soundVolPct);
    soundVolRange.disabled = !soundEnabled;
    soundVolRow.classList.toggle('is-disabled', !soundEnabled);
    soundVolValue.textContent = formatPercent(currentConfig.soundVolume);

    const chimeEnabled = currentConfig.completionChime !== false;
    chimeSwitch.classList.toggle('is-on', chimeEnabled);
    chimeSwitch.setAttribute('aria-checked', chimeEnabled ? 'true' : 'false');
    chimeSwitch.disabled = !soundEnabled;
    chimeRow.classList.toggle('is-disabled', !soundEnabled);

    const pulseEnabled = currentConfig.thinkingPulse !== false;
    pulseSwitch.classList.toggle('is-on', pulseEnabled);
    pulseSwitch.setAttribute('aria-checked', pulseEnabled ? 'true' : 'false');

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
    const prevOpen = popoverOpen;
    popoverOpen = Boolean(nextOpen);
    popover.classList.toggle('is-open', popoverOpen);
    popover.dataset.open = popoverOpen ? 'true' : 'false';
    popover.setAttribute('aria-hidden', popoverOpen ? 'false' : 'true');
    trigger.setAttribute('aria-expanded', popoverOpen ? 'true' : 'false');
    if (popoverOpen && needsPopoverPositionFallback) {
      positionFallbackPopover();
    }
    if (!popoverOpen) {
      resetConfirm();
    }
    if (prevOpen !== popoverOpen && sound) {
      if (popoverOpen && typeof sound.playOpen === 'function') {
        sound.playOpen();
      } else if (!popoverOpen && typeof sound.playClose === 'function') {
        sound.playClose();
      }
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
          if (needsPopoverPositionFallback) {
            positionFallbackPopover();
          }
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

  function handlePopoverBeforeToggle(event) {
    if (destroyed) return;
    if (needsPopoverPositionFallback && event && event.newState === 'open') {
      positionFallbackPopover();
    }
  }

  function handlePopoverToggle(event) {
    if (destroyed) return;
    const nextOpen = event && event.newState === 'open';
    syncOpenState(nextOpen);
  }

  function handleViewportResize() {
    if (destroyed || !popoverOpen) return;
    positionFallbackPopover();
  }

  function handleTriggerClick() {
    if (supportsInvokerCommands) return;
    setOpen(!popoverOpen);
  }

  function handleDocumentPointerDown(event) {
    if (supportsNativePopover || !popoverOpen || destroyed) return;
    if (!root.contains(event.target)) {
      setOpen(false);
    }
  }

  function handleDocumentKeydown(event) {
    if (supportsNativePopover || !popoverOpen || destroyed) return;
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
    if (needsPopoverPositionFallback) {
      popover.addEventListener('beforetoggle', handlePopoverBeforeToggle);
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('resize', handleViewportResize, { passive: true });
      }
    }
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
    toggle() {
      const currentlyOpen =
        supportsNativePopover && popover.isConnected
          ? popover.matches(':popover-open')
          : popoverOpen;
      setOpen(!currentlyOpen);
    },
    isOpen() {
      return popoverOpen;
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
        if (needsPopoverPositionFallback) {
          popover.removeEventListener('beforetoggle', handlePopoverBeforeToggle);
          if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
            window.removeEventListener('resize', handleViewportResize);
          }
        }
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
