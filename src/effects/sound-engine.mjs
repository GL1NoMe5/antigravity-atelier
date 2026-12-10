/**
 * Antigravity Atelier — Offline Astral & Crystalline Web Audio Sound Bank Engine
 *
 * Pure browser ESM, zero external dependencies, zero network calls or remote assets.
 * Decodes pre-bundled CC0 1.0 sound bank assets (48 kHz stereo Opus WebM base64)
 * lazily on first user gesture via AudioContext.decodeAudioData() and mixes them
 * through a soft-limited master bus with:
 *   - General astral & magical UI cues (taps, popovers, toggles, scene portals, message launch)
 *   - Escalating Effort scale cues (Low/Frost -> Medium/Liquid -> High/Vapor -> Extra High/Cosmos)
 *   - Seamless click-free dual-voice crossfaded Crystalline Cosmic Stream loop on Cosmos
 */

export const SOUND_IDS = Object.freeze([
  'astral-tap',
  'astral-open',
  'astral-close',
  'astral-toggle-on',
  'astral-toggle-off',
  'astral-portal',
  'message-send',
  'task-complete',
  'effort-1-frost',
  'effort-2-liquid',
  'effort-3-vapor',
  'effort-4-cosmos-hit',
  'cosmos-crystal-stream'
]);

const EFFORT_ORDER = Object.freeze({
  low: 0,
  medium: 1,
  high: 2,
  xhigh: 3
});

const EFFORT_CUE_MAP = Object.freeze({
  low: Object.freeze({ id: 'effort-1-frost', gain: 0.56, rate: 1.0 }),
  medium: Object.freeze({ id: 'effort-2-liquid', gain: 0.72, rate: 1.0 }),
  high: Object.freeze({ id: 'effort-3-vapor', gain: 0.88, rate: 1.0 }),
  xhigh: Object.freeze({ id: 'effort-4-cosmos-hit', gain: 1.00, rate: 1.0 })
});

const SCENE_PORTAL_TUNING = Object.freeze({
  underwater: Object.freeze({ rate: 0.84, gain: 0.62, lowpassHz: 6200 }),
  beach: Object.freeze({ rate: 1.08, gain: 0.56, lowpassHz: 14000 }),
  milkyway: Object.freeze({ rate: 1.00, gain: 0.64, lowpassHz: 13500 }),
  dragon: Object.freeze({ rate: 0.94, gain: 0.62, lowpassHz: 11200 }),
  kyoto: Object.freeze({ rate: 0.88, gain: 0.60, lowpassHz: 7800 })
});

const MASTER_HEADROOM = 0.56;
const STREAM_CROSSFADE_S = 0.48;
const STREAM_TRIM_HEAD_S = 0.03;
const STREAM_TRIM_TAIL_S = 0.05;

function clamp(value, lo, hi) {
  if (!Number.isFinite(value)) return lo;
  return value < lo ? lo : value > hi ? hi : value;
}

function getAudioContextCtor() {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || window.webkitAudioContext || null;
}

function decodeBase64ToArrayBuffer(b64) {
  if (typeof b64 !== 'string' || b64.length === 0) return null;
  if (typeof atob !== 'function') return null;
  try {
    const binary = atob(b64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  } catch {
    return null;
  }
}

export const NOOP_SOUND_ENGINE = Object.freeze({
  unlock() {},
  setEnabled() {},
  setVolume() {},
  setProfile() {},
  setCompletionChime() {},
  setReducedMotion() {},
  playTap() {},
  playOpen() {},
  playClose() {},
  playToggle() {},
  playSceneSwitch() {},
  playMessageSend() {},
  playSliderTick() {},
  playEffortStep() {},
  playEffortScrub() {},
  playTaskComplete() {},
  playApprovalNeeded() {},
  setCosmosStream() {},
  getStats() {
    return {
      ready: false,
      decodedCount: 0,
      cosmosStreaming: false,
      enabled: false,
      volume: 0,
      profile: 'focused',
      completionChime: false
    };
  },
  destroy() {}
});

/**
 * Creates the offline Web Audio astral & crystalline sound engine.
 * @param {{
 *   bankBase64?: Record<string, string>,
 *   enabled?: boolean,
 *   volume?: number,
 *   profile?: 'focused' | 'full',
 *   completionChime?: boolean,
 *   reducedMotion?: boolean
 * }} [options]
 */
export function createSoundEngine(options = {}) {
  const bankBase64 = options.bankBase64 && typeof options.bankBase64 === 'object'
    ? options.bankBase64
    : Object.create(null);

  let enabled = options.enabled !== false;
  let volume = clamp(typeof options.volume === 'number' ? options.volume : 0.65, 0, 1);
  let profile = options.profile === 'full' ? 'full' : 'focused';
  let completionChime = options.completionChime !== false;
  let reducedMotion = Boolean(options.reducedMotion);
  let destroyed = false;

  let ctx = null;
  let masterGain = null;
  let compressor = null;

  const decodedBuffers = new Map();
  const decodingPromises = new Map();
  const activeOneShots = new Set();

  let lastTapAt = 0;
  let lastOpenAt = 0;
  let lastCloseAt = 0;
  let lastToggleAt = 0;
  let lastTickAt = 0;
  let lastScrubAt = 0;
  let lastSendAt = 0;
  let lastTaskCompleteAt = 0;
  let lastApprovalAt = 0;

  // Dual-voice overlap crossfade state for the seamless Crystalline Cosmic Stream
  let cosmosDesired = false;
  let cosmosIntensity = 1;
  let cosmosRunning = false;
  let cosmosBusGain = null;
  let cosmosFilter = null;
  let cosmosLfo = null;
  let cosmosLfoGain = null;
  let cosmosVoices = new Set();
  let cosmosNextTimer = 0;
  let cosmosStopTimer = 0;

  function canAudio() {
    return !destroyed && Boolean(getAudioContextCtor());
  }

  function ensureContext() {
    if (!canAudio()) return null;
    if (ctx) {
      if (ctx.state === 'suspended') {
        try {
          const p = ctx.resume();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch {}
      }
      return ctx;
    }

    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    try {
      ctx = new Ctor();
      masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(enabled ? volume * MASTER_HEADROOM : 0, ctx.currentTime);

      if (typeof ctx.createDynamicsCompressor === 'function') {
        compressor = ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-10, ctx.currentTime);
        compressor.knee.setValueAtTime(16, ctx.currentTime);
        compressor.ratio.setValueAtTime(4, ctx.currentTime);
        compressor.attack.setValueAtTime(0.004, ctx.currentTime);
        compressor.release.setValueAtTime(0.14, ctx.currentTime);
        masterGain.connect(compressor);
        compressor.connect(ctx.destination);
      } else {
        masterGain.connect(ctx.destination);
      }

      if (ctx.state === 'suspended') {
        const p = ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
      return ctx;
    } catch {
      ctx = null;
      masterGain = null;
      compressor = null;
      return null;
    }
  }

  function syncMasterGain(immediate = false) {
    if (!ctx || !masterGain) return;
    const target = enabled ? volume * MASTER_HEADROOM : 0;
    const now = ctx.currentTime;
    try {
      masterGain.gain.cancelScheduledValues(now);
      if (immediate) {
        masterGain.gain.setValueAtTime(target, now);
      } else {
        masterGain.gain.setTargetAtTime(target, now, 0.028);
      }
    } catch {}
  }

  function loadBuffer(id) {
    if (destroyed) return Promise.resolve(null);
    if (decodedBuffers.has(id)) {
      return Promise.resolve(decodedBuffers.get(id));
    }
    if (decodingPromises.has(id)) {
      return decodingPromises.get(id);
    }
    const b64 = Object.hasOwn(bankBase64, id) ? bankBase64[id] : null;
    if (!b64) return Promise.resolve(null);

    const audioCtx = ensureContext();
    if (!audioCtx) return Promise.resolve(null);

    const ab = decodeBase64ToArrayBuffer(b64);
    if (!ab) return Promise.resolve(null);

    const promise = Promise.resolve()
      .then(() => audioCtx.decodeAudioData(ab.slice(0)))
      .then((buf) => {
        if (!destroyed && buf) {
          decodedBuffers.set(id, buf);
        }
        decodingPromises.delete(id);
        return buf || null;
      })
      .catch(() => {
        decodingPromises.delete(id);
        return null;
      });

    decodingPromises.set(id, promise);
    return promise;
  }

  function warmBank() {
    if (!ensureContext()) return;
    for (let i = 0; i < SOUND_IDS.length; i += 1) {
      void loadBuffer(SOUND_IDS[i]);
    }
  }

  function playBufferNow(buffer, opts = {}) {
    if (destroyed || !enabled || volume <= 0.001 || !buffer) return;
    const audioCtx = ensureContext();
    if (!audioCtx || !masterGain) return;

    let src = null;
    let gNode = null;
    let filter = null;
    let panner = null;
    let shot = null;

    const cleanupNodes = () => {
      if (src) {
        try { src.disconnect(); } catch {}
      }
      if (filter) {
        try { filter.disconnect(); } catch {}
      }
      if (panner) {
        try { panner.disconnect(); } catch {}
      }
      if (gNode) {
        try { gNode.disconnect(); } catch {}
      }
    };

    try {
      const now = audioCtx.currentTime;
      src = audioCtx.createBufferSource();
      src.buffer = buffer;

      const rate = clamp(typeof opts.rate === 'number' ? opts.rate : 1.0, 0.5, 2.0);
      src.playbackRate.setValueAtTime(rate, now);

      gNode = audioCtx.createGain();
      const peakGain = clamp(typeof opts.gain === 'number' ? opts.gain : 0.7, 0.01, 1.5);
      gNode.gain.setValueAtTime(peakGain, now);

      let lastNode = src;
      if (typeof opts.lowpassHz === 'number' && opts.lowpassHz > 200 && typeof audioCtx.createBiquadFilter === 'function') {
        filter = audioCtx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(opts.lowpassHz, now);
        filter.Q.setValueAtTime(0.65, now);
        lastNode.connect(filter);
        lastNode = filter;
      }

      if (typeof opts.pan === 'number' && Math.abs(opts.pan) > 0.01 && typeof audioCtx.createStereoPanner === 'function') {
        panner = audioCtx.createStereoPanner();
        panner.pan.setValueAtTime(clamp(opts.pan, -1, 1), now);
        lastNode.connect(panner);
        lastNode = panner;
      }

      lastNode.connect(gNode);
      gNode.connect(masterGain);

      shot = { src, cleanup: cleanupNodes };
      activeOneShots.add(shot);
      src.onended = () => {
        activeOneShots.delete(shot);
        cleanupNodes();
      };

      const delay = Math.max(0, opts.delay || 0);
      const offset = Math.max(0, opts.offset || 0);
      if (typeof opts.duration === 'number' && opts.duration > 0.02) {
        src.start(now + delay, offset, opts.duration);
      } else {
        src.start(now + delay, offset);
      }
    } catch {
      if (shot) activeOneShots.delete(shot);
      cleanupNodes();
    }
  }

  function playClip(id, opts = {}) {
    if (destroyed || !enabled || volume <= 0.001) return;
    if (opts.requireCompletionChime && !completionChime) return;
    if (!opts.allowHidden && typeof document !== 'undefined' && document.hidden) return;
    const cached = decodedBuffers.get(id);
    if (cached) {
      playBufferNow(cached, opts);
      return;
    }
    void loadBuffer(id).then((buf) => {
      if (buf && !destroyed && enabled && volume > 0.001) {
        if (opts.requireCompletionChime && !completionChime) return;
        if (!opts.allowHidden && typeof document !== 'undefined' && document.hidden) return;
        playBufferNow(buf, opts);
      }
    });
  }

  /* -------- Seamless Dual-Voice Crossfade Crystalline Cosmos Stream -------- */

  function clearCosmosTimers() {
    if (cosmosNextTimer) {
      window.clearTimeout(cosmosNextTimer);
      cosmosNextTimer = 0;
    }
    if (cosmosStopTimer) {
      window.clearTimeout(cosmosStopTimer);
      cosmosStopTimer = 0;
    }
  }

  function teardownCosmosNodes() {
    clearCosmosTimers();
    cosmosRunning = false;
    for (const voice of cosmosVoices) {
      try { voice.src.stop(); } catch {}
      try { voice.src.disconnect(); } catch {}
      try { voice.gain.disconnect(); } catch {}
    }
    cosmosVoices.clear();
    if (cosmosLfo) {
      try { cosmosLfo.stop(); } catch {}
      try { cosmosLfo.disconnect(); } catch {}
      cosmosLfo = null;
    }
    if (cosmosLfoGain) {
      try { cosmosLfoGain.disconnect(); } catch {}
      cosmosLfoGain = null;
    }
    if (cosmosFilter) {
      try { cosmosFilter.disconnect(); } catch {}
      cosmosFilter = null;
    }
    if (cosmosBusGain) {
      try { cosmosBusGain.disconnect(); } catch {}
      cosmosBusGain = null;
    }
  }

  function scheduleCosmosVoice(buffer, isFirst) {
    if (destroyed || !cosmosDesired || !cosmosRunning || !ctx || !cosmosFilter || !buffer) return;
    try {
      const now = ctx.currentTime;
      const trimStart = Math.min(STREAM_TRIM_HEAD_S, buffer.duration * 0.05);
      const usableDur = Math.max(0.9, buffer.duration - trimStart - STREAM_TRIM_TAIL_S);
      const xfade = Math.min(STREAM_CROSSFADE_S, usableDur * 0.25);
      const stride = Math.max(0.45, usableDur - xfade);

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.setValueAtTime(1.0, now);

      const vGain = ctx.createGain();
      const fadeIn = isFirst ? 0.06 : xfade;
      vGain.gain.setValueAtTime(0.0001, now);
      vGain.gain.linearRampToValueAtTime(1.0, now + fadeIn);
      vGain.gain.setValueAtTime(1.0, now + Math.max(fadeIn, usableDur - xfade));
      vGain.gain.linearRampToValueAtTime(0.0001, now + usableDur);

      src.connect(vGain);
      vGain.connect(cosmosFilter);

      const voice = { src, gain: vGain };
      cosmosVoices.add(voice);
      src.onended = () => {
        cosmosVoices.delete(voice);
        try { src.disconnect(); } catch {}
        try { vGain.disconnect(); } catch {}
      };

      src.start(now, trimStart, usableDur + 0.02);

      cosmosNextTimer = window.setTimeout(() => {
        cosmosNextTimer = 0;
        if (cosmosDesired && cosmosRunning && !destroyed) {
          scheduleCosmosVoice(buffer, false);
        }
      }, Math.max(120, Math.round(stride * 1000)));
    } catch {}
  }

  function startCosmosStreamNow(buffer) {
    if (destroyed || !cosmosDesired || !enabled || volume <= 0.001 || !buffer) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const audioCtx = ensureContext();
    if (!audioCtx || !masterGain) return;

    if (cosmosStopTimer) {
      window.clearTimeout(cosmosStopTimer);
      cosmosStopTimer = 0;
    }

    const targetGain = clamp(0.16 + cosmosIntensity * 0.44, 0.14, 0.62);
    const now = audioCtx.currentTime;

    if (cosmosRunning && cosmosBusGain) {
      try {
        cosmosBusGain.gain.cancelScheduledValues(now);
        cosmosBusGain.gain.setTargetAtTime(targetGain, now, 0.12);
      } catch {}
      return;
    }

    teardownCosmosNodes();
    cosmosRunning = true;

    try {
      cosmosBusGain = audioCtx.createGain();
      cosmosBusGain.gain.setValueAtTime(0.0001, now);
      cosmosBusGain.gain.linearRampToValueAtTime(targetGain, now + 0.42);

      cosmosFilter = audioCtx.createBiquadFilter();
      cosmosFilter.type = 'lowpass';
      cosmosFilter.frequency.setValueAtTime(8600, now);
      cosmosFilter.Q.setValueAtTime(0.55, now);

      // Slow ethereal stereo-crystalline breath modulation on the stream filter
      if (!reducedMotion && typeof audioCtx.createOscillator === 'function') {
        cosmosLfo = audioCtx.createOscillator();
        cosmosLfo.type = 'sine';
        cosmosLfo.frequency.setValueAtTime(0.24, now);
        cosmosLfoGain = audioCtx.createGain();
        cosmosLfoGain.gain.setValueAtTime(2200, now);
        cosmosLfo.connect(cosmosLfoGain);
        cosmosLfoGain.connect(cosmosFilter.frequency);
        cosmosLfo.start(now);
      }

      cosmosFilter.connect(cosmosBusGain);
      cosmosBusGain.connect(masterGain);

      scheduleCosmosVoice(buffer, true);
    } catch {
      teardownCosmosNodes();
    }
  }

  function fadeOutCosmosStream(releaseSec = 0.28) {
    clearCosmosTimers();
    if (!cosmosRunning || !ctx || !cosmosBusGain) {
      teardownCosmosNodes();
      return;
    }
    const now = ctx.currentTime;
    try {
      cosmosBusGain.gain.cancelScheduledValues(now);
      cosmosBusGain.gain.setValueAtTime(Math.max(0.0001, cosmosBusGain.gain.value), now);
      cosmosBusGain.gain.exponentialRampToValueAtTime(0.0001, now + releaseSec);
    } catch {}
    cosmosStopTimer = window.setTimeout(() => {
      cosmosStopTimer = 0;
      if (!cosmosDesired) {
        teardownCosmosNodes();
      }
    }, Math.round((releaseSec + 0.06) * 1000));
  }

  function setCosmosStream(active, intensity = 1) {
    cosmosIntensity = clamp(typeof intensity === 'number' ? intensity : 1, 0, 1);
    const shouldRun = Boolean(active) && enabled && volume > 0.001 && !destroyed;
    cosmosDesired = shouldRun;

    if (!shouldRun) {
      fadeOutCosmosStream(0.28);
      return;
    }

    const cached = decodedBuffers.get('cosmos-crystal-stream');
    if (cached) {
      startCosmosStreamNow(cached);
      return;
    }
    void loadBuffer('cosmos-crystal-stream').then((buf) => {
      if (buf && cosmosDesired && !destroyed) {
        startCosmosStreamNow(buf);
      }
    });
  }

  return {
    unlock() {
      if (destroyed || !enabled) return;
      warmBank();
    },

    setEnabled(nextEnabled) {
      enabled = Boolean(nextEnabled);
      syncMasterGain(false);
      if (!enabled) {
        cosmosDesired = false;
        fadeOutCosmosStream(0.16);
      }
    },

    setVolume(nextVolume) {
      volume = clamp(typeof nextVolume === 'number' ? nextVolume : volume, 0, 1);
      syncMasterGain(false);
      if (volume <= 0.001) {
        cosmosDesired = false;
        fadeOutCosmosStream(0.14);
      }
    },

    setProfile(nextProfile) {
      if (nextProfile === 'focused' || nextProfile === 'full') {
        profile = nextProfile;
      }
    },

    setCompletionChime(nextEnabled) {
      completionChime = Boolean(nextEnabled);
    },

    setReducedMotion(nextReduced) {
      reducedMotion = Boolean(nextReduced);
    },

    playTap() {
      if (profile !== 'full') return;
      const nowMs = Date.now();
      if (nowMs - lastTapAt < 150) return;
      lastTapAt = nowMs;
      const jitter = 0.965 + Math.random() * 0.07;
      playClip('astral-tap', { gain: 0.28, rate: jitter });
    },

    playOpen() {
      if (profile !== 'full') return;
      const nowMs = Date.now();
      if (nowMs - lastOpenAt < 160) return;
      lastOpenAt = nowMs;
      playClip('astral-open', { gain: 0.44, rate: 1.0 });
    },

    playClose() {
      if (profile !== 'full') return;
      const nowMs = Date.now();
      if (nowMs - lastCloseAt < 160) return;
      lastCloseAt = nowMs;
      playClip('astral-close', { gain: 0.38, rate: 1.0 });
    },

    playToggle(isOn) {
      if (profile !== 'full') return;
      const nowMs = Date.now();
      if (nowMs - lastToggleAt < 110) return;
      lastToggleAt = nowMs;
      if (isOn) {
        playClip('astral-toggle-on', { gain: 0.42, rate: 1.0 });
      } else {
        playClip('astral-toggle-off', { gain: 0.36, rate: 1.0 });
      }
    },

    playSceneSwitch(sceneId) {
      if (sceneId === 'off') {
        playClip('astral-close', { gain: 0.40, rate: 0.92 });
        return;
      }
      const tune = Object.hasOwn(SCENE_PORTAL_TUNING, sceneId)
        ? SCENE_PORTAL_TUNING[sceneId]
        : SCENE_PORTAL_TUNING.milkyway;
      playClip('astral-portal', {
        gain: tune.gain,
        rate: tune.rate,
        lowpassHz: tune.lowpassHz
      });
    },

    playMessageSend() {
      const nowMs = Date.now();
      if (nowMs - lastSendAt < 180) return;
      lastSendAt = nowMs;
      playClip('message-send', { gain: 0.78, rate: 1.0 });
    },

    playSliderTick(norm01, opts = null) {
      const isVolumePreview = Boolean(opts && opts.preview);
      if (!isVolumePreview && profile !== 'full') return;
      const nowMs = Date.now();
      const minGap = isVolumePreview ? 160 : 120;
      if (nowMs - lastTickAt < minGap) return;
      lastTickAt = nowMs;
      const n = clamp(norm01, 0, 1);
      playClip('astral-tap', {
        gain: isVolumePreview ? 0.20 + n * 0.14 : 0.16 + n * 0.12,
        rate: 0.88 + n * 0.40
      });
    },

    playEffortStep(levelId, prevLevelId) {
      const spec = Object.hasOwn(EFFORT_CUE_MAP, levelId) ? EFFORT_CUE_MAP[levelId] : EFFORT_CUE_MAP.high;
      const nextRank = Object.hasOwn(EFFORT_ORDER, levelId) ? EFFORT_ORDER[levelId] : 2;
      const prevRank = Object.hasOwn(EFFORT_ORDER, prevLevelId) ? EFFORT_ORDER[prevLevelId] : nextRank;
      const descending = prevRank > nextRank;

      playClip(spec.id, {
        gain: descending ? spec.gain * 0.74 : spec.gain,
        rate: descending ? spec.rate * 0.96 : spec.rate
      });
    },

    playEffortScrub(norm01) {
      if (profile !== 'full') return;
      const nowMs = Date.now();
      if (nowMs - lastScrubAt < 120) return;
      lastScrubAt = nowMs;
      const n = clamp(norm01, 0, 1);
      playClip('astral-tap', {
        gain: 0.12 + n * 0.14,
        rate: 0.84 + n * 0.56
      });
    },

    playTaskComplete() {
      if (destroyed || !enabled || !completionChime || volume <= 0.001) return;
      const nowMs = Date.now();
      if (nowMs - lastTaskCompleteAt < 2400) return;
      lastTaskCompleteAt = nowMs;
      playClip('task-complete', {
        gain: 0.84,
        rate: 1.0,
        allowHidden: true,
        requireCompletionChime: true
      });
    },

    playApprovalNeeded() {
      if (destroyed || !enabled || !completionChime || volume <= 0.001) return;
      const nowMs = Date.now();
      if (nowMs - lastApprovalAt < 2400) return;
      lastApprovalAt = nowMs;
      playClip('effort-2-liquid', {
        gain: 0.44,
        rate: 1.08,
        duration: 0.90,
        lowpassHz: 6800,
        allowHidden: true,
        requireCompletionChime: true
      });
    },

    setCosmosStream,

    getStats() {
      return {
        ready: Boolean(ctx),
        decodedCount: decodedBuffers.size,
        cosmosStreaming: cosmosRunning,
        enabled,
        volume,
        profile,
        completionChime
      };
    },

    destroy() {
      if (destroyed) return;
      destroyed = true;
      cosmosDesired = false;
      teardownCosmosNodes();
      for (const shot of activeOneShots) {
        try { shot.src.stop(); } catch {}
        shot.cleanup();
      }
      activeOneShots.clear();
      decodedBuffers.clear();
      decodingPromises.clear();
      if (masterGain) {
        try { masterGain.disconnect(); } catch {}
        masterGain = null;
      }
      if (compressor) {
        try { compressor.disconnect(); } catch {}
        compressor = null;
      }
      if (ctx) {
        try {
          const p = ctx.close();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch {}
        ctx = null;
      }
    }
  };
}
