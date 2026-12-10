import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_CONFIG,
  VALID_ASCII_SCENES,
  VALID_SCENES,
  VALID_EFFORT_LEVELS,
  VALID_SOUND_PROFILES,
  SCENE_PALETTE_MAP,
  getPaletteForScene,
  sanitizeConfig,
  mergeConfig,
  isValidPatchKey,
} from '../src/config/schema.mjs';
import {
  loadConfig,
  saveConfig,
  updateConfig,
  removeConfigFile,
} from '../src/config/store.mjs';
import {
  AGENT_LIFECYCLE_SELECTORS,
  HOST_SELECTORS,
  REQUIRED_SELECTOR_KEYS,
  getSelectorTiers,
  queryHost,
  queryHostAll,
  inspectNativeEffortOptions,
  findNativeEffortPanel,
  activateNativeEffortOption,
  detectAgentDomState,
} from '../src/compat/selectors.mjs';
import {
  parseInstallArgs,
  getInstallStatus,
  runDoctorDiagnostics,
  installAtelier,
} from '../src/cli/install.mjs';
import { parseRemoveArgs, formatUninstallSummary } from '../src/cli/remove.mjs';
import {
  MAX_WATCH_LOG_BYTES,
  WATCH_LOG_KEEP_BYTES,
  rotateWatchLogIfNeeded,
  parseStartArgs,
  startAtelierWatcher,
  stopAtelierWatcher,
} from '../src/cli/start.mjs';
import { parseSetupArgs, startSetupServer } from '../src/cli/setup.mjs';
import { ICON_NAMES } from '../src/ui/icons.mjs';
import { SCENE_PALETTES, SCENE_CROSSFADE_MS, getSceneColors } from '../src/effects/ascii-canvas.mjs';
import { isLightEffortScene } from '../src/effects/effort-slider.mjs';
import {
  SOUND_IDS,
  NOOP_SOUND_ENGINE,
  createSoundEngine,
} from '../src/effects/sound-engine.mjs';
import { parseInjectorArgs } from '../src/runtime/injector.mjs';
import { getCandidateDevToolsPortFiles, isEligiblePageTarget } from '../src/runtime/cdp-client.mjs';
import {
  ATELIER_VERSION,
  ATELIER_STYLE_ID,
  DESTROY_EXPRESSION,
  compactCss,
  loadBundledSoundBank,
  createBundleTemplate,
  buildInjectBundle,
} from '../src/runtime/bundle-builder.mjs';
import {
  REMOTE_DEBUG_FLAG,
  STARTUP_SHORTCUT_NAME,
  MACOS_LAUNCH_AGENT_LABEL,
  MACOS_LAUNCH_AGENT_NAME,
  MACOS_LAUNCHER_APP_NAME,
  addDebugFlagToArgs,
  stripDebugFlagFromArgs,
  createMockLnkBuffer,
  createStartupLnkBuffer,
  createMacLaunchAgentPlist,
  parseMacLaunchAgentPlist,
  createMacLauncherInfoPlist,
  createMacLauncherScript,
  getMacLauncherAppStatus,
  installMacLauncherApp,
  removeMacLauncherApp,
  parseLnkBuffer,
  isAntigravityShortcutMeta,
  discoverAntigravityShortcuts,
  addDebugFlagToLnkBuffer,
  stripDebugFlagFromLnkBuffer,
  patchShortcutsWithDebugFlag,
  revertShortcutsDebugFlag,
  installStartupAutoStart,
  getStartupAutoStartStatus,
  removeStartupAutoStart,
  uninstallAtelier,
} from '../src/runtime/uninstall.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

/* -------------------------------------------------------------------------- */
/* 1. src/config/schema.mjs (v2 scene-driven tokens)                          */
/* -------------------------------------------------------------------------- */

test('schema v4: DEFAULT_CONFIG is scene-driven (no palette or mode keys) and VALID_* enums are frozen', () => {
  assert.ok(Object.isFrozen(DEFAULT_CONFIG));
  assert.equal(Object.hasOwn(DEFAULT_CONFIG, 'palette'), false);
  assert.equal(Object.hasOwn(DEFAULT_CONFIG, 'mode'), false);
  assert.deepEqual([...VALID_ASCII_SCENES], ['off', 'underwater', 'beach', 'milkyway', 'dragon', 'kyoto']);
  assert.equal(VALID_SCENES, VALID_ASCII_SCENES);
  assert.deepEqual([...VALID_EFFORT_LEVELS], ['low', 'medium', 'high', 'xhigh']);
  assert.ok(Object.isFrozen(VALID_SOUND_PROFILES));
  assert.deepEqual([...VALID_SOUND_PROFILES], ['focused', 'full']);

  assert.equal(DEFAULT_CONFIG.asciiScene, 'milkyway');
  assert.equal(DEFAULT_CONFIG.asciiOpacity, 0.9);
  assert.equal(DEFAULT_CONFIG.messageBoxes, true);
  assert.equal(DEFAULT_CONFIG.messageBoxOpacity, 0.5);
  assert.equal(DEFAULT_CONFIG.effortSlider, true);
  assert.equal(DEFAULT_CONFIG.effortSpill, 0.85);
  assert.equal(DEFAULT_CONFIG.effortLevel, 'high');
  assert.equal(DEFAULT_CONFIG.soundEffects, true);
  assert.equal(DEFAULT_CONFIG.soundVolume, 0.65);
  assert.equal(DEFAULT_CONFIG.soundProfile, 'focused');
  assert.equal(DEFAULT_CONFIG.completionChime, true);
  assert.equal(DEFAULT_CONFIG.thinkingPulse, true);
  assert.equal(DEFAULT_CONFIG.reducedMotion, false);

  assert.equal(SCENE_PALETTE_MAP.milkyway, 'milkyway');
  assert.equal(SCENE_PALETTE_MAP.dragon, 'dragon');
  assert.equal(getPaletteForScene('underwater'), 'underwater');
  assert.equal(getPaletteForScene('beach'), 'beach');
  assert.equal(getPaletteForScene('dragon'), 'dragon');
  assert.equal(getPaletteForScene('off'), 'off');
  assert.equal(getPaletteForScene('bogus'), 'milkyway');
});

test('schema v4: sanitizeConfig clamps numbers, strips legacy palette/mode cleanly, and drops unknown keys', () => {
  assert.deepEqual(sanitizeConfig(null), { ...DEFAULT_CONFIG });
  assert.deepEqual(sanitizeConfig(undefined), { ...DEFAULT_CONFIG });
  assert.deepEqual(sanitizeConfig(['not', 'an', 'object']), { ...DEFAULT_CONFIG });

  // Legacy saved config with palette & mode drops both cleanly
  const fromLegacy = sanitizeConfig({
    palette: 'plum',
    mode: 'chat',
    asciiScene: 'underwater',
    asciiOpacity: 0.65,
  });
  assert.equal(Object.hasOwn(fromLegacy, 'palette'), false);
  assert.equal(Object.hasOwn(fromLegacy, 'mode'), false);
  assert.equal(fromLegacy.asciiScene, 'underwater');
  assert.equal(fromLegacy.asciiOpacity, 0.65);

  // Alias support: scene or palette matching a valid scene name upgrades gracefully
  assert.equal(sanitizeConfig({ asciiScene: 'dragon' }).asciiScene, 'dragon');
  assert.equal(sanitizeConfig({ scene: 'beach' }).asciiScene, 'beach');
  assert.equal(sanitizeConfig({ scene: 'dragon' }).asciiScene, 'dragon');
  assert.equal(sanitizeConfig({ palette: 'underwater' }).asciiScene, 'underwater');
  assert.equal(sanitizeConfig({ palette: 'dragon' }).asciiScene, 'dragon');

  const sanitized = sanitizeConfig({
    palette: 'neon-cyberpunk',
    mode: 'turbo',
    asciiScene: 'matrix',
    asciiOpacity: 2.75,
    messageBoxes: 'nope',
    messageBoxOpacity: -0.25,
    effortSlider: 'yes',
    effortSpill: -0.4,
    effortLevel: 'ultra',
    soundEffects: 'loud',
    soundVolume: 1.9,
    soundProfile: 'ambient-invalid',
    completionChime: 'yes',
    thinkingPulse: 0,
    reducedMotion: 1,
    unknownKey: 'injected',
    __proto__: { polluted: true },
  });

  assert.deepEqual(sanitized, {
    asciiScene: 'milkyway',
    asciiOpacity: 1,
    messageBoxes: true,
    messageBoxOpacity: 0,
    effortSlider: true,
    effortSpill: 0,
    effortLevel: 'high',
    soundEffects: true,
    soundVolume: 1,
    soundProfile: 'focused',
    completionChime: true,
    thinkingPulse: true,
    reducedMotion: false,
  });
  assert.equal(sanitizeConfig({ soundVolume: -0.5 }).soundVolume, 0);
  assert.equal(sanitizeConfig({ soundEffects: false }).soundEffects, false);
  assert.equal(sanitizeConfig({ soundProfile: 'focused' }).soundProfile, 'focused');
  assert.equal(sanitizeConfig({ completionChime: false }).completionChime, false);
  assert.equal(sanitizeConfig({ thinkingPulse: false }).thinkingPulse, false);
  assert.equal(Object.hasOwn(sanitized, 'unknownKey'), false);
  assert.equal(Object.hasOwn(sanitized, 'palette'), false);
  assert.equal(Object.hasOwn(sanitized, 'mode'), false);
  assert.equal(({}).polluted, undefined);

  // NaN / Infinity fall back to default
  const nanClamped = sanitizeConfig({
    asciiOpacity: Number.NaN,
    effortSpill: Number.POSITIVE_INFINITY,
  });
  assert.equal(nanClamped.asciiOpacity, DEFAULT_CONFIG.asciiOpacity);
  assert.equal(nanClamped.effortSpill, DEFAULT_CONFIG.effortSpill);
});

test('schema v4: mergeConfig applies valid partial patches and ignores deprecated/invalid keys', () => {
  const base = sanitizeConfig({
    asciiScene: 'underwater',
    asciiOpacity: 0.72,
    messageBoxes: true,
    messageBoxOpacity: 0.5,
    effortSlider: false,
    effortSpill: 0.4,
    effortLevel: 'xhigh',
    soundEffects: true,
    soundVolume: 0.65,
    reducedMotion: true,
  });

  const merged = mergeConfig(base, {
    asciiScene: 'beach',
    asciiOpacity: 1.5,
    messageBoxes: false,
    messageBoxOpacity: 0.85,
    mode: 'chat', // deprecated key ignored
    palette: 'warm', // deprecated v1 key ignored
    effortLevel: 'low',
    soundEffects: false,
    soundVolume: 0.4,
    soundProfile: 'focused',
    completionChime: false,
    thinkingPulse: false,
    extraBogus: 123,
  });

  assert.deepEqual(merged, {
    asciiScene: 'beach',
    asciiOpacity: 1,
    messageBoxes: false,
    messageBoxOpacity: 0.85,
    effortSlider: false,
    effortSpill: 0.4,
    effortLevel: 'low',
    soundEffects: false,
    soundVolume: 0.4,
    soundProfile: 'focused',
    completionChime: false,
    thinkingPulse: false,
    reducedMotion: true,
  });
  // Invalid values on new keys preserve existing base values
  const invalidNewPatch = mergeConfig(merged, {
    soundProfile: 'loud',
    completionChime: 'nope',
    thinkingPulse: 1,
  });
  assert.equal(invalidNewPatch.soundProfile, 'focused');
  assert.equal(invalidNewPatch.completionChime, false);
  assert.equal(invalidNewPatch.thinkingPulse, false);
  assert.equal(Object.hasOwn(merged, 'palette'), false);
  assert.equal(Object.hasOwn(merged, 'mode'), false);

  // Switching scene to 'dragon' via mergeConfig preserves other fields cleanly
  const toDragon = mergeConfig(base, { asciiScene: 'dragon' });
  assert.equal(toDragon.asciiScene, 'dragon');
  assert.equal(toDragon.effortLevel, base.effortLevel);
  assert.equal(toDragon.asciiOpacity, base.asciiOpacity);

  // Non-object patch returns sanitized base unchanged
  assert.deepEqual(mergeConfig(base, null), base);
});

test('schema v4: isValidPatchKey rejects deprecated palette/mode, prototype keys, and unknown keys', () => {
  for (const key of Object.keys(DEFAULT_CONFIG)) {
    assert.equal(isValidPatchKey(key), true);
  }
  for (const bad of ['palette', 'mode', '__proto__', 'constructor', 'toString', 'valueOf', 'foo', '', 42, null]) {
    assert.equal(isValidPatchKey(bad), false);
  }
});

test('schema v2: schema.mjs has zero node:* imports (browser-safe ESM)', async () => {
  const src = await fs.readFile(path.join(ROOT_DIR, 'src', 'config', 'schema.mjs'), 'utf8');
  assert.equal(/['"]node:/.test(src), false);
});

function hexLuminance(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  assert.ok(m, `Expected 6-digit hex color, got ${hex}`);
  const r = parseInt(m[1].slice(0, 2), 16) / 255;
  const g = parseInt(m[1].slice(2, 4), 16) / 255;
  const b = parseInt(m[1].slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test('ascii-canvas: SCENE_PALETTES.dragon and getSceneColors("dragon") expose daylight Jade Dragon palette', () => {
  assert.ok(SCENE_PALETTES.dragon, 'Expected SCENE_PALETTES.dragon to be defined');
  assert.equal(Object.isFrozen(SCENE_PALETTES.dragon), true);
  assert.equal(SCENE_PALETTES.dragon.id, 'dragon');
  assert.equal(getSceneColors('dragon'), SCENE_PALETTES.dragon);
  for (const field of ['sidebar', 'canvas', 'card', 'raised', 'accent', 'accent2', 'text', 'highlight']) {
    assert.equal(typeof SCENE_PALETTES.dragon[field], 'string', `Expected dragon.${field} string`);
    assert.ok(/^#[0-9a-f]{6}$/i.test(SCENE_PALETTES.dragon[field]), `Expected 6-digit hex for dragon.${field}`);
  }
  assert.ok(Array.isArray(SCENE_PALETTES.dragon.swatches) && SCENE_PALETTES.dragon.swatches.length >= 4);
  // Misty celadon daylight scene: bright canvas/sidebar surfaces with deep dark-ink text
  assert.ok(hexLuminance(SCENE_PALETTES.dragon.canvas) > 0.45, 'Expected daylight canvas luminance > 0.45');
  assert.ok(hexLuminance(SCENE_PALETTES.dragon.sidebar) > 0.65, 'Expected daylight sidebar luminance > 0.65');
  assert.ok(hexLuminance(SCENE_PALETTES.dragon.text) < 0.25, 'Expected dark-ink text luminance < 0.25');
});

test('effort-slider: beach and dragon are treated as light daylight scenes while dark scenes stay dark', () => {
  assert.equal(isLightEffortScene('beach'), true);
  assert.equal(isLightEffortScene('dragon'), true);
  assert.equal(isLightEffortScene('milkyway'), false);
  assert.equal(isLightEffortScene('underwater'), false);
  assert.equal(isLightEffortScene('kyoto'), false);
  assert.equal(isLightEffortScene('off'), false);
  assert.equal(isLightEffortScene('bogus'), false);
  assert.equal(isLightEffortScene(null), false);
});

/* -------------------------------------------------------------------------- */
/* 2. src/config/store.mjs (strictly isolated in temp dir)                    */
/* -------------------------------------------------------------------------- */

test('store: atomic saveConfig, loadConfig, updateConfig, removeConfigFile in isolated temp dir', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ag-atelier-store-test-'));
  const cfgPath = path.join(tmpDir, 'nested', 'antigravity-atelier.json');

  try {
    // Missing file gracefully returns DEFAULT_CONFIG
    const initial = await loadConfig(cfgPath);
    assert.deepEqual(initial, { ...DEFAULT_CONFIG });

    // Remove on non-existent file returns removed: false
    const removeMissing = await removeConfigFile(cfgPath);
    assert.equal(removeMissing.removed, false);
    assert.equal(removeMissing.path, cfgPath);

    // Save sanitized config atomically (legacy palette & bogus keys stripped)
    const saved = await saveConfig(
      { palette: 'plum', asciiScene: 'underwater', asciiOpacity: 1.8, bogus: true },
      cfgPath
    );
    assert.equal(Object.hasOwn(saved, 'palette'), false);
    assert.equal(saved.asciiScene, 'underwater');
    assert.equal(saved.asciiOpacity, 1);

    // No stray .tmp files left behind
    const dirEntries = await fs.readdir(path.dirname(cfgPath));
    assert.deepEqual(dirEntries, ['antigravity-atelier.json']);

    // Load back matches saved config
    const loaded = await loadConfig({ configPath: cfgPath });
    assert.deepEqual(loaded, saved);

    // updateConfig merges patch and persists (deprecated mode is stripped cleanly)
    const updated = await updateConfig({ mode: 'chat', effortLevel: 'xhigh' }, cfgPath);
    assert.equal(updated.asciiScene, 'underwater');
    assert.equal(Object.hasOwn(updated, 'mode'), false);
    assert.equal(updated.effortLevel, 'xhigh');

    // Corrupt JSON falls back cleanly to DEFAULT_CONFIG
    await fs.writeFile(cfgPath, '{ corrupt json !!!', 'utf8');
    const fallback = await loadConfig(cfgPath);
    assert.deepEqual(fallback, { ...DEFAULT_CONFIG });

    // removeConfigFile deletes cleanly
    const removed = await removeConfigFile(cfgPath);
    assert.equal(removed.removed, true);
    await assert.rejects(() => fs.stat(cfgPath), { code: 'ENOENT' });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

/* -------------------------------------------------------------------------- */
/* 3. src/compat/selectors.mjs & Pure-DOM Chat Adapter                        */
/* -------------------------------------------------------------------------- */

test('selectors v2: contract defines all 16 required keys with primary + fallback arrays', () => {
  const expectedKeys = [
    'shell',
    'sidebarSplit',
    'mainContentBody',
    'conversationView',
    'composerBox',
    'composerFooter',
    'modelSelectorTrigger',
    'modelSelectorPanel',
    'effortGroupRow',
    'effortOption',
    'overviewPanelHost',
    'conversationList',
    'conversationItem',
    'conversationTitle',
    'conversationTime',
    'newChatButton',
  ];

  for (const key of expectedKeys) {
    assert.ok(REQUIRED_SELECTOR_KEYS.includes(key), `Missing selector key "${key}"`);
    const tiers = getSelectorTiers(key);
    assert.ok(Array.isArray(tiers) && tiers.length >= 2, `Expected >=2 selector tiers for "${key}"`);
    for (const sel of tiers) {
      assert.equal(typeof sel, 'string');
      assert.ok(sel.trim().length > 0);
    }
  }
  assert.deepEqual([...getSelectorTiers('nonexistentKey')], []);
});

test('selectors v2: queryHost and queryHostAll respect primary->fallback order and deduplicate', () => {
  const elA = { id: 'a' };
  const elB = { id: 'b' };
  const primaryPanelSel = HOST_SELECTORS.modelSelectorPanel[0];
  const fallbackPanelSel = HOST_SELECTORS.modelSelectorPanel[1];

  const mockDoc = {
    querySelector(sel) {
      if (sel === primaryPanelSel) return null;
      if (sel === fallbackPanelSel) return elA;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === HOST_SELECTORS.effortOption[0]) {
        return [elA, elB, elA]; // intentional duplicate
      }
      return [];
    },
  };

  assert.equal(queryHost(mockDoc, 'modelSelectorPanel'), elA);
  assert.equal(queryHost(mockDoc, 'unknownKey'), null);
  assert.deepEqual(queryHostAll(mockDoc, 'effortOption'), [elA, elB]);
  assert.deepEqual(queryHostAll(null, 'effortOption'), []);
});

test('effort inspector v4: reads real enabled native effort buttons and activates target button', () => {
  const clicked = [];
  function makeBtn(level, { hidden = false, disabled = false, pressed = false } = {}) {
    const attrs = new Map([
      ['data-effort', level],
      ['aria-pressed', pressed ? 'true' : 'false'],
    ]);
    return {
      hidden,
      disabled,
      style: { display: '' },
      textContent: level === 'xhigh' ? 'Extra High' : level,
      getAttribute(k) {
        return attrs.has(k) ? attrs.get(k) : null;
      },
      click() {
        clicked.push(level);
        attrs.set('aria-pressed', 'true');
      },
    };
  }

  const bLow = makeBtn('low');
  const bMed = makeBtn('medium');
  const bHigh = makeBtn('high', { pressed: true });
  const bXHigh = makeBtn('xhigh');
  const group = {
    querySelectorAll(sel) {
      if (sel === '[data-testid="model-selector-effort-option"]') {
        return [bLow, bMed, bHigh, bXHigh];
      }
      return [];
    },
  };
  const panel = {
    querySelector(sel) {
      if (sel === '[data-testid="model-selector-effort-group"]') return group;
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };

  // Model with 4 enabled options (e.g. Neon / Hydrogen)
  const fullInfo = inspectNativeEffortOptions(panel);
  assert.deepEqual(fullInfo.levels, ['low', 'medium', 'high', 'xhigh']);
  assert.equal(fullInfo.activeLevel, 'high');

  // Carbon/Sonnet/Opus with disabled/hidden xhigh exposes strictly 3 stops
  bXHigh.hidden = true;
  bXHigh.disabled = true;
  const carbonInfo = inspectNativeEffortOptions(panel);
  assert.deepEqual(carbonInfo.levels, ['low', 'medium', 'high']);

  // Activating 'medium' clicks the real underlying native button
  const act = activateNativeEffortOption('medium', panel);
  assert.deepEqual(act, { activated: true, level: 'medium' });
  assert.deepEqual(clicked, ['medium']);

  // Model list rows containing "Gemini 4 Neon Extra High" or "Claude Opus 5.5 Medium" MUST NOT be misclassified as effort options
  const modelMenu = {
    isConnected: true,
    textContent: 'Model Gemini 4 Neon Extra High Gemini 4 Carbon Medium Claude Opus 5.5 Medium View Usage',
    getAttribute: () => null,
    querySelector: () => null,
    querySelectorAll(sel) {
      if (sel.includes('menuitem')) {
        return [
          { textContent: 'Gemini 4 Neon Extra High', getAttribute: () => null, style: {} },
          { textContent: 'Gemini 4 Carbon Medium', getAttribute: () => null, style: {} },
          { textContent: 'Claude Opus 5.5 Medium', getAttribute: () => null, style: {} },
        ];
      }
      return [];
    },
  };
  assert.deepEqual(inspectNativeEffortOptions(modelMenu).levels, []);

  // Standalone "Thinking effort" submenu is cleanly detected by findNativeEffortPanel()
  const subMenu = {
    isConnected: true,
    textContent: 'Thinking effort Low Medium High Extra High',
    getAttribute: () => null,
    querySelector: () => null,
    querySelectorAll(sel) {
      if (sel.includes('menuitem')) {
        return [
          { textContent: 'Low', getAttribute: () => null, style: {} },
          { textContent: 'Medium', getAttribute: () => null, style: {} },
          { textContent: 'High', getAttribute: () => null, style: {} },
          { textContent: 'Extra High', getAttribute: (k) => (k === 'aria-checked' ? 'true' : null), style: {} },
        ];
      }
      return [];
    },
  };
  const foundSub = findNativeEffortPanel({
    querySelectorAll: () => [modelMenu, subMenu],
  });
  assert.equal(foundSub?.panelEl, subMenu);
  assert.equal(foundSub?.isSubmenu, true);
  assert.deepEqual(foundSub?.nativeInfo.levels, ['low', 'medium', 'high', 'xhigh']);
  assert.equal(foundSub?.nativeInfo.activeLevel, 'xhigh');

  // Base-UI nested submenu: inner <span data-testid="model-selector-effort-option"> inside [role="menuitemradio"] inside [role="group"]
  const baseClicks = [];
  const baseRows = [];
  const baseSpans = [];
  const baseGroup = {
    style: { display: '' },
    getAttribute: () => null,
    contains: (node) => baseRows.includes(node) || baseSpans.includes(node),
  };
  for (const [lvl, label, isChecked] of [
    ['low', 'Low', false],
    ['medium', 'Medium', false],
    ['high', 'High', false],
    ['xhigh', 'Extra High', true],
  ]) {
    const row = {
      style: { display: '' },
      textContent: label,
      getAttribute: (k) => (k === 'role' ? 'menuitemradio' : k === 'aria-checked' ? String(isChecked) : null),
      hasAttribute: (k) => isChecked && k === 'data-checked',
      closest: (sel) => (sel.includes('group') ? baseGroup : null),
      click: () => baseClicks.push(lvl),
    };
    const innerSpan = {
      style: { display: '' },
      textContent: label,
      getAttribute: (k) => (k === 'data-effort' ? lvl : k === 'data-testid' ? 'model-selector-effort-option' : null),
      hasAttribute: () => false,
      closest: (sel) => (sel.includes('menuitemradio') ? row : null),
    };
    baseRows.push(row);
    baseSpans.push(innerSpan);
  }
  const baseSubmenu = {
    isConnected: true,
    textContent: 'Thinking effort Low Medium High Extra High',
    getAttribute: () => null,
    contains: (node) => node === baseGroup || baseRows.includes(node) || baseSpans.includes(node),
    querySelector: () => null,
    querySelectorAll: (sel) => (sel === '[data-testid="model-selector-effort-option"]' ? baseSpans : []),
  };
  const baseInfo = inspectNativeEffortOptions(baseSubmenu);
  assert.equal(baseInfo.groupEl, baseGroup);
  assert.equal(baseInfo.activeLevel, 'xhigh');
  assert.deepEqual(baseInfo.levels, ['low', 'medium', 'high', 'xhigh']);
  assert.equal(baseInfo.options[3].el, baseRows[3]);
  activateNativeEffortOption('low', baseSubmenu);
  assert.deepEqual(baseClicks, ['low']);
});

test('cli connectors: install, remove, and injector argument parsers and isolated status check work cleanly', async () => {
  assert.deepEqual(parseInstallArgs(['--status', '--json']), {
    mode: 'status',
    dryRun: false,
    patchShortcuts: true,
    enableStartup: true,
    injectIfLive: true,
    startWatcher: false,
    port: undefined,
    json: true,
    help: false,
  });
  assert.equal(parseInstallArgs(['--start', '--no-startup']).enableStartup, false);
  assert.equal(parseInstallArgs(['--start']).startWatcher, true);
  assert.equal(parseRemoveArgs(['--dry-run', '--port=9222']).dryRun, true);
  assert.equal(parseRemoveArgs(['--dry-run', '--port=9222']).port, '9222');
  assert.equal(parseInjectorArgs(['--watch', '--quiet', '--port=9333']).watch, true);
  assert.equal(parseInjectorArgs(['--watch', '--quiet', '--port=9333']).port, '9333');
  assert.deepEqual(parseStartArgs(['--foreground', '--dry-run', '--json', '--port=9222']), {
    mode: 'foreground',
    stop: false,
    dryRun: true,
    json: true,
    port: '9222',
    help: false,
  });
  assert.equal(parseStartArgs(['--stop']).stop, true);
  assert.ok(ICON_NAMES.includes('copy'), 'icons.mjs should export copy icon');

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ag-atelier-cli-status-'));
  try {
    const status = await getInstallStatus({
      homeDir: tmpDir,
      shortcutPaths: [],
      skipCdp: true,
    });
    assert.equal(status.version, ATELIER_VERSION);
    assert.equal(status.pluginInstalled, false);
    assert.equal(status.cdp.active, false);
    assert.equal(status.watcherActive, false);
    assert.equal(status.watcherPid, null);

    // Stale watcher PID in lock file must report stopped; live PID reports running
    await fs.mkdir(path.dirname(status.lockFilePath), { recursive: true });
    await fs.writeFile(status.lockFilePath, JSON.stringify({ pid: 9999999 }), 'utf8');
    const staleStatus = await getInstallStatus({
      homeDir: tmpDir,
      shortcutPaths: [],
      skipCdp: true,
    });
    assert.equal(staleStatus.watcherActive, false);
    assert.equal(staleStatus.watcherPid, null);

    await fs.writeFile(status.lockFilePath, JSON.stringify({ pid: process.pid }), 'utf8');
    const liveStatus = await getInstallStatus({
      homeDir: tmpDir,
      shortcutPaths: [],
      skipCdp: true,
    });
    assert.equal(liveStatus.watcherActive, true);
    assert.equal(liveStatus.watcherPid, process.pid);
    await fs.rm(status.lockFilePath, { force: true });

    // Launcher dry-run and stop on missing lock
    const dryStart = await startAtelierWatcher({ homeDir: tmpDir, dryRun: true });
    assert.equal(dryStart.ok, true);
    assert.equal(dryStart.dryRun, true);
    assert.equal(dryStart.wouldStart, true);
    assert.equal(dryStart.alreadyRunning, false);

    const stopNone = await stopAtelierWatcher({ homeDir: tmpDir });
    assert.equal(stopNone.ok, true);
    assert.equal(stopNone.stopped, false);

    // Isolated install emits transparent Start Antigravity Atelier.cmd launcher
    const installRes = await installAtelier({
      homeDir: tmpDir,
      patchShortcuts: false,
      injectIfLive: false,
      startWatcher: false,
    });
    assert.equal(installRes.ok, true);
    assert.ok(installRes.launcherPath.endsWith('Start Antigravity Atelier.cmd'));
    const cmdText = await fs.readFile(installRes.launcherPath, 'utf8');
    assert.ok(cmdText.includes('start.mjs'));
    const installedCosmosClip = path.join(installRes.pluginDir, 'assets', 'sounds', 'cosmos-crystal-stream.webm');
    const clipStat = await fs.stat(installedCosmosClip);
    assert.ok(clipStat.size > 1000, 'Installer should deploy bundled CC0 assets/sounds');

    const summary = formatUninstallSummary({
      dryRun: true,
      watcher: { stopped: false, foundLock: false },
      liveWindows: { connected: false, revertedTargets: 0 },
      shortcuts: { revertedCount: 0, scanned: 0 },
      configFile: { removed: false, wouldRemove: false, path: 'cfg' },
      pluginDir: { removed: false, wouldRemove: false, path: 'dir' },
    });
    assert.ok(summary.includes('Uninstall Dry Run'));
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

/* -------------------------------------------------------------------------- */
/* 4. src/runtime/bundle-builder.mjs (v2 bundle + DESTROY_EXPRESSION)         */
/* -------------------------------------------------------------------------- */

test('bundle-builder v4: compactCss shrinks CSS safely without breaking calc(), @supports, strings, or descendant pseudo-selectors', () => {
  const sample = `
    /* Block comment */
    [data-ag-atelier="1"] :not(.foo) > .bar,
    [data-testid="agent-response"]:has(> :not(.sr-only):not(:empty)) {
      --at-sidebar: rgba(10, 12, 21, 0.76);
      --at-msg-box-a-top: clamp(0.06, calc(0.14 + var(--at-msg-box-opacity, 0.5) * 0.84), 0.98);
      content: "/* keep inside string */";
      top: calc(100% + 9px);
      max-width: calc(100vw - 24px);
    }
    @supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
      @media (prefers-reduced-motion: reduce) {
        .a { opacity: 1; }
      }
    }
    @supports (position-area: block-end) {
      .at-popover[popover] {
        position-area: block-end span-inline-start;
        position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
      }
    }
    @starting-style {
      .at-popover[popover]:popover-open {
        opacity: 0;
      }
    }
  `;
  const out = compactCss(sample);
  assert.equal(out.includes('Block comment'), false);
  assert.ok(out.includes('content:"/* keep inside string */"'));
  assert.ok(out.includes('calc(100% + 9px)'));
  assert.ok(out.includes('calc(100vw - 24px)'));
  assert.ok(out.includes('calc(0.14 + var(--at-msg-box-opacity,0.5) * 0.84)'));
  assert.ok(out.includes('[data-ag-atelier="1"] :not(.foo)>.bar,[data-testid="agent-response"]:has(>:not(.sr-only):not(:empty)){'));
  assert.ok(out.includes('@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){'));
  assert.ok(out.includes('@media (prefers-reduced-motion:reduce){'));
  assert.ok(out.includes('@supports (position-area:block-end){'));
  assert.ok(out.includes('position-area:block-end span-inline-start;'));
  assert.ok(out.includes('position-try-fallbacks:flip-block,flip-inline,flip-block flip-inline'));
  assert.ok(out.includes('@starting-style{.at-popover[popover]:popover-open{opacity:0}}'));
  assert.ok(out.length < sample.length * 0.85);
});

test('bundle-builder v4: produces valid JS syntax without Chat mode, eval, or external links, with CSS, icons, effort badge theming, and DESTROY_EXPRESSION', () => {
  const bundle = buildInjectBundle({
    rootDir: ROOT_DIR,
    config: { mode: 'chat', asciiScene: 'underwater', effortLevel: 'xhigh' },
  });

  assert.equal(typeof bundle, 'string');
  assert.ok(bundle.length > 5000, 'Expected non-trivial compiled bundle');

  // Must parse as valid JavaScript without executing
  assert.doesNotThrow(() => new vm.Script(bundle, { filename: 'atelier-bundle-v4.js' }));
  assert.doesNotThrow(() => new vm.Script(DESTROY_EXPRESSION, { filename: 'atelier-destroy-v4.js' }));

  // Must contain ZERO eval(, new Function(, or gemini.google.com
  assert.equal(/(?<![.\w$])eval\s*\(/.test(bundle), false, 'Bundle must not contain eval(');
  assert.equal(/\bnew\s+Function\s*\(/.test(bundle), false, 'Bundle must not contain new Function(');
  assert.equal(/gemini\.google\.com/i.test(bundle), false, 'Bundle must not reference gemini.google.com');

  // Chat mode modules & CSS must be completely removed from the runtime bundle
  assert.equal(bundle.includes('createModeSwitcher'), false, 'Bundle must not include removed mode-switcher');
  assert.equal(bundle.includes('createChatSwitcher'), false, 'Bundle must not include removed chat-switcher');
  assert.equal(bundle.includes('createHostChatAdapter'), false, 'Bundle must not include removed chat adapter');
  assert.equal(bundle.includes('.at-chat-rail'), false, 'Bundle must not include removed chat rail CSS');
  assert.equal(bundle.includes('.at-mode-switcher'), false, 'Bundle must not include removed mode switcher CSS');
  assert.equal(bundle.includes('refreshChats'), false, 'Bundle must not expose removed refreshChats');
  assert.equal(bundle.includes('"mode":'), false, 'Bundled initial config must strip deprecated mode key');

  // Must include CSS tokens/rules from all three stylesheets
  assert.ok(bundle.includes('--at-sidebar'), 'Bundle should include tokens.css variables');
  assert.ok(bundle.includes('--at-effort-low'), 'Bundle should include themed effort badge CSS tokens');
  assert.ok(bundle.includes('prefers-reduced-motion'), 'Bundle should include motion.css rules');
  assert.ok(bundle.includes(ATELIER_STYLE_ID), 'Bundle should include ATELIER_STYLE_ID');
  assert.ok(bundle.includes('pane-titlebar-toolbar'), 'Bundle should mount cleanly into v2.39+ pane-titlebar-toolbar');
  assert.ok(bundle.includes('window-controls-reserve'), 'Bundle should keep v2.39+ window-controls-reserve transparent');
  assert.ok(HOST_SELECTORS.conversationList.includes('[data-testid="conversation-list-sidebar"]'));
  assert.ok(HOST_SELECTORS.conversationItem.includes('[data-testid="conversation-row-sidebar"]'));

  // Must include active modules & mount window.__agAtelier API
  assert.ok(bundle.includes('createLogoMark'), 'Bundle should include icons.mjs');
  assert.ok(bundle.includes('createSettingsPopover'), 'Bundle should include settings-popover.mjs');
  assert.ok(bundle.includes('createEffortSlider'), 'Bundle should include effort-slider.mjs');
  assert.ok(bundle.includes('createAsciiBackground'), 'Bundle should include ascii-canvas.mjs');
  assert.ok(bundle.includes('createSoundEngine'), 'Bundle should include sound-engine.mjs');
  assert.ok(bundle.includes('BUNDLED_SOUNDS'), 'Bundle should embed offline base64 sound bank');
  assert.ok(bundle.includes('cosmos-crystal-stream'), 'Bundle should include crystalline cosmos stream clip');
  assert.ok(bundle.includes('Sound effects'), 'Bundle should include Sound effects setting');
  assert.ok(bundle.includes('Sound volume'), 'Bundle should include Sound volume setting');
  assert.ok(bundle.includes('getSoundStats'), 'Bundle should expose getSoundStats on window.__agAtelier');
  assert.ok(bundle.includes('syncTriggerEffortTheme'), 'Bundle should include composer effort badge theming');
  assert.ok(bundle.includes('window.__agAtelier'), 'Bundle should mount window.__agAtelier');
  assert.ok(bundle.includes('applyConfig'), 'Bundle should expose applyConfig');
  assert.ok(bundle.includes('getConfig'), 'Bundle should expose getConfig');
  assert.ok(bundle.includes('destroy'), 'Bundle should expose destroy');
  assert.ok(bundle.includes(ATELIER_VERSION), 'Bundle should embed version');

  // Must carry the requested sanitized initial config (scene-driven, no palette/mode)
  assert.ok(bundle.includes('"asciiScene":"underwater"'));
  assert.ok(bundle.includes('"effortLevel":"xhigh"'));

  // Must include Jade Dragon daylight scene tokens, WebGL2 shader, light effort mode, and settings card label
  assert.ok(
    bundle.includes('data-ag-scene=\\"dragon\\"') || bundle.includes('data-ag-scene="dragon"'),
    'Bundle should include data-ag-scene="dragon" token CSS'
  );
  assert.match(
    bundle,
    /data-ag-scene=\\"dragon\\"[^{]*\{[^}]*color-scheme:\s*light/,
    'Dragon token block in compiled bundle should declare color-scheme: light'
  );
  assert.ok(bundle.includes('isLightEffortScene'), 'Bundle should include light-scene effort slider helper');
  assert.ok(bundle.includes('FRAG_DRAGON'), 'Bundle should include FRAG_DRAGON shader');
  assert.ok(bundle.includes('Jade Dragon'), 'Bundle should include Jade Dragon card label');

  const dragonBundle = buildInjectBundle({
    rootDir: ROOT_DIR,
    config: { asciiScene: 'dragon', effortLevel: 'high' },
  });
  assert.doesNotThrow(() => new vm.Script(dragonBundle, { filename: 'atelier-bundle-dragon.js' }));
  assert.ok(dragonBundle.includes('"asciiScene":"dragon"'), 'Dragon bundle should embed dragon asciiScene');

  // DESTROY_EXPRESSION must clean up __agAtelier, style id, effort badges, legacy chat-rail/mode attrs, and root attrs
  assert.ok(DESTROY_EXPRESSION.includes('window.__agAtelier'));
  assert.ok(DESTROY_EXPRESSION.includes(ATELIER_STYLE_ID));
  assert.ok(DESTROY_EXPRESSION.includes('data-ag-atelier-effort-badge'));
  assert.ok(DESTROY_EXPRESSION.includes('.at-chat-rail'));
  assert.ok(DESTROY_EXPRESSION.includes('data-ag-scene'));
});

test('bundle-builder v2: DESTROY_EXPRESSION cleanly tears down mocked window/document state', () => {
  const removedAttrs = [];
  let destroyCalled = false;
  let styleRemoved = false;
  let ownedRemoved = 0;

  const mockHidden = {
    style: {
      display: 'none',
      removeProperty(prop) {
        if (prop === 'display') this.display = '';
      },
    },
    attrs: new Map([
      ['data-ag-atelier-hidden-native', '1'],
      ['data-ag-atelier-prev-display', 'flex'],
    ]),
    getAttribute(k) {
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    },
    removeAttribute(k) {
      this.attrs.delete(k);
    },
  };

  const sandbox = {
    window: {
      __agAtelier: {
        destroy() {
          destroyCalled = true;
        },
      },
      __agAtelierDocScriptIds: ['1'],
    },
    document: {
      getElementById(id) {
        if (id === ATELIER_STYLE_ID) {
          return {
            remove() {
              styleRemoved = true;
            },
          };
        }
        return null;
      },
      querySelectorAll(sel) {
        if (sel.includes('.at-chat-rail')) {
          return [
            { remove() { ownedRemoved += 1; } },
            { remove() { ownedRemoved += 1; } },
          ];
        }
        if (sel.includes('data-ag-atelier-hidden-native')) {
          return [mockHidden];
        }
        return [];
      },
      documentElement: {
        removeAttribute(attr) {
          removedAttrs.push(attr);
        },
      },
    },
  };

  const result = vm.runInNewContext(DESTROY_EXPRESSION, sandbox);

  assert.equal(result?.reverted, true);
  assert.equal(destroyCalled, true);
  assert.equal(styleRemoved, true);
  assert.equal(ownedRemoved, 2);
  assert.equal(mockHidden.style.display, 'flex');
  assert.equal(sandbox.window.__agAtelier, undefined);
  assert.ok(removedAttrs.includes('data-ag-atelier'));
  assert.ok(removedAttrs.includes('data-ag-scene'));
  assert.ok(removedAttrs.includes('data-ag-mode'));
  assert.ok(removedAttrs.includes('data-ag-effort-enabled'));
  assert.ok(removedAttrs.includes('data-ag-message-boxes'));
});

/* -------------------------------------------------------------------------- */
/* 5. src/runtime/uninstall.mjs & .lnk shortcut flag stripping                */
/* -------------------------------------------------------------------------- */

test('uninstall: addDebugFlagToArgs and stripDebugFlagFromArgs are idempotent and preserve user args', () => {
  const addedEmpty = addDebugFlagToArgs('');
  assert.equal(addedEmpty, REMOTE_DEBUG_FLAG);
  assert.equal(addDebugFlagToArgs(addedEmpty), REMOTE_DEBUG_FLAG);
  assert.equal(stripDebugFlagFromArgs(addedEmpty), '');

  const originalArgs = '--disable-gpu --lang=ru';
  const patched = addDebugFlagToArgs(originalArgs);
  assert.equal(patched, `--disable-gpu --lang=ru ${REMOTE_DEBUG_FLAG}`);
  assert.equal(addDebugFlagToArgs(patched), patched);
  assert.equal(stripDebugFlagFromArgs(patched), originalArgs);

  assert.equal(
    stripDebugFlagFromArgs(`--foo "${REMOTE_DEBUG_FLAG}" --bar`),
    '--foo --bar'
  );
  assert.equal(
    addDebugFlagToArgs('--remote-debugging-port=9222'),
    '--remote-debugging-port=9222'
  );
});

test('uninstall: binary .lnk buffer add + strip is lossless (Unicode, ANSI, and pre-existing args)', () => {
  const extraData = Buffer.from([0x10, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0xa0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 0, 0, 0]);
  const originalUni = createMockLnkBuffer({
    name: 'Antigravity',
    arguments: null,
    isUnicode: true,
    extraData,
  });

  const parsedOrig = parseLnkBuffer(originalUni);
  assert.equal(parsedOrig.isValid, true);
  assert.equal(parsedOrig.arguments, null);

  const addedUni = addDebugFlagToLnkBuffer(originalUni);
  assert.equal(addedUni.changed, true);
  assert.equal(addedUni.nextArgs, REMOTE_DEBUG_FLAG);
  assert.equal(parseLnkBuffer(addedUni.buffer).arguments, REMOTE_DEBUG_FLAG);

  const addedAgain = addDebugFlagToLnkBuffer(addedUni.buffer);
  assert.equal(addedAgain.changed, false);

  const strippedUni = stripDebugFlagFromLnkBuffer(addedUni.buffer);
  assert.equal(strippedUni.changed, true);
  assert.equal(strippedUni.nextArgs, '');
  assert.equal(Buffer.compare(strippedUni.buffer, originalUni), 0);

  const originalAnsi = createMockLnkBuffer({
    name: 'Antigravity',
    arguments: '--ozone-platform=auto',
    isUnicode: false,
  });
  const addedAnsi = addDebugFlagToLnkBuffer(originalAnsi);
  assert.equal(addedAnsi.changed, true);
  assert.equal(
    parseLnkBuffer(addedAnsi.buffer).arguments,
    `--ozone-platform=auto ${REMOTE_DEBUG_FLAG}`
  );
  const strippedAnsi = stripDebugFlagFromLnkBuffer(addedAnsi.buffer);
  assert.equal(strippedAnsi.changed, true);
  assert.equal(Buffer.compare(strippedAnsi.buffer, originalAnsi), 0);
});

test('uninstall: isolated temp-dir shortcut patch/revert and full uninstallAtelier report', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ag-atelier-uninstall-test-'));
  try {
    const lnkPath = path.join(tmpDir, 'Antigravity.lnk');
    const startupDir = path.join(tmpDir, 'Startup');
    const backupDir = path.join(tmpDir, 'backups');
    const cfgPath = path.join(tmpDir, '.gemini', 'config', 'antigravity-atelier.json');
    const pluginDir = path.join(tmpDir, '.gemini', 'config', 'plugins', 'antigravity-atelier');
    const lockPath = path.join(tmpDir, '.gemini', 'config', 'antigravity-atelier-watch.lock.json');
    const watchLogPath = path.join(tmpDir, '.gemini', 'config', 'antigravity-atelier-watch.log');

    const origLnk = createMockLnkBuffer({ name: 'Antigravity', arguments: null });
    await fs.writeFile(lnkPath, origLnk);
    await saveConfig({ asciiScene: 'beach' }, cfgPath);
    await fs.writeFile(watchLogPath, '[Atelier] test log\n', 'utf8');
    await fs.mkdir(pluginDir, { recursive: true });
    await fs.writeFile(path.join(pluginDir, 'marker.txt'), 'ok', 'utf8');

    const startupRes = await installStartupAutoStart({
      pluginDir,
      startupDir,
      nodePath: process.execPath,
    });
    assert.equal(startupRes.supported, true);
    assert.equal(startupRes.installed, true);
    assert.ok(startupRes.path.endsWith(STARTUP_SHORTCUT_NAME));
    const startupParsed = parseLnkBuffer(await fs.readFile(startupRes.path));
    assert.equal(startupParsed.isValid, true);
    assert.equal(startupParsed.localBasePath, path.resolve(process.execPath));
    assert.ok(startupParsed.arguments.includes('start.mjs'));
    // Must NEVER be misclassified as an Antigravity app shortcut
    assert.equal(isAntigravityShortcutMeta(startupParsed, startupRes.path), false);
    const stBefore = await getStartupAutoStartStatus({ startupDir });
    assert.equal(stBefore.enabled, true);

    const patchRes = await patchShortcutsWithDebugFlag({
      shortcutPaths: [lnkPath],
      backupDir,
    });
    assert.equal(patchRes.patchedCount, 1);
    assert.equal(parseLnkBuffer(await fs.readFile(lnkPath)).arguments, REMOTE_DEBUG_FLAG);

    const dryReport = await uninstallAtelier({
      homeDir: tmpDir,
      configPath: cfgPath,
      pluginDir,
      lockFilePath: lockPath,
      watchLogPath,
      shortcutPaths: [lnkPath],
      startupDir,
      skipCdp: true,
      dryRun: true,
    });
    assert.equal(dryReport.ok, true);
    assert.equal(dryReport.dryRun, true);
    assert.equal(dryReport.shortcuts.revertedCount, 1);
    assert.equal(dryReport.startupAutoStart.wouldRemove, true);
    assert.equal(dryReport.configFile.wouldRemove, true);
    assert.equal(dryReport.watchLog.wouldRemove, true);
    assert.equal(dryReport.pluginDir.wouldRemove, true);

    const report = await uninstallAtelier({
      homeDir: tmpDir,
      configPath: cfgPath,
      pluginDir,
      lockFilePath: lockPath,
      watchLogPath,
      shortcutPaths: [lnkPath],
      startupDir,
      skipCdp: true,
      dryRun: false,
    });
    assert.equal(report.ok, true);
    assert.equal(report.shortcuts.revertedCount, 1);
    assert.equal(report.startupAutoStart.removed, true);
    assert.equal(report.configFile.removed, true);
    assert.equal(report.watchLog.removed, true);
    assert.equal(report.pluginDir.removed, true);

    assert.equal(Buffer.compare(await fs.readFile(lnkPath), origLnk), 0);
    await assert.rejects(() => fs.stat(startupRes.path), { code: 'ENOENT' });
    await assert.rejects(() => fs.stat(cfgPath), { code: 'ENOENT' });
    await assert.rejects(() => fs.stat(watchLogPath), { code: 'ENOENT' });
    await assert.rejects(() => fs.stat(pluginDir), { code: 'ENOENT' });

    const secondRevert = await revertShortcutsDebugFlag({ shortcutPaths: [lnkPath] });
    assert.equal(secondRevert.revertedCount, 0);
    const secondStartupRemove = await removeStartupAutoStart({ startupDir });
    assert.equal(secondStartupRemove.removed, false);

    // Pure-Node createStartupLnkBuffer sets SW_SHOWMINNOACTIVE (7) by default
    const rawStartupBuf = createStartupLnkBuffer({
      targetPath: 'C:\\Program Files\\nodejs\\node.exe',
      arguments: '"C:\\test\\start.mjs"',
    });
    assert.equal(rawStartupBuf.readUInt32LE(60), 7);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

/* -------------------------------------------------------------------------- */
/* 6. workbench/server.mjs path containment & v2 API validation               */
/* -------------------------------------------------------------------------- */

test('workbench server v2: enforces 127.0.0.1 bind, blocks path traversal, and validates scene-driven /api/config', async () => {
  const { startWorkbenchServer } = await import('../workbench/server.mjs');
  const { server, port, url } = await startWorkbenchServer({ port: 0 });

  try {
    assert.ok(url.startsWith('http://127.0.0.1:'));
    assert.ok(port > 0);

    const idxRes = await fetch(`${url}/`);
    assert.equal(idxRes.status, 200);
    assert.ok((idxRes.headers.get('content-type') || '').includes('text/html'));

    const trav1 = await fetch(`${url}/src/%2e%2e/package.json`);
    assert.ok(trav1.status === 403 || trav1.status === 404);
    const trav2 = await fetch(`${url}/package.json`);
    assert.equal(trav2.status, 404);

    // GET /api/config returns v2 defaults (scene-driven, no palette)
    const cfgRes = await fetch(`${url}/api/config`);
    assert.equal(cfgRes.status, 200);
    const cfgJson = await cfgRes.json();
    assert.equal(cfgJson.ok, true);
    assert.equal(cfgJson.installed, true);
    assert.equal(cfgJson.config.asciiScene, 'milkyway');
    assert.equal(Object.hasOwn(cfgJson.config, 'palette'), false);

    // POST /api/config clamps out-of-range values and strips deprecated palette / unknown keys
    const postRes = await fetch(`${url}/api/config`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        asciiScene: 'underwater',
        asciiOpacity: 5,
        palette: 'plum',
        bogusKey: 'nope',
      }),
    });
    assert.equal(postRes.status, 200);
    const postJson = await postRes.json();
    assert.equal(postJson.config.asciiScene, 'underwater');
    assert.equal(postJson.config.asciiOpacity, 1);
    assert.equal(Object.hasOwn(postJson.config, 'palette'), false);
    assert.equal(Object.hasOwn(postJson.config, 'bogusKey'), false);

    // GET /api/sound-bank returns all 11 bundled CC0 sound clips and rejects POST with 405
    const sbRes = await fetch(`${url}/api/sound-bank`);
    assert.equal(sbRes.status, 200);
    const sbJson = await sbRes.json();
    assert.equal(sbJson.ok, true);
    for (const id of SOUND_IDS) {
      assert.equal(typeof sbJson.bank[id], 'string', `Workbench sound-bank missing ${id}`);
      assert.ok(sbJson.bank[id].length > 100, `Workbench sound-bank clip ${id} unexpectedly small`);
    }
    const sbPost = await fetch(`${url}/api/sound-bank`, { method: 'POST' });
    assert.equal(sbPost.status, 405);

    // POST /api/demo-uninstall and /api/demo-restore toggle installed state in-memory
    const unRes = await fetch(`${url}/api/demo-uninstall`, { method: 'POST' });
    const unJson = await unRes.json();
    assert.equal(unJson.installed, false);

    const restRes = await fetch(`${url}/api/demo-restore`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reset: true }),
    });
    const restJson = await restRes.json();
    assert.equal(restJson.installed, true);
    assert.equal(restJson.config.asciiScene, 'milkyway');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

/* -------------------------------------------------------------------------- */
/* 7. src/cli/setup.mjs local GUI setup server (loopback + CSRF + lifecycle)  */
/* -------------------------------------------------------------------------- */

test('setup GUI server: enforces 127.0.0.1 bind, CSRF token on POST, and full isolated install/uninstall lifecycle', async () => {
  assert.deepEqual(parseSetupArgs(['--port=4210', '--no-open']), {
    port: 4210,
    openBrowser: false,
    help: false,
  });

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ag-atelier-setup-test-'));
  const lnkPath = path.join(tmpDir, 'Antigravity.lnk');
  const origLnk = createMockLnkBuffer({ name: 'Antigravity', arguments: null });
  await fs.writeFile(lnkPath, origLnk);

  const { server, url, token } = await startSetupServer({
    port: 0,
    homeDir: tmpDir,
    shortcutPaths: [lnkPath],
    skipCdp: true,
    openBrowser: false,
  });

  try {
    assert.ok(url.startsWith('http://127.0.0.1:'));
    assert.ok(token.length >= 32);

    // GET / serves HTML containing embedded session token
    const pageRes = await fetch(url);
    assert.equal(pageRes.status, 200);
    const html = await pageRes.text();
    assert.ok(html.includes('Antigravity Atelier'));
    assert.ok(html.includes(token));

    // POST without CSRF token must be rejected with 403
    const unauthRes = await fetch(`${url}api/install`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ patchShortcuts: true, startWatcher: false }),
    });
    assert.equal(unauthRes.status, 403);

    // POST /api/install with valid token installs plugin + patches mock shortcut + enables startup
    const instRes = await fetch(`${url}api/install`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-atelier-setup-token': token,
      },
      body: JSON.stringify({ patchShortcuts: true, enableStartup: true, startWatcher: false }),
    });
    assert.equal(instRes.status, 200);
    const instJson = await instRes.json();
    assert.equal(instJson.ok, true);
    assert.equal(instJson.status.pluginInstalled, true);
    assert.equal(instJson.report.shortcuts.patchedCount, 1);
    if (process.platform === 'win32') {
      assert.equal(instJson.status.startupAutoStart.enabled, true);
    }

    // POST /api/uninstall with valid token reverts shortcut, removes startup & removes plugin losslessly
    const unRes = await fetch(`${url}api/uninstall`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-atelier-setup-token': token,
      },
      body: '{}',
    });
    assert.equal(unRes.status, 200);
    const unJson = await unRes.json();
    assert.equal(unJson.ok, true);
    assert.equal(unJson.status.pluginInstalled, false);
    assert.equal(unJson.report.shortcuts.revertedCount, 1);
    if (process.platform === 'win32') {
      assert.equal(unJson.status.startupAutoStart.enabled, false);
      assert.equal(unJson.report.startupAutoStart.removed, true);
    }
    assert.equal(Buffer.compare(await fs.readFile(lnkPath), origLnk), 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('styles integrity: every var(--at-*) token referenced in stylesheets is defined in tokens.css', async () => {
  const tokensCss = await fs.readFile(path.join(ROOT_DIR, 'src', 'styles', 'tokens.css'), 'utf8');
  const defined = new Set([...tokensCss.matchAll(/(--at-[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
  const jsDrivenTokens = new Set(['--at-range-pct']);
  const styleFiles = ['tokens.css', 'enhancer.css', 'motion.css'];
  const missing = [];
  for (const name of styleFiles) {
    const css = await fs.readFile(path.join(ROOT_DIR, 'src', 'styles', name), 'utf8');
    for (const m of css.matchAll(/var\((--at-[a-z0-9-]+)/g)) {
      if (!defined.has(m[1]) && !jsDrivenTokens.has(m[1])) {
        missing.push(`${name}:${m[1]}`);
      }
    }
  }
  assert.deepEqual(missing, []);
});

/* -------------------------------------------------------------------------- */
/* 8. Offline CC0 Astral & Crystalline Sound Bank + Sound Engine              */
/* -------------------------------------------------------------------------- */

test('sound bank: loadBundledSoundBank loads all 13 valid WebM Opus clips offline', async () => {
  const bank = loadBundledSoundBank(ROOT_DIR);
  assert.equal(Object.keys(bank).length, SOUND_IDS.length);

  for (const id of SOUND_IDS) {
    assert.equal(typeof bank[id], 'string', `Missing base64 clip for ${id}`);
    const raw = Buffer.from(bank[id], 'base64');
    assert.ok(raw.length > 500, `Clip ${id} too small (${raw.length} bytes)`);
    // EBML / WebM container magic header: 0x1A 0x45 0xDF 0xA3
    assert.deepEqual([...raw.subarray(0, 4)], [0x1a, 0x45, 0xdf, 0xa3], `Clip ${id} is not valid WebM`);
  }

  const engineSrc = await fs.readFile(path.join(ROOT_DIR, 'src', 'effects', 'sound-engine.mjs'), 'utf8');
  assert.equal(/['"]node:/.test(engineSrc), false, 'sound-engine.mjs must have zero node:* imports');
  assert.equal(/\bfetch\s*\(/.test(engineSrc), false, 'sound-engine.mjs must have zero fetch() calls');
  assert.equal(/https?:\/\//i.test(engineSrc), false, 'sound-engine.mjs must have zero external URLs');
});

test('sound engine: degrades safely without AudioContext and escalates effort cues + crystalline cosmos stream with mock AudioContext', async () => {
  // 1. Safe Node / no-AudioContext degradation
  assert.equal(NOOP_SOUND_ENGINE.getStats().ready, false);
  assert.doesNotThrow(() => {
    NOOP_SOUND_ENGINE.unlock();
    NOOP_SOUND_ENGINE.playTap();
    NOOP_SOUND_ENGINE.playEffortStep('xhigh', 'high');
    NOOP_SOUND_ENGINE.setCosmosStream(true, 1);
    NOOP_SOUND_ENGINE.destroy();
  });

  const bank = loadBundledSoundBank(ROOT_DIR);
  const headlessEngine = createSoundEngine({ bankBase64: bank, enabled: true, volume: 0.7 });
  assert.doesNotThrow(() => {
    headlessEngine.unlock();
    headlessEngine.playTap();
    headlessEngine.playOpen();
    headlessEngine.playClose();
    headlessEngine.playToggle(true);
    headlessEngine.playSceneSwitch('dragon');
    headlessEngine.playMessageSend();
    headlessEngine.playSliderTick(0.5);
    headlessEngine.playEffortStep('low', 'medium');
    headlessEngine.playEffortScrub(0.8);
    headlessEngine.setCosmosStream(true, 0.9);
    headlessEngine.setCosmosStream(false, 0);
    headlessEngine.destroy();
  });
  assert.equal(headlessEngine.getStats().ready, false);

  // 2. Mock Web Audio context verifying decode, escalating effort gains, and Cosmos stream lifecycle
  const prevWindow = globalThis.window;
  const startedShots = [];
  const decodeTags = new Map();
  let lfoStarted = 0;
  let lfoStopped = 0;

  function makeParam(initial = 0) {
    return {
      value: initial,
      lastSet: initial,
      setValueAtTime(v) { this.value = v; this.lastSet = v; },
      linearRampToValueAtTime(v) { this.value = v; this.lastSet = v; },
      exponentialRampToValueAtTime(v) { this.value = v; this.lastSet = v; },
      setTargetAtTime(v) { this.value = v; this.lastSet = v; },
      cancelScheduledValues() {},
    };
  }

  class MockAudioContext {
    constructor() {
      this.state = 'running';
      this.currentTime = 1.0;
      this.destination = { kind: 'destination' };
    }
    resume() { return Promise.resolve(); }
    close() { this.state = 'closed'; return Promise.resolve(); }
    decodeAudioData(ab) {
      const len = ab.byteLength;
      const tag = decodeTags.get(len) || `len-${len}`;
      return Promise.resolve({ duration: 3.84, tag, byteLength: len });
    }
    createGain() {
      return {
        kind: 'gain',
        gain: makeParam(1),
        connectedTo: [],
        connect(target) { this.connectedTo.push(target); },
        disconnect() {},
      };
    }
    createDynamicsCompressor() {
      return {
        kind: 'compressor',
        threshold: makeParam(-10),
        knee: makeParam(16),
        ratio: makeParam(4),
        attack: makeParam(0.004),
        release: makeParam(0.14),
        connect() {},
        disconnect() {},
      };
    }
    createBiquadFilter() {
      return {
        kind: 'filter',
        type: 'lowpass',
        frequency: makeParam(8000),
        Q: makeParam(0.5),
        connect() {},
        disconnect() {},
      };
    }
    createOscillator() {
      return {
        kind: 'osc',
        type: 'sine',
        frequency: makeParam(0.24),
        connect() {},
        disconnect() {},
        start() { lfoStarted += 1; },
        stop() { lfoStopped += 1; },
      };
    }
    createBufferSource() {
      const node = {
        kind: 'source',
        buffer: null,
        playbackRate: makeParam(1),
        connectedTo: [],
        onended: null,
        connect(target) { this.connectedTo.push(target); },
        disconnect() {},
        start(when, offset, duration) {
          const gainNode = this.connectedTo.find((n) => n && n.kind === 'gain');
          startedShots.push({
            tag: this.buffer && this.buffer.tag,
            gain: gainNode ? gainNode.gain.lastSet : null,
            rate: this.playbackRate.lastSet,
            when,
            offset,
            duration,
          });
        },
        stop() {},
      };
      return node;
    }
  }

  for (const id of SOUND_IDS) {
    decodeTags.set(Buffer.from(bank[id], 'base64').byteLength, id);
  }

  try {
    globalThis.window = {
      AudioContext: MockAudioContext,
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    };

    const engine = createSoundEngine({
      bankBase64: bank,
      enabled: true,
      volume: 0.75,
      reducedMotion: false,
    });

    engine.unlock();
    // Allow microtask decodeAudioData promises to settle
    await new Promise((r) => setTimeout(r, 25));

    const stats = engine.getStats();
    assert.equal(stats.ready, true);
    assert.equal(stats.decodedCount, SOUND_IDS.length);
    assert.equal(stats.cosmosStreaming, false);

    // Ascending Effort scale steps must escalate gain monotonically and use the 4 distinct clips
    engine.playEffortStep('low', 'low');
    engine.playEffortStep('medium', 'low');
    engine.playEffortStep('high', 'medium');
    engine.playEffortStep('xhigh', 'high');
    engine.playEffortStep('medium', 'xhigh'); // descending softens gain

    assert.equal(startedShots.length, 5);
    assert.deepEqual(
      startedShots.slice(0, 4).map((s) => s.tag),
      ['effort-1-frost', 'effort-2-liquid', 'effort-3-vapor', 'effort-4-cosmos-hit']
    );
    assert.ok(startedShots[0].gain < startedShots[1].gain, 'Medium should be louder than Low');
    assert.ok(startedShots[1].gain < startedShots[2].gain, 'High should be louder than Medium');
    assert.ok(startedShots[2].gain < startedShots[3].gain, 'Cosmos should be loudest');
    assert.ok(startedShots[4].gain < startedShots[1].gain, 'Descending step should soften relative to ascending');

    // Crystalline Cosmos stream starts cleanly with filter LFO, and stops cleanly on destroy/off
    engine.setCosmosStream(true, 1.0);
    assert.equal(engine.getStats().cosmosStreaming, true);
    assert.equal(lfoStarted, 1);
    assert.equal(startedShots[startedShots.length - 1].tag, 'cosmos-crystal-stream');

    // Disabling sound stops Cosmos stream cleanly
    engine.setCosmosStream(false, 0);
    engine.destroy();
    assert.equal(engine.getStats().cosmosStreaming, false);
    assert.equal(lfoStopped, 1);
  } finally {
    if (prevWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = prevWindow;
    }
  }
});

/* -------------------------------------------------------------------------- */
/* 9. Full macOS (darwin) Support: LaunchAgent, Launcher App, .command, UI    */
/* -------------------------------------------------------------------------- */

test('macOS support: CDP paths, LaunchAgent plist, Gatekeeper-safe launcher app, .command launchers, and lossless uninstall', async () => {
  // 1. macOS DevToolsActivePort discovery paths
  const darwinPortFiles = getCandidateDevToolsPortFiles({
    platform: 'darwin',
    homeDir: '/Users/testuser',
    env: {},
  });
  assert.ok(darwinPortFiles.some((p) => p.replaceAll('\\', '/').endsWith('/Library/Application Support/Antigravity/DevToolsActivePort')));
  assert.ok(darwinPortFiles.some((p) => p.replaceAll('\\', '/').endsWith('/Library/Application Support/Google/Antigravity/DevToolsActivePort')));

  // 2. Root Atelier Setup.command exists with strictly LF line endings
  const rootCmdBuf = await fs.readFile(path.join(ROOT_DIR, 'Atelier Setup.command'));
  const rootCmdText = rootCmdBuf.toString('utf8');
  assert.ok(rootCmdText.startsWith('#!/bin/sh\n'), 'Atelier Setup.command must start with POSIX LF shebang');
  assert.equal(rootCmdBuf.includes(0x0d), false, 'Atelier Setup.command must not contain CRLF bytes');
  assert.ok(rootCmdText.includes('src/cli/setup.mjs'));

  // 3. LaunchAgent XML plist builder & parser (zero external URLs, XML escaping)
  const plistXml = createMacLaunchAgentPlist({
    nodePath: '/opt/homebrew/bin/node',
    startScriptPath: "/Users/O'Brien & Co/.gemini/config/plugins/antigravity-atelier/src/cli/start.mjs",
    workingDir: "/Users/O'Brien & Co/.gemini/config/plugins/antigravity-atelier",
    logPath: "/Users/O'Brien & Co/.gemini/config/antigravity-atelier-watch.log",
  });
  assert.equal(/https?:\/\//i.test(plistXml), false, 'LaunchAgent plist must contain zero external URLs');
  assert.ok(plistXml.includes('&amp;'), 'XML ampersand must be escaped');
  assert.ok(plistXml.includes('&apos;'), 'XML apostrophe must be escaped');
  const parsedPlist = parseMacLaunchAgentPlist(plistXml);
  assert.equal(parsedPlist.isValid, true);
  assert.equal(parsedPlist.label, MACOS_LAUNCH_AGENT_LABEL);
  assert.equal(parsedPlist.targetPath, '/opt/homebrew/bin/node');
  assert.equal(parsedPlist.runAtLoad, true);
  assert.ok(parsedPlist.arguments.includes("O'Brien & Co"));

  // 4. Pure launcher script & Info.plist helpers
  const infoPlist = createMacLauncherInfoPlist({ version: ATELIER_VERSION, iconFile: 'Antigravity.icns' });
  assert.ok(infoPlist.includes('<key>LSUIElement</key>'));
  assert.ok(infoPlist.includes('<string>Antigravity.icns</string>'));
  const launchSh = createMacLauncherScript({
    nodePath: '/opt/homebrew/bin/node',
    startScriptPath: '/Users/alice/.gemini/config/plugins/antigravity-atelier/src/cli/start.mjs',
    antigravityAppPath: '/Applications/Antigravity.app',
  });
  assert.ok(launchSh.startsWith('#!/bin/sh\n'));
  assert.equal(launchSh.includes('\r'), false);
  assert.ok(launchSh.includes('/usr/bin/open -a "$TARGET_APP" --args'));
  assert.ok(launchSh.includes(REMOTE_DEBUG_FLAG));

  // 5. Full isolated macOS install -> status -> uninstall lifecycle
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ag-atelier-macos-test-'));
  try {
    // Mock stock Antigravity.app with an icon to verify read-only icon copy and zero host mutation
    const mockHostApp = path.join(tmpDir, 'HostApps', 'Antigravity.app');
    const mockHostIconDir = path.join(mockHostApp, 'Contents', 'Resources');
    await fs.mkdir(mockHostIconDir, { recursive: true });
    const mockIconBytes = Buffer.from('icns-mock-payload', 'utf8');
    const mockIconPath = path.join(mockHostIconDir, 'Antigravity.icns');
    await fs.writeFile(mockIconPath, mockIconBytes);

    const inst = await installAtelier({
      platform: 'darwin',
      homeDir: tmpDir,
      antigravityAppPath: mockHostApp,
      patchShortcuts: true,
      enableStartup: true,
      injectIfLive: false,
      startWatcher: false,
    });
    assert.equal(inst.ok, true);
    assert.equal(inst.platform, 'darwin');
    assert.ok(inst.launcherPath.endsWith('Start Antigravity Atelier.command'));
    assert.ok(inst.setupLauncherPath.endsWith('Atelier Setup.command'));

    const startCmdBuf = await fs.readFile(inst.launcherPath);
    assert.equal(startCmdBuf.includes(0x0d), false, 'macOS Start .command must be LF-only');
    assert.ok(startCmdBuf.toString('utf8').startsWith('#!/bin/sh\n'));

    // LaunchAgent created at ~/Library/LaunchAgents/com.antigravity.atelier.plist
    assert.equal(inst.startupAutoStart.supported, true);
    assert.equal(inst.startupAutoStart.kind, 'macos-launchagent');
    assert.equal(inst.startupAutoStart.installed, true);
    assert.ok(inst.startupAutoStart.path.endsWith(MACOS_LAUNCH_AGENT_NAME));

    // Gatekeeper-safe wrapper created at ~/Applications/Antigravity Atelier.app
    assert.equal(inst.macLauncherApp.supported, true);
    assert.equal(inst.macLauncherApp.installed, true);
    assert.equal(inst.macLauncherApp.copiedIcon, true);
    assert.ok(inst.macLauncherApp.path.endsWith(MACOS_LAUNCHER_APP_NAME));
    const copiedIcon = await fs.readFile(
      path.join(inst.macLauncherApp.path, 'Contents', 'Resources', 'Antigravity.icns')
    );
    assert.equal(Buffer.compare(copiedIcon, mockIconBytes), 0);
    const appLaunchBuf = await fs.readFile(
      path.join(inst.macLauncherApp.path, 'Contents', 'MacOS', 'launch')
    );
    assert.equal(appLaunchBuf.includes(0x0d), false, 'macOS app launch script must be LF-only');
    assert.ok(appLaunchBuf.toString('utf8').includes(REMOTE_DEBUG_FLAG));

    // Status reflects macOS LaunchAgent + launcher app
    const st = await getInstallStatus({
      platform: 'darwin',
      homeDir: tmpDir,
      antigravityAppPath: mockHostApp,
      skipCdp: true,
    });
    assert.equal(st.platform, 'darwin');
    assert.equal(st.pluginInstalled, true);
    assert.equal(st.startupAutoStart.enabled, true);
    assert.equal(st.startupAutoStart.kind, 'macos-launchagent');
    assert.equal(st.macLauncherApp.installed, true);
    assert.equal(st.macLauncherApp.hasDebugFlag, true);

    // Uninstall removes LaunchAgent, wrapper app, config, and plugin dir while leaving host Antigravity.app untouched
    const un = await uninstallAtelier({
      platform: 'darwin',
      homeDir: tmpDir,
      skipCdp: true,
      dryRun: false,
    });
    assert.equal(un.ok, true);
    assert.equal(un.startupAutoStart.removed, true);
    assert.equal(un.macLauncherApp.removed, true);
    assert.equal(un.pluginDir.removed, true);
    assert.equal(un.configFile.removed, true);

    const summary = formatUninstallSummary(un);
    assert.ok(summary.includes('removed macOS launcher app'));
    await assert.rejects(() => fs.stat(inst.startupAutoStart.path), { code: 'ENOENT' });
    await assert.rejects(() => fs.stat(inst.macLauncherApp.path), { code: 'ENOENT' });
    // Host Antigravity.app untouched byte-for-byte
    assert.equal(Buffer.compare(await fs.readFile(mockIconPath), mockIconBytes), 0);

    // Standalone status helpers confirm clean removal
    const afterAppSt = await getMacLauncherAppStatus({ platform: 'darwin', homeDir: tmpDir });
    assert.equal(afterAppSt.installed, false);
    const noAppInstall = await installMacLauncherApp({ platform: 'linux', homeDir: tmpDir });
    assert.equal(noAppInstall.supported, false);
    const noAppRemove = await removeMacLauncherApp({ platform: 'linux', homeDir: tmpDir });
    assert.equal(noAppRemove.supported, false);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('macOS support: Setup GUI server & compiled bundle handle darwin platform cleanly', async () => {
  const bundle = buildInjectBundle({ rootDir: ROOT_DIR, config: { asciiScene: 'dragon' } });
  assert.ok(bundle.includes('data-ag-platform'), 'Compiled bundle should tag host platform attribute');
  assert.ok(
    bundle.includes('data-ag-platform=\\"macos\\"') || bundle.includes('data-ag-platform="macos"'),
    'Compiled bundle should include macOS floating settings slot CSS override'
  );
  assert.ok(DESTROY_EXPRESSION.includes('data-ag-platform'), 'DESTROY_EXPRESSION must remove data-ag-platform');

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ag-atelier-setup-mac-test-'));
  const { server, url, token } = await startSetupServer({
    port: 0,
    platform: 'darwin',
    homeDir: tmpDir,
    skipCdp: true,
    openBrowser: false,
  });

  try {
    const instRes = await fetch(`${url}api/install`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-atelier-setup-token': token,
      },
      body: JSON.stringify({ patchShortcuts: true, enableStartup: true, startWatcher: false }),
    });
    assert.equal(instRes.status, 200);
    const instJson = await instRes.json();
    assert.equal(instJson.status.platform, 'darwin');
    assert.equal(instJson.status.macLauncherApp.installed, true);
    assert.equal(instJson.status.startupAutoStart.enabled, true);
    assert.equal(instJson.status.startupAutoStart.kind, 'macos-launchagent');

    const unRes = await fetch(`${url}api/uninstall`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-atelier-setup-token': token,
      },
      body: '{}',
    });
    assert.equal(unRes.status, 200);
    const unJson = await unRes.json();
    assert.equal(unJson.status.pluginInstalled, false);
    assert.equal(unJson.status.macLauncherApp.installed, false);
    assert.equal(unJson.status.startupAutoStart.enabled, false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('message boxes: table-aware expansion CSS survives compactCss and bundle compilation intact', async () => {
  const enhancerCss = await fs.readFile(path.join(ROOT_DIR, 'src/styles/enhancer.css'), 'utf8');
  const compacted = compactCss(enhancerCss);

  assert.ok(
    compacted.includes('.md-table-bleed [data-testid="agent-response"]:has(>:not(.sr-only):not(:empty)):has(.md-table-host[data-width-mode="column"],.md-table-host[data-width-mode="full"])'),
    'Compacted CSS must preserve :has() selector targeting only responses with bleeding tables'
  );
  assert.ok(
    compacted.includes('inline-size:fit-content !important'),
    'Compacted CSS must preserve intrinsic fit-content sizing on table-bearing boxes'
  );
  assert.ok(
    compacted.includes('calc(100cqw - 2 * (var(--md-table-bleed-inset,0px) + var(--md-table-bleed-skew,0px)) - var(--md-table-end-reserve,0px))'),
    'Compacted CSS must preserve valid calc() operator whitespace for container-query clamping'
  );
  assert.ok(
    compacted.includes('translateX(max(-50cqw,min(-50%,calc(50cqw - var(--md-table-end-reserve,0px) - 100%))))'),
    'Compacted CSS must preserve LTR centering and end-reserve clamp formula'
  );
  assert.ok(
    compacted.includes(' :is(div,section,article,ul,ol,li,blockquote,details):has(.md-table-host)>:not(.md-table-host)'),
    'Compacted CSS must preserve descendant combinator before :is() for sibling inline-size containment'
  );
  assert.ok(
    compacted.includes('contain:inline-size'),
    'Compacted CSS must include contain:inline-size for non-table siblings'
  );
  assert.ok(
    compacted.includes('overscroll-behavior-x:contain'),
    'Compacted CSS must include overscroll-behavior-x:contain on scrollable tables'
  );

  const bundle = buildInjectBundle({ rootDir: ROOT_DIR, config: { messageBoxes: true } });
  assert.ok(bundle.includes('md-table-bleed'), 'Compiled inject bundle must include table-aware message box CSS');
  assert.ok(bundle.includes('contain:inline-size'), 'Compiled inject bundle must include inline-size containment rule');
});

/* -------------------------------------------------------------------------- */
/* 10. Sound profiles, background chimes, debounce & Web Audio node cleanup   */
/* -------------------------------------------------------------------------- */

test('sound engine v5: focused vs full profile filtering, hidden-tab completion/approval chimes, debounce, and full onended node disconnect', async () => {
  // NOOP_SOUND_ENGINE exposes new methods and stats fields cleanly
  const noopStats = NOOP_SOUND_ENGINE.getStats();
  assert.equal(noopStats.profile, 'focused');
  assert.equal(noopStats.completionChime, false);
  assert.doesNotThrow(() => {
    NOOP_SOUND_ENGINE.setProfile('focused');
    NOOP_SOUND_ENGINE.setCompletionChime(true);
    NOOP_SOUND_ENGINE.playTaskComplete();
    NOOP_SOUND_ENGINE.playApprovalNeeded();
  });

  const bank = loadBundledSoundBank(ROOT_DIR);
  const decodeTags = new Map();
  for (const id of SOUND_IDS) {
    decodeTags.set(bank[id], id);
  }

  const startedShots = [];
  const createdNodes = {
    sources: [],
    gains: [],
    filters: [],
    panners: [],
  };

  function makeParam(initial = 0) {
    return {
      value: initial,
      lastSet: initial,
      setValueAtTime(v) { this.value = v; this.lastSet = v; },
      linearRampToValueAtTime(v) { this.value = v; this.lastSet = v; },
      exponentialRampToValueAtTime(v) { this.value = v; this.lastSet = v; },
      setTargetAtTime(v) { this.value = v; this.lastSet = v; },
      cancelScheduledValues() {},
    };
  }

  class MockAudioContext {
    constructor() {
      this.state = 'running';
      this.currentTime = 2.0;
      this.destination = { kind: 'destination' };
    }
    resume() { return Promise.resolve(); }
    close() { this.state = 'closed'; return Promise.resolve(); }
    decodeAudioData(ab) {
      const b64 = Buffer.from(ab).toString('base64');
      return Promise.resolve({ duration: 3.84, tag: decodeTags.get(b64) || `len-${ab.byteLength}`, byteLength: ab.byteLength });
    }
    createGain() {
      const node = {
        kind: 'gain',
        gain: makeParam(1),
        disconnected: 0,
        connectedTo: [],
        connect(target) { this.connectedTo.push(target); },
        disconnect() { this.disconnected += 1; },
      };
      createdNodes.gains.push(node);
      return node;
    }
    createDynamicsCompressor() {
      return {
        kind: 'compressor',
        threshold: makeParam(-10),
        knee: makeParam(16),
        ratio: makeParam(4),
        attack: makeParam(0.004),
        release: makeParam(0.14),
        connect() {},
        disconnect() {},
      };
    }
    createBiquadFilter() {
      const node = {
        kind: 'filter',
        type: 'lowpass',
        frequency: makeParam(8000),
        Q: makeParam(0.65),
        disconnected: 0,
        connectedTo: [],
        connect(target) { this.connectedTo.push(target); },
        disconnect() { this.disconnected += 1; },
      };
      createdNodes.filters.push(node);
      return node;
    }
    createStereoPanner() {
      const node = {
        kind: 'panner',
        pan: makeParam(0),
        disconnected: 0,
        connectedTo: [],
        connect(target) { this.connectedTo.push(target); },
        disconnect() { this.disconnected += 1; },
      };
      createdNodes.panners.push(node);
      return node;
    }
    createOscillator() {
      return {
        kind: 'osc',
        type: 'sine',
        frequency: makeParam(0.24),
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
      };
    }
    createBufferSource() {
      const node = {
        kind: 'source',
        buffer: null,
        playbackRate: makeParam(1),
        disconnected: 0,
        connectedTo: [],
        onended: null,
        connect(target) { this.connectedTo.push(target); },
        disconnect() { this.disconnected += 1; },
        start(when, offset, duration) {
          startedShots.push({
            src: node,
            tag: this.buffer && this.buffer.tag,
            when,
            offset,
            duration,
          });
        },
        stop() {},
      };
      createdNodes.sources.push(node);
      return node;
    }
  }

  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  try {
    globalThis.window = {
      AudioContext: MockAudioContext,
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    };
    globalThis.document = { hidden: false };

    const engine = createSoundEngine({
      bankBase64: bank,
      enabled: true,
      volume: 0.75,
      profile: 'focused',
      completionChime: true,
    });
    engine.unlock();
    await new Promise((r) => setTimeout(r, 25));

    assert.equal(engine.getStats().profile, 'focused');
    assert.equal(engine.getStats().completionChime, true);

    // In 'focused' profile, high-frequency UI chatter & effort scrub are suppressed
    engine.playTap();
    engine.playOpen();
    engine.playClose();
    engine.playToggle(true);
    engine.playSliderTick(0.4);
    engine.playEffortScrub(0.9);
    assert.equal(startedShots.length, 0, 'Focused profile must suppress UI chatter and effort scrub cues');

    // Volume preview tick still works calmly in 'focused' profile
    engine.playSliderTick(0.65, { preview: true });
    assert.equal(startedShots.length, 1, 'Volume preview tick must still provide feedback in focused profile');

    // Effort step cues, message send, and scene switch stay active in 'focused' profile
    engine.playEffortStep('high', 'medium');
    engine.playMessageSend();
    engine.playSceneSwitch('dragon');
    assert.equal(startedShots.length, 4, 'Focused profile must keep effort/send/scene cues active');
    assert.equal(startedShots[2].tag, 'message-send', 'playMessageSend must play dedicated message-send clip');

    // Switching to 'full' re-enables Atelier popover & scrub cues
    engine.setProfile('full');
    assert.equal(engine.getStats().profile, 'full');
    engine.playTap();
    engine.playOpen();
    engine.playClose();
    engine.playToggle(false);
    engine.playEffortScrub(0.6);
    assert.equal(startedShots.length, 9, 'Full profile must play optional Atelier popover & scrub cues');

    // Node disconnect check on onended: playSceneSwitch('dragon') creates src + biquad filter + gain
    const sceneShot = startedShots[3];
    assert.ok(sceneShot && sceneShot.tag === 'astral-portal' && typeof sceneShot.src.onended === 'function');
    const filterBefore = createdNodes.filters.reduce((acc, n) => acc + n.disconnected, 0);
    const gainBefore = createdNodes.gains.reduce((acc, n) => acc + n.disconnected, 0);
    sceneShot.src.onended();
    assert.equal(sceneShot.src.disconnected, 1, 'Source node must disconnect on onended');
    assert.ok(
      createdNodes.filters.reduce((acc, n) => acc + n.disconnected, 0) > filterBefore,
      'Filter node must disconnect on onended'
    );
    assert.ok(
      createdNodes.gains.reduce((acc, n) => acc + n.disconnected, 0) > gainBefore,
      'Gain node must disconnect on onended'
    );

    // Background tab (document.hidden === true): normal cues stay silent, completion/approval chimes STILL play!
    globalThis.document.hidden = true;
    const countBeforeHidden = startedShots.length;
    engine.playTap();
    engine.playEffortStep('xhigh', 'high');
    assert.equal(startedShots.length, countBeforeHidden, 'Normal cues must stay muted while document.hidden === true');

    engine.playTaskComplete();
    assert.equal(startedShots.length, countBeforeHidden + 1, 'playTaskComplete must play dedicated task-complete clip even when document.hidden === true');
    assert.deepEqual(
      startedShots.slice(countBeforeHidden).map((s) => s.tag),
      ['task-complete']
    );
    // Debounce (<2400ms) prevents double-fire
    engine.playTaskComplete();
    assert.equal(startedShots.length, countBeforeHidden + 1, 'playTaskComplete must debounce rapid duplicate calls');

    const countBeforeApproval = startedShots.length;
    engine.playApprovalNeeded();
    assert.equal(startedShots.length, countBeforeApproval + 1, 'playApprovalNeeded must play a single calm chime even when document.hidden === true');
    assert.deepEqual(
      startedShots.slice(countBeforeApproval).map((s) => s.tag),
      ['effort-2-liquid']
    );
    // Debounce (<2400ms) prevents double-fire
    engine.playApprovalNeeded();
    assert.equal(startedShots.length, countBeforeApproval + 1, 'playApprovalNeeded must debounce rapid duplicate calls');

    // Disabling completionChime suppresses chimes cleanly (even after waiting past debounce via fresh engine)
    const quietChimeEngine = createSoundEngine({
      bankBase64: bank,
      enabled: true,
      volume: 0.8,
      profile: 'full',
      completionChime: false,
    });
    quietChimeEngine.unlock();
    await new Promise((r) => setTimeout(r, 20));
    const countBeforeQuiet = startedShots.length;
    quietChimeEngine.playTaskComplete();
    quietChimeEngine.playApprovalNeeded();
    assert.equal(startedShots.length, countBeforeQuiet, 'completionChime: false must suppress both background chimes');
    assert.equal(quietChimeEngine.getStats().completionChime, false);

    quietChimeEngine.destroy();
    engine.destroy();
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }
});

/* -------------------------------------------------------------------------- */
/* 11. Precompiled bundle template parity, $ safety & full Zen/Busy teardown  */
/* -------------------------------------------------------------------------- */

test('bundle-builder v5: createBundleTemplate matches buildInjectBundle byte-for-byte, is $-safe, and DESTROY_EXPRESSION cleans Zen/busy/effort state', () => {
  const template = createBundleTemplate({ rootDir: ROOT_DIR });
  assert.ok(Object.isFrozen(template));
  assert.equal(template.rootDir, ROOT_DIR);
  assert.equal(template.version, ATELIER_VERSION);
  assert.equal(typeof template.render, 'function');

  const configs = [
    { asciiScene: 'milkyway', soundProfile: 'full', completionChime: true, thinkingPulse: true },
    { asciiScene: 'dragon', asciiOpacity: 0.72, soundProfile: 'focused', completionChime: false, thinkingPulse: false },
    { asciiScene: 'off', effortLevel: 'xhigh', reducedMotion: true },
  ];

  for (const cfg of configs) {
    const fromTemplate = template.render(cfg);
    const fromBuilder = buildInjectBundle({ rootDir: ROOT_DIR, config: cfg });
    assert.equal(fromTemplate, fromBuilder, `Template render must match buildInjectBundle for scene=${cfg.asciiScene}`);
    assert.doesNotThrow(() => new vm.Script(fromTemplate, { filename: `template-${cfg.asciiScene}.js` }));
  }

  // Special '$' replacement tokens inside config/unknown fields never corrupt template output
  const dollarSafe = template.render({
    asciiScene: 'beach',
    soundProfile: 'focused',
    unknownDollarTrap: "$& $$ $' $` $1",
  });
  assert.doesNotThrow(() => new vm.Script(dollarSafe, { filename: 'template-dollar-safe.js' }));
  assert.ok(dollarSafe.includes('"soundProfile":"focused"'));
  assert.equal(dollarSafe.includes('__AG_ATELIER_INITIAL_CONFIG_JSON_SLOT__'), false);

  // Runtime bundle exposes new features and controls
  assert.ok(dollarSafe.includes('Still mode'));
  assert.ok(dollarSafe.includes('Completion chime'));
  assert.ok(dollarSafe.includes('Thinking pulse'));
  assert.ok(dollarSafe.includes('Alt+Shift+A'));
  assert.ok(dollarSafe.includes('Alt+Shift+Z'));
  assert.ok(dollarSafe.includes('detectAgentDomState'));
  assert.ok(dollarSafe.includes('diagnose'));
  assert.ok(dollarSafe.includes('toggleZen'));

  // DESTROY_EXPRESSION must clean data-ag-zen, data-ag-agent-busy, data-ag-effort, .at-zen-toast & zen-hidden nodes
  const removedAttrs = [];
  let toastRemoved = false;
  const mockZenHidden = {
    hidden: true,
    attrs: new Map([['data-ag-zen-hidden', '1']]),
    style: {
      display: 'none',
      removeProperty(prop) {
        if (prop === 'display') this.display = '';
      },
    },
    getAttribute(k) { return this.attrs.get(k) ?? null; },
    removeAttribute(k) { this.attrs.delete(k); },
  };
  const sandbox = {
    window: { __agAtelier: { destroy() {} } },
    document: {
      getElementById: () => null,
      querySelectorAll(sel) {
        if (sel.includes('.at-zen-toast')) {
          return [{ remove() { toastRemoved = true; } }];
        }
        if (sel.includes('data-ag-zen-hidden')) {
          return [mockZenHidden];
        }
        return [];
      },
      documentElement: {
        removeAttribute(attr) { removedAttrs.push(attr); },
      },
    },
  };
  const res = vm.runInNewContext(DESTROY_EXPRESSION, sandbox);
  assert.equal(res?.reverted, true);
  assert.equal(toastRemoved, true);
  assert.equal(mockZenHidden.hidden, false);
  assert.equal(mockZenHidden.style.display, '');
  assert.equal(mockZenHidden.attrs.has('data-ag-zen-hidden'), false);
  assert.ok(removedAttrs.includes('data-ag-zen'));
  assert.ok(removedAttrs.includes('data-ag-agent-busy'));
  assert.ok(removedAttrs.includes('data-ag-effort'));
});

/* -------------------------------------------------------------------------- */
/* 12. Pure-DOM Agent Lifecycle Detection (detectAgentDomState)               */
/* -------------------------------------------------------------------------- */

test('selectors v5: detectAgentDomState detects visible busy/approval cues and ignores hidden, zero-rect, disabled, and Atelier-owned elements', () => {
  assert.equal(REQUIRED_SELECTOR_KEYS.length, 16, 'REQUIRED_SELECTOR_KEYS contract must remain 16 keys');
  assert.ok(Object.isFrozen(AGENT_LIFECYCLE_SELECTORS));
  for (const key of ['stopGeneratingButton', 'workingIndicator', 'approvalAction']) {
    assert.ok(Array.isArray(AGENT_LIFECYCLE_SELECTORS[key]) && AGENT_LIFECYCLE_SELECTORS[key].length >= 2);
    assert.equal(HOST_SELECTORS[key], AGENT_LIFECYCLE_SELECTORS[key]);
  }

  function makeEl({
    selectorMatches = [],
    visible = true,
    hidden = false,
    disabled = false,
    ariaHidden = null,
    atelierOwned = false,
    rect = { width: 28, height: 28 },
    offsetParent = {},
    style = {},
  } = {}) {
    const attrs = new Map();
    if (ariaHidden !== null) attrs.set('aria-hidden', ariaHidden);
    if (atelierOwned) attrs.set('data-ag-atelier-owned', '1');
    return {
      isConnected: true,
      hidden,
      disabled,
      offsetParent: visible ? offsetParent : null,
      style,
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      closest(sel) {
        if (atelierOwned && sel.includes('data-ag-atelier-owned')) return this;
        if ((hidden || ariaHidden === 'true') && sel.includes('hidden')) return this;
        return null;
      },
      getBoundingClientRect() { return visible ? rect : { width: 0, height: 0 }; },
      matches(sel) { return selectorMatches.includes(sel); },
    };
  }

  function makeScopeDoc(nodesBySelector) {
    const convView = {
      contains: () => false,
      matches: () => false,
      querySelectorAll(sel) {
        return nodesBySelector[sel] || [];
      },
    };
    return {
      querySelector(sel) {
        if (sel === HOST_SELECTORS.conversationView[0]) return convView;
        return null;
      },
      querySelectorAll() {
        return [];
      },
    };
  }

  // Null / empty doc degrades cleanly
  assert.deepEqual(detectAgentDomState(null), { busy: false, awaitingApproval: false });
  assert.deepEqual(detectAgentDomState(makeScopeDoc({})), { busy: false, awaitingApproval: false });

  // Hidden, disabled, zero-rect, display:none, and Atelier-owned nodes MUST NOT trigger busy/approval
  const ignoredNodes = [
    makeEl({ hidden: true }),
    makeEl({ disabled: true }),
    makeEl({ ariaHidden: 'true' }),
    makeEl({ style: { display: 'none' } }),
    makeEl({ rect: { width: 0, height: 0 } }),
    makeEl({ offsetParent: null }),
    makeEl({ atelierOwned: true }),
  ];
  assert.deepEqual(
    detectAgentDomState(
      makeScopeDoc({
        '[data-testid="stop-button"]': ignoredNodes,
        '[data-testid="confirm-command-button"]': ignoredNodes,
      })
    ),
    { busy: false, awaitingApproval: false }
  );

  // Visible stop button -> busy: true
  assert.deepEqual(
    detectAgentDomState(makeScopeDoc({ '[data-testid="stop-button"]': [makeEl()] })),
    { busy: true, awaitingApproval: false }
  );

  // Visible working indicator -> busy: true
  assert.deepEqual(
    detectAgentDomState(makeScopeDoc({ '[aria-busy="true"]': [makeEl()] })),
    { busy: true, awaitingApproval: false }
  );

  // Visible approval button -> awaitingApproval: true
  assert.deepEqual(
    detectAgentDomState(makeScopeDoc({ '[data-testid="confirm-command-button"]': [makeEl()] })),
    { busy: false, awaitingApproval: true }
  );

  // Both visible -> busy: true, awaitingApproval: true
  assert.deepEqual(
    detectAgentDomState(
      makeScopeDoc({
        '[data-testid="composer-stop-button"]': [makeEl()],
        '[data-testid="allow-button"]': [makeEl()],
      })
    ),
    { busy: true, awaitingApproval: true }
  );

  // Regression (Antigravity v2.39 idle false positives):
  // 1. Selector tiers must exclude bare permission substring and subagent-stop buttons
  assert.equal(
    AGENT_LIFECYCLE_SELECTORS.approvalAction.includes('[data-testid*="permission" i]'),
    false,
    'approvalAction must not include broad [data-testid*="permission" i] selector'
  );
  assert.ok(
    AGENT_LIFECYCLE_SELECTORS.stopGeneratingButton.includes('[data-testid="input-cancel-button"]'),
    'stopGeneratingButton must include live Antigravity input-cancel-button primary tier'
  );
  assert.ok(
    AGENT_LIFECYCLE_SELECTORS.stopGeneratingButton.includes('.agy-stop-button'),
    'stopGeneratingButton must include live Antigravity .agy-stop-button tier'
  );
  assert.ok(
    AGENT_LIFECYCLE_SELECTORS.stopGeneratingButton.some(
      (s) => s.includes('not([data-testid="subagent-stop"])') && s.includes('Subagent')
    ),
    'stopGeneratingButton aria-label/title tiers must exclude subagent-stop'
  );

  function makeAttrEl({ attrs = {}, closestMatches = [] } = {}) {
    const map = new Map(Object.entries(attrs));
    return {
      isConnected: true,
      hidden: false,
      disabled: false,
      offsetParent: {},
      style: {},
      getAttribute(k) { return map.has(k) ? map.get(k) : null; },
      closest(sel) {
        return closestMatches.some((token) => sel.includes(token)) ? this : null;
      },
      getBoundingClientRect() { return { width: 32, height: 28 }; },
      matches() { return false; },
    };
  }

  // 2. Permanent composer footer permissions-selector-trigger must NEVER trigger awaitingApproval
  const permissionsTrigger = makeAttrEl({
    attrs: {
      'data-testid': 'permissions-selector-trigger',
      'aria-haspopup': 'menu',
      'aria-label': 'Agent permissions preset selector, current: Turbo',
    },
    closestMatches: ['.agy-composer-footer'],
  });
  const approvalPresetInFooter = makeAttrEl({
    attrs: {
      'data-testid': 'approval-mode-button',
      'aria-label': 'Approval preset',
    },
    closestMatches: ['composer-footer'],
  });
  assert.deepEqual(
    detectAgentDomState(
      makeScopeDoc({
        '[data-testid="allow-button"]': [permissionsTrigger, approvalPresetInFooter],
      })
    ),
    { busy: false, awaitingApproval: false },
    'Composer permissions-selector-trigger and footer/preset buttons must not trigger awaitingApproval'
  );

  // 3. Subagent stop buttons inside subagent-node (or labeled Stop Subagent) must NEVER trigger busy
  const subagentStopByTestId = makeAttrEl({
    attrs: {
      'data-testid': 'subagent-stop',
      'aria-label': 'Stop Subagent',
    },
    closestMatches: ['subagent-node'],
  });
  const subagentStopByAncestor = makeAttrEl({
    attrs: {
      'aria-label': 'Stop',
    },
    closestMatches: ['subagent-node'],
  });
  assert.deepEqual(
    detectAgentDomState(
      makeScopeDoc({
        '[data-testid="stop-button"]': [subagentStopByTestId, subagentStopByAncestor],
      })
    ),
    { busy: false, awaitingApproval: false },
    'subagent-stop and buttons inside subagent-node must not trigger busy'
  );

  // 4. Hover-only ancestor with computed opacity: 0 must not trigger busy or awaitingApproval
  const prevElement = globalThis.Element;
  const prevGetComputedStyle = globalThis.getComputedStyle;
  try {
    class MockElement {}
    const hiddenParent = new MockElement();
    hiddenParent.parentElement = null;
    const hoverChild = new MockElement();
    hoverChild.isConnected = true;
    hoverChild.hidden = false;
    hoverChild.disabled = false;
    hoverChild.offsetParent = {};
    hoverChild.style = {};
    hoverChild.parentElement = hiddenParent;
    hoverChild.getAttribute = () => null;
    hoverChild.closest = () => null;
    hoverChild.getBoundingClientRect = () => ({ width: 24, height: 24 });
    hoverChild.matches = () => false;

    globalThis.Element = MockElement;
    globalThis.getComputedStyle = (node) =>
      node === hiddenParent
        ? { display: 'flex', visibility: 'visible', opacity: '0', position: 'relative' }
        : { display: 'inline-flex', visibility: 'visible', opacity: '1', position: 'relative' };

    assert.deepEqual(
      detectAgentDomState(
        makeScopeDoc({
          '[data-testid="stop-button"]': [hoverChild],
          '[data-testid="confirm-command-button"]': [hoverChild],
        })
      ),
      { busy: false, awaitingApproval: false },
      'Elements inside opacity:0 hover-only ancestors must be treated as invisible'
    );
  } finally {
    if (prevElement === undefined) delete globalThis.Element;
    else globalThis.Element = prevElement;
    if (prevGetComputedStyle === undefined) delete globalThis.getComputedStyle;
    else globalThis.getComputedStyle = prevGetComputedStyle;
  }
});

/* -------------------------------------------------------------------------- */
/* 13. Watcher restart, log rotation, OneDrive/nested shortcuts & --doctor    */
/* -------------------------------------------------------------------------- */

test('daemon & infra v5: bounded watch log rotation (>256 KB), OneDrive + nested Start Menu shortcuts, watcher restartIfRunning, --doctor & Setup /api/doctor', async () => {
  assert.equal(MAX_WATCH_LOG_BYTES, 262144);
  assert.equal(WATCH_LOG_KEEP_BYTES, 65536);
  assert.equal(parseInstallArgs(['--doctor', '--json']).mode, 'doctor');
  assert.equal(parseInstallArgs(['--doctor', '--json']).json, true);

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ag-atelier-v5-infra-'));
  const lockFilePath = path.join(tmpDir, '.gemini', 'config', 'watch.lock.json');
  const watchLogPath = path.join(tmpDir, '.gemini', 'config', 'watch.log');
  const configPath = path.join(tmpDir, '.gemini', 'config', 'antigravity-atelier.json');
  const pluginDir = path.join(tmpDir, '.gemini', 'config', 'plugins', 'antigravity-atelier');

  try {
    // 1. Bounded watch log rotation: small file unchanged; >256 KB file trims cleanly to <=64 KB on newline boundary
    await fs.mkdir(path.dirname(watchLogPath), { recursive: true });
    await fs.writeFile(watchLogPath, '[Atelier] short log line\n', 'utf8');
    const noRotate = await rotateWatchLogIfNeeded(watchLogPath);
    assert.equal(noRotate.rotated, false);

    const lines = [];
    for (let i = 0; i < 4200; i += 1) {
      lines.push(`[Atelier] line-${String(i).padStart(5, '0')} watcher heartbeat tick ok 1234567890abcdef`);
    }
    const bigContent = `${lines.join('\n')}\n`;
    assert.ok(Buffer.byteLength(bigContent, 'utf8') > MAX_WATCH_LOG_BYTES);
    await fs.writeFile(watchLogPath, bigContent, 'utf8');

    const rotated = await rotateWatchLogIfNeeded(watchLogPath);
    assert.equal(rotated.rotated, true);
    assert.ok(rotated.previousSize > MAX_WATCH_LOG_BYTES);
    assert.ok(rotated.newSize <= WATCH_LOG_KEEP_BYTES);
    const trimmed = await fs.readFile(watchLogPath, 'utf8');
    assert.ok(trimmed.startsWith('[Atelier] line-'), 'Rotated log must align cleanly to a line boundary');
    assert.ok(trimmed.includes('line-04199'), 'Rotated log must preserve newest trailing lines');

    // 2. Windows OneDrive Desktop + 2-level nested Start Menu shortcut discovery, deduplication & lossless revert
    const oneDriveDesktop = path.join(tmpDir, 'OneDrive', 'Desktop');
    const corpDesktop = path.join(tmpDir, 'CorpOneDrive', 'Desktop');
    const startPrograms = path.join(tmpDir, 'AppData', 'Roaming', 'Microsoft', 'Windows', 'Start Menu', 'Programs');
    const nestedLevel1 = path.join(startPrograms, 'Google');
    const nestedLevel2 = path.join(nestedLevel1, 'Workspace');
    const startupDir = path.join(startPrograms, 'Startup');

    await Promise.all([
      fs.mkdir(oneDriveDesktop, { recursive: true }),
      fs.mkdir(corpDesktop, { recursive: true }),
      fs.mkdir(nestedLevel2, { recursive: true }),
      fs.mkdir(startupDir, { recursive: true }),
    ]);

    const origLnk = createMockLnkBuffer({ name: 'Antigravity', arguments: null });
    const lnkOneDrive = path.join(oneDriveDesktop, 'Antigravity.lnk');
    const lnkCorp = path.join(corpDesktop, 'Antigravity.lnk');
    const lnkNested1 = path.join(nestedLevel1, 'Antigravity.lnk');
    const lnkNested2 = path.join(nestedLevel2, 'Antigravity.lnk');
    const startupWatcherLnk = path.join(startupDir, STARTUP_SHORTCUT_NAME);

    await Promise.all([
      fs.writeFile(lnkOneDrive, origLnk),
      fs.writeFile(lnkCorp, origLnk),
      fs.writeFile(lnkNested1, origLnk),
      fs.writeFile(lnkNested2, origLnk),
      fs.writeFile(
        startupWatcherLnk,
        createStartupLnkBuffer({
          targetPath: 'C:\\Program Files\\nodejs\\node.exe',
          arguments: '"C:\\test\\start.mjs"',
        })
      ),
    ]);

    const discovered = await discoverAntigravityShortcuts({
      platform: 'win32',
      homeDir: tmpDir,
      env: {
        OneDrive: path.join(tmpDir, 'OneDrive'), // intentionally duplicates homeDir/OneDrive/Desktop
        OneDriveCommercial: path.join(tmpDir, 'CorpOneDrive'),
      },
    });
    assert.equal(discovered.length, 4, `Expected 4 unique shortcuts (OneDrive + Corp + L1 + L2), got ${discovered.length}`);
    const normFound = new Set(discovered.map((p) => path.resolve(p).toLowerCase()));
    for (const expectedPath of [lnkOneDrive, lnkCorp, lnkNested1, lnkNested2]) {
      assert.ok(normFound.has(path.resolve(expectedPath).toLowerCase()), `Missing discovered shortcut ${expectedPath}`);
    }
    assert.equal(
      normFound.has(path.resolve(startupWatcherLnk).toLowerCase()),
      false,
      'Startup watcher shortcut must never be misclassified as an Antigravity shortcut'
    );

    const patched = await patchShortcutsWithDebugFlag({ shortcutPaths: discovered });
    assert.equal(patched.patchedCount, 4);
    const reverted = await revertShortcutsDebugFlag({ shortcutPaths: discovered });
    assert.equal(reverted.revertedCount, 4);
    for (const p of discovered) {
      assert.equal(Buffer.compare(await fs.readFile(p), origLnk), 0);
    }

    // 3. Watcher restartIfRunning: dry-run check + real isolated background restart
    await fs.writeFile(lockFilePath, JSON.stringify({ pid: process.pid }), 'utf8');
    const dryRestart = await startAtelierWatcher({
      homeDir: tmpDir,
      lockFilePath,
      watchLogPath,
      configPath,
      restartIfRunning: true,
      dryRun: true,
    });
    assert.equal(dryRestart.ok, true);
    assert.equal(dryRestart.dryRun, true);
    assert.equal(dryRestart.alreadyRunning, true);
    assert.equal(dryRestart.wouldRestart, true);
    assert.equal(dryRestart.previousPid, process.pid);
    await fs.rm(lockFilePath, { force: true });

    const firstStart = await startAtelierWatcher({
      rootDir: ROOT_DIR,
      homeDir: tmpDir,
      lockFilePath,
      watchLogPath,
      configPath,
      mode: 'background',
    });
    assert.equal(firstStart.ok, true);
    assert.equal(firstStart.started, true);
    assert.ok(Number.isInteger(firstStart.pid) && firstStart.pid > 0);

    // Without restartIfRunning, second call is idempotent
    const sameStart = await startAtelierWatcher({
      rootDir: ROOT_DIR,
      homeDir: tmpDir,
      lockFilePath,
      watchLogPath,
      configPath,
      mode: 'background',
    });
    assert.equal(sameStart.alreadyRunning, true);
    assert.equal(sameStart.restarted, false);
    assert.equal(sameStart.pid, firstStart.pid);

    // With restartIfRunning: true, stops old PID and spawns a fresh watcher PID
    const restarted = await startAtelierWatcher({
      rootDir: ROOT_DIR,
      homeDir: tmpDir,
      lockFilePath,
      watchLogPath,
      configPath,
      mode: 'background',
      restartIfRunning: true,
    });
    assert.equal(restarted.ok, true);
    assert.equal(restarted.started, true);
    assert.equal(restarted.restarted, true);
    assert.equal(restarted.previousPid, firstStart.pid);
    assert.notEqual(restarted.pid, firstStart.pid);

    const stopRes = await stopAtelierWatcher({ homeDir: tmpDir, lockFilePath });
    assert.equal(stopRes.ok, true);
    assert.equal(stopRes.stopped, true);

    // 4. --doctor diagnostics (corrupt config -> ok: false; clean install -> ok: true) + Setup GET /api/doctor
    await fs.writeFile(configPath, '{ invalid json', 'utf8');
    const badDoc = await runDoctorDiagnostics({
      homeDir: tmpDir,
      configPath,
      pluginDir,
      lockFilePath,
      watchLogPath,
      shortcutPaths: [],
      skipCdp: true,
    });
    assert.equal(badDoc.ok, false);
    assert.equal(badDoc.config.valid, false);
    assert.equal(badDoc.checks.find((c) => c.id === 'config')?.status, 'fail');

    await saveConfig({ asciiScene: 'dragon', soundProfile: 'focused' }, configPath);
    await installAtelier({
      homeDir: tmpDir,
      configPath,
      pluginDir,
      patchShortcuts: false,
      enableStartup: false,
      injectIfLive: false,
      startWatcher: false,
    });

    const goodDoc = await runDoctorDiagnostics({
      homeDir: tmpDir,
      configPath,
      pluginDir,
      lockFilePath,
      watchLogPath,
      shortcutPaths: [],
      skipCdp: true,
    });
    assert.equal(goodDoc.ok, true);
    assert.equal(goodDoc.plugin.installed, true);
    assert.equal(goodDoc.plugin.versionMatch, true);
    assert.equal(goodDoc.config.valid, true);
    assert.equal(goodDoc.config.config.soundProfile, 'focused');
    for (const id of ['plugin', 'config', 'watcher', 'integration', 'cdp', 'runtime']) {
      assert.ok(goodDoc.checks.some((c) => c.id === id), `Doctor report missing check "${id}"`);
    }

    const { server, url } = await startSetupServer({
      port: 0,
      homeDir: tmpDir,
      configPath,
      pluginDir,
      lockFilePath,
      watchLogPath,
      shortcutPaths: [],
      skipCdp: true,
      openBrowser: false,
    });
    try {
      const html = await (await fetch(url)).text();
      assert.ok(html.includes('Run diagnostics'), 'Setup UI should include Run diagnostics button');
      assert.ok(html.includes('Linux launch integration'), 'Setup UI should include Linux platform copy');

      const docRes = await fetch(`${url}api/doctor`);
      assert.equal(docRes.status, 200);
      const docJson = await docRes.json();
      assert.equal(docJson.ok, true);
      assert.equal(docJson.doctor.ok, true);
      assert.equal(docJson.doctor.plugin.versionMatch, true);
      assert.ok(Array.isArray(docJson.doctor.checks) && docJson.doctor.checks.length >= 6);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    await stopAtelierWatcher({ homeDir: tmpDir, lockFilePath }).catch(() => {});
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

/* -------------------------------------------------------------------------- */
/* 14. CSS integrity: Off-scene zero blur, Thinking Pulse & Zen toast rules   */
/* -------------------------------------------------------------------------- */

test('styles v5: Off scene disables all 6 backdrop-filter tokens, and Thinking Pulse + Zen toast CSS survive compactCss', async () => {
  const tokensCss = await fs.readFile(path.join(ROOT_DIR, 'src/styles/tokens.css'), 'utf8');
  const enhancerCss = await fs.readFile(path.join(ROOT_DIR, 'src/styles/enhancer.css'), 'utf8');
  const motionCss = await fs.readFile(path.join(ROOT_DIR, 'src/styles/motion.css'), 'utf8');

  // Extract [data-ag-atelier="1"][data-ag-scene="off"] block and assert all 6 backdrop-filter tokens are `none`
  const offMatch = tokensCss.match(/\[data-ag-atelier="1"\]\[data-ag-scene="off"\]\s*\{([\s\S]*?)\n\}/);
  assert.ok(offMatch, 'Expected [data-ag-atelier="1"][data-ag-scene="off"] block in tokens.css');
  const offBlock = offMatch[1];
  for (const token of [
    '--at-glass-filter',
    '--at-glass-filter-chrome',
    '--at-glass-filter-popover',
    '--at-glass-filter-code',
    '--at-msg-box-filter',
    '--at-msg-box-toolbar-filter',
  ]) {
    const re = new RegExp(`${token}\\s*:\\s*none\\s*;`);
    assert.ok(re.test(offBlock), `Expected ${token}: none; inside Off scene token block`);
  }

  // Thinking Pulse keyframes/rules & Zen toast rules survive compactCss intact
  const compactEnhancer = compactCss(enhancerCss);
  const compactMotion = compactCss(motionCss);

  assert.ok(
    compactMotion.includes('@keyframes at-thinking-breathe{0%,100%{opacity:0.50}50%{opacity:1}}'),
    'Thinking Pulse @keyframes at-thinking-breathe must survive compactCss'
  );
  assert.ok(
    compactMotion.includes('animation:at-thinking-breathe 2.2s ease-in-out infinite'),
    'Thinking Pulse animation rule must survive compactCss'
  );
  assert.ok(
    compactEnhancer.includes('html[data-ag-atelier="1"][data-ag-agent-busy="1"]:not([data-ag-reduced-motion="1"]):not([data-ag-zen="1"]) .surface-composer::after'),
    'Thinking Pulse composer ::after selector must survive compactCss'
  );
  assert.ok(
    compactEnhancer.includes('mask-composite:exclude'),
    'Thinking Pulse specular rim mask-composite:exclude must survive compactCss'
  );
  assert.ok(
    compactEnhancer.includes('html[data-ag-zen="1"] .at-ascii-layer'),
    'Zen hide overlay selector must survive compactCss'
  );
  assert.ok(
    compactEnhancer.includes('[data-ag-atelier-owned="1"].at-zen-toast,[data-ag-zen-toast="1"]{'),
    'Zen status toast selector must survive compactCss'
  );
  assert.ok(
    compactMotion.includes('transition-behavior:allow-discrete'),
    'Separate transition-behavior:allow-discrete declaration must survive compactCss'
  );
});

test('runtime v5: native completion/approval chime suppressor prevents double playback, preserves unrelated media, and restores HTMLMediaElement.prototype.play on destroy', async () => {
  // 1. CDP page-target filter rejects external embedded-browser websites while allowing local host app windows
  assert.equal(
    isEligiblePageTarget({ type: 'page', url: 'https://127.0.0.1:57788/c/abc' }),
    true
  );
  assert.equal(
    isEligiblePageTarget({ type: 'page', url: 'http://localhost:57788/' }),
    true
  );
  assert.equal(
    isEligiblePageTarget({ type: 'page', url: 'file:///Applications/Antigravity.app/index.html' }),
    true
  );
  assert.equal(
    isEligiblePageTarget({ type: 'page', url: 'https://example.com/article' }),
    false,
    'Embedded browser web pages must never be eligible injection targets'
  );

  // 2. Run compiled bundle in an isolated VM with mocked HTMLMediaElement / HTMLAudioElement / PerformanceResourceTiming
  const bundle = buildInjectBundle({
    rootDir: ROOT_DIR,
    config: { soundEffects: true, completionChime: true, soundVolume: 0.7 },
  });

  const nativePlayCalls = [];
  class MockMediaElement {
    constructor(tagName = 'AUDIO', { isConnected = false, src = '', srcObject = null } = {}) {
      this.tagName = tagName;
      this.isConnected = isConnected;
      this.src = src;
      this.currentSrc = src;
      this.srcObject = srcObject;
      this.dispatched = [];
    }
    dispatchEvent(ev) {
      this.dispatched.push(ev?.type || '');
      return true;
    }
  }
  const origPlay = function origPlayImpl() {
    nativePlayCalls.push(this.src || this.tagName);
    return Promise.resolve('native');
  };
  MockMediaElement.prototype.play = origPlay;

  class MockAudioElement extends MockMediaElement {
    constructor(opts) {
      super('AUDIO', opts);
    }
  }

  let perfNow = 1000;
  const resourceEntries = [];
  const noopEl = () => ({
    nodeType: 1,
    tagName: 'DIV',
    style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } },
    dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute() {},
    getAttribute() { return null; },
    hasAttribute() { return false; },
    removeAttribute() {},
    appendChild(c) { return c; },
    insertBefore(c) { return c; },
    remove() {},
    contains() { return false; },
    focus() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
    getContext() { return null; },
    getBoundingClientRect() { return { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 }; },
  });

  const rootEl = noopEl();
  const headEl = noopEl();
  const bodyEl = noopEl();
  const timers = [];
  const docObj = {
    readyState: 'complete',
    hidden: false,
    documentElement: rootEl,
    head: headEl,
    body: bodyEl,
    getElementById() { return null; },
    createElement() { return noopEl(); },
    createElementNS() { return noopEl(); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
  };

  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Object,
    Array,
    Map,
    Set,
    Promise,
    RegExp,
    Number,
    String,
    Boolean,
    Error,
    Uint8Array,
    Event: class MockEvent { constructor(type) { this.type = type; } },
    HTMLMediaElement: MockMediaElement,
    HTMLAudioElement: MockAudioElement,
    performance: {
      now: () => perfNow,
      getEntriesByType: (type) => (type === 'resource' ? resourceEntries.slice() : []),
    },
    document: docObj,
    navigator: { platform: 'Win32', userAgent: 'Windows' },
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame() { return 0; },
    cancelAnimationFrame() {},
    setTimeout(fn) {
      timers.push(fn);
      return timers.length;
    },
    clearTimeout() {},
  };
  sandbox.window = sandbox;
  sandbox.top = sandbox;
  sandbox.globalThis = sandbox;

  vm.runInNewContext(bundle, sandbox);
  assert.notEqual(MockMediaElement.prototype.play, origPlay, 'Bundle should install native chime guard');

  // Case A: Detached blob audio right after antigravityCascadeDone.mp3 resource fetch -> suppressed cleanly
  resourceEntries.push({
    name: 'https://127.0.0.1:57788/antigravityCascadeDone.mp3',
    startTime: 960,
    responseEnd: 990,
  });
  const hostChimeAudio = new MockAudioElement({ isConnected: false, src: 'blob:https://127.0.0.1:57788/done-1' });
  await hostChimeAudio.play();
  assert.equal(nativePlayCalls.length, 0, 'Duplicate host CascadeDone chime must be suppressed');
  while (timers.length > 0) timers.shift()();
  assert.ok(hostChimeAudio.dispatched.includes('ended'), 'Suppressed audio must dispatch ended so host revokes blob URL');

  // Case B: Unrelated connected audio, video, and stale blob audio (voice preview) MUST pass through untouched
  perfNow = 10000;
  const connectedAudio = new MockAudioElement({ isConnected: true, src: 'blob:https://127.0.0.1:57788/voice-preview' });
  const videoEl = new MockMediaElement('VIDEO', { isConnected: false, src: 'blob:https://127.0.0.1:57788/clip' });
  const voicePreviewBlob = new MockAudioElement({ isConnected: false, src: 'blob:https://127.0.0.1:57788/voice-1' });
  await connectedAudio.play();
  await videoEl.play();
  await voicePreviewBlob.play();
  assert.equal(nativePlayCalls.length, 3, 'Connected audio, video, and unrelated voice previews must play natively');

  // Case C: When completionChime is disabled, native host chime plays untouched
  sandbox.window.__agAtelier.applyConfig({ completionChime: false });
  resourceEntries.push({
    name: 'https://127.0.0.1:57788/antigravityCascadeDone.mp3',
    startTime: 9970,
    responseEnd: 9995,
  });
  const allowedNativeChime = new MockAudioElement({ isConnected: false, src: 'blob:https://127.0.0.1:57788/done-2' });
  await allowedNativeChime.play();
  assert.equal(nativePlayCalls.length, 4, 'When Atelier completionChime is off, stock Antigravity chime must play');

  // Case D: destroy() restores original HTMLMediaElement.prototype.play reference bit-for-bit
  sandbox.window.__agAtelier.destroy();
  assert.equal(MockMediaElement.prototype.play, origPlay, 'destroy() must restore original HTMLMediaElement.prototype.play');
});

test('runtime v6: chat/project switches suppress phantom chimes, synthetic clicks are ignored, UI cues debounce duplicates, and side-question stop buttons are excluded', async () => {
  // 1. Selector contract excludes side-question-tab-stop and stop buttons inside historical agent responses
  assert.ok(
    AGENT_LIFECYCLE_SELECTORS.stopGeneratingButton.some(
      (s) => s.includes('not([data-testid="side-question-tab-stop"])') && s.includes('Side Question')
    ),
    'stopGeneratingButton aria-label/title tiers must exclude side-question-tab-stop'
  );

  const makeVisibleEl = (attrs = {}, closestMatch = null) => ({
    hidden: false,
    disabled: false,
    isConnected: true,
    offsetParent: {},
    style: {},
    getAttribute: (k) => (Object.hasOwn(attrs, k) ? attrs[k] : null),
    closest: (sel) => (typeof closestMatch === 'function' ? closestMatch(sel) : null),
    getBoundingClientRect: () => ({ width: 28, height: 28 }),
  });

  const sideQuestionStop = makeVisibleEl({
    'data-testid': 'side-question-tab-stop',
    'aria-label': 'Stop Side Question',
  });
  const historicalStop = makeVisibleEl(
    { 'aria-label': 'Stop timer' },
    (sel) => (sel.includes('agent-response') ? {} : null)
  );
  const scopeWithNoise = {
    matches: () => false,
    querySelectorAll: (sel) => {
      if (sel.includes('aria-label*="Stop"')) {
        return [sideQuestionStop, historicalStop];
      }
      return [];
    },
  };
  const noiseDoc = {
    querySelector: (sel) => (sel === '[data-testid="main-content-body"]' ? scopeWithNoise : null),
    querySelectorAll: () => [],
  };
  assert.deepEqual(
    detectAgentDomState(noiseDoc),
    { busy: false, awaitingApproval: false },
    'Side-question stop and historical message stop buttons must never trigger agentBusy'
  );

  // 2. Sound engine debounces rapid duplicate tap/open/close/toggle calls
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevAtob = globalThis.atob;
  const rapidShots = [];
  class MockRapidAudioContext {
    constructor() {
      this.currentTime = 0;
      this.state = 'running';
      this.destination = {};
    }
    resume() { return Promise.resolve(); }
    close() { return Promise.resolve(); }
    createGain() {
      return {
        gain: { setValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
        disconnect() {},
      };
    }
    createBufferSource() {
      const src = {
        buffer: null,
        playbackRate: { setValueAtTime() {} },
        connect() {},
        disconnect() {},
        start() { rapidShots.push(src.buffer?.tag || 'unknown'); },
        stop() {},
      };
      return src;
    }
    decodeAudioData(ab) {
      const tag = Buffer.from(new Uint8Array(ab)).toString('utf8');
      return Promise.resolve({ duration: 0.4, tag });
    }
  }
  try {
    globalThis.window = { AudioContext: MockRapidAudioContext, setTimeout, clearTimeout };
    globalThis.document = { hidden: false };
    globalThis.atob = (s) => Buffer.from(s, 'base64').toString('binary');
    const mockBank = {};
    for (const id of SOUND_IDS) {
      mockBank[id] = Buffer.from(id, 'utf8').toString('base64');
    }
    const eng = createSoundEngine({ bankBase64: mockBank, enabled: true, volume: 0.8, profile: 'full' });
    eng.unlock();
    await new Promise((r) => setTimeout(r, 20));
    eng.playTap();
    eng.playTap();
    eng.playOpen();
    eng.playOpen();
    eng.playClose();
    eng.playClose();
    eng.playToggle(true);
    eng.playToggle(true);
    assert.deepEqual(
      rapidShots,
      ['astral-tap', 'astral-open', 'astral-close', 'astral-toggle-on'],
      'Rapid duplicate tap/open/close/toggle calls must each play only once'
    );
    eng.destroy();
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.atob = prevAtob;
  }

  // 3. Compiled bundle VM test: conversation/project switches suppress phantom chimes & synthetic clicks are ignored
  const bundle = buildInjectBundle({
    rootDir: ROOT_DIR,
    config: { soundEffects: true, soundProfile: 'full', completionChime: true, soundVolume: 0.8 },
  });

  let mockNowMs = 10000;
  class MockDate extends Date {
    static now() {
      return mockNowMs;
    }
  }

  const playedClips = [];
  class MockVmAudioContext {
    constructor() {
      this.currentTime = 0;
      this.state = 'running';
      this.destination = {};
    }
    resume() { return Promise.resolve(); }
    close() { return Promise.resolve(); }
    createGain() {
      return {
        gain: { setValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
        disconnect() {},
      };
    }
    createBiquadFilter() {
      return { type: 'lowpass', frequency: { setValueAtTime() {} }, Q: { setValueAtTime() {} }, connect() {}, disconnect() {} };
    }
    createBufferSource() {
      const src = {
        buffer: null,
        playbackRate: { setValueAtTime() {} },
        connect() {},
        disconnect() {},
        start() { playedClips.push(src.buffer?.tag || 'clip'); },
        stop() {},
      };
      return src;
    }
    decodeAudioData(ab) {
      // Tag by byte length to distinguish task-complete / astral-tap / astral-open / message-send
      return Promise.resolve({ duration: 0.6, tag: `len:${ab.byteLength}` });
    }
  }

  // Build clip byte-length lookup from the actual bundled bank so we assert exact clips
  const realBank = loadBundledSoundBank(ROOT_DIR);
  const tagForClip = (id) => `len:${Buffer.from(realBank[id], 'base64').byteLength}`;

  let currentPathname = '/c/chat-a';
  let currentSearch = '';
  let currentCascadeId = 'chat-a';
  let isBusyDom = true;
  let isApprovalDom = false;

  const docListeners = new Map();
  const winListeners = new Map();
  const navListeners = new Map();
  const addToMap = (m, ev, fn) => {
    if (!m.has(ev)) m.set(ev, new Set());
    m.get(ev).add(fn);
  };
  const removeFromMap = (m, ev, fn) => {
    if (m.has(ev)) m.get(ev).delete(fn);
  };

  let mutationCallback = null;
  class MockMutationObserver {
    constructor(cb) {
      mutationCallback = cb;
    }
    observe() {}
    disconnect() {
      mutationCallback = null;
    }
  }

  const rootAttrs = new Map();
  const makeNoopEl = (extra = {}) => ({
    nodeType: 1,
    tagName: 'DIV',
    isConnected: true,
    offsetParent: {},
    style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } },
    dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute(k, v) { if (this._attrs) this._attrs.set(k, String(v)); },
    getAttribute(k) { return this._attrs && this._attrs.has(k) ? this._attrs.get(k) : null; },
    hasAttribute(k) { return Boolean(this._attrs && this._attrs.has(k)); },
    removeAttribute(k) { if (this._attrs) this._attrs.delete(k); },
    appendChild(c) { return c; },
    insertBefore(c) { return c; },
    remove() {},
    contains() { return false; },
    closest() { return null; },
    matches() { return false; },
    focus() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
    getContext() { return null; },
    getBoundingClientRect() { return { width: 28, height: 28, top: 0, left: 0, right: 28, bottom: 28 }; },
    ...extra,
  });

  const rootEl = makeNoopEl({ _attrs: rootAttrs });
  const cancelBtnEl = makeNoopEl({ _attrs: new Map([['data-testid', 'input-cancel-button']]) });
  const approveBtnEl = makeNoopEl({ _attrs: new Map([['data-testid', 'confirm-command-button']]) });
  const convViewEl = makeNoopEl({
    getAttribute(k) {
      if (k === 'data-cascade-id') return currentCascadeId;
      return null;
    },
    querySelectorAll(sel) {
      if (isBusyDom && sel.includes('input-cancel-button')) return [cancelBtnEl];
      if (isApprovalDom && sel.includes('confirm-command-button')) return [approveBtnEl];
      return [];
    },
  });

  const scheduledTimers = [];
  const docObj = {
    readyState: 'complete',
    hidden: false,
    documentElement: rootEl,
    head: makeNoopEl(),
    body: makeNoopEl(),
    getElementById() { return null; },
    createElement() { return makeNoopEl(); },
    createElementNS() { return makeNoopEl(); },
    querySelector(sel) {
      if (sel === '[data-testid="conversation-view"]') return convViewEl;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener(ev, fn) { addToMap(docListeners, ev, fn); },
    removeEventListener(ev, fn) { removeFromMap(docListeners, ev, fn); },
  };

  class MockMediaEl { play() { return Promise.resolve(); } }
  const origMediaPlay = MockMediaEl.prototype.play;

  const sandbox = {
    console,
    Date: MockDate,
    Math,
    JSON,
    Object,
    Array,
    Map,
    Set,
    Promise,
    RegExp,
    Number,
    String,
    Boolean,
    Error,
    Uint8Array,
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    AudioContext: MockVmAudioContext,
    MutationObserver: MockMutationObserver,
    HTMLMediaElement: MockMediaEl,
    HTMLAudioElement: class extends MockMediaEl {},
    performance: { now: () => mockNowMs, getEntriesByType: () => [] },
    location: {
      get pathname() { return currentPathname; },
      get search() { return currentSearch; },
      hash: '',
    },
    navigation: {
      addEventListener(ev, fn) { addToMap(navListeners, ev, fn); },
      removeEventListener(ev, fn) { removeFromMap(navListeners, ev, fn); },
    },
    document: docObj,
    navigator: { platform: 'Win32', userAgent: 'Windows' },
    addEventListener(ev, fn) { addToMap(winListeners, ev, fn); },
    removeEventListener(ev, fn) { removeFromMap(winListeners, ev, fn); },
    requestAnimationFrame() { return 0; },
    cancelAnimationFrame() {},
    setTimeout(fn) {
      scheduledTimers.push(fn);
      return scheduledTimers.length;
    },
    clearTimeout() {},
  };
  sandbox.window = sandbox;
  sandbox.top = sandbox;
  sandbox.globalThis = sandbox;

  const flushTimers = async () => {
    let guard = 0;
    while (scheduledTimers.length > 0 && guard < 20) {
      guard += 1;
      const fn = scheduledTimers.shift();
      fn();
    }
    await new Promise((r) => setTimeout(r, 10));
  };

  vm.runInNewContext(bundle, sandbox);

  // Unlock sound bank via trusted pointerdown
  for (const fn of docListeners.get('pointerdown') || []) fn({ isTrusted: true });
  await new Promise((r) => setTimeout(r, 25));

  // Initial state: busy in chat-a
  assert.equal(rootAttrs.get('data-ag-agent-busy'), '1', 'Initial busy chat-a should activate Thinking Pulse');
  assert.equal(playedClips.length, 0);

  // Advance 3s in chat-a, then switch to idle chat-b (via route + cascade-id change)
  mockNowMs += 3000;
  currentPathname = '/c/chat-b';
  currentCascadeId = 'chat-b';
  isBusyDom = false;
  for (const fn of navListeners.get('currententrychange') || []) fn({});
  await flushTimers();

  assert.equal(rootAttrs.has('data-ag-agent-busy'), false, 'Switching to idle chat-b must clear Thinking Pulse immediately');
  assert.equal(playedClips.length, 0, 'Switching away from a busy chat to an idle chat must NOT play task-complete');

  // Switch from idle chat-b into chat-c that already has a visible approval button
  mockNowMs += 2000;
  currentPathname = '/c/chat-c';
  currentCascadeId = 'chat-c';
  isApprovalDom = true;
  if (mutationCallback) mutationCallback([{ type: 'childList', target: convViewEl, addedNodes: [approveBtnEl], removedNodes: [] }]);
  await flushTimers();

  assert.equal(playedClips.length, 0, 'Switching into a chat that already has an approval prompt must NOT play approval chime');

  // Switch projects (/?project=p1 -> /?project=p2) while synthetic clicks fire
  mockNowMs += 2000;
  isApprovalDom = false;
  currentPathname = '/';
  currentSearch = '?project=p2';
  currentCascadeId = '';
  const fakeRow = makeNoopEl({
    tagName: 'A',
    closest(sel) {
      if (sel.includes('conversation-row-sidebar') || sel.includes('a[href')) return fakeRow;
      return null;
    },
  });
  for (const fn of docListeners.get('click') || []) {
    fn({ isTrusted: false, target: fakeRow }); // synthetic click MUST be ignored
  }
  await flushTimers();
  assert.equal(playedClips.length, 0, 'Synthetic programmatic click (isTrusted: false) must never play tap audio');

  // Trusted click on generic sidebar/UI row stays silent (no noisy global click chatter)
  for (const fn of docListeners.get('click') || []) {
    fn({ isTrusted: true, target: fakeRow });
  }
  await flushTimers();
  assert.deepEqual(playedClips, [], 'Generic sidebar/UI clicks must stay silent even in full profile');

  // Trusted click on send button plays message-send once
  const fakeSendBtn = makeNoopEl({
    tagName: 'BUTTON',
    closest(sel) {
      if (sel.includes('send-button')) return fakeSendBtn;
      return null;
    },
  });
  for (const fn of docListeners.get('click') || []) {
    fn({ isTrusted: true, target: fakeSendBtn });
  }
  await flushTimers();
  assert.deepEqual(playedClips, [tagForClip('message-send')], 'Trusted send button click plays message-send once');

  // Genuine completion in the SAME conversation after settle window STILL plays task-complete once
  mockNowMs += 2000;
  currentPathname = '/c/chat-d';
  currentSearch = '';
  currentCascadeId = 'chat-d';
  isBusyDom = true;
  for (const fn of navListeners.get('currententrychange') || []) fn({});
  await flushTimers();
  assert.equal(rootAttrs.get('data-ag-agent-busy'), '1');

  mockNowMs += 2500; // > CONVERSATION_SWITCH_SETTLE_MS (1100) and > MIN_BUSY_FOR_CHIME_MS (1500)
  isBusyDom = false;
  if (mutationCallback) mutationCallback([{ type: 'childList', target: convViewEl, addedNodes: [], removedNodes: [cancelBtnEl] }]);
  await flushTimers();
  assert.equal(
    playedClips.filter((c) => c === tagForClip('task-complete')).length,
    1,
    'Genuine busy->idle completion in the same conversation must still play task-complete once'
  );

  // Toggling Zen or effortSlider: false must NOT tear down native chime suppressor
  sandbox.window.__agAtelier.setZen(true, { silent: true });
  sandbox.window.__agAtelier.setZen(false, { silent: true });
  sandbox.window.__agAtelier.applyConfig({ effortSlider: false });
  assert.notEqual(
    MockMediaEl.prototype.play,
    origMediaPlay,
    'Native chime suppressor must stay installed across Zen / effortSlider toggles until destroy()'
  );

  // destroy() restores native chime suppressor and removes navigation listeners cleanly
  sandbox.window.__agAtelier.destroy();
  assert.equal(MockMediaEl.prototype.play, origMediaPlay);
  assert.equal((navListeners.get('currententrychange') || new Set()).size, 0, 'destroy() must unregister navigation listener');
  assert.equal((winListeners.get('popstate') || new Set()).size, 0, 'destroy() must unregister popstate listener');
  assert.equal((winListeners.get('hashchange') || new Set()).size, 0, 'destroy() must unregister hashchange listener');
});

test('kyoto & crossfade v6: Kyoto Rain warm-dark palette/tokens/shader, sound portal, and 320ms GPU crossfade', async () => {
  // 1. Schema & palette contract for kyoto
  assert.equal(SCENE_CROSSFADE_MS, 320, 'Scene crossfade duration must match --at-dur-mode (320ms)');
  assert.equal(getPaletteForScene('kyoto'), 'kyoto');
  assert.equal(sanitizeConfig({ asciiScene: 'kyoto' }).asciiScene, 'kyoto');
  assert.ok(SCENE_PALETTES.kyoto && Object.isFrozen(SCENE_PALETTES.kyoto));
  assert.equal(SCENE_PALETTES.kyoto.id, 'kyoto');
  assert.equal(getSceneColors('kyoto'), SCENE_PALETTES.kyoto);
  assert.ok(hexLuminance(SCENE_PALETTES.kyoto.canvas) < 0.12, 'Kyoto Rain canvas must be warm low-luminance dark');
  assert.ok(hexLuminance(SCENE_PALETTES.kyoto.text) > 0.80, 'Kyoto Rain ivory parchment text must be high contrast');

  // 2. Compiled bundle contains FRAG_KYOTO, uCrossfade, uPrevFrame, Kyoto Rain label, and warm dark token block
  const kyotoBundle = buildInjectBundle({
    rootDir: ROOT_DIR,
    config: { asciiScene: 'kyoto', effortLevel: 'high' },
  });
  assert.doesNotThrow(() => new vm.Script(kyotoBundle, { filename: 'atelier-bundle-kyoto.js' }));
  assert.ok(kyotoBundle.includes('"asciiScene":"kyoto"'), 'Kyoto bundle should embed kyoto asciiScene');
  assert.ok(kyotoBundle.includes('FRAG_KYOTO'), 'Bundle should include FRAG_KYOTO shader');
  assert.ok(kyotoBundle.includes('uCrossfade') && kyotoBundle.includes('uPrevFrame'), 'Pass 2 should include GPU crossfade uniforms');
  assert.ok(kyotoBundle.includes('Kyoto Rain'), 'Bundle should include Kyoto Rain settings card label');
  assert.match(
    kyotoBundle,
    /data-ag-scene=\\"kyoto\\"[^{]*\{[^}]*color-scheme:\s*dark/,
    'Kyoto token block in compiled bundle should declare color-scheme: dark'
  );

  // 3. FXC anti-unroll invariant: every `for (` loop in FRAG_KYOTO must start from a loopZero()-derived variable
  const asciiSrc = await fs.readFile(path.join(ROOT_DIR, 'src/effects/ascii-canvas.mjs'), 'utf8');
  const kyotoStart = asciiSrc.indexOf('const FRAG_KYOTO = GLSL_COMMON +');
  const postStart = asciiSrc.indexOf('const FRAG_ASCII_POST =');
  assert.ok(kyotoStart > 0 && postStart > kyotoStart);
  const kyotoShader = asciiSrc.slice(kyotoStart, postStart);
  const loopMatches = [...kyotoShader.matchAll(/for\s*\(\s*int\s+\w+\s*=\s*([^;]+);/g)];
  assert.ok(loopMatches.length >= 3, 'Expected multiple procedural loops in FRAG_KYOTO');
  for (const m of loopMatches) {
    assert.ok(
      !/^\d+$/.test(m[1].trim()),
      `FRAG_KYOTO loop initializer "${m[1].trim()}" must use loopZero()-guarded start variable to avoid D3D11 FXC unrolling`
    );
  }
});
