/**
 * Antigravity Atelier — Configuration Schema
 *
 * Single source of truth for defaults, allowed values, clamping, and merging.
 * Scene (`asciiScene`) drives all UI tokens via `data-ag-scene`; legacy `palette`
 * and `mode` keys in older saved configs are ignored cleanly during sanitization.
 * Pure ESM with zero Node built-in imports so it runs identically in Node.js and browsers.
 */

export const VALID_ASCII_SCENES = Object.freeze(['off', 'underwater', 'beach', 'milkyway', 'dragon', 'kyoto']);
export const VALID_SCENES = VALID_ASCII_SCENES;
export const VALID_EFFORT_LEVELS = Object.freeze(['low', 'medium', 'high', 'xhigh']);
export const VALID_SOUND_PROFILES = Object.freeze(['focused', 'full']);

export const SCENE_PALETTE_MAP = Object.freeze({
  milkyway: 'milkyway',
  underwater: 'underwater',
  beach: 'beach',
  dragon: 'dragon',
  kyoto: 'kyoto',
  off: 'off'
});

export const DEFAULT_CONFIG = Object.freeze({
  asciiScene: 'milkyway',
  asciiOpacity: 0.90,
  messageBoxes: true,
  messageBoxOpacity: 0.50,
  effortSlider: true,
  effortSpill: 0.85,
  effortLevel: 'high',
  soundEffects: true,
  soundVolume: 0.65,
  soundProfile: 'focused',
  completionChime: true,
  thinkingPulse: true,
  reducedMotion: false
});

const CONFIG_KEYS = Object.freeze(Object.keys(DEFAULT_CONFIG));

function isPlainRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function pickEnum(value, allowed, fallback) {
  return typeof value === 'string' && allowed.includes(value) ? value : fallback;
}

function pickUnitFloat(value, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function pickBoolean(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

function resolveScene(source, fallbackScene) {
  if (typeof source.asciiScene === 'string') {
    return pickEnum(source.asciiScene, VALID_ASCII_SCENES, fallbackScene);
  }
  if (typeof source.scene === 'string' && VALID_ASCII_SCENES.includes(source.scene)) {
    return source.scene;
  }
  if (typeof source.palette === 'string' && VALID_ASCII_SCENES.includes(source.palette)) {
    return source.palette;
  }
  return fallbackScene;
}

function sanitizeWithFallback(raw, fallback) {
  const source = isPlainRecord(raw) ? raw : {};
  return {
    asciiScene: resolveScene(source, fallback.asciiScene),
    asciiOpacity: pickUnitFloat(source.asciiOpacity, fallback.asciiOpacity),
    messageBoxes: pickBoolean(source.messageBoxes, fallback.messageBoxes),
    messageBoxOpacity: pickUnitFloat(source.messageBoxOpacity, fallback.messageBoxOpacity),
    effortSlider: pickBoolean(source.effortSlider, fallback.effortSlider),
    effortSpill: pickUnitFloat(source.effortSpill, fallback.effortSpill),
    effortLevel: pickEnum(source.effortLevel, VALID_EFFORT_LEVELS, fallback.effortLevel),
    soundEffects: pickBoolean(source.soundEffects, fallback.soundEffects),
    soundVolume: pickUnitFloat(source.soundVolume, fallback.soundVolume),
    soundProfile: pickEnum(source.soundProfile, VALID_SOUND_PROFILES, fallback.soundProfile),
    completionChime: pickBoolean(source.completionChime, fallback.completionChime),
    thinkingPulse: pickBoolean(source.thinkingPulse, fallback.thinkingPulse),
    reducedMotion: pickBoolean(source.reducedMotion, fallback.reducedMotion)
  };
}

/**
 * Derives the active token theme name directly from the background scene.
 * @param {unknown} scene
 * @returns {'milkyway' | 'underwater' | 'beach' | 'dragon' | 'kyoto' | 'off'}
 */
export function getPaletteForScene(scene) {
  return typeof scene === 'string' && Object.hasOwn(SCENE_PALETTE_MAP, scene)
    ? SCENE_PALETTE_MAP[scene]
    : DEFAULT_CONFIG.asciiScene;
}

/**
 * Returns whether a key is a writable configuration field.
 * Uses Object.hasOwn to reject prototype keys and deprecated keys like "palette".
 * @param {unknown} key
 * @returns {boolean}
 */
export function isValidPatchKey(key) {
  return typeof key === 'string' && Object.hasOwn(DEFAULT_CONFIG, key);
}

/**
 * Validates and clamps an arbitrary input object into a complete config object.
 * Unknown or legacy keys (such as old v1 "palette") are safely stripped.
 * @param {unknown} raw
 * @returns {typeof DEFAULT_CONFIG}
 */
export function sanitizeConfig(raw) {
  return sanitizeWithFallback(raw, DEFAULT_CONFIG);
}

/**
 * Merges a partial patch onto a base config, ignoring unknown/deprecated keys and
 * preserving valid base values when an incoming patch field is invalid.
 * @param {unknown} base
 * @param {unknown} patch
 * @returns {typeof DEFAULT_CONFIG}
 */
export function mergeConfig(base, patch) {
  const cleanBase = sanitizeConfig(base);
  if (!isPlainRecord(patch)) {
    return cleanBase;
  }

  const pickedPatch = {};
  for (const key of CONFIG_KEYS) {
    if (Object.hasOwn(patch, key) && patch[key] !== undefined) {
      pickedPatch[key] = patch[key];
    }
  }

  return sanitizeWithFallback(pickedPatch, cleanBase);
}
