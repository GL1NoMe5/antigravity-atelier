/**
 * Antigravity Atelier v0.4 — Precision Horology Glass Elemental Effort Slider
 *
 * Pure browser ESM, zero dependencies, zero network, zero innerHTML.
 *
 * Craft highlights:
 *   - Full-travel geometry: crystal thumb sits flush at 0% (left end) and 100%
 *     (right end) for any number of supported effort stops (2, 3, or 4).
 *   - Dynamic `levels` & `setLevels(levels, activeLevel)` preserving active
 *     spring glide when stop topology is unchanged.
 *   - Quiet-luxury elemental craft tuned for both smoked dark glass and soft
 *     daylight `beach` frosted linen glass:
 *       * Low (Frost):    crystalline silver-ice / glacier sapphire refraction
 *       * Medium (Liquid): velvety sapphire-aqua meniscus & silky caustics
 *       * High (Vapor):   champagne-amber & rose-copper thermal luminance
 *       * Extra High (Cosmos — Codex Ultra): haute-horology opal/sapphire
 *         chromatic ribbon, pearlescent specular wave & fine stardust
 *   - Tightly feathered effort-zone backdrop (zero bleed over model rows) and
 *     immediate low-CPU pause when panel is hidden or reducedMotion is active.
 */

const LEVEL_CATALOG = Object.freeze({
  low: Object.freeze({ id: 'low', label: 'Low', element: 'Frost', key: 'frost' }),
  medium: Object.freeze({ id: 'medium', label: 'Medium', element: 'Liquid', key: 'liquid' }),
  high: Object.freeze({ id: 'high', label: 'High', element: 'Vapor', key: 'vapor' }),
  xhigh: Object.freeze({ id: 'xhigh', label: 'Extra High', element: 'Cosmos', key: 'cosmos' })
});

const DEFAULT_LEVEL_IDS = Object.freeze(['low', 'medium', 'high', 'xhigh']);
const VALID_SCENES = new Set(['milkyway', 'underwater', 'beach', 'off']);
const MAX_DPR = 2;
const THUMB_HALF_W = 6; // 12px precision crystal thumb -> 0% to 100% full trough travel
const MAX_PARTICLES = 48;
const IDLE_FPS = 30;
const BLURRED_FPS = 10;
const WHITE_RGB = Object.freeze([255, 255, 255]);
const LIQUID_LINE_LIGHT = Object.freeze([10, 146, 164]);
const LIQUID_LINE_DARK = Object.freeze([132, 240, 234]);

const INK_DARK = Object.freeze({
  frost: Object.freeze([184, 224, 250]),  // arctic silver-ice
  liquid: Object.freeze([72, 212, 206]),  // velvety sapphire-aqua
  vapor: Object.freeze([242, 180, 128]),  // warm champagne rose-amber
  cosmos: Object.freeze([170, 150, 250])  // opal sapphire-iris
});

const INK_LIGHT = Object.freeze({
  frost: Object.freeze([14, 124, 184]),   // glacier cerulean sapphire
  liquid: Object.freeze([8, 138, 146]),   // deep lagoon sapphire-aqua
  vapor: Object.freeze([202, 102, 48]),   // burnished rose-copper amber
  cosmos: Object.freeze([104, 72, 218])   // imperial sapphire-amethyst
});

// Haute-horology sapphire / opal chromatic glass spectrum (dark glass, zero olive midpoints)
const ULTRA_STOPS_DARK = Object.freeze([
  Object.freeze([86, 212, 218]),   // aquamarine opal
  Object.freeze([96, 172, 250]),   // glacier sapphire
  Object.freeze([134, 128, 250]),  // royal iris
  Object.freeze([188, 130, 248]),  // opal amethyst
  Object.freeze([236, 142, 198]),  // rose-quartz pearl
  Object.freeze([248, 198, 138]),  // champagne starlight
  Object.freeze([224, 152, 206]),  // pearlescent orchid-rose
  Object.freeze([126, 166, 248])   // celestial sapphire-iris
]);

// Jewel-like prismatic opal spectrum tuned for soft daylight `beach` frosted linen
const ULTRA_STOPS_LIGHT = Object.freeze([
  Object.freeze([14, 148, 184]),   // aquamarine sapphire
  Object.freeze([38, 112, 214]),   // royal sapphire
  Object.freeze([108, 76, 216]),   // iris amethyst
  Object.freeze([178, 66, 174]),   // imperial orchid
  Object.freeze([210, 88, 118]),   // tourmaline rose
  Object.freeze([216, 134, 62]),   // champagne amber-gold
  Object.freeze([182, 86, 162]),   // amethyst rose
  Object.freeze([62, 114, 210])    // sapphire iris
]);

function clamp(v, a, b) {
  return v < a ? a : (v > b ? b : v);
}

function smooth(t) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

function rgba(c, a) {
  return `rgba(${c[0]},${c[1]},${c[2]},${clamp(a, 0, 1).toFixed(3)})`;
}

function hash(i) {
  let n = Math.imul((i | 0) + 0x9e3779b9, 1597334677);
  n = Math.imul(n ^ (n >>> 15), 2246822519);
  return ((n ^ (n >>> 13)) >>> 0) / 4294967295;
}

function sampleUltraColor(phase, isLight = false, out = null) {
  const stops = isLight ? ULTRA_STOPS_LIGHT : ULTRA_STOPS_DARK;
  const n = stops.length;
  const wrapped = ((phase % 1) + 1) % 1;
  const scaled = wrapped * n;
  const i0 = Math.floor(scaled) % n;
  const i1 = (i0 + 1) % n;
  const u = smooth(scaled - Math.floor(scaled));
  const a = stops[i0];
  const b = stops[i1];
  const target = out || [0, 0, 0];
  target[0] = Math.round(a[0] + (b[0] - a[0]) * u);
  target[1] = Math.round(a[1] + (b[1] - a[1]) * u);
  target[2] = Math.round(a[2] + (b[2] - a[2]) * u);
  return target;
}

function normalizeLevels(rawLevels) {
  const out = [];
  const seen = new Set();
  const source = Array.isArray(rawLevels) && rawLevels.length > 0 ? rawLevels : DEFAULT_LEVEL_IDS;
  for (const item of source) {
    const id = typeof item === 'string' ? item : item?.id;
    if (typeof id === 'string' && Object.hasOwn(LEVEL_CATALOG, id) && !seen.has(id)) {
      seen.add(id);
      out.push(LEVEL_CATALOG[id]);
    }
  }
  if (out.length === 0) {
    return DEFAULT_LEVEL_IDS.map((id) => LEVEL_CATALOG[id]);
  }
  return out;
}

function resolveScene(scene, palette) {
  if (VALID_SCENES.has(scene)) return scene;
  if (VALID_SCENES.has(palette)) return palette;
  if (typeof document !== 'undefined') {
    const attr = document.documentElement?.getAttribute('data-ag-scene');
    if (VALID_SCENES.has(attr)) return attr;
  }
  return 'milkyway';
}

function makePuffSprite(size, tint) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return null;
  const r = size / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0, rgba(tint, 1));
  grad.addColorStop(0.28, rgba(tint, 0.50));
  grad.addColorStop(0.64, rgba(tint, 0.12));
  grad.addColorStop(1, rgba(tint, 0));
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

const NOOP_CONTROLLER = Object.freeze({
  setLevel() {},
  setLevels() {},
  getLevel() { return 'high'; },
  getLevels() { return [...DEFAULT_LEVEL_IDS]; },
  setScene() {},
  setPalette() {},
  setSpillIntensity() {},
  setSpill() {},
  setReducedMotion() {},
  triggerResize() {},
  destroy() {}
});

export function createEffortSlider({
  mountEl,
  panelEl,
  levels,
  initialLevel = 'high',
  scene,
  palette,
  spillIntensity = 0.85,
  spill: spillOpt,
  reducedMotion = false,
  onChange
} = {}) {
  if (!mountEl || typeof document === 'undefined' || typeof window === 'undefined') {
    return NOOP_CONTROLLER;
  }

  let activeLevels = normalizeLevels(levels);
  const maxIdx = () => Math.max(1, activeLevels.length - 1);

  function findIndex(levelId) {
    const idx = activeLevels.findIndex((item) => item.id === levelId);
    if (idx >= 0) return idx;
    if (levelId === 'xhigh') return activeLevels.length - 1;
    if (levelId === 'low') return 0;
    return Math.min(activeLevels.length - 1, Math.max(0, activeLevels.length - 2));
  }

  let committed = findIndex(initialLevel);
  let shown = committed;
  let currentScene = resolveScene(scene, palette);
  const initialSpill = Number.isFinite(spillOpt) ? spillOpt : spillIntensity;
  let spill = clamp(Number.isFinite(initialSpill) ? initialSpill : 0.85, 0, 1);
  let userReduced = Boolean(reducedMotion);
  const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let osReduced = Boolean(mq && mq.matches);
  const reduced = () => userReduced || osReduced;

  function isLightScene() {
    if (currentScene === 'beach') return true;
    return typeof document !== 'undefined' && document.documentElement?.getAttribute('data-ag-scene') === 'beach';
  }

  // Spring physics: pos in detent units [0 .. activeLevels.length - 1]
  let pos = committed;
  let target = committed;
  let vel = 0;
  let snapPulse = 0;
  let dragging = false;
  let pointerId = null;
  let dragOffset = 0;

  /* ------------------------------ DOM ------------------------------ */
  const section = document.createElement('div');
  section.className = 'at-effort-section';
  section.dataset.scene = currentScene;
  section.setAttribute('data-ag-atelier-owned', '1');

  const header = document.createElement('div');
  header.className = 'at-effort-header';
  const title = document.createElement('span');
  title.className = 'at-effort-title';
  title.textContent = 'Reasoning effort';
  const badge = document.createElement('span');
  badge.className = 'at-effort-badge';
  const badgeLevel = document.createElement('span');
  badgeLevel.className = 'at-effort-badge-level';
  const badgeEl = document.createElement('span');
  badgeEl.className = 'at-effort-badge-element';
  badge.append(badgeLevel, badgeEl);
  header.append(title, badge);

  const slider = document.createElement('div');
  slider.className = 'at-effort-slider';
  slider.setAttribute('role', 'slider');
  slider.setAttribute('tabindex', '0');
  slider.setAttribute('aria-label', 'Reasoning effort');
  slider.setAttribute('aria-valuemin', '0');
  slider.dataset.dragging = 'false';
  slider.style.touchAction = 'none';

  const track = document.createElement('div');
  track.className = 'at-effort-track';
  const trackCanvas = document.createElement('canvas');
  trackCanvas.className = 'at-effort-track-canvas';
  trackCanvas.setAttribute('aria-hidden', 'true');
  track.appendChild(trackCanvas);

  const ticks = document.createElement('div');
  ticks.className = 'at-effort-ticks';
  ticks.setAttribute('aria-hidden', 'true');

  const thumb = document.createElement('div');
  thumb.className = 'at-effort-thumb';
  thumb.setAttribute('aria-hidden', 'true');

  slider.append(track, ticks, thumb);

  const labels = document.createElement('div');
  labels.className = 'at-effort-labels';

  let tickEls = [];
  let labelBtns = [];

  function rebuildDetentControls() {
    const count = activeLevels.length;
    const mIdx = Math.max(1, count - 1);
    slider.setAttribute('aria-valuemax', String(count - 1));

    ticks.textContent = '';
    labels.textContent = '';
    tickEls = [];
    labelBtns = [];

    for (let i = 0; i < count; i += 1) {
      const lvl = activeLevels[i];
      const frac = count === 1 ? 0.5 : i / mIdx;

      const tick = document.createElement('span');
      tick.className = 'at-effort-tick';
      tick.style.left = `calc(${THUMB_HALF_W}px + (100% - ${THUMB_HALF_W * 2}px) * ${frac.toFixed(6)})`;
      ticks.appendChild(tick);
      tickEls.push(tick);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'at-effort-label';
      btn.dataset.level = lvl.id;
      btn.textContent = lvl.label;
      if (i === 0) {
        btn.classList.add('is-first');
        btn.style.left = '0';
      } else if (i === count - 1) {
        btn.classList.add('is-last');
        btn.style.right = '0';
      } else {
        btn.classList.add('is-mid');
        btn.style.left = `calc(${THUMB_HALF_W}px + (100% - ${THUMB_HALF_W * 2}px) * ${frac.toFixed(6)})`;
      }
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        target = i;
        commit(i, true);
      });
      labels.appendChild(btn);
      labelBtns.push(btn);
    }
  }

  section.append(header, slider, labels);
  mountEl.appendChild(section);

  let backdrop = null;
  let bctx = null;
  let addedRelative = false;
  if (panelEl) {
    if (window.getComputedStyle(panelEl).position === 'static') {
      panelEl.style.position = 'relative';
      addedRelative = true;
    }
    backdrop = document.createElement('canvas');
    backdrop.className = 'at-effort-backdrop';
    backdrop.setAttribute('aria-hidden', 'true');
    backdrop.setAttribute('data-ag-atelier-owned', '1');
    Object.assign(backdrop.style, {
      position: 'absolute', inset: '0', width: '100%', height: '100%',
      pointerEvents: 'none', zIndex: '0', display: 'block', borderRadius: 'inherit'
    });
    panelEl.insertBefore(backdrop, panelEl.firstChild);
    bctx = backdrop.getContext('2d');
  }
  const tctx = trackCanvas.getContext('2d');

  /* ---------------------------- Geometry ---------------------------- */
  let dpr = 1;
  let sliderW = 280;
  let trackW = 278;
  let trackH = 6;
  let panelW = 0;
  let panelH = 0;
  let trackBox = { x: 14, y: 200, w: 280, h: 8 };

  let frostGlints = [];
  let stars = [];
  let panelStars = [];

  function buildTextures() {
    // Sparse crystalline diamond inclusions inside Frost track (no jagged scratch clutter)
    frostGlints = [];
    const fCount = clamp(Math.round(trackW / 38), 5, 9);
    for (let i = 0; i < fCount; i += 1) {
      frostGlints.push({
        x: (i + 0.25 + hash(i * 7 + 1) * 0.55) * (trackW / fCount),
        y: 1 + hash(i * 7 + 2) * Math.max(1.5, trackH - 2),
        p: hash(i * 7 + 3) * 6.283,
        r: 0.7 + hash(i * 7 + 4) * 0.55
      });
    }

    // Fine drifting stardust pinpoints carried inside the Codex Ultra ribbon
    stars = [];
    const sCount = clamp(Math.round(trackW / 14), 14, 24);
    for (let i = 0; i < sCount; i += 1) {
      stars.push({
        x: hash(i * 5 + 11) * trackW,
        y: 0.8 + hash(i * 5 + 12) * Math.max(1.5, trackH - 1.6),
        p: hash(i * 5 + 13) * 6.283,
        s: 0.55 + hash(i * 5 + 14) * 0.55,
        warm: hash(i * 5 + 15) > 0.72
      });
    }

    // Fine atmospheric stardust strictly confined to the lower effort horizon
    panelStars = [];
    if (panelW > 0 && panelH > 0) {
      const bandTop = Math.max(0, trackBox.y - 44);
      const bandBottom = Math.max(bandTop + 24, panelH - 5);
      const bandH = Math.max(16, bandBottom - bandTop);
      const pc = clamp(Math.round((panelW * bandH) / 1450), 14, 24);
      for (let i = 0; i < pc; i += 1) {
        panelStars.push({
          x: 8 + hash(i * 9 + 101) * Math.max(8, panelW - 16),
          y: bandTop + hash(i * 9 + 102) * bandH,
          p: hash(i * 9 + 103) * 6.283,
          s: 0.55 + hash(i * 9 + 104) * 0.55,
          sp: 0.55 + hash(i * 9 + 105) * 1.15,
          opal: hash(i * 9 + 106)
        });
      }
    }
  }

  function measure() {
    dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const sr = slider.getBoundingClientRect();
    const tr = track.getBoundingClientRect();
    const nextSliderW = slider.clientWidth || sr.width;
    const nextTrackW = track.clientWidth || tr.width;
    const nextTrackH = track.clientHeight || tr.height || 6;

    if (nextSliderW > 0) sliderW = nextSliderW;
    if (nextTrackW > 0) {
      trackW = nextTrackW;
      trackH = Math.max(4, nextTrackH);
    }

    const cw = Math.max(1, Math.round(trackW * dpr));
    const ch = Math.max(1, Math.round(trackH * dpr));
    if (trackCanvas.width !== cw || trackCanvas.height !== ch) {
      trackCanvas.width = cw;
      trackCanvas.height = ch;
    }

    if (panelEl && backdrop) {
      const pr = panelEl.getBoundingClientRect();
      panelW = panelEl.clientWidth || pr.width;
      panelH = panelEl.clientHeight || pr.height;
      const sx = pr.width > 0 ? panelW / pr.width : 1;
      const sy = pr.height > 0 ? panelH / pr.height : 1;
      trackBox = {
        x: (tr.left - pr.left) * sx,
        y: (tr.top - pr.top) * sy,
        w: tr.width * sx,
        h: tr.height * sy
      };
      const bw = Math.max(1, Math.round(panelW * dpr));
      const bh = Math.max(1, Math.round(panelH * dpr));
      if (backdrop.width !== bw || backdrop.height !== bh) {
        backdrop.width = bw;
        backdrop.height = bh;
      }
    }
    buildTextures();
  }

  // Exact 0%..100% full-travel geometry for 2, 3, or 4 stops
  function detentX(p, w) {
    const usable = Math.max(1, w - THUMB_HALF_W * 2);
    if (activeLevels.length <= 1) return w * 0.5;
    return THUMB_HALF_W + (p / maxIdx()) * usable;
  }

  function posFromX(x, w) {
    const usable = Math.max(1, w - THUMB_HALF_W * 2);
    if (activeLevels.length <= 1) return 0;
    return ((x - THUMB_HALF_W) / usable) * maxIdx();
  }

  function fillWidth(p, w) {
    const m = activeLevels.length - 1;
    if (m <= 0) return w;
    if (p >= m - 0.002) return w;
    if (p <= 0.002) return Math.min(w, THUMB_HALF_W);
    return clamp(detentX(p, w), THUMB_HALF_W, w);
  }

  // Reusable per-frame scratch buffers (zero heap churn inside RAF loop)
  const weightsBuf = { frost: 0, liquid: 0, vapor: 0, cosmos: 0 };
  const inkBuf = [0, 0, 0];
  const cosmosInkBuf = [0, 0, 0];
  const liveInkBuf = [0, 0, 0];
  const auraLBuf = [0, 0, 0];
  const auraMBuf = [0, 0, 0];
  const auraRBuf = [0, 0, 0];
  const starColBuf = [0, 0, 0];
  const dustColBuf = [0, 0, 0];
  const dustBrightBuf = [0, 0, 0];
  const waveX = new Float32Array(256);
  const waveY = new Float32Array(256);

  function weightsFor(p) {
    weightsBuf.frost = 0;
    weightsBuf.liquid = 0;
    weightsBuf.vapor = 0;
    weightsBuf.cosmos = 0;
    const count = activeLevels.length;
    if (count === 1) {
      weightsBuf[activeLevels[0].key] = 1;
      return weightsBuf;
    }
    const clamped = clamp(p, 0, count - 1);
    const i = Math.min(count - 2, Math.floor(clamped));
    const u = smooth(clamped - i);
    weightsBuf[activeLevels[i].key] += 1 - u;
    weightsBuf[activeLevels[i + 1].key] += u;
    return weightsBuf;
  }

  /* ----------------------------- State ------------------------------ */
  function renderDetent(idx) {
    const safeIdx = clamp(idx, 0, activeLevels.length - 1);
    const meta = activeLevels[safeIdx];
    section.dataset.effort = meta.id;
    badgeLevel.textContent = meta.label;
    badgeEl.textContent = meta.element;
    slider.setAttribute('aria-valuenow', String(safeIdx));
    slider.setAttribute('aria-valuetext', `${meta.label}, ${meta.element}`);
    for (let i = 0; i < activeLevels.length; i += 1) {
      const on = i === safeIdx;
      if (labelBtns[i]) {
        labelBtns[i].classList.toggle('is-active', on);
        if (on) labelBtns[i].setAttribute('aria-current', 'true');
        else labelBtns[i].removeAttribute('aria-current');
      }
      if (tickEls[i]) {
        tickEls[i].classList.toggle('is-passed', i <= safeIdx);
      }
    }
  }

  function commit(idx, fromUser) {
    const next = clamp(Math.round(idx), 0, activeLevels.length - 1);
    target = next;
    if (shown !== next) {
      shown = next;
      renderDetent(next);
    }
    if (next !== committed) {
      committed = next;
      snapPulse = 1;
      burst(activeLevels[next].key, next);
      if (fromUser && typeof onChange === 'function') {
        try { onChange(activeLevels[next].id); } catch { /* host errors must not break slider */ }
      }
    } else if (fromUser) {
      snapPulse = Math.max(snapPulse, 0.45);
    }
    if (reduced()) {
      pos = next;
      vel = 0;
    }
    wake();
  }

  /* ---------------------------- Pointer ----------------------------- */
  let dragRectLeft = 0;
  let dragRectScale = 1;

  function cacheDragRect() {
    const r = slider.getBoundingClientRect();
    dragRectLeft = r.left;
    dragRectScale = r.width > 0 ? sliderW / r.width : 1;
  }

  function localX(e) {
    return (e.clientX - dragRectLeft) * dragRectScale;
  }

  function onPointerDown(e) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    measure();
    cacheDragRect();
    dragging = true;
    pointerId = e.pointerId;
    try { slider.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    slider.dataset.dragging = 'true';
    const p = posFromX(localX(e), sliderW);
    dragOffset = Math.abs(p - pos) < 0.24 ? pos - p : 0;
    const clampedP = clamp(p + dragOffset, 0, activeLevels.length - 1);
    target = clampedP;
    const near = clamp(Math.round(clampedP), 0, activeLevels.length - 1);
    if (near !== shown) {
      shown = near;
      snapPulse = Math.max(snapPulse, 0.55);
      renderDetent(near);
    }
    slider.focus({ preventScroll: true });
    wake();
  }

  function onPointerMove(e) {
    if (!dragging || e.pointerId !== pointerId) return;
    const hi = activeLevels.length - 1;
    let p = posFromX(localX(e), sliderW) + dragOffset;
    // Gentle machined-detent end-stop resistance past 0% / 100%
    if (p < 0) p = -0.10 * (1 - Math.exp(p / 0.42));
    if (p > hi) p = hi + 0.10 * (1 - Math.exp(-(p - hi) / 0.42));
    target = p;
    const near = clamp(Math.round(p), 0, hi);
    if (near !== shown) {
      shown = near;
      snapPulse = Math.max(snapPulse, 0.60);
      renderDetent(near);
    }
    wake();
  }

  function endDrag(e) {
    if (!dragging || (e && e.pointerId !== pointerId)) return;
    dragging = false;
    slider.dataset.dragging = 'false';
    try { slider.releasePointerCapture(pointerId); } catch { /* ignore */ }
    pointerId = null;
    const projected = target + clamp(vel * 0.045, -0.42, 0.42);
    commit(projected, true);
  }

  function onKey(e) {
    const hi = activeLevels.length - 1;
    let next = committed;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = committed + 1;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = committed - 1;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = hi;
    else return;
    e.preventDefault();
    commit(clamp(next, 0, hi), true);
  }

  slider.addEventListener('pointerdown', onPointerDown);
  slider.addEventListener('pointermove', onPointerMove);
  slider.addEventListener('pointerup', endDrag);
  slider.addEventListener('pointercancel', endDrag);
  slider.addEventListener('lostpointercapture', endDrag);
  slider.addEventListener('keydown', onKey);

  /* --------------------------- Particles ---------------------------- */
  const particles = [];
  const vaporChampagneDark = makePuffSprite(64, [252, 218, 174]);
  const vaporCopperDark = makePuffSprite(64, [230, 138, 96]);
  const vaporAmberLight = makePuffSprite(64, [224, 130, 62]);
  const vaporRoseLight = makePuffSprite(64, [196, 86, 54]);
  const nebulaDarkA = makePuffSprite(128, [122, 108, 246]);
  const nebulaDarkB = makePuffSprite(128, [74, 172, 238]);
  const nebulaLightA = makePuffSprite(128, [96, 72, 216]);
  const nebulaLightB = makePuffSprite(128, [18, 138, 198]);
  let meteor = null;

  let seedCounter = 1;
  const rnd = () => hash(seedCounter++ + ((performance.now() * 1000) | 0));

  function fillEndPanelX() {
    return trackBox.x + detentX(clamp(pos, 0, activeLevels.length - 1), trackBox.w);
  }

  function spawn(kind, elKey, x, y, extra = {}) {
    if (particles.length >= MAX_PARTICLES) return;
    particles.push(Object.assign(
      { kind, el: elKey, x, y, vx: 0, vy: 0, life: 0, max: 1.6, size: 1.2, seed: rnd() * 100 },
      extra
    ));
  }

  function burst(elKey, idx) {
    if (!backdrop || reduced()) return;
    const x = trackBox.x + detentX(idx, trackBox.w);
    const y = trackBox.y + trackBox.h / 2;
    if (elKey === 'frost') {
      for (let i = 0; i < 6; i += 1) {
        const a = -Math.PI * (0.15 + rnd() * 0.70);
        const s = 5 + rnd() * 10;
        spawn('mote', 'frost', x + (rnd() - 0.5) * 10, y + (rnd() - 0.5) * 4, {
          vx: Math.cos(a) * s,
          vy: Math.sin(a) * s - 2,
          max: 0.95 + rnd() * 0.65,
          size: 0.95 + rnd() * 0.65
        });
      }
    } else if (elKey === 'liquid') {
      for (let i = 0; i < 5; i += 1) {
        spawn('bubble', 'liquid', x + (rnd() - 0.5) * 18, y + (rnd() - 0.5) * 3, {
          vy: -(9 + rnd() * 11),
          max: 1.0 + rnd() * 0.65,
          size: 0.75 + rnd() * 0.70
        });
      }
    } else if (elKey === 'vapor') {
      for (let i = 0; i < 5; i += 1) {
        spawn('wisp', 'vapor', x + (rnd() - 0.5) * 20, y + 1, {
          vy: -(7 + rnd() * 7),
          vx: (rnd() - 0.5) * 5,
          max: 1.35 + rnd() * 0.75,
          size: 5.5 + rnd() * 2.5
        });
      }
      for (let i = 0; i < 3; i += 1) {
        spawn('ember', 'vapor', x + (rnd() - 0.5) * 16, y, {
          vy: -(8 + rnd() * 8),
          vx: (rnd() - 0.5) * 6,
          max: 0.9 + rnd() * 0.55,
          size: 0.65 + rnd() * 0.35
        });
      }
    } else {
      for (let i = 0; i < 8; i += 1) {
        const a = rnd() * Math.PI * 2;
        const s = 5 + rnd() * 14;
        spawn('dust', 'cosmos', x + (rnd() - 0.5) * 8, y + (rnd() - 0.5) * 4, {
          vx: Math.cos(a) * s,
          vy: Math.sin(a) * s * 0.55 - 3,
          max: 1.0 + rnd() * 0.85,
          size: 0.65 + rnd() * 0.55
        });
      }
    }
  }

  function emitAmbient(dt, w) {
    if (!backdrop || spill <= 0.01) return;
    const fillEnd = fillEndPanelX();
    const x0 = trackBox.x;
    const y = trackBox.y + trackBox.h / 2;
    const span = Math.max(12, fillEnd - x0);
    const k = dt * (0.30 + spill * 0.65);

    if (w.frost > 0.15 && rnd() < k * 2.3 * w.frost) {
      spawn('mote', 'frost', x0 + rnd() * Math.max(32, span), y + (rnd() - 0.45) * 10, {
        vy: -(2.4 + rnd() * 3.4),
        vx: (rnd() - 0.5) * 2.6,
        max: 1.35 + rnd() * 0.95,
        size: 0.85 + rnd() * 0.65
      });
    }
    if (w.liquid > 0.15 && rnd() < k * 2.4 * w.liquid) {
      spawn('bubble', 'liquid', x0 + rnd() * span, y + 1, {
        vy: -(7.5 + rnd() * 8.5),
        max: 1.15 + rnd() * 0.75,
        size: 0.65 + rnd() * 0.70
      });
    }
    if (w.vapor > 0.15 && rnd() < k * 3.4 * w.vapor) {
      spawn('wisp', 'vapor', x0 + rnd() * span, y + 2, {
        vy: -(6.5 + rnd() * 6.5),
        vx: (rnd() - 0.5) * 3.5,
        max: 1.55 + rnd() * 0.85,
        size: 5.0 + rnd() * 2.4
      });
    }
    if (w.vapor > 0.15 && rnd() < k * 1.4 * w.vapor) {
      spawn('ember', 'vapor', x0 + rnd() * span, y, {
        vy: -(6 + rnd() * 7),
        vx: (rnd() - 0.5) * 3,
        max: 1.1 + rnd() * 0.65,
        size: 0.60 + rnd() * 0.35
      });
    }
    if (w.cosmos > 0.15 && rnd() < k * 3.2 * w.cosmos) {
      spawn('dust', 'cosmos', x0 + rnd() * span, y + (rnd() - 0.5) * 8, {
        vy: -(3.0 + rnd() * 5.2),
        vx: (rnd() - 0.5) * 3.8,
        max: 1.4 + rnd() * 0.95,
        size: 0.55 + rnd() * 0.55
      });
    }
    if (w.cosmos > 0.65 && !meteor && panelW > 80 && rnd() < dt * 0.085) {
      meteor = {
        x: trackBox.x + trackBox.w * (0.18 + rnd() * 0.62),
        y: Math.max(8, trackBox.y - 12 - rnd() * 18),
        life: 0,
        max: 0.78,
        dir: rnd() > 0.5 ? 1 : -1
      };
    }
  }

  function stepParticles(dt, t, w) {
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      // Rapidly fade particles from inactive elements so transitions stay pristine
      const activeWeight = w[p.el] || 0;
      const decayMult = activeWeight < 0.08 ? 4.5 : 1;
      p.life += dt * decayMult;
      if (p.life >= p.max) {
        particles.splice(i, 1);
        continue;
      }
      if (p.kind === 'wisp') {
        p.vx += Math.sin(t * 1.1 + p.y * 0.055 + p.seed) * 7.5 * dt;
        p.vx *= 0.96;
        p.size += dt * 6.2;
      } else if (p.kind === 'bubble') {
        p.x += Math.sin(t * 3.6 + p.seed) * 3.4 * dt;
      } else if (p.kind === 'ember') {
        p.vx += Math.sin(t * 2.4 + p.seed) * 4.2 * dt;
        p.vx *= 0.97;
      } else {
        p.vx *= 0.975;
        p.vy *= 0.982;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    if (meteor) {
      const decayMult = w.cosmos < 0.08 ? 4.5 : 1;
      meteor.life += dt * decayMult;
      if (meteor.life >= meteor.max) meteor = null;
    }
  }

  function mixInk(w, t = 0, isLight = false) {
    const base = isLight ? INK_LIGHT : INK_DARK;
    const cosmosRgb = reduced() ? base.cosmos : sampleUltraColor(t * 0.16 + 0.15, isLight, cosmosInkBuf);
    const wf = w.frost;
    const wl = w.liquid;
    const wv = w.vapor;
    const wc = w.cosmos;
    inkBuf[0] = (base.frost[0] * wf + base.liquid[0] * wl + base.vapor[0] * wv + cosmosRgb[0] * wc) | 0;
    inkBuf[1] = (base.frost[1] * wf + base.liquid[1] * wl + base.vapor[1] * wv + cosmosRgb[1] * wc) | 0;
    inkBuf[2] = (base.frost[2] * wf + base.liquid[2] * wl + base.vapor[2] * wv + cosmosRgb[2] * wc) | 0;
    return inkBuf;
  }

  /* ---------------------------- Drawing ----------------------------- */
  function drawTrack(t, w, isLight) {
    if (!tctx) return;
    const W = trackW;
    const H = trackH;
    tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    tctx.clearRect(0, 0, W, H);
    const fx = fillWidth(clamp(pos, 0, activeLevels.length - 1), W);
    const slosh = clamp(vel * 0.16, -1.35, 1.35);

    // Whisper of arctic silver-ice frost condensation inside the glass trough at Low
    // so Frost reads with crystalline luxury even when the thumb rests flush at 0%
    if (w.frost > 0.02) {
      const mistSpan = Math.min(W - fx, Math.max(54, W * 0.24));
      if (mistSpan > 2) {
        tctx.save();
        tctx.globalAlpha = w.frost;
        const mist = tctx.createLinearGradient(fx, 0, fx + mistSpan, 0);
        if (isLight) {
          mist.addColorStop(0, 'rgba(32, 144, 204, 0.24)');
          mist.addColorStop(0.45, 'rgba(72, 174, 224, 0.10)');
          mist.addColorStop(1, 'rgba(72, 174, 224, 0)');
        } else {
          mist.addColorStop(0, 'rgba(184, 228, 255, 0.24)');
          mist.addColorStop(0.45, 'rgba(154, 212, 248, 0.09)');
          mist.addColorStop(1, 'rgba(154, 212, 248, 0)');
        }
        tctx.fillStyle = mist;
        tctx.fillRect(fx, 0, mistSpan, H);

        // 2-3 delicate crystalline ice glints glistening near the frosted crystal thumb
        for (const f of frostGlints) {
          if (f.x <= fx || f.x > fx + mistSpan * 0.82) continue;
          const distFade = 1 - (f.x - fx) / (mistSpan * 0.85);
          const a = (reduced()
            ? 0.45
            : 0.22 + 0.48 * Math.pow(0.5 + 0.5 * Math.sin(t * 1.45 + f.p), 2)) * distFade;
          tctx.fillStyle = isLight
            ? `rgba(18, 124, 186, ${(a * 0.62).toFixed(3)})`
            : `rgba(224, 246, 255, ${(a * 0.68).toFixed(3)})`;
          tctx.beginPath();
          tctx.moveTo(f.x, f.y - f.r * 0.85);
          tctx.lineTo(f.x + f.r * 0.65, f.y);
          tctx.lineTo(f.x, f.y + f.r * 0.85);
          tctx.lineTo(f.x - f.r * 0.65, f.y);
          tctx.closePath();
          tctx.fill();
        }
        tctx.restore();
      }
    }

    tctx.save();
    tctx.beginPath();
    tctx.rect(0, 0, fx, H);
    tctx.clip();

    // 1. Low — Frost: crystalline silver-ice / glacier sapphire refraction
    if (w.frost > 0.01) {
      tctx.globalAlpha = w.frost;
      const g = tctx.createLinearGradient(0, 0, Math.max(fx, 1), 0);
      if (isLight) {
        g.addColorStop(0, 'rgba(14, 102, 162, 0.90)');
        g.addColorStop(0.55, 'rgba(38, 148, 206, 0.95)');
        g.addColorStop(1, 'rgba(104, 192, 236, 0.98)');
      } else {
        g.addColorStop(0, 'rgba(64, 122, 174, 0.86)');
        g.addColorStop(0.55, 'rgba(148, 204, 242, 0.94)');
        g.addColorStop(1, 'rgba(218, 242, 255, 0.98)');
      }
      tctx.fillStyle = g;
      tctx.fillRect(0, 0, fx, H);

      // Glacial beveled-ice refraction bands (silky crystalline sheen)
      const drift = reduced() ? 0.35 : ((t * 0.14) % 1.4) - 0.2;
      const bx1 = drift * Math.max(W, 1);
      const bHalf = Math.max(26, W * 0.14);
      const facet1 = tctx.createLinearGradient(bx1 - bHalf, 0, bx1 + bHalf, H);
      facet1.addColorStop(0, 'rgba(255, 255, 255, 0)');
      facet1.addColorStop(0.46, isLight ? 'rgba(244, 252, 255, 0.34)' : 'rgba(232, 248, 255, 0.26)');
      facet1.addColorStop(0.54, isLight ? 'rgba(255, 255, 255, 0.44)' : 'rgba(255, 255, 255, 0.36)');
      facet1.addColorStop(1, 'rgba(255, 255, 255, 0)');
      tctx.fillStyle = facet1;
      tctx.fillRect(0, 0, fx, H);

      // Sparse crystalline micro-inclusions breathing calmly
      for (const f of frostGlints) {
        if (f.x > fx) continue;
        const a = reduced()
          ? 0.42
          : 0.22 + 0.46 * Math.pow(0.5 + 0.5 * Math.sin(t * 1.45 + f.p), 2);
        tctx.fillStyle = isLight
          ? `rgba(255, 255, 255, ${(a * 0.85).toFixed(3)})`
          : `rgba(242, 251, 255, ${(a * 0.78).toFixed(3)})`;
        tctx.beginPath();
        tctx.moveTo(f.x, f.y - f.r);
        tctx.lineTo(f.x + f.r * 0.75, f.y);
        tctx.lineTo(f.x, f.y + f.r);
        tctx.lineTo(f.x - f.r * 0.75, f.y);
        tctx.closePath();
        tctx.fill();
      }
    }

    // 2. Medium — Liquid: velvety translucent sapphire-aqua meniscus & silky caustics
    if (w.liquid > 0.01) {
      tctx.globalAlpha = w.liquid;
      tctx.fillStyle = isLight ? 'rgba(10, 94, 118, 0.24)' : 'rgba(10, 56, 78, 0.50)';
      tctx.fillRect(0, 0, fx, H);

      const g = tctx.createLinearGradient(0, 0, 0, H);
      if (isLight) {
        g.addColorStop(0, 'rgba(24, 178, 186, 0.96)');
        g.addColorStop(0.52, 'rgba(10, 138, 156, 0.97)');
        g.addColorStop(1, 'rgba(8, 98, 126, 0.99)');
      } else {
        g.addColorStop(0, 'rgba(78, 222, 218, 0.95)');
        g.addColorStop(0.55, 'rgba(24, 146, 170, 0.96)');
        g.addColorStop(1, 'rgba(12, 92, 128, 0.98)');
      }

      let waveCount = 0;
      const phaseA = reduced() ? 0 : t * 2.1;
      const phaseB = reduced() ? 0 : t * 1.15;
      const invFx = 1 / Math.max(fx, 1);
      tctx.beginPath();
      tctx.moveTo(0, H);
      for (let x = 0; x <= fx + 2; x += 2) {
        const tilt = slosh * (x * invFx - 0.5);
        const y = H * 0.22 +
          Math.sin(x * 0.075 - phaseA) * 0.52 +
          Math.sin(x * 0.036 + phaseB) * 0.30 +
          tilt;
        if (waveCount < waveX.length) {
          waveX[waveCount] = x;
          waveY[waveCount] = y;
          waveCount += 1;
        }
        tctx.lineTo(x, y);
      }
      tctx.lineTo(fx + 2, H);
      tctx.closePath();

      // Clip internal caustics cleanly inside the liquid body
      tctx.save();
      tctx.fillStyle = g;
      tctx.fill();
      tctx.clip();

      // Two smooth travelling internal caustic ribbons (zero blocky stripes)
      const c1U = reduced() ? 0.38 : ((t * 0.24) % 1.45) - 0.22;
      const c1X = c1U * Math.max(W, 1);
      const c1Half = Math.max(28, W * 0.16);
      const caust1 = tctx.createLinearGradient(c1X - c1Half, 0, c1X + c1Half, 0);
      caust1.addColorStop(0, 'rgba(218, 255, 252, 0)');
      caust1.addColorStop(0.5, isLight ? 'rgba(232, 255, 254, 0.34)' : 'rgba(214, 255, 252, 0.26)');
      caust1.addColorStop(1, 'rgba(218, 255, 252, 0)');
      tctx.fillStyle = caust1;
      tctx.fillRect(0, 0, fx, H);

      const c2U = reduced() ? 0.72 : 1.18 - ((t * 0.16 + 0.4) % 1.40);
      const c2X = c2U * Math.max(W, 1);
      const c2Half = Math.max(20, W * 0.11);
      const caust2 = tctx.createLinearGradient(c2X - c2Half, 0, c2X + c2Half, 0);
      caust2.addColorStop(0, 'rgba(196, 250, 255, 0)');
      caust2.addColorStop(0.5, isLight ? 'rgba(214, 252, 255, 0.22)' : 'rgba(180, 248, 255, 0.16)');
      caust2.addColorStop(1, 'rgba(196, 250, 255, 0)');
      tctx.fillStyle = caust2;
      tctx.fillRect(0, 0, fx, H);
      tctx.restore();

      // Razor-fine luminous meniscus crest hairline
      if (waveCount > 1) {
        tctx.strokeStyle = isLight ? 'rgba(242, 255, 255, 0.76)' : 'rgba(224, 255, 252, 0.58)';
        tctx.lineWidth = 0.85;
        tctx.beginPath();
        tctx.moveTo(waveX[0], waveY[0]);
        for (let i = 1; i < waveCount; i += 1) {
          tctx.lineTo(waveX[i], waveY[i]);
        }
        tctx.stroke();
      }
    }

    // 3. High — Vapor: warm champagne-amber to rose-copper thermal luminance
    if (w.vapor > 0.01) {
      tctx.globalAlpha = w.vapor;
      const g = tctx.createLinearGradient(0, 0, Math.max(fx, 1), 0);
      if (isLight) {
        g.addColorStop(0, 'rgba(164, 70, 50, 0.92)');
        g.addColorStop(0.48, 'rgba(212, 112, 56, 0.96)');
        g.addColorStop(0.84, 'rgba(236, 156, 84, 0.98)');
        g.addColorStop(1, 'rgba(248, 192, 118, 1)');
      } else {
        g.addColorStop(0, 'rgba(150, 78, 68, 0.88)');
        g.addColorStop(0.46, 'rgba(220, 138, 92, 0.95)');
        g.addColorStop(0.82, 'rgba(244, 186, 132, 0.98)');
        g.addColorStop(1, 'rgba(255, 224, 184, 1)');
      }
      tctx.fillStyle = g;
      tctx.fillRect(0, 0, fx, H);

      // Silky gliding champagne thermal shimmer (replaces vertical stripes)
      const v1U = reduced() ? 0.55 : ((t * 0.28) % 1.48) - 0.24;
      const v1X = v1U * Math.max(W, 1);
      const v1Half = Math.max(32, W * 0.18);
      const therm1 = tctx.createLinearGradient(v1X - v1Half, 0, v1X + v1Half, 0);
      therm1.addColorStop(0, 'rgba(255, 238, 208, 0)');
      therm1.addColorStop(0.5, isLight ? 'rgba(255, 244, 218, 0.38)' : 'rgba(255, 240, 212, 0.30)');
      therm1.addColorStop(1, 'rgba(255, 238, 208, 0)');
      tctx.fillStyle = therm1;
      tctx.fillRect(0, 0, fx, H);

      const v2U = reduced() ? 0.25 : ((t * 0.17 + 0.62) % 1.42) - 0.20;
      const v2X = v2U * Math.max(W, 1);
      const v2Half = Math.max(20, W * 0.10);
      const therm2 = tctx.createLinearGradient(v2X - v2Half, 0, v2X + v2Half, 0);
      therm2.addColorStop(0, 'rgba(255, 226, 194, 0)');
      therm2.addColorStop(0.5, isLight ? 'rgba(255, 236, 204, 0.24)' : 'rgba(255, 222, 188, 0.18)');
      therm2.addColorStop(1, 'rgba(255, 226, 194, 0)');
      tctx.fillStyle = therm2;
      tctx.fillRect(0, 0, fx, H);
    }

    // 4. Extra High — Cosmos (Codex Ultra): haute-horology sapphire/opal chromatic glass
    if (w.cosmos > 0.01) {
      tctx.globalAlpha = w.cosmos;
      const stops = isLight ? ULTRA_STOPS_LIGHT : ULTRA_STOPS_DARK;
      const period = Math.max(W * 1.25, 220);
      const shift = reduced() ? 0 : ((t * 62) % period);
      const g = tctx.createLinearGradient(shift - period, 0, shift + period, 0);
      const stopCount = stops.length;
      const fillAlpha = isLight ? 0.96 : 0.95;
      for (let cycle = 0; cycle < 2; cycle += 1) {
        for (let i = 0; i < stopCount; i += 1) {
          const offset = (cycle * stopCount + i) / (stopCount * 2);
          g.addColorStop(offset, rgba(stops[i], fillAlpha));
        }
      }
      g.addColorStop(1, rgba(stops[0], fillAlpha));
      tctx.fillStyle = g;
      tctx.fillRect(0, 0, fx, H);

      // Travelling pearlescent specular wave across the opal ribbon
      if (!reduced()) {
        const sweepU = ((t * 0.42) % 1.48) - 0.24;
        const pulseX = sweepU * Math.max(fx, 1);
        const pulseHalf = Math.max(36, W * 0.18);
        const pulse = tctx.createLinearGradient(pulseX - pulseHalf, 0, pulseX + pulseHalf, 0);
        pulse.addColorStop(0, 'rgba(255, 255, 255, 0)');
        pulse.addColorStop(0.35, isLight ? 'rgba(232, 246, 255, 0.20)' : 'rgba(220, 244, 255, 0.20)');
        pulse.addColorStop(0.5, isLight ? 'rgba(255, 255, 255, 0.44)' : 'rgba(255, 255, 255, 0.48)');
        pulse.addColorStop(0.65, isLight ? 'rgba(255, 236, 250, 0.18)' : 'rgba(252, 232, 248, 0.20)');
        pulse.addColorStop(1, 'rgba(255, 255, 255, 0)');
        tctx.fillStyle = pulse;
        tctx.fillRect(0, 0, fx, H);

        // Delicate counter-harmonic pearlescent reflection
        const counterU = 1.18 - ((t * 0.25 + 0.5) % 1.38);
        const cx = counterU * Math.max(fx, 1);
        const cHalf = Math.max(22, W * 0.11);
        const counter = tctx.createLinearGradient(cx - cHalf, 0, cx + cHalf, 0);
        counter.addColorStop(0, 'rgba(255, 255, 255, 0)');
        counter.addColorStop(0.5, isLight ? 'rgba(255, 255, 255, 0.20)' : 'rgba(255, 255, 255, 0.18)');
        counter.addColorStop(1, 'rgba(255, 255, 255, 0)');
        tctx.fillStyle = counter;
        tctx.fillRect(0, 0, fx, H);
      }

      // Fine stardust pinpoints gliding along the opal glass stream
      const spanW = Math.max(W, 1);
      for (const s of stars) {
        const sx = reduced() ? s.x : ((s.x + t * 14) % spanW);
        if (sx > fx) continue;
        const a = reduced()
          ? 0.45
          : 0.24 + 0.68 * Math.pow(0.5 + 0.5 * Math.sin(t * 2.4 + s.p), 3);
        tctx.fillStyle = s.warm
          ? `rgba(255, 244, 216, ${(a * (isLight ? 0.88 : 0.92)).toFixed(3)})`
          : `rgba(255, 255, 255, ${(a * (isLight ? 0.92 : 0.95)).toFixed(3)})`;
        tctx.fillRect(sx, s.y, s.s, s.s);
      }
    }

    // Unified sapphire-crystal tube finishing: top internal highlight & lower depth bevel
    tctx.globalAlpha = 1;
    const topSheen = tctx.createLinearGradient(0, 0, 0, Math.max(2, H * 0.46));
    topSheen.addColorStop(0, isLight ? 'rgba(255, 255, 255, 0.34)' : 'rgba(255, 255, 255, 0.22)');
    topSheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
    tctx.fillStyle = topSheen;
    tctx.fillRect(0, 0, fx, H * 0.46);

    const botDepth = tctx.createLinearGradient(0, H * 0.66, 0, H);
    botDepth.addColorStop(0, 'rgba(0, 0, 0, 0)');
    botDepth.addColorStop(1, isLight ? 'rgba(8, 36, 56, 0.14)' : 'rgba(0, 0, 0, 0.18)');
    tctx.fillStyle = botDepth;
    tctx.fillRect(0, H * 0.66, fx, H * 0.34);

    // Precision specular glint leading into the crystal thumb
    const glintBoost = (dragging ? 0.10 : 0) + snapPulse * 0.20;
    const leadSpan = 20;
    const leadStart = Math.max(0, fx - leadSpan);
    const ink = mixInk(w, t, isLight);
    const lead = tctx.createLinearGradient(leadStart, 0, fx, 0);
    lead.addColorStop(0, rgba(ink, 0));
    lead.addColorStop(0.72, rgba(WHITE_RGB, (isLight ? 0.22 : 0.18) + glintBoost * 0.5));
    lead.addColorStop(1, rgba(WHITE_RGB, clamp((isLight ? 0.46 : 0.40) + glintBoost, 0, 0.72)));
    tctx.fillStyle = lead;
    tctx.fillRect(leadStart, 0, fx - leadStart, H);

    tctx.restore();
  }

  function drawOpalPool(ctx, cx, cy, col, r, peak) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, 0.44);
    const rg = ctx.createRadialGradient(0, 0, 2, 0, 0, r);
    rg.addColorStop(0, rgba(col, peak));
    rg.addColorStop(0.58, rgba(col, peak * 0.32));
    rg.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawBackdrop(t, w, isLight) {
    if (!bctx || panelW <= 0 || panelH <= 0) return;
    const ctx = bctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, panelW, panelH);
    if (spill <= 0.001) return;

    const cy = trackBox.y + trackBox.h / 2;
    const ink = mixInk(w, t, isLight);
    // Tightly feathered strictly within the effort zone (never muddying model rows above)
    const fadeTop = Math.max(0, cy - 66);

    // 1. Subtle lower horizon glow rising gently from the base of the effort section
    const glow = ctx.createLinearGradient(0, panelH, 0, fadeTop);
    glow.addColorStop(0, rgba(ink, (isLight ? 0.115 : 0.125) * spill));
    glow.addColorStop(0.48, rgba(ink, (isLight ? 0.042 : 0.046) * spill));
    glow.addColorStop(1, rgba(ink, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, fadeTop, panelW, panelH - fadeTop);

    // 2. Refined localized halo behind the crystal thumb (accentuated softly on detent snap)
    const kx = fillEndPanelX();
    const haloR = 46 + snapPulse * 10;
    const haloAlpha = (isLight ? 0.16 : 0.17) * spill * (1 + snapPulse * 0.30);
    const halo = ctx.createRadialGradient(kx, cy, 0, kx, cy, haloR);
    halo.addColorStop(0, rgba(ink, haloAlpha));
    halo.addColorStop(0.55, rgba(ink, haloAlpha * 0.28));
    halo.addColorStop(1, rgba(ink, 0));
    ctx.fillStyle = halo;
    ctx.fillRect(kx - haloR, cy - haloR, haloR * 2, haloR * 2);

    // 3. Frost — ultra-delicate crystalline silver-ice floor rim & localized arctic sheen
    if (w.frost > 0.02) {
      const a = w.frost * spill;
      const rimH = 22;
      const rim = ctx.createLinearGradient(0, panelH, 0, panelH - rimH);
      rim.addColorStop(0, isLight
        ? `rgba(18, 128, 192, ${(0.13 * a).toFixed(3)})`
        : `rgba(202, 236, 255, ${(0.16 * a).toFixed(3)})`);
      rim.addColorStop(1, isLight ? 'rgba(18, 128, 192, 0)' : 'rgba(202, 236, 255, 0)');
      ctx.fillStyle = rim;
      ctx.fillRect(0, panelH - rimH, panelW, rimH);

      // Soft crystalline refraction halo clinging gently to the frosted left trough
      const frostCx = trackBox.x + Math.max(22, (kx - trackBox.x) * 0.55);
      const frostR = 64;
      ctx.save();
      ctx.translate(frostCx, cy + 2);
      ctx.scale(1.15, 0.48);
      const fg = ctx.createRadialGradient(0, 0, 2, 0, 0, frostR);
      fg.addColorStop(0, isLight
        ? `rgba(24, 138, 200, ${(0.12 * a).toFixed(3)})`
        : `rgba(196, 236, 255, ${(0.14 * a).toFixed(3)})`);
      fg.addColorStop(1, isLight ? 'rgba(24, 138, 200, 0)' : 'rgba(196, 236, 255, 0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(0, 0, frostR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 4. Liquid — softly feathered meniscus caustic shimmer strictly beneath the filled trough
    if (w.liquid > 0.02) {
      const a = w.liquid * spill;
      const span = Math.max(24, kx - trackBox.x);
      const midX = trackBox.x + span * 0.5;
      const caustR = Math.max(36, span * 0.58);

      // Soft sapphire-aqua refraction pool under the active liquid trough
      ctx.save();
      ctx.translate(midX, cy + 12);
      ctx.scale(1, 0.34);
      const pool = ctx.createRadialGradient(0, 0, 2, 0, 0, caustR);
      pool.addColorStop(0, isLight
        ? `rgba(10, 150, 162, ${(0.14 * a).toFixed(3)})`
        : `rgba(82, 224, 218, ${(0.12 * a).toFixed(3)})`);
      pool.addColorStop(1, isLight ? 'rgba(10, 150, 162, 0)' : 'rgba(82, 224, 218, 0)');
      ctx.fillStyle = pool;
      ctx.beginPath();
      ctx.arc(0, 0, caustR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Two whisper-soft horizontally faded meniscus light threads
      const xStart = trackBox.x + 2;
      const xEnd = Math.max(xStart + 24, kx);
      const col = isLight ? LIQUID_LINE_LIGHT : LIQUID_LINE_DARK;
      for (let k = 0; k < 2; k += 1) {
        const lineGrad = ctx.createLinearGradient(xStart, 0, xEnd, 0);
        const lineAlpha = (isLight ? 0.14 : 0.085) * a * (k === 0 ? 1 : 0.62);
        lineGrad.addColorStop(0, rgba(col, 0));
        lineGrad.addColorStop(0.22, rgba(col, lineAlpha));
        lineGrad.addColorStop(0.78, rgba(col, lineAlpha));
        lineGrad.addColorStop(1, rgba(col, 0));
        ctx.strokeStyle = lineGrad;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        const yb = cy + 13 + k * 7;
        for (let x = xStart; x <= xEnd; x += 5) {
          const y = yb + Math.sin(x * 0.036 + (reduced() ? 0 : t * (0.95 + k * 0.25)) + k * 1.4) * 1.5;
          if (x === xStart) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }

    // 5. Vapor — warm champagne-amber & rose-copper horizon glow near panel floor
    if (w.vapor > 0.02) {
      const a = w.vapor * spill;
      const horizonH = 30;
      const hGrad = ctx.createLinearGradient(0, panelH, 0, panelH - horizonH);
      hGrad.addColorStop(0, isLight
        ? `rgba(208, 112, 54, ${(0.12 * a).toFixed(3)})`
        : `rgba(244, 178, 122, ${(0.13 * a).toFixed(3)})`);
      hGrad.addColorStop(0.55, isLight
        ? `rgba(226, 142, 76, ${(0.045 * a).toFixed(3)})`
        : `rgba(224, 130, 88, ${(0.045 * a).toFixed(3)})`);
      hGrad.addColorStop(1, 'rgba(244, 178, 122, 0)');
      ctx.fillStyle = hGrad;
      ctx.fillRect(0, panelH - horizonH, panelW, horizonH);
    }

    // 6. Cosmos (Codex Ultra) — soft radial opal/sapphire pools + fine stardust (zero hard boxes!)
    if (w.cosmos > 0.02) {
      const a = w.cosmos * spill;
      const phase = reduced() ? 0 : (t * 0.16);
      const auraL = sampleUltraColor(phase, isLight, auraLBuf);
      const auraM = sampleUltraColor(phase + 0.30, isLight, auraMBuf);
      const auraR = sampleUltraColor(phase + 0.62, isLight, auraRBuf);
      const basePeak = (isLight ? 0.145 : 0.165) * a;
      const sideR = Math.max(54, trackBox.w * 0.34);
      const midR = Math.max(62, trackBox.w * 0.40);

      // Three seamlessly feathered elliptical prismatic pools behind the slider bar
      drawOpalPool(ctx, trackBox.x + trackBox.w * 0.22, cy, auraL, sideR, basePeak * 0.85);
      drawOpalPool(ctx, trackBox.x + trackBox.w * 0.52, cy, auraM, midR, basePeak);
      drawOpalPool(ctx, trackBox.x + trackBox.w * 0.80, cy, auraR, sideR, basePeak * 0.88);

      // Soft lower opal nebula cushions tightly anchored in the effort zone
      const nebA = isLight ? nebulaLightA : nebulaDarkA;
      const nebB = isLight ? nebulaLightB : nebulaDarkB;
      ctx.globalAlpha = a * (isLight ? 0.10 : 0.22);
      const driftX = reduced() ? 0 : Math.sin(t * 0.15) * 16;
      const driftX2 = reduced() ? 0 : Math.cos(t * 0.13) * 16;
      if (nebA) ctx.drawImage(nebA, panelW * 0.16 + driftX - 86, cy - 42, 172, 118);
      if (nebB) ctx.drawImage(nebB, panelW * 0.62 + driftX2 - 82, cy - 36, 164, 112);
      ctx.globalAlpha = 1;

      // Fine stardust pinpoints strictly in the effort horizon
      for (const s of panelStars) {
        const tw = reduced()
          ? 0.55
          : 0.26 + 0.74 * Math.pow(0.5 + 0.5 * Math.sin(t * s.sp + s.p), 2);
        if (isLight) {
          const colS = sampleUltraColor(phase + s.opal, true, starColBuf);
          ctx.fillStyle = rgba(colS, tw * a * 0.52);
        } else {
          ctx.fillStyle = `rgba(238, 240, 255, ${(tw * a * 0.68).toFixed(3)})`;
        }
        ctx.fillRect(s.x, s.y, s.s, s.s);
      }

      // Rare whisper-delicate opalescent shooting glint inside the effort band
      if (meteor) {
        const u = meteor.life / meteor.max;
        const mx = meteor.x + meteor.dir * u * 78;
        const my = meteor.y + u * 16;
        const fade = Math.sin(Math.PI * u) * a;
        const tail = ctx.createLinearGradient(mx, my, mx - meteor.dir * 32, my - 7);
        tail.addColorStop(0, isLight
          ? `rgba(92, 70, 214, ${(0.58 * fade).toFixed(3)})`
          : `rgba(248, 250, 255, ${(0.76 * fade).toFixed(3)})`);
        tail.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.strokeStyle = tail;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(mx - meteor.dir * 32, my - 7);
        ctx.stroke();
      }
    }

    // 7. Particles — cleanly cross-faded by active element weight
    for (const p of particles) {
      const elWeight = w[p.el] || 0;
      if (elWeight < 0.03) continue;
      const u = clamp(p.life / p.max, 0, 1);
      const env = Math.sin(Math.PI * u) * smooth(elWeight);

      if (p.kind === 'mote') {
        // Faceted diamond crystal micro-mote
        const r = p.size;
        const alpha = env * (isLight ? 0.62 : 0.66) * spill;
        ctx.fillStyle = isLight
          ? `rgba(14, 126, 190, ${alpha.toFixed(3)})`
          : `rgba(222, 244, 255, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - r);
        ctx.lineTo(p.x + r * 0.62, p.y);
        ctx.lineTo(p.x, p.y + r);
        ctx.lineTo(p.x - r * 0.62, p.y);
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === 'bubble') {
        // Delicate sapphire-aqua micro-bubble with tiny specular catchlight
        const alpha = env * (isLight ? 0.56 : 0.54) * spill;
        ctx.strokeStyle = isLight
          ? `rgba(8, 144, 162, ${alpha.toFixed(3)})`
          : `rgba(196, 255, 248, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = isLight
          ? `rgba(255, 255, 255, ${(alpha * 0.9).toFixed(3)})`
          : `rgba(242, 255, 254, ${(alpha * 0.85).toFixed(3)})`;
        ctx.fillRect(p.x - p.size * 0.35, p.y - p.size * 0.35, 0.55, 0.55);
      } else if (p.kind === 'wisp') {
        // Silky horizontally stretched velvet heat-wisp in champagne-amber / rose-copper
        const s = p.size;
        const mainSprite = isLight ? vaporAmberLight : vaporChampagneDark;
        const coreSprite = isLight ? vaporRoseLight : vaporCopperDark;
        const wSpan = s * 2.35;
        const hSpan = s * 1.40;
        ctx.globalAlpha = env * (isLight ? 0.052 : 0.062) * spill;
        if (mainSprite) ctx.drawImage(mainSprite, p.x - wSpan * 0.5, p.y - hSpan * 0.5, wSpan, hSpan);
        ctx.globalAlpha = env * (isLight ? 0.044 : 0.048) * spill * (1 - u);
        if (coreSprite) ctx.drawImage(coreSprite, p.x - wSpan * 0.32, p.y - hSpan * 0.32, wSpan * 0.64, hSpan * 0.64);
        ctx.globalAlpha = 1;
      } else if (p.kind === 'ember') {
        const alpha = env * (isLight ? 0.64 : 0.72) * spill;
        ctx.fillStyle = isLight
          ? `rgba(202, 100, 44, ${alpha.toFixed(3)})`
          : `rgba(255, 226, 178, ${alpha.toFixed(3)})`;
        ctx.fillRect(p.x, p.y, p.size, p.size);
      } else if (p.kind === 'dust') {
        const tw = 0.45 + 0.55 * Math.sin(t * 6.5 + p.seed * 7);
        const dustCol = sampleUltraColor(t * 0.18 + p.seed * 0.01, isLight, dustColBuf);
        if (isLight) {
          ctx.fillStyle = rgba(dustCol, env * tw * 0.72 * spill);
        } else {
          dustBrightBuf[0] = Math.min(255, dustCol[0] + 62);
          dustBrightBuf[1] = Math.min(255, dustCol[1] + 62);
          dustBrightBuf[2] = Math.min(255, dustCol[2] + 62);
          ctx.fillStyle = rgba(dustBrightBuf, env * tw * 0.88 * spill);
        }
        ctx.fillRect(p.x, p.y, p.size, p.size);
      }
    }

    // 8. Tight vertical horizon mask across the ENTIRE canvas:
    //    0 above fadeTop (model rows stay 100% crisp) -> 1.0 across the full effort zone down to panelH
    ctx.globalCompositeOperation = 'destination-in';
    const mask = ctx.createLinearGradient(0, fadeTop, 0, cy - 2);
    mask.addColorStop(0, 'rgba(0,0,0,0)');
    mask.addColorStop(0.35, 'rgba(0,0,0,0.18)');
    mask.addColorStop(0.75, 'rgba(0,0,0,0.78)');
    mask.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = mask;
    ctx.fillRect(0, 0, panelW, panelH);
    ctx.globalCompositeOperation = 'source-over';
  }

  let lastThumbTransform = '';
  let lastInkProp = '';

  function placeThumb() {
    const x = detentX(pos, sliderW);
    // Machined sapphire-crystal clarity: subtle optical micro-inertia only (zero rubbery squish)
    const v = Math.abs(vel);
    const sx = 1 + Math.min(0.055, v * 0.007);
    const sy = 1 / Math.sqrt(sx);
    const nextTransform = `translate3d(${x.toFixed(2)}px, -50%, 0) translateX(-50%) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
    if (nextTransform !== lastThumbTransform) {
      thumb.style.transform = nextTransform;
      lastThumbTransform = nextTransform;
    }
  }

  /* ----------------------------- Loop ------------------------------- */
  let raf = 0;
  let sleepTimer = 0;
  let last = 0;
  let simT = 3.7;
  let visible = false;
  let windowFocused = true;
  let forcePaint = true;
  let destroyed = false;

  // Layout/style visibility check — called ONLY on observer/event hooks, NEVER inside RAF!
  function checkPanelVisible() {
    if (document.hidden) return false;
    const host = panelEl || section;
    if (!host.isConnected) return false;
    if (host.hidden || host.getAttribute('aria-hidden') === 'true') return false;
    const r = host.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    const cs = window.getComputedStyle(host);
    if (cs.visibility === 'hidden' || cs.display === 'none') return false;
    const opening =
      host.classList.contains('is-open') ||
      host.dataset.open === 'true' ||
      host.dataset.state === 'open';
    return opening || parseFloat(cs.opacity) > 0.02;
  }

  function pauseLoop() {
    last = 0;
    if (raf) {
      window.cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  function scheduleHiddenPoll() {
    if (destroyed || sleepTimer) return;
    sleepTimer = window.setTimeout(() => {
      sleepTimer = 0;
      if (destroyed) return;
      if (checkPanelVisible()) {
        visible = true;
        measure();
        wake(true);
      } else {
        scheduleHiddenPoll();
      }
    }, 450);
  }

  function syncVisibility() {
    if (destroyed) return;
    const nextVis = checkPanelVisible();
    if (nextVis && !visible) {
      visible = true;
      measure();
      wake(true);
    } else if (!nextVis && visible) {
      visible = false;
      pauseLoop();
      scheduleHiddenPoll();
    }
  }

  function stepSpring(dt) {
    const k = dragging ? 580 : 340;
    const zeta = dragging ? 0.98 : 0.88;
    const c = 2 * Math.sqrt(k) * zeta;
    const steps = dt > 0.02 ? 2 : 1;
    const h = dt / steps;
    for (let s = 0; s < steps; s += 1) {
      const acc = (target - pos) * k - vel * c;
      vel += acc * h;
      pos += vel * h;
    }
    if (!dragging && Math.abs(target - pos) < 0.0005 && Math.abs(vel) < 0.002) {
      pos = target;
      vel = 0;
    }
  }

  function frame(now) {
    raf = 0;
    if (destroyed) return;
    if (!visible || document.hidden) {
      last = 0;
      scheduleHiddenPoll();
      return;
    }

    const isRed = reduced();
    const activeMotion =
      dragging ||
      Math.abs(target - pos) > 0.0005 ||
      Math.abs(vel) > 0.002 ||
      snapPulse > 0.002;

    // 60 FPS during active drag/spring glide, smooth 30 FPS idle ambient (10 FPS unfocused), 0 FPS hidden/reduced
    if (!activeMotion && !isRed && !forcePaint && last) {
      const minInterval = 1000 / (windowFocused ? IDLE_FPS : BLURRED_FPS);
      if ((now - last) < (minInterval - 2)) {
        raf = window.requestAnimationFrame(frame);
        return;
      }
    }
    forcePaint = false;

    const dt = last ? Math.min(0.06, (now - last) / 1000) : 1 / 60;
    last = now;

    if (isRed) {
      pos = dragging ? target : Math.round(target);
      vel = 0;
      snapPulse = 0;
    } else {
      if (activeMotion) stepSpring(dt);
      if (snapPulse > 0.001) {
        snapPulse *= Math.exp(-dt * 8.5);
        if (snapPulse < 0.001) snapPulse = 0;
      }
      simT += dt;
    }

    const isLight = isLightScene();
    const w = weightsFor(pos);
    if (w.cosmos > 0.35 && !isRed) {
      const liveInk = sampleUltraColor(simT * 0.16 + 0.15, isLight, liveInkBuf);
      const nextInk = `${liveInk[0]}, ${liveInk[1]}, ${liveInk[2]}`;
      if (nextInk !== lastInkProp) {
        section.style.setProperty('--ink', nextInk);
        lastInkProp = nextInk;
      }
    } else if (lastInkProp) {
      section.style.removeProperty('--ink');
      lastInkProp = '';
    }

    if (!isRed) {
      emitAmbient(dt, w);
      stepParticles(dt, simT, w);
    }
    placeThumb();
    drawTrack(simT, w, isLight);
    drawBackdrop(simT, w, isLight);

    if (isRed && !dragging) return;
    raf = window.requestAnimationFrame(frame);
  }

  function wake(immediate = true) {
    if (immediate) forcePaint = true;
    if (destroyed || raf) return;
    if (!visible || document.hidden) return;
    if (sleepTimer) {
      window.clearTimeout(sleepTimer);
      sleepTimer = 0;
    }
    raf = window.requestAnimationFrame(frame);
  }

  function applySpill(next) {
    if (typeof next === 'number' && Number.isFinite(next)) {
      spill = clamp(next, 0, 1);
    }
    wake(true);
  }

  const ro = typeof ResizeObserver === 'function'
    ? new ResizeObserver(() => {
      if (destroyed) return;
      measure();
      syncVisibility();
      if (visible) wake(true);
    })
    : null;
  if (ro) {
    ro.observe(slider);
    if (panelEl) ro.observe(panelEl);
  }

  // React immediately when the host model-selector panel opens or closes
  const panelMo = panelEl && typeof MutationObserver === 'function'
    ? new MutationObserver(syncVisibility)
    : null;
  if (panelMo && panelEl) {
    panelMo.observe(panelEl, {
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'aria-hidden', 'data-open', 'data-state']
    });
  }

  const onVis = () => {
    if (document.hidden) {
      visible = false;
      pauseLoop();
    } else {
      syncVisibility();
    }
  };
  document.addEventListener('visibilitychange', onVis);

  const onBlur = () => {
    windowFocused = false;
  };
  const onFocus = () => {
    if (!windowFocused) {
      windowFocused = true;
      last = 0;
      if (visible && !document.hidden) wake(true);
    }
  };
  window.addEventListener('blur', onBlur);
  window.addEventListener('focus', onFocus);

  const onMq = (e) => { osReduced = e.matches; wake(true); };
  if (mq && typeof mq.addEventListener === 'function') mq.addEventListener('change', onMq);

  rebuildDetentControls();
  renderDetent(committed);
  measure();
  placeThumb();
  visible = checkPanelVisible();
  if (visible) {
    wake(true);
  } else {
    scheduleHiddenPoll();
  }

  return {
    setLevel(level) {
      const idx = activeLevels.findIndex((item) => item.id === level);
      if (idx < 0) return;
      if (idx === committed && !dragging) return;
      if (dragging) return;
      committed = idx;
      target = idx;
      shown = idx;
      snapPulse = Math.max(snapPulse, 0.70);
      renderDetent(idx);
      if (reduced()) { pos = idx; vel = 0; }
      wake();
    },
    setLevels(nextLevels, nextActiveLevel) {
      const normalized = normalizeLevels(nextLevels);
      const prevIds = activeLevels.map((l) => l.id).join(',');
      const nextIds = normalized.map((l) => l.id).join(',');
      const prevElKey = activeLevels[committed]?.key;
      const desiredLevel = nextActiveLevel || (activeLevels[committed] && activeLevels[committed].id) || 'high';

      if (prevIds === nextIds) {
        const nextIdx = findIndex(desiredLevel);
        if (nextIdx === committed) {
          // Preserve smooth ongoing spring motion when host echoes the active level back
          wake();
          return;
        }
        if (dragging) return;
        committed = nextIdx;
        shown = nextIdx;
        target = nextIdx;
        snapPulse = Math.max(snapPulse, 0.70);
        renderDetent(nextIdx);
        if (reduced()) { pos = nextIdx; vel = 0; }
        wake();
        return;
      }

      activeLevels = normalized;
      rebuildDetentControls();
      const nextIdx = findIndex(desiredLevel);
      const nextElKey = activeLevels[nextIdx]?.key;
      if (prevElKey && nextElKey && prevElKey !== nextElKey) {
        particles.length = 0;
        meteor = null;
      }
      committed = nextIdx;
      shown = nextIdx;
      target = nextIdx;
      pos = nextIdx;
      vel = 0;
      renderDetent(nextIdx);
      measure();
      placeThumb();
      wake();
    },
    getLevel() {
      return activeLevels[committed]?.id || 'high';
    },
    getLevels() {
      return activeLevels.map((l) => l.id);
    },
    setScene(next) {
      currentScene = resolveScene(next, currentScene);
      section.dataset.scene = currentScene;
      wake();
    },
    setPalette(next) {
      if (VALID_SCENES.has(next)) {
        currentScene = next;
        section.dataset.scene = currentScene;
        wake();
      }
    },
    setSpillIntensity: applySpill,
    setSpill: applySpill,
    setReducedMotion(next) {
      userReduced = Boolean(next);
      if (reduced()) {
        pos = Math.round(target);
        vel = 0;
        snapPulse = 0;
        particles.length = 0;
        meteor = null;
      }
      wake();
    },
    triggerResize() {
      measure();
      visible = checkPanelVisible();
      placeThumb();
      if (visible) {
        wake(true);
      } else {
        pauseLoop();
        scheduleHiddenPoll();
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      pauseLoop();
      if (sleepTimer) {
        window.clearTimeout(sleepTimer);
        sleepTimer = 0;
      }
      if (ro) ro.disconnect();
      if (panelMo) panelMo.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      if (mq && typeof mq.removeEventListener === 'function') mq.removeEventListener('change', onMq);
      slider.removeEventListener('pointerdown', onPointerDown);
      slider.removeEventListener('pointermove', onPointerMove);
      slider.removeEventListener('pointerup', endDrag);
      slider.removeEventListener('pointercancel', endDrag);
      slider.removeEventListener('lostpointercapture', endDrag);
      slider.removeEventListener('keydown', onKey);
      trackCanvas.width = 0;
      trackCanvas.height = 0;
      if (backdrop) {
        backdrop.width = 0;
        backdrop.height = 0;
        backdrop.remove();
      }
      section.remove();
      if (addedRelative && panelEl) panelEl.style.position = '';
      particles.length = 0;
      meteor = null;
    }
  };
}
