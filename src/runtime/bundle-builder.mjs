/**
 * Antigravity Atelier — Browser Runtime Bundle Compiler
 *
 * Compiles src/styles/{tokens,enhancer,motion}.css and the modular browser ESM
 * runtime (schema, selectors, custom icons, ascii-canvas, effort-slider,
 * settings-popover) into a single self-contained, idempotent IIFE payload.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CONFIG, sanitizeConfig } from '../config/schema.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..', '..');

export const ATELIER_VERSION = '0.4.0';
export const ATELIER_STYLE_ID = 'ag-atelier-styles';
export const ATELIER_BINDING_NAME = '__agAtelierControl';

const STYLE_REL_PATHS = Object.freeze([
  'src/styles/tokens.css',
  'src/styles/enhancer.css',
  'src/styles/motion.css'
]);

const MODULE_SPECS = Object.freeze([
  { id: 'schema', relPath: 'src/config/schema.mjs' },
  { id: 'selectors', relPath: 'src/compat/selectors.mjs' },
  { id: 'icons', relPath: 'src/ui/icons.mjs' },
  { id: 'soundEngine', relPath: 'src/effects/sound-engine.mjs' },
  { id: 'asciiCanvas', relPath: 'src/effects/ascii-canvas.mjs' },
  { id: 'effortSlider', relPath: 'src/effects/effort-slider.mjs' },
  { id: 'settingsPopover', relPath: 'src/ui/settings-popover.mjs' }
]);

const SOUND_BANK_IDS = Object.freeze([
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

/**
 * Loads the offline CC0 sound bank WebM/Opus assets as base64 strings so the
 * injected runtime decodes real studio audio with zero network calls.
 * @param {string} rootDir
 * @returns {Record<string, string>}
 */
export function loadBundledSoundBank(rootDir = DEFAULT_ROOT_DIR) {
  const bankDir = path.join(rootDir, 'assets', 'sounds');
  const map = Object.create(null);
  if (!fs.existsSync(bankDir)) return map;
  for (const id of SOUND_BANK_IDS) {
    const filePath = path.join(bankDir, `${id}.webm`);
    if (fs.existsSync(filePath)) {
      map[id] = fs.readFileSync(filePath).toString('base64');
    }
  }
  return map;
}

/**
 * Self-contained live DOM revert expression.
 * Calls window.__agAtelier.destroy() when mounted and cleans all Atelier-owned
 * DOM nodes (including v2 chat rail, quick switcher modal, canvases, controls),
 * root attributes, hidden native markers, and global handles.
 */
export const DESTROY_EXPRESSION = `(() => {
  try {
    if (typeof window !== 'undefined' && window.__agAtelier && typeof window.__agAtelier.destroy === 'function') {
      window.__agAtelier.destroy();
    }
  } catch {}
  try {
    if (typeof document !== 'undefined') {
      const styleEl = document.getElementById('${ATELIER_STYLE_ID}');
      if (styleEl) styleEl.remove();

      const owned = document.querySelectorAll(
        '[data-ag-atelier-owned="1"], .at-ascii-layer, .at-ascii-scrim, .at-effort-backdrop, .at-effort-section, .at-chat-rail, .at-chat-rail-toggle, .at-quick-backdrop, .at-mode-switcher, .at-settings-root, .at-zen-toast, .at-live-settings-slot'
      );
      for (let i = 0; i < owned.length; i += 1) {
        owned[i].remove();
      }

      const zenHiddenNodes = document.querySelectorAll('[data-ag-zen-hidden="1"]');
      for (let i = 0; i < zenHiddenNodes.length; i += 1) {
        zenHiddenNodes[i].hidden = false;
        zenHiddenNodes[i].style.removeProperty('display');
        zenHiddenNodes[i].removeAttribute('data-ag-zen-hidden');
      }

      const hiddenNative = document.querySelectorAll('[data-ag-atelier-hidden-native="1"]');
      for (let i = 0; i < hiddenNative.length; i += 1) {
        const el = hiddenNative[i];
        const prev = el.getAttribute('data-ag-atelier-prev-display');
        if (prev !== null) {
          el.style.display = prev;
          el.removeAttribute('data-ag-atelier-prev-display');
        } else {
          el.style.removeProperty('display');
        }
        el.removeAttribute('data-ag-atelier-hidden-native');
      }

      const modeHidden = document.querySelectorAll('.at-chat-only-thread');
      for (let i = 0; i < modeHidden.length; i += 1) {
        modeHidden[i].classList.remove('at-chat-only-thread');
      }

      const submenuTagged = document.querySelectorAll('[data-ag-atelier-effort-submenu="1"]');
      for (let i = 0; i < submenuTagged.length; i += 1) {
        submenuTagged[i].removeAttribute('data-ag-atelier-effort-submenu');
      }

      const effortTagged = document.querySelectorAll('[data-ag-atelier-effort-badge="1"]');
      for (let i = 0; i < effortTagged.length; i += 1) {
        effortTagged[i].removeAttribute('data-ag-atelier-effort-badge');
        effortTagged[i].removeAttribute('data-effort');
      }

      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.removeItem('ag-atelier:chat-thread-ids');
          localStorage.removeItem('ag-atelier:last-agent-id');
          localStorage.removeItem('ag-atelier:last-chat-id');
        }
      } catch {}

      const root = document.documentElement;
      if (root) {
        root.removeAttribute('data-ag-atelier');
        root.removeAttribute('data-ag-scene');
        root.removeAttribute('data-ag-mode');
        root.removeAttribute('data-ag-effort');
        root.removeAttribute('data-ag-effort-enabled');
        root.removeAttribute('data-ag-message-boxes');
        root.removeAttribute('data-ag-reduced-motion');
        root.removeAttribute('data-ag-palette');
        root.removeAttribute('data-ag-platform');
        root.removeAttribute('data-ag-zen');
        root.removeAttribute('data-ag-agent-busy');
        if (root.style && typeof root.style.removeProperty === 'function') {
          root.style.removeProperty('--at-msg-box-opacity');
        }
      }
    }
    if (typeof window !== 'undefined') {
      delete window.__agAtelier;
      delete window.__agAtelierDocScriptIds;
    }
  } catch {}
  return { reverted: true };
})();`;

/**
 * Resolves a relative ESM import specifier inside the known module graph to its closure variable.
 * @param {string} importerRelPath
 * @param {string} specifier
 * @param {Map<string, string>} relPathToVar
 * @returns {string}
 */
function resolveModuleVar(importerRelPath, specifier, relPathToVar) {
  const importerDir = path.posix.dirname(importerRelPath.replaceAll('\\', '/'));
  const normalizedTarget = path.posix.normalize(path.posix.join(importerDir, specifier));
  const targetVar = relPathToVar.get(normalizedTarget);
  if (!targetVar) {
    throw new Error(
      `Bundle compiler cannot resolve import "${specifier}" from "${importerRelPath}" (resolved "${normalizedTarget}")`
    );
  }
  return targetVar;
}

/**
 * Converts a `{ a, b as c }` ESM import binding list into JS destructuring `{ a, b: c }`.
 * @param {string} rawBindings
 * @returns {string}
 */
function convertImportBindingsToDestructuring(rawBindings) {
  const parts = rawBindings
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .map((part) => {
      const asMatch = /^([A-Za-z_$][A-Za-z0-9_$]*)\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*)$/.exec(part);
      if (asMatch) {
        return `${asMatch[1]}: ${asMatch[2]}`;
      }
      return part;
    });
  return `{ ${parts.join(', ')} }`;
}

/**
 * Wraps a pure browser ESM file into an isolated lexical closure IIFE so top-level
 * constants and helpers across modules never collide.
 * @param {{ id: string, relPath: string, source: string }} spec
 * @param {Map<string, string>} relPathToVar
 * @returns {string}
 */
function compileModuleClosure(spec, relPathToVar) {
  const varName = `__mod_${spec.id}`;
  const exportedNames = [];
  let transformed = spec.source;

  transformed = transformed.replace(
    /^[ \t]*import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]\s*;?[ \t]*$/gm,
    (_full, clauseRaw, specifier) => {
      const targetVar = resolveModuleVar(spec.relPath, specifier.trim(), relPathToVar);
      const clause = clauseRaw.trim();
      if (clause.startsWith('{') && clause.endsWith('}')) {
        const inner = clause.slice(1, -1);
        return `const ${convertImportBindingsToDestructuring(inner)} = ${targetVar};`;
      }
      const nsMatch = /^\*\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*)$/.exec(clause);
      if (nsMatch) {
        return `const ${nsMatch[1]} = ${targetVar};`;
      }
      if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(clause)) {
        return `const ${clause} = ${targetVar}.default;`;
      }
      throw new Error(`Unsupported import clause "${clause}" in ${spec.relPath}`);
    }
  );

  transformed = transformed.replace(
    /^([ \t]*)export\s+((?:async\s+)?function|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm,
    (_full, indent, kw, name) => {
      exportedNames.push({ local: name, exported: name });
      return `${indent}${kw} ${name}`;
    }
  );

  transformed = transformed.replace(
    /^([ \t]*)export\s+(const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm,
    (_full, indent, kw, name) => {
      exportedNames.push({ local: name, exported: name });
      return `${indent}${kw} ${name}`;
    }
  );

  transformed = transformed.replace(
    /^[ \t]*export\s*\{([^}]*)\}\s*;?[ \t]*$/gm,
    (_full, listBody) => {
      const entries = listBody
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
      for (const entry of entries) {
        const asMatch = /^([A-Za-z_$][A-Za-z0-9_$]*)\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*)$/.exec(entry);
        if (asMatch) {
          exportedNames.push({ local: asMatch[1], exported: asMatch[2] });
        } else {
          exportedNames.push({ local: entry, exported: entry });
        }
      }
      return '';
    }
  );

  transformed = transformed.replace(
    /^([ \t]*)export\s+default\s+/gm,
    (_full, indent) => {
      exportedNames.push({ local: '__default_export', exported: 'default' });
      return `${indent}const __default_export = `;
    }
  );

  const exportAssignments = exportedNames
    .map(({ local, exported }) => `  __exports[${JSON.stringify(exported)}] = ${local};`)
    .join('\n');

  return [
    `const ${varName} = (() => {`,
    `  const __exports = Object.create(null);`,
    transformed,
    exportAssignments,
    `  return Object.freeze(__exports);`,
    `})();`
  ].join('\n');
}

/**
 * Lightweight, safe CSS payload compactor for injected Atelier stylesheets.
 * Strips block comments and collapses redundant whitespace outside quoted strings
 * while strictly preserving calc(+/-) spacing, descendant combinators before ':',
 * and @media/@supports spacing before '('.
 *
 * @param {string} css
 * @returns {string}
 */
export function compactCss(css) {
  if (typeof css !== 'string' || css.length === 0) return '';

  let normalized = '';
  const n = css.length;
  let i = 0;
  let inQuote = '';
  let pendingSpace = false;

  while (i < n) {
    const ch = css[i];
    const next = i + 1 < n ? css[i + 1] : '';

    if (inQuote) {
      normalized += ch;
      if (ch === '\\' && i + 1 < n) {
        normalized += next;
        i += 2;
        continue;
      }
      if (ch === inQuote) {
        inQuote = '';
      }
      i += 1;
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < n && !(css[i] === '*' && css[i + 1] === '/')) {
        i += 1;
      }
      i += 2;
      if (normalized.length > 0) pendingSpace = true;
      continue;
    }

    if (ch === '"' || ch === "'") {
      if (pendingSpace) {
        normalized += ' ';
        pendingSpace = false;
      }
      inQuote = ch;
      normalized += ch;
      i += 1;
      continue;
    }

    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f') {
      if (normalized.length > 0) pendingSpace = true;
      i += 1;
      continue;
    }

    if (pendingSpace) {
      normalized += ' ';
      pendingSpace = false;
    }
    normalized += ch;
    i += 1;
  }

  let out = '';
  const m = normalized.length;
  inQuote = '';

  for (let j = 0; j < m; j += 1) {
    const ch = normalized[j];
    const prev = out.length > 0 ? out[out.length - 1] : '';
    const next = j + 1 < m ? normalized[j + 1] : '';

    if (inQuote) {
      out += ch;
      if (ch === '\\' && j + 1 < m) {
        out += next;
        j += 1;
        continue;
      }
      if (ch === inQuote) {
        inQuote = '';
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      inQuote = ch;
      out += ch;
      continue;
    }

    if (ch === ' ') {
      if (
        prev === '{' ||
        prev === '}' ||
        prev === ';' ||
        prev === ',' ||
        prev === '(' ||
        prev === '>' ||
        prev === '~' ||
        (prev === ':' && next !== ';' && next !== '}')
      ) {
        continue;
      }
      if (
        next === '{' ||
        next === '}' ||
        next === ';' ||
        next === ',' ||
        next === ')' ||
        next === '>' ||
        next === '~'
      ) {
        continue;
      }
    }

    if (
      ch === ';' &&
      prev !== ':' &&
      prev !== ' ' &&
      (next === '}' || (next === ' ' && normalized[j + 2] === '}'))
    ) {
      continue;
    }

    out += ch;
  }

  return out.trim();
}

const CONFIG_PLACEHOLDER = '__AG_ATELIER_INITIAL_CONFIG_JSON_SLOT__';

/**
 * Precompiles all CSS, JS modules, and offline base64 audio assets ONCE into a
 * reusable bundle template whose render(config) splices sanitized JSON config
 * in <1 ms without re-reading disk or re-encoding media.
 *
 * @param {{ rootDir?: string }} [options]
 * @returns {{ rootDir: string, version: string, render: (config?: Partial<typeof DEFAULT_CONFIG>) => string }}
 */
export function createBundleTemplate(options = {}) {
  const rootDir = options.rootDir ? path.resolve(options.rootDir) : DEFAULT_ROOT_DIR;

  const cssChunks = STYLE_REL_PATHS.map((relPath) => {
    const absPath = path.join(rootDir, relPath);
    return compactCss(fs.readFileSync(absPath, 'utf8'));
  });
  const combinedCss = cssChunks.filter((chunk) => chunk.length > 0).join('\n');

  const relPathToVar = new Map();
  for (const spec of MODULE_SPECS) {
    relPathToVar.set(spec.relPath, `__mod_${spec.id}`);
  }

  const compiledModules = MODULE_SPECS.map((spec) => {
    const absPath = path.join(rootDir, spec.relPath);
    const source = fs.readFileSync(absPath, 'utf8');
    return `/* === Module: ${spec.relPath} === */\n${compileModuleClosure(
      { ...spec, source },
      relPathToVar
    )}`;
  }).join('\n\n');

  const serializedCss = JSON.stringify(combinedCss);
  const serializedSounds = JSON.stringify(loadBundledSoundBank(rootDir));
  const serializedVersion = JSON.stringify(ATELIER_VERSION);
  const serializedStyleId = JSON.stringify(ATELIER_STYLE_ID);
  const serializedBinding = JSON.stringify(ATELIER_BINDING_NAME);

  const templateSource = `(() => {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }
  if (window !== window.top) {
    return null;
  }

  // Tear down any previous Atelier instance cleanly before mounting fresh
  if (window.__agAtelier && typeof window.__agAtelier.destroy === 'function') {
    try {
      window.__agAtelier.destroy();
    } catch {}
  }

${compiledModules}

  const { sanitizeConfig, mergeConfig } = __mod_schema;
  const {
    HOST_SELECTORS,
    queryHost,
    queryHostAll,
    findNativeEffortPanel,
    inspectNativeEffortOptions,
    activateNativeEffortOption,
    detectAgentDomState
  } = __mod_selectors;
  const { createLogoMark } = __mod_icons;
  const { createSoundEngine } = __mod_soundEngine;
  const { createAsciiBackground } = __mod_asciiCanvas;
  const { createEffortSlider } = __mod_effortSlider;
  const { createSettingsPopover } = __mod_settingsPopover;

  const VERSION = ${serializedVersion};
  const STYLE_ID = ${serializedStyleId};
  const BINDING_NAME = ${serializedBinding};
  const BUNDLED_CSS = ${serializedCss};
  const BUNDLED_SOUNDS = ${serializedSounds};

  let currentConfig = sanitizeConfig(${CONFIG_PLACEHOLDER});
  let destroyed = false;
  let zenHidden = false;
  let zenToastEl = null;
  let zenToastTimer = 0;
  let zenToastRemoveTimer = 0;

  let hasInitializedAgentState = false;
  let agentBusy = false;
  let agentBusySince = 0;
  let agentAwaitingApproval = false;
  let agentCheckTimer = 0;
  let activeConversationKey = '';
  let lastConversationViewEl = null;
  let conversationSwitchUntil = 0;
  let resolvedEffortLevel = currentConfig.effortLevel || 'high';

  let soundController = createSoundEngine({
    bankBase64: BUNDLED_SOUNDS,
    enabled: currentConfig.soundEffects,
    volume: currentConfig.soundVolume,
    profile: currentConfig.soundProfile,
    completionChime: currentConfig.completionChime,
    reducedMotion: currentConfig.reducedMotion
  });

  let asciiController = null;
  let asciiLayerEl = null;
  let asciiScrimEl = null;

  let settingsPopoverController = null;
  let cachedSettingsRootEl = null;
  let injectedTopbarEl = null;
  let cachedStyleEl = null;

  let effortSliderController = null;
  let effortMountEl = null;
  let mountedPanelEl = null;
  let mountedIsSubmenu = false;
  let submenuDirty = false;
  let pendingSubmenuLevel = null;
  let submenuCommitted = false;
  let submenuGuardCleanup = null;
  let hiddenNativeNodes = [];

  let cachedBadgeEl = null;
  let lastSyncedBadgeText = '';

  let domObserver = null;
  let reconcileTimer = 0;
  let reconcileUrgent = false;

  const FAST_RECONCILE_MS = 40;
  const ROUTINE_RECONCILE_MS = 140;
  const AGENT_STATE_DEBOUNCE_MS = 180;
  const MIN_BUSY_FOR_CHIME_MS = 1500;
  const CONVERSATION_SWITCH_SETTLE_MS = 1100;
  const ZEN_TOAST_DURATION_MS = 1800;
  const CONVERSATION_NAV_SELECTOR =
    '[data-testid="conversation-row-sidebar"], [data-testid="conversation-item"], [data-testid="sidebar-conversation-item"], [data-testid="new-conversation-button"], [data-testid="new-chat-button"], [data-testid="project-header"], [data-testid="plugins-button"], [data-testid="automations-button"], a[href^="/c/"], a[href="/"], a[href^="/?project="], a[href^="/customizations"], a[href^="/settings"]';
  const ATELIER_OWNED_SELECTOR =
    '[data-ag-atelier-owned="1"], .at-popover, .at-settings-root, .at-effort-section, .at-ascii-layer, .at-ascii-scrim, .at-effort-backdrop, .at-zen-toast, .at-live-settings-slot';
  const MODEL_PANEL_HINT_SELECTOR =
    '[data-testid="model-selector-panel"], [data-testid="model-picker-panel"], [role="listbox"][data-model-panel], [data-radix-popper-content-wrapper], [data-testid="model-selector-trigger"], [data-testid="model-picker-trigger"], [data-testid="model-selector-effort-group"], [data-testid="effort-group-row"], [data-effort-group]';

  function createPassCache() {
    const hostCache = new Map();
    return {
      host(key) {
        if (!hostCache.has(key)) {
          hostCache.set(key, queryHost(document, key));
        }
        return hostCache.get(key);
      }
    };
  }

  function sendHostControl(payload) {
    if (destroyed) return;
    if (window !== window.top) return;
    const fn = window[BINDING_NAME];
    if (typeof fn === 'function') {
      try {
        fn(JSON.stringify(payload));
      } catch {}
    }
  }

  function ensureStylesheet() {
    if (cachedStyleEl && cachedStyleEl.isConnected) {
      return;
    }
    const parent = document.head || document.documentElement;
    if (!parent) return;
    let styleEl = document.getElementById(STYLE_ID);
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = STYLE_ID;
      styleEl.setAttribute('data-ag-atelier-owned', '1');
      parent.appendChild(styleEl);
    }
    if (styleEl.textContent !== BUNDLED_CSS) {
      styleEl.textContent = BUNDLED_CSS;
    }
    cachedStyleEl = styleEl;
  }

  const HOST_PLATFORM = (() => {
    try {
      const p =
        (typeof navigator !== 'undefined' && navigator.userAgentData && navigator.userAgentData.platform) ||
        (typeof navigator !== 'undefined' && (navigator.platform || navigator.userAgent)) ||
        '';
      if (/mac/i.test(p)) return 'macos';
      if (/win/i.test(p)) return 'windows';
      return 'linux';
    } catch {
      return 'windows';
    }
  })();

  function syncSoundController() {
    if (!soundController) return;
    const effectiveEnabled = Boolean(currentConfig.soundEffects) && !zenHidden;
    soundController.setEnabled(effectiveEnabled);
    soundController.setVolume(currentConfig.soundVolume);
    soundController.setReducedMotion(currentConfig.reducedMotion);
    if (typeof soundController.setProfile === 'function') {
      soundController.setProfile(currentConfig.soundProfile);
    }
    if (typeof soundController.setCompletionChime === 'function') {
      soundController.setCompletionChime(Boolean(currentConfig.completionChime) && !zenHidden);
    }
    if (zenHidden) {
      soundController.setCosmosStream(false);
    }
  }

  function syncThinkingPulseAttr() {
    const root = document.documentElement;
    if (!root) return;
    const active = Boolean(agentBusy && currentConfig.thinkingPulse && !zenHidden);
    if (active) {
      if (root.getAttribute('data-ag-agent-busy') !== '1') {
        root.setAttribute('data-ag-agent-busy', '1');
      }
    } else if (root.hasAttribute('data-ag-agent-busy')) {
      root.removeAttribute('data-ag-agent-busy');
    }
  }

  function applyRootAttributes() {
    const root = document.documentElement;
    if (!root) return;

    if (zenHidden) {
      if (root.hasAttribute('data-ag-atelier')) {
        root.removeAttribute('data-ag-atelier');
      }
      if (root.hasAttribute('data-ag-agent-busy')) {
        root.removeAttribute('data-ag-agent-busy');
      }
      if (root.getAttribute('data-ag-zen') !== '1') {
        root.setAttribute('data-ag-zen', '1');
      }
      return;
    }

    if (root.hasAttribute('data-ag-zen')) {
      root.removeAttribute('data-ag-zen');
    }

    const effortFlag = currentConfig.effortSlider ? '1' : '0';
    const messageBoxesFlag = currentConfig.messageBoxes ? '1' : '0';
    const boxOpacityStr = currentConfig.messageBoxOpacity.toFixed(3);
    const effortLevelAttr = resolvedEffortLevel || currentConfig.effortLevel || 'high';
    if (root.getAttribute('data-ag-atelier') !== '1') {
      root.setAttribute('data-ag-atelier', '1');
    }
    if (root.getAttribute('data-ag-platform') !== HOST_PLATFORM) {
      root.setAttribute('data-ag-platform', HOST_PLATFORM);
    }
    if (root.getAttribute('data-ag-scene') !== currentConfig.asciiScene) {
      root.setAttribute('data-ag-scene', currentConfig.asciiScene);
    }
    if (root.getAttribute('data-ag-effort') !== effortLevelAttr) {
      root.setAttribute('data-ag-effort', effortLevelAttr);
    }
    if (root.getAttribute('data-ag-effort-enabled') !== effortFlag) {
      root.setAttribute('data-ag-effort-enabled', effortFlag);
    }
    if (root.getAttribute('data-ag-message-boxes') !== messageBoxesFlag) {
      root.setAttribute('data-ag-message-boxes', messageBoxesFlag);
    }
    if (root.style && root.style.getPropertyValue('--at-msg-box-opacity') !== boxOpacityStr) {
      root.style.setProperty('--at-msg-box-opacity', boxOpacityStr);
    }
    if (root.hasAttribute('data-ag-mode')) {
      root.removeAttribute('data-ag-mode');
    }
    if (root.hasAttribute('data-ag-palette')) {
      root.removeAttribute('data-ag-palette');
    }
    if (currentConfig.reducedMotion) {
      if (root.getAttribute('data-ag-reduced-motion') !== '1') {
        root.setAttribute('data-ag-reduced-motion', '1');
      }
    } else if (root.hasAttribute('data-ag-reduced-motion')) {
      root.removeAttribute('data-ag-reduced-motion');
    }
    syncThinkingPulseAttr();
  }

  function ensureAsciiBackdrop(pass) {
    if (asciiLayerEl && asciiLayerEl.isConnected && asciiScrimEl && asciiScrimEl.isConnected) {
      return;
    }

    const hostShell = (pass ? pass.host('shell') : queryHost(document, 'shell')) || document.body;
    if (!hostShell) return;

    syncSoundController();

    if (asciiController) {
      try { asciiController.destroy(); } catch {}
      asciiController = null;
    }
    if (asciiLayerEl) {
      asciiLayerEl.remove();
    }
    if (asciiScrimEl) {
      asciiScrimEl.remove();
    }

    asciiLayerEl = document.createElement('div');
    asciiLayerEl.className = 'at-ascii-layer';
    asciiLayerEl.setAttribute('aria-hidden', 'true');
    asciiLayerEl.setAttribute('data-ag-atelier-owned', '1');

    asciiScrimEl = document.createElement('div');
    asciiScrimEl.className = 'at-ascii-scrim';
    asciiScrimEl.setAttribute('aria-hidden', 'true');
    asciiScrimEl.setAttribute('data-ag-atelier-owned', '1');

    if (hostShell.firstChild) {
      hostShell.insertBefore(asciiScrimEl, hostShell.firstChild);
      hostShell.insertBefore(asciiLayerEl, asciiScrimEl);
    } else {
      hostShell.appendChild(asciiLayerEl);
      hostShell.appendChild(asciiScrimEl);
    }

    asciiController = createAsciiBackground({
      container: asciiLayerEl,
      scene: currentConfig.asciiScene,
      opacity: currentConfig.asciiOpacity,
      reducedMotion: currentConfig.reducedMotion
    });
  }

  function mountSlotIntoTarget(slotEl, paneToolbar, legacyTitleBar) {
    if (paneToolbar) {
      slotEl.className = 'at-live-settings-slot at-pane-toolbar-slot';
      if (slotEl.parentElement !== paneToolbar || slotEl !== paneToolbar.firstElementChild) {
        paneToolbar.insertBefore(slotEl, paneToolbar.firstChild);
      }
      return;
    }
    if (legacyTitleBar) {
      slotEl.className = 'at-live-settings-slot';
      if (slotEl.parentElement !== legacyTitleBar) {
        legacyTitleBar.appendChild(slotEl);
      }
      return;
    }
    slotEl.className = 'at-live-settings-slot at-floating-settings-slot';
    if (slotEl.parentElement !== document.body) {
      document.body.appendChild(slotEl);
    }
  }

  function ensureHeaderControls(pass) {
    if (!document.body) return;

    const workbenchRight = document.querySelector('.at-topbar-right');
    const paneToolbar = !workbenchRight
      ? document.querySelector('[data-testid="pane-titlebar-toolbar"]')
      : null;
    const legacyTitleBar = !workbenchRight && !paneToolbar
      ? document.querySelector('[data-testid="title-menu-bar"]')
      : null;

    if (settingsPopoverController && cachedSettingsRootEl && cachedSettingsRootEl.isConnected) {
      // Promote floating fallback into the real titlebar as soon as React mounts it
      if (injectedTopbarEl && injectedTopbarEl.isConnected) {
        if (paneToolbar && injectedTopbarEl.parentElement !== paneToolbar) {
          mountSlotIntoTarget(injectedTopbarEl, paneToolbar, null);
        } else if (!paneToolbar && legacyTitleBar && injectedTopbarEl.parentElement !== legacyTitleBar) {
          mountSlotIntoTarget(injectedTopbarEl, null, legacyTitleBar);
        }
      }
      return;
    }

    const existingRoot = document.querySelector('.at-settings-root');
    if (settingsPopoverController && existingRoot) {
      cachedSettingsRootEl = existingRoot;
      return;
    }

    if (settingsPopoverController) {
      try { settingsPopoverController.destroy(); } catch {}
      settingsPopoverController = null;
    }
    cachedSettingsRootEl = null;

    if (injectedTopbarEl) {
      injectedTopbarEl.remove();
      injectedTopbarEl = null;
    }

    let rightMount = workbenchRight;

    if (!rightMount) {
      injectedTopbarEl = document.createElement('div');
      injectedTopbarEl.setAttribute('data-ag-atelier-owned', '1');
      mountSlotIntoTarget(injectedTopbarEl, paneToolbar, legacyTitleBar);
      rightMount = injectedTopbarEl;
    }

    if (!existingRoot) {
      settingsPopoverController = createSettingsPopover({
        mountEl: rightMount,
        config: currentConfig,
        sound: soundController,
        version: VERSION,
        onConfigChange(_nextCfg, patch) {
          updateLocalConfig(patch, true);
        },
        onUninstall() {
          sendHostControl({ action: 'uninstall' });
          destroyAtelier();
        }
      });
      cachedSettingsRootEl = rightMount.querySelector('.at-settings-root');
    }
  }

  function clampLevelToList(level, levels) {
    if (!Array.isArray(levels) || levels.length === 0) return 'high';
    if (levels.includes(level)) return level;
    if (level === 'xhigh') return levels[levels.length - 1];
    return levels[Math.min(levels.length - 1, Math.max(0, levels.length - 2))];
  }

  function restoreHiddenNativeEffortNodes() {
    for (let i = 0; i < hiddenNativeNodes.length; i += 1) {
      const node = hiddenNativeNodes[i];
      if (!node) continue;
      const prev = node.getAttribute('data-ag-atelier-prev-display');
      if (prev !== null) {
        node.style.display = prev;
        node.removeAttribute('data-ag-atelier-prev-display');
      } else {
        node.style.removeProperty('display');
      }
      node.removeAttribute('data-ag-atelier-hidden-native');
    }
    hiddenNativeNodes = [];
    if (mountedPanelEl) {
      mountedPanelEl.removeAttribute('data-ag-atelier-effort-submenu');
    }
  }

  function hideNativeNode(node) {
    if (!node || hiddenNativeNodes.includes(node)) return;
    node.setAttribute('data-ag-atelier-prev-display', node.style.display || '');
    node.setAttribute('data-ag-atelier-hidden-native', '1');
    node.style.display = 'none';
    hiddenNativeNodes.push(node);
  }

  function clearSubmenuGuards() {
    if (typeof submenuGuardCleanup === 'function') {
      try { submenuGuardCleanup(); } catch {}
      submenuGuardCleanup = null;
    }
    mountedIsSubmenu = false;
    submenuDirty = false;
    pendingSubmenuLevel = null;
    submenuCommitted = false;
  }

  function flushPendingSubmenuEffort() {
    if (
      !mountedIsSubmenu ||
      !submenuDirty ||
      submenuCommitted ||
      !pendingSubmenuLevel ||
      !mountedPanelEl ||
      !mountedPanelEl.isConnected
    ) {
      return false;
    }
    submenuCommitted = true;
    const targetLevel = pendingSubmenuLevel;
    const res = activateNativeEffortOption(targetLevel, mountedPanelEl);
    const appliedLevel = res.level || targetLevel;
    updateLocalConfig({ effortLevel: appliedLevel }, true);
    return res.activated;
  }

  function attachSubmenuStayOpenGuards(panelEl, mountEl) {
    const stopInside = (ev) => {
      ev.stopPropagation();
    };
    const insideEvents = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click'];
    for (let i = 0; i < insideEvents.length; i += 1) {
      mountEl.addEventListener(insideEvents[i], stopInside);
    }

    const onWindowPointerDown = (ev) => {
      if (!mountedPanelEl || !mountedPanelEl.isConnected) return;
      const target = ev.target;
      if (target && mountedPanelEl.contains(target)) return;
      if (target && typeof target.closest === 'function') {
        const otherMenuItem = target.closest('[role="menuitem"]');
        if (otherMenuItem && otherMenuItem.getAttribute('aria-expanded') !== 'true') {
          return;
        }
      }
      flushPendingSubmenuEffort();
    };

    const onWindowKeyDown = (ev) => {
      if (!mountedPanelEl || !mountedPanelEl.isConnected) return;
      if (ev.key === 'Enter' || ev.key === 'Escape') {
        flushPendingSubmenuEffort();
      }
    };

    window.addEventListener('pointerdown', onWindowPointerDown, true);
    window.addEventListener('keydown', onWindowKeyDown, true);

    submenuGuardCleanup = () => {
      for (let i = 0; i < insideEvents.length; i += 1) {
        mountEl.removeEventListener(insideEvents[i], stopInside);
      }
      window.removeEventListener('pointerdown', onWindowPointerDown, true);
      window.removeEventListener('keydown', onWindowKeyDown, true);
    };
  }

  function teardownEffortSlider(playCloseCue = false) {
    const hadSlider = Boolean(effortSliderController);
    clearSubmenuGuards();
    if (effortSliderController) {
      try { effortSliderController.destroy(); } catch {}
      effortSliderController = null;
    }
    if (soundController) {
      soundController.setCosmosStream(false);
      if (playCloseCue && hadSlider) {
        soundController.playClose();
      }
    }
    if (effortMountEl) {
      effortMountEl.remove();
      effortMountEl = null;
    }
    restoreHiddenNativeEffortNodes();
    mountedPanelEl = null;
  }

  function reconcileModelSelectorPanel() {
    if (!currentConfig.effortSlider) {
      if (effortSliderController) {
        teardownEffortSlider(false);
      }
      return;
    }

    const found = findNativeEffortPanel(document);
    if (!found || !found.panelEl || !found.panelEl.isConnected) {
      if (effortSliderController) {
        teardownEffortSlider(true);
      }
      return;
    }

    const { panelEl, isSubmenu, nativeInfo } = found;
    if (nativeInfo.levels.length < 2) {
      if (effortSliderController) {
        teardownEffortSlider();
      }
      return;
    }

    const resolvedLevel = nativeInfo.activeLevel || clampLevelToList(currentConfig.effortLevel, nativeInfo.levels);

    if (effortSliderController && mountedPanelEl === panelEl && effortMountEl && effortMountEl.isConnected) {
      const displayLevel =
        mountedIsSubmenu && submenuDirty && pendingSubmenuLevel
          ? clampLevelToList(pendingSubmenuLevel, nativeInfo.levels)
          : resolvedLevel;
      if (typeof effortSliderController.setLevels === 'function') {
        effortSliderController.setLevels(nativeInfo.levels, displayLevel);
      } else {
        effortSliderController.setLevel(displayLevel);
      }
      return;
    }

    teardownEffortSlider();
    mountedPanelEl = panelEl;
    mountedIsSubmenu = Boolean(isSubmenu);
    submenuDirty = false;
    pendingSubmenuLevel = null;
    submenuCommitted = false;

    effortMountEl = document.createElement('div');
    effortMountEl.className = 'at-effort-mount';
    effortMountEl.setAttribute('data-ag-atelier-owned', '1');

    if (isSubmenu) {
      panelEl.setAttribute('data-ag-atelier-effort-submenu', '1');
      if (nativeInfo.groupEl && nativeInfo.groupEl !== panelEl) {
        hideNativeNode(nativeInfo.groupEl);
      } else {
        for (let i = 0; i < nativeInfo.options.length; i += 1) {
          hideNativeNode(nativeInfo.options[i].el);
        }
      }
      panelEl.appendChild(effortMountEl);
      attachSubmenuStayOpenGuards(panelEl, effortMountEl);
    } else {
      const nativeGroup = nativeInfo.groupEl;
      if (nativeGroup && nativeGroup !== panelEl) {
        hideNativeNode(nativeGroup);
        if (nativeGroup.parentNode) {
          nativeGroup.parentNode.insertBefore(effortMountEl, nativeGroup.nextSibling);
        } else {
          panelEl.appendChild(effortMountEl);
        }
      } else {
        panelEl.appendChild(effortMountEl);
      }
    }

    effortSliderController = createEffortSlider({
      mountEl: effortMountEl,
      panelEl,
      levels: nativeInfo.levels,
      initialLevel: resolvedLevel,
      scene: currentConfig.asciiScene,
      spillIntensity: currentConfig.effortSpill,
      reducedMotion: currentConfig.reducedMotion,
      sound: soundController,
      onChange(nextLevel) {
        if (isSubmenu) {
          // Keep Base-UI submenu open while dragging/clicking; commit natively on dismiss
          submenuDirty = true;
          submenuCommitted = false;
          pendingSubmenuLevel = nextLevel;
          updateLocalConfig({ effortLevel: nextLevel }, true);
          return;
        }
        const res = activateNativeEffortOption(nextLevel, panelEl);
        const appliedLevel = res.level || nextLevel;
        updateLocalConfig({ effortLevel: appliedLevel }, true);
      }
    });
  }

  function inferEffortFromText(raw) {
    const txt = String(raw || '').trim().toLowerCase();
    if (/extra\\s*high|\\bx-?high\\b|\\bmax\\b/.test(txt)) return 'xhigh';
    if (/\\blow\\b/.test(txt)) return 'low';
    if (/\\bmed(?:ium)?\\b/.test(txt)) return 'medium';
    if (/\\bhigh\\b/.test(txt)) return 'high';
    return null;
  }

  function syncTriggerEffortTheme(levelOverride, pass) {
    const triggerEl = pass ? pass.host('modelSelectorTrigger') : queryHost(document, 'modelSelectorTrigger');
    if (!triggerEl) {
      const fallbackLevel = levelOverride || currentConfig.effortLevel || 'high';
      resolvedEffortLevel = fallbackLevel;
      if (!zenHidden && document.documentElement && document.documentElement.getAttribute('data-ag-effort') !== fallbackLevel) {
        document.documentElement.setAttribute('data-ag-effort', fallbackLevel);
      }
      return;
    }

    let badgeEl =
      cachedBadgeEl && cachedBadgeEl.isConnected && triggerEl.contains(cachedBadgeEl)
        ? cachedBadgeEl
        : triggerEl.querySelector('.at-model-effort-text, .at-model-effort-pill');
    if (!badgeEl) {
      const spans = triggerEl.querySelectorAll('span');
      for (let i = 0; i < spans.length; i += 1) {
        const txt = (spans[i].textContent || '').trim().toLowerCase();
        if (/^(?:·\\s*)?(?:low|medium|med|high|extra\\s*high|xhigh)$/.test(txt)) {
          badgeEl = spans[i];
          break;
        }
      }
    }
    cachedBadgeEl = badgeEl || null;

    const badgeText = badgeEl ? badgeEl.textContent || '' : '';
    const inferredLevel =
      inferEffortFromText(badgeText) ||
      inferEffortFromText(triggerEl.getAttribute('aria-label') || '');
    const nextLevel = inferredLevel || levelOverride || currentConfig.effortLevel || 'high';
    resolvedEffortLevel = nextLevel;

    if (!zenHidden && document.documentElement && document.documentElement.getAttribute('data-ag-effort') !== nextLevel) {
      document.documentElement.setAttribute('data-ag-effort', nextLevel);
    }

    const triggerReady =
      triggerEl.dataset.effort === nextLevel &&
      triggerEl.getAttribute('data-ag-atelier-effort-badge') === '1';

    if (
      triggerReady &&
      badgeEl &&
      badgeEl.dataset.effort === nextLevel &&
      badgeEl.getAttribute('data-ag-atelier-effort-badge') === '1' &&
      badgeText === lastSyncedBadgeText
    ) {
      return;
    }

    if (triggerEl.dataset.effort !== nextLevel) {
      triggerEl.setAttribute('data-effort', nextLevel);
    }
    if (triggerEl.getAttribute('data-ag-atelier-effort-badge') !== '1') {
      triggerEl.setAttribute('data-ag-atelier-effort-badge', '1');
    }

    if (badgeEl) {
      if (badgeEl.dataset.effort !== nextLevel) {
        badgeEl.setAttribute('data-effort', nextLevel);
      }
      if (badgeEl.getAttribute('data-ag-atelier-effort-badge') !== '1') {
        badgeEl.setAttribute('data-ag-atelier-effort-badge', '1');
      }
      lastSyncedBadgeText = badgeText;
    }
  }

  function clearZenToast() {
    if (zenToastTimer) {
      window.clearTimeout(zenToastTimer);
      zenToastTimer = 0;
    }
    if (zenToastRemoveTimer) {
      window.clearTimeout(zenToastRemoveTimer);
      zenToastRemoveTimer = 0;
    }
    if (zenToastEl) {
      try {
        if (typeof zenToastEl.hidePopover === 'function' && zenToastEl.matches && zenToastEl.matches(':popover-open')) {
          zenToastEl.hidePopover();
        }
      } catch {}
      zenToastEl.remove();
      zenToastEl = null;
    }
  }

  function showZenToast(message) {
    if (destroyed || !document.body) return;
    clearZenToast();

    const toast = document.createElement('div');
    toast.className = 'at-zen-toast';
    toast.setAttribute('data-ag-atelier-owned', '1');
    toast.setAttribute('data-ag-zen-toast', '1');
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.textContent = message;

    const useManualPopover =
      typeof HTMLElement !== 'undefined' &&
      Object.hasOwn(HTMLElement.prototype, 'popover') &&
      typeof toast.showPopover === 'function';
    if (useManualPopover) {
      toast.setAttribute('popover', 'manual');
    }

    document.body.appendChild(toast);
    zenToastEl = toast;

    if (useManualPopover) {
      try {
        toast.showPopover();
      } catch {}
    }

    if (typeof document.ariaNotify === 'function') {
      try {
        document.ariaNotify(message);
      } catch {}
    }

    zenToastTimer = window.setTimeout(() => {
      zenToastTimer = 0;
      if (!zenToastEl || zenToastEl !== toast) return;
      if (document.activeElement && toast.contains(document.activeElement)) {
        return;
      }
      toast.classList.add('is-leaving');
      zenToastRemoveTimer = window.setTimeout(() => {
        zenToastRemoveTimer = 0;
        if (zenToastEl === toast) {
          clearZenToast();
        }
      }, 180);
    }, Math.max(0, ZEN_TOAST_DURATION_MS - 180));
  }

  function hideNodeForZen(node) {
    if (!node) return;
    if (node.getAttribute('data-ag-zen-hidden') !== '1') {
      node.setAttribute('data-ag-zen-hidden', '1');
    }
    node.hidden = true;
    node.style.display = 'none';
  }

  function restoreNodeFromZen(node) {
    if (!node) return;
    node.removeAttribute('data-ag-zen-hidden');
    node.hidden = false;
    node.style.removeProperty('display');
  }

  function syncZenDomVisibility() {
    if (zenHidden) {
      if (settingsPopoverController) {
        try { settingsPopoverController.close(); } catch {}
      }
      if (effortSliderController) {
        teardownEffortSlider(false);
      }
      hideNodeForZen(asciiLayerEl);
      hideNodeForZen(asciiScrimEl);
      hideNodeForZen(injectedTopbarEl);
      hideNodeForZen(cachedSettingsRootEl);
      const targets = document.querySelectorAll(
        '.at-ascii-layer, .at-ascii-scrim, .at-live-settings-slot, .at-settings-root, .at-effort-section, .at-effort-backdrop'
      );
      for (let i = 0; i < targets.length; i += 1) {
        hideNodeForZen(targets[i]);
      }
      if (asciiController && typeof asciiController.setPaused === 'function') {
        asciiController.setPaused(true);
      }
    } else {
      restoreNodeFromZen(asciiLayerEl);
      restoreNodeFromZen(asciiScrimEl);
      restoreNodeFromZen(injectedTopbarEl);
      restoreNodeFromZen(cachedSettingsRootEl);
      const hiddenTargets = document.querySelectorAll('[data-ag-zen-hidden="1"]');
      for (let i = 0; i < hiddenTargets.length; i += 1) {
        restoreNodeFromZen(hiddenTargets[i]);
      }
      if (asciiController && typeof asciiController.setPaused === 'function') {
        asciiController.setPaused(false);
      }
    }
  }

  function setZen(nextHidden, options = {}) {
    if (destroyed) return false;
    const wantHidden = Boolean(nextHidden);
    if (wantHidden === zenHidden) {
      return zenHidden;
    }

    zenHidden = wantHidden;
    ensureStylesheet();
    applyRootAttributes();
    syncSoundController();
    syncZenDomVisibility();

    if (!zenHidden) {
      reconcileDom();
    }

    if (!options.silent) {
      showZenToast(zenHidden ? 'Atelier hidden · Alt+Shift+Z to restore' : 'Atelier restored');
    }
    return zenHidden;
  }

  function toggleZen() {
    return setZen(!zenHidden);
  }

  function toggleSettingsPopover() {
    if (destroyed) return false;
    if (zenHidden) {
      setZen(false, { silent: true });
    }
    ensureHeaderControls();
    if (!settingsPopoverController) return false;
    if (typeof settingsPopoverController.toggle === 'function') {
      settingsPopoverController.toggle();
      return true;
    }
    const popoverEl =
      cachedSettingsRootEl && typeof cachedSettingsRootEl.querySelector === 'function'
        ? cachedSettingsRootEl.querySelector('.at-popover')
        : document.querySelector('.at-popover');
    let currentlyOpen = false;
    if (popoverEl) {
      currentlyOpen =
        popoverEl.dataset.open === 'true' ||
        popoverEl.classList.contains('is-open');
      if (!currentlyOpen && typeof popoverEl.matches === 'function') {
        try {
          currentlyOpen = popoverEl.matches(':popover-open');
        } catch {}
      }
    }
    if (currentlyOpen) {
      settingsPopoverController.close();
    } else {
      settingsPopoverController.open();
    }
    return !currentlyOpen;
  }

  const NATIVE_DONE_SOUND_RE = /(?:antigravity|jetski)CascadeDone\\.(?:mp3|wav|ogg|webm)/i;
  const NATIVE_APPROVAL_SOUND_RE = /(?:antigravity|jetski)ActionRequired\\.(?:mp3|wav|ogg|webm)/i;
  const NATIVE_CHIME_WINDOW_MS = 2800;

  let resourceObserver = null;
  let lastNativeChimeKind = '';
  let lastNativeChimeAt = 0;
  let lastAtelierChimeKind = '';
  let lastAtelierChimeAt = 0;
  let origMediaPlay = null;
  let wrappedMediaPlay = null;

  function nowPerfMs() {
    return typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  }

  function classifyNativeSoundUrl(url) {
    if (typeof url !== 'string' || !url) return '';
    if (NATIVE_DONE_SOUND_RE.test(url)) return 'done';
    if (NATIVE_APPROVAL_SOUND_RE.test(url)) return 'approval';
    return '';
  }

  function recordNativeChimeResource(url) {
    const kind = classifyNativeSoundUrl(url);
    if (!kind) return;
    lastNativeChimeKind = kind;
    lastNativeChimeAt = nowPerfMs();
  }

  function detectRecentNativeChimeKind() {
    const now = nowPerfMs();
    if (lastNativeChimeKind && now - lastNativeChimeAt <= NATIVE_CHIME_WINDOW_MS) {
      return lastNativeChimeKind;
    }

    if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
      try {
        const entries = performance.getEntriesByType('resource');
        const startIdx = Math.max(0, entries.length - 16);
        for (let i = entries.length - 1; i >= startIdx; i -= 1) {
          const entry = entries[i];
          const kind = classifyNativeSoundUrl(entry && entry.name);
          if (!kind) continue;
          const finishedAt =
            Number.isFinite(entry.responseEnd) && entry.responseEnd > 0
              ? entry.responseEnd
              : (Number.isFinite(entry.startTime) ? entry.startTime : 0);
          if (now - finishedAt <= NATIVE_CHIME_WINDOW_MS) {
            lastNativeChimeKind = kind;
            lastNativeChimeAt = finishedAt;
            return kind;
          }
        }
      } catch {}
    }

    if (lastAtelierChimeKind && now - lastAtelierChimeAt <= NATIVE_CHIME_WINDOW_MS) {
      return lastAtelierChimeKind;
    }

    return '';
  }

  function installNativeChimeSuppressor() {
    if (typeof PerformanceObserver === 'function' && !resourceObserver) {
      try {
        resourceObserver = new PerformanceObserver((list) => {
          if (destroyed) return;
          const entries = list.getEntries();
          for (let i = 0; i < entries.length; i += 1) {
            recordNativeChimeResource(entries[i] && entries[i].name);
          }
        });
        resourceObserver.observe({ type: 'resource', buffered: false });
      } catch {
        resourceObserver = null;
      }
    }

    if (typeof HTMLMediaElement === 'undefined' || !HTMLMediaElement.prototype || origMediaPlay) {
      return;
    }
    const nativePlay = HTMLMediaElement.prototype.play;
    if (typeof nativePlay !== 'function') return;

    origMediaPlay = nativePlay;
    wrappedMediaPlay = function atelierMediaPlayGuard() {
      const shouldIntercept =
        !destroyed &&
        !zenHidden &&
        Boolean(currentConfig.soundEffects) &&
        Boolean(currentConfig.completionChime);

      if (shouldIntercept && this && this.isConnected === false) {
        const isAudioEl =
          (typeof HTMLAudioElement !== 'undefined' && this instanceof HTMLAudioElement) ||
          String(this.tagName || '').toUpperCase() === 'AUDIO';
        if (isAudioEl && !this.srcObject) {
          const src = String(this.currentSrc || this.src || '');
          let matchedKind = classifyNativeSoundUrl(src);
          if (!matchedKind && src.startsWith('blob:')) {
            matchedKind = detectRecentNativeChimeKind();
          }
          if (matchedKind) {
            // Suppress duplicate host notification chime cleanly and dispatch 'ended'
            // so the host's URL.revokeObjectURL cleanup still executes without leaking.
            const audioEl = this;
            try {
              window.setTimeout(() => {
                try {
                  if (typeof Event === 'function' && typeof audioEl.dispatchEvent === 'function') {
                    audioEl.dispatchEvent(new Event('ended'));
                  }
                } catch {}
              }, 0);
            } catch {}

            if (soundController) {
              if (matchedKind === 'approval' && typeof soundController.playApprovalNeeded === 'function') {
                lastAtelierChimeKind = 'approval';
                lastAtelierChimeAt = nowPerfMs();
                soundController.playApprovalNeeded();
              } else if (typeof soundController.playTaskComplete === 'function') {
                lastAtelierChimeKind = 'done';
                lastAtelierChimeAt = nowPerfMs();
                soundController.playTaskComplete();
              }
            }
            return Promise.resolve();
          }
        }
      }

      return origMediaPlay.apply(this, arguments);
    };

    try {
      HTMLMediaElement.prototype.play = wrappedMediaPlay;
    } catch {
      origMediaPlay = null;
      wrappedMediaPlay = null;
    }
  }

  function teardownNativeChimeSuppressor() {
    if (resourceObserver) {
      try { resourceObserver.disconnect(); } catch {}
      resourceObserver = null;
    }
    if (
      origMediaPlay &&
      typeof HTMLMediaElement !== 'undefined' &&
      HTMLMediaElement.prototype &&
      HTMLMediaElement.prototype.play === wrappedMediaPlay
    ) {
      try {
        HTMLMediaElement.prototype.play = origMediaPlay;
      } catch {}
    }
    origMediaPlay = null;
    wrappedMediaPlay = null;
  }

  function getActiveConversationContext() {
    let convViewEl = null;
    let domId = '';
    try {
      convViewEl = queryHost(document, 'conversationView');
      if (convViewEl && typeof convViewEl.getAttribute === 'function') {
        domId = (
          convViewEl.getAttribute('data-cascade-id') ||
          convViewEl.getAttribute('data-conversation-id') ||
          convViewEl.getAttribute('data-chat-drop-id') ||
          convViewEl.getAttribute('data-thread-id') ||
          ''
        ).trim();
      }
    } catch {}

    let routeKey = '';
    try {
      if (typeof window !== 'undefined' && window.location) {
        const pathname = typeof window.location.pathname === 'string' ? window.location.pathname : '';
        const search = typeof window.location.search === 'string' ? window.location.search : '';
        const hash = typeof window.location.hash === 'string' ? window.location.hash : '';
        routeKey = pathname + search + (pathname === '/' || !pathname ? hash : '');
      }
    } catch {}

    if (domId) {
      return { key: routeKey ? routeKey + '|' + domId : domId, convViewEl };
    }
    if (routeKey) {
      return { key: routeKey, convViewEl };
    }

    try {
      const selectedRow = document.querySelector(
        '[data-testid="conversation-row-sidebar"][data-selected="true"], [data-testid="conversation-row-sidebar"][aria-current="page"], .at-nav-item.is-active'
      );
      if (selectedRow) {
        const rowKey = (
          selectedRow.getAttribute('data-cascade-id') ||
          selectedRow.getAttribute('data-conversation-id') ||
          selectedRow.textContent ||
          ''
        ).trim();
        if (rowKey) {
          return { key: 'row:' + rowKey, convViewEl };
        }
      }
    } catch {}

    return { key: '', convViewEl };
  }

  function markConversationSwitch() {
    if (destroyed) return;
    const now = Date.now();
    conversationSwitchUntil = Math.max(conversationSwitchUntil, now + CONVERSATION_SWITCH_SETTLE_MS);
    agentBusySince = 0;
  }

  function handleConversationNavigation() {
    if (destroyed) return;
    markConversationSwitch();
    scheduleAgentStateCheck();
  }

  function evaluateAgentLifecycleState() {
    if (destroyed || typeof detectAgentDomState !== 'function') return;

    let nextState;
    try {
      nextState = detectAgentDomState(document) || { busy: false, awaitingApproval: false };
    } catch {
      return;
    }

    const nextBusy = Boolean(nextState.busy);
    const nextApproval = Boolean(nextState.awaitingApproval);
    const now = Date.now();
    const convCtx = getActiveConversationContext();
    const nextConvKey = convCtx.key;
    const nextConvViewEl = convCtx.convViewEl;

    if (!hasInitializedAgentState) {
      hasInitializedAgentState = true;
      activeConversationKey = nextConvKey;
      lastConversationViewEl = nextConvViewEl;
      agentBusy = nextBusy;
      agentBusySince = nextBusy ? now : 0;
      agentAwaitingApproval = nextApproval;
      syncThinkingPulseAttr();
      return;
    }

    const convKeyChanged = nextConvKey !== activeConversationKey;
    const convViewSwapped = Boolean(
      lastConversationViewEl &&
      nextConvViewEl &&
      nextConvViewEl !== lastConversationViewEl
    );
    const conversationChanged = convKeyChanged || convViewSwapped;

    if (conversationChanged) {
      activeConversationKey = nextConvKey;
      lastConversationViewEl = nextConvViewEl;
      conversationSwitchUntil = Math.max(conversationSwitchUntil, now + CONVERSATION_SWITCH_SETTLE_MS);
    } else if (nextConvViewEl) {
      lastConversationViewEl = nextConvViewEl;
    }

    const inSwitchSettle = conversationChanged || now < conversationSwitchUntil;
    const prevBusy = agentBusy;
    const prevApproval = agentAwaitingApproval;

    agentBusy = nextBusy;
    agentAwaitingApproval = nextApproval;
    syncThinkingPulseAttr();

    if (inSwitchSettle) {
      agentBusySince = nextBusy ? now : 0;
      return;
    }

    if (!prevBusy && nextBusy) {
      agentBusySince = now;
    }

    if (!zenHidden && soundController) {
      if (prevBusy && !nextBusy) {
        const busyDuration = agentBusySince > 0 ? now - agentBusySince : 0;
        agentBusySince = 0;
        if (busyDuration >= MIN_BUSY_FOR_CHIME_MS && typeof soundController.playTaskComplete === 'function') {
          lastAtelierChimeKind = 'done';
          lastAtelierChimeAt = nowPerfMs();
          soundController.playTaskComplete();
        }
      }
      if (!prevApproval && nextApproval && typeof soundController.playApprovalNeeded === 'function') {
        lastAtelierChimeKind = 'approval';
        lastAtelierChimeAt = nowPerfMs();
        soundController.playApprovalNeeded();
      }
    } else if (!nextBusy) {
      agentBusySince = 0;
    }
  }

  function scheduleAgentStateCheck() {
    if (destroyed || agentCheckTimer) return;
    agentCheckTimer = window.setTimeout(() => {
      agentCheckTimer = 0;
      evaluateAgentLifecycleState();
    }, AGENT_STATE_DEBOUNCE_MS);
  }

  function handleVisibilityChange() {
    if (destroyed) return;
    scheduleAgentStateCheck();
  }

  function reconcileDom() {
    if (destroyed) return;
    ensureStylesheet();
    applyRootAttributes();
    if (zenHidden) {
      syncZenDomVisibility();
      if (!hasInitializedAgentState) {
        evaluateAgentLifecycleState();
      } else {
        scheduleAgentStateCheck();
      }
      return;
    }
    const pass = createPassCache();
    ensureAsciiBackdrop(pass);
    ensureHeaderControls(pass);
    reconcileModelSelectorPanel();
    syncTriggerEffortTheme(undefined, pass);
    if (!hasInitializedAgentState) {
      evaluateAgentLifecycleState();
    } else {
      scheduleAgentStateCheck();
    }
  }

  function scheduleReconcile(urgent) {
    if (destroyed) return;
    if (urgent) {
      if (reconcileTimer && reconcileUrgent) return;
      if (reconcileTimer) {
        window.clearTimeout(reconcileTimer);
        reconcileTimer = 0;
      }
      reconcileUrgent = true;
      reconcileTimer = window.setTimeout(() => {
        reconcileTimer = 0;
        reconcileUrgent = false;
        reconcileDom();
      }, FAST_RECONCILE_MS);
      return;
    }

    if (reconcileTimer && reconcileUrgent) return;
    if (reconcileTimer) {
      window.clearTimeout(reconcileTimer);
      reconcileTimer = 0;
    }
    reconcileUrgent = false;
    reconcileTimer = window.setTimeout(() => {
      reconcileTimer = 0;
      reconcileDom();
    }, ROUTINE_RECONCILE_MS);
  }

  function isAtelierOwnedNode(node) {
    if (!node) return false;
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el) return false;
    if (typeof el.hasAttribute === 'function' && el.hasAttribute('data-ag-atelier-owned')) {
      return true;
    }
    if (typeof el.matches === 'function' && el.matches(ATELIER_OWNED_SELECTOR)) {
      return true;
    }
    if (typeof el.closest === 'function' && el.closest(ATELIER_OWNED_SELECTOR)) {
      return true;
    }
    return false;
  }

  function isModelPanelRelated(node) {
    if (!node || node.nodeType !== 1) return false;
    if (
      mountedPanelEl &&
      (node === mountedPanelEl ||
        (typeof mountedPanelEl.contains === 'function' && mountedPanelEl.contains(node)))
    ) {
      return true;
    }
    if (typeof node.matches === 'function' && node.matches(MODEL_PANEL_HINT_SELECTOR)) {
      return true;
    }
    if (typeof node.closest === 'function' && node.closest(MODEL_PANEL_HINT_SELECTOR)) {
      return true;
    }
    return false;
  }

  function isModelPanelMutation(mutation) {
    if (isModelPanelRelated(mutation.target)) return true;
    if (mutation.type === 'childList') {
      const added = mutation.addedNodes;
      for (let i = 0; i < added.length; i += 1) {
        const node = added[i];
        if (node.nodeType !== 1) continue;
        if (isModelPanelRelated(node)) return true;
        if (
          added.length <= 4 &&
          node.firstElementChild &&
          typeof node.querySelector === 'function' &&
          node.querySelector(MODEL_PANEL_HINT_SELECTOR)
        ) {
          return true;
        }
      }
      const removed = mutation.removedNodes;
      for (let i = 0; i < removed.length; i += 1) {
        const node = removed[i];
        if (node.nodeType !== 1) continue;
        if (isModelPanelRelated(node)) return true;
      }
    }
    return false;
  }

  function isMutationPurelyAtelierOwned(mutation) {
    if (isAtelierOwnedNode(mutation.target)) {
      return true;
    }
    if (mutation.type === 'childList') {
      const added = mutation.addedNodes;
      const removed = mutation.removedNodes;
      if (added.length > 0 && removed.length === 0) {
        let allOwned = true;
        for (let i = 0; i < added.length; i += 1) {
          if (!isAtelierOwnedNode(added[i])) {
            allOwned = false;
            break;
          }
        }
        if (allOwned) return true;
      }
    }
    return false;
  }

  function updateLocalConfig(patchOrFull, notifyHost) {
    if (destroyed) return currentConfig;
    currentConfig = mergeConfig(currentConfig, patchOrFull);

    applyRootAttributes();
    syncSoundController();

    if (asciiController) {
      asciiController.setScene(currentConfig.asciiScene);
      asciiController.setOpacity(currentConfig.asciiOpacity);
      asciiController.setReducedMotion(currentConfig.reducedMotion);
      if (typeof asciiController.setPaused === 'function') {
        asciiController.setPaused(zenHidden);
      }
    }

    if (settingsPopoverController) {
      settingsPopoverController.updateConfig(currentConfig);
    }

    syncTriggerEffortTheme(currentConfig.effortLevel);
    syncThinkingPulseAttr();

    if (zenHidden) {
      if (effortSliderController) {
        teardownEffortSlider(false);
      }
    } else if (!currentConfig.effortSlider) {
      teardownEffortSlider();
    } else if (effortSliderController) {
      reconcileModelSelectorPanel();
      if (effortSliderController) {
        effortSliderController.setLevel(currentConfig.effortLevel);
        if (typeof effortSliderController.setScene === 'function') {
          effortSliderController.setScene(currentConfig.asciiScene);
        }
        effortSliderController.setSpillIntensity(currentConfig.effortSpill);
        effortSliderController.setReducedMotion(currentConfig.reducedMotion);
      }
    } else {
      reconcileModelSelectorPanel();
    }

    if (notifyHost) {
      sendHostControl({
        action: 'setConfig',
        patch: patchOrFull,
        config: currentConfig
      });
    }

    return { ...currentConfig };
  }

  function diagnose() {
    const selectors = {};
    const keys = HOST_SELECTORS ? Object.keys(HOST_SELECTORS) : [];
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      try {
        selectors[key] = queryHostAll(document, key).length;
      } catch {
        selectors[key] = 0;
      }
    }
    return {
      version: VERSION,
      platform: HOST_PLATFORM,
      scene: currentConfig.asciiScene,
      zenHidden,
      agentBusy,
      awaitingApproval: agentAwaitingApproval,
      selectors,
      webgl:
        asciiController && typeof asciiController.getDebugInfo === 'function'
          ? asciiController.getDebugInfo()
          : null,
      sound: soundController ? soundController.getStats() : null,
      config: { ...currentConfig }
    };
  }

  function destroyAtelier() {
    if (destroyed) return;
    destroyed = true;

    if (reconcileTimer) {
      window.clearTimeout(reconcileTimer);
      reconcileTimer = 0;
    }
    if (agentCheckTimer) {
      window.clearTimeout(agentCheckTimer);
      agentCheckTimer = 0;
    }
    clearZenToast();
    reconcileUrgent = false;
    zenHidden = false;
    hasInitializedAgentState = false;
    agentBusy = false;
    agentBusySince = 0;
    agentAwaitingApproval = false;
    activeConversationKey = '';
    lastConversationViewEl = null;
    conversationSwitchUntil = 0;
    cachedStyleEl = null;
    cachedSettingsRootEl = null;
    cachedBadgeEl = null;
    lastSyncedBadgeText = '';

    if (domObserver) {
      domObserver.disconnect();
      domObserver = null;
    }

    document.removeEventListener('DOMContentLoaded', reconcileDom);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    document.removeEventListener('pointerdown', handleAudioGestureUnlock, true);
    document.removeEventListener('keydown', handleAtelierShortcutKeydown, true);
    document.removeEventListener('keydown', handleAudioKeydown, true);
    document.removeEventListener('click', handleGlobalAstralClick, true);
    window.removeEventListener('popstate', handleConversationNavigation);
    window.removeEventListener('hashchange', handleConversationNavigation);
    if (window.navigation && typeof window.navigation.removeEventListener === 'function') {
      try {
        window.navigation.removeEventListener('currententrychange', handleConversationNavigation);
      } catch {}
    }

    teardownNativeChimeSuppressor();
    teardownEffortSlider(false);

    if (soundController) {
      try { soundController.destroy(); } catch {}
      soundController = null;
    }

    if (settingsPopoverController) {
      try { settingsPopoverController.destroy(); } catch {}
      settingsPopoverController = null;
    }

    if (injectedTopbarEl) {
      injectedTopbarEl.remove();
      injectedTopbarEl = null;
    }

    if (asciiController) {
      try { asciiController.destroy(); } catch {}
      asciiController = null;
    }

    if (asciiLayerEl) {
      asciiLayerEl.remove();
      asciiLayerEl = null;
    }

    if (asciiScrimEl) {
      asciiScrimEl.remove();
      asciiScrimEl = null;
    }

    const styleEl = document.getElementById(STYLE_ID);
    if (styleEl) {
      styleEl.remove();
    }

    const leftoverOwned = document.querySelectorAll('[data-ag-atelier-owned="1"], .at-zen-toast');
    for (let i = 0; i < leftoverOwned.length; i += 1) {
      leftoverOwned[i].remove();
    }

    const zenHiddenNodes = document.querySelectorAll('[data-ag-zen-hidden="1"]');
    for (let i = 0; i < zenHiddenNodes.length; i += 1) {
      restoreNodeFromZen(zenHiddenNodes[i]);
    }

    const effortTagged = document.querySelectorAll('[data-ag-atelier-effort-badge="1"]');
    for (let i = 0; i < effortTagged.length; i += 1) {
      effortTagged[i].removeAttribute('data-ag-atelier-effort-badge');
      effortTagged[i].removeAttribute('data-effort');
    }

    const modeHidden = document.querySelectorAll('.at-chat-only-thread');
    for (let i = 0; i < modeHidden.length; i += 1) {
      modeHidden[i].classList.remove('at-chat-only-thread');
    }

    const root = document.documentElement;
    if (root) {
      root.removeAttribute('data-ag-atelier');
      root.removeAttribute('data-ag-scene');
      root.removeAttribute('data-ag-mode');
      root.removeAttribute('data-ag-effort');
      root.removeAttribute('data-ag-effort-enabled');
      root.removeAttribute('data-ag-message-boxes');
      root.removeAttribute('data-ag-reduced-motion');
      root.removeAttribute('data-ag-palette');
      root.removeAttribute('data-ag-platform');
      root.removeAttribute('data-ag-zen');
      root.removeAttribute('data-ag-agent-busy');
      if (root.style && typeof root.style.removeProperty === 'function') {
        root.style.removeProperty('--at-msg-box-opacity');
      }
    }

    if (window.__agAtelier === publicApi) {
      delete window.__agAtelier;
    }
  }

  const publicApi = Object.freeze({
    version: VERSION,
    applyConfig(patchOrConfig) {
      return updateLocalConfig(patchOrConfig, false);
    },
    getConfig() {
      return { ...currentConfig };
    },
    getSoundStats() {
      return soundController ? soundController.getStats() : null;
    },
    diagnose,
    setZen,
    toggleZen,
    destroy: destroyAtelier
  });

  window.__agAtelier = publicApi;

  // Global keyboard shortcuts (layout-independent via ev.code):
  //   Alt+Shift+A -> toggle Settings popover
  //   Alt+Shift+Z -> toggle Zen / Screenshare Hide
  function handleAtelierShortcutKeydown(ev) {
    if (destroyed || ev.repeat || ev.isComposing) return;
    if (!ev.altKey || !ev.shiftKey || ev.ctrlKey || ev.metaKey) return;
    if (ev.code === 'KeyA') {
      ev.preventDefault();
      ev.stopPropagation();
      toggleSettingsPopover();
      return;
    }
    if (ev.code === 'KeyZ') {
      ev.preventDefault();
      ev.stopPropagation();
      toggleZen();
    }
  }

  // Global passive astral & magical UI sound hooks (unlocked on first gesture, torn down cleanly on destroy)
  function handleAudioGestureUnlock() {
    if (destroyed || zenHidden || !soundController) return;
    soundController.unlock();
  }

  function isComposerInputEl(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.tagName === 'TEXTAREA') return true;
    if (el.isContentEditable) return true;
    if (typeof el.closest === 'function' && el.closest('[contenteditable="true"], [data-testid="composer-input"]')) {
      return true;
    }
    return false;
  }

  function handleAudioKeydown(ev) {
    if (destroyed || zenHidden || !soundController) return;
    if (ev && ev.isTrusted === false) return;
    soundController.unlock();
    if (
      ev.key === 'Enter' &&
      !ev.shiftKey &&
      !ev.ctrlKey &&
      !ev.altKey &&
      !ev.metaKey &&
      !ev.isComposing &&
      ev.keyCode !== 229
    ) {
      const target = ev.target;
      if (isComposerInputEl(target)) {
        const text = (target.value !== undefined ? target.value : target.textContent || '').trim();
        if (text.length > 0) {
          soundController.playMessageSend();
        }
      }
    }
  }

  function handleGlobalAstralClick(ev) {
    if (destroyed || zenHidden || !soundController) return;
    if (ev && ev.isTrusted === false) return;
    const target = ev.target;
    if (!target || target.nodeType !== 1 || typeof target.closest !== 'function') return;
    // Atelier's own popover & effort slider emit bespoke musical cues directly
    if (target.closest('.at-settings-root, .at-popover, .at-effort-section')) return;

    const navTarget = target.closest(CONVERSATION_NAV_SELECTOR);
    if (
      navTarget &&
      !target.closest('[data-testid="conversation-kebab"], [data-testid="conversation-archive-button"], [aria-haspopup="menu"], [aria-haspopup="listbox"]')
    ) {
      const isAlreadySelectedRow =
        navTarget.getAttribute('data-selected') === 'true' ||
        navTarget.getAttribute('aria-current') === 'page';
      if (!isAlreadySelectedRow) {
        markConversationSwitch();
      }
    }

    const sendBtn = target.closest(
      '[data-testid="send-button"], [data-testid="composer-send-button"], .at-send-btn, button[aria-label*="Send" i], button[title*="Send" i]'
    );
    if (sendBtn && !sendBtn.disabled) {
      soundController.playMessageSend();
      return;
    }

    const menuTrigger = target.closest(
      '[data-testid="model-selector-trigger"], [data-testid="model-picker-trigger"], [aria-haspopup="menu"], [aria-haspopup="listbox"]'
    );
    if (menuTrigger) {
      const isExpanded =
        menuTrigger.getAttribute('aria-expanded') === 'true' ||
        menuTrigger.getAttribute('data-state') === 'open' ||
        menuTrigger.hasAttribute('data-popup-open');
      if (isExpanded) {
        soundController.playClose();
      } else {
        soundController.playOpen();
      }
      return;
    }

    const interactive = target.closest(
      'button, [role="button"], [role="menuitem"], [role="option"], [role="tab"], [data-testid="conversation-row-sidebar"], a[href]'
    );
    if (interactive && !interactive.disabled && interactive.getAttribute('aria-disabled') !== 'true') {
      soundController.playTap();
    }
  }

  installNativeChimeSuppressor();
  document.addEventListener('pointerdown', handleAudioGestureUnlock, true);
  document.addEventListener('keydown', handleAtelierShortcutKeydown, true);
  document.addEventListener('keydown', handleAudioKeydown, true);
  document.addEventListener('click', handleGlobalAstralClick, true);
  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('popstate', handleConversationNavigation);
  window.addEventListener('hashchange', handleConversationNavigation);
  if (window.navigation && typeof window.navigation.addEventListener === 'function') {
    try {
      window.navigation.addEventListener('currententrychange', handleConversationNavigation);
    } catch {}
  }

  ensureStylesheet();
  applyRootAttributes();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', reconcileDom, { once: true });
  } else {
    reconcileDom();
  }

  if (typeof MutationObserver === 'function') {
    domObserver = new MutationObserver((mutations) => {
      if (destroyed) return;
      let hasRelevant = false;
      let isUrgent = false;
      for (let i = 0; i < mutations.length; i += 1) {
        const mutation = mutations[i];
        if (isMutationPurelyAtelierOwned(mutation)) {
          continue;
        }
        hasRelevant = true;
        if (isModelPanelMutation(mutation)) {
          isUrgent = true;
          break;
        }
      }
      if (hasRelevant) {
        scheduleReconcile(isUrgent);
        scheduleAgentStateCheck();
      }
    });

    const observeTarget = document.documentElement || document;
    if (observeTarget) {
      domObserver.observe(observeTarget, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: [
          'class',
          'hidden',
          'aria-hidden',
          'aria-busy',
          'aria-label',
          'aria-pressed',
          'aria-checked',
          'aria-selected',
          'data-state',
          'data-open',
          'disabled'
        ]
      });
    }
  }

  return {
    mounted: true,
    version: VERSION,
    config: { ...currentConfig }
  };
})();`;

  const placeholderIdx = templateSource.lastIndexOf(CONFIG_PLACEHOLDER);
  if (placeholderIdx === -1) {
    throw new Error('Bundle template compiler could not locate initial config placeholder');
  }
  const templatePrefix = templateSource.slice(0, placeholderIdx);
  const templateSuffix = templateSource.slice(placeholderIdx + CONFIG_PLACEHOLDER.length);

  function render(config = DEFAULT_CONFIG) {
    const initialConfig = sanitizeConfig(config || DEFAULT_CONFIG);
    const serializedConfig = JSON.stringify(initialConfig);
    return `${templatePrefix}${serializedConfig}${templateSuffix}`;
  }

  return Object.freeze({
    rootDir,
    version: ATELIER_VERSION,
    render
  });
}

/**
 * Compiles the full v0.4 CSS + JS runtime bundle for live Antigravity injection.
 * @param {{ rootDir?: string, config?: Partial<typeof DEFAULT_CONFIG> }} [options]
 * @returns {string}
 */
export function buildInjectBundle(options = {}) {
  return createBundleTemplate({ rootDir: options.rootDir }).render(options.config);
}
