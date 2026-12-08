/**
 * Antigravity Atelier — Centralized Host DOM Selector Contract &
 * Native Effort Inspector/Activator
 *
 * Pure DOM selector definitions with primary + fallback tiers for both the
 * live Antigravity Desktop App renderer and the Interactive Visual Workbench.
 * Zero RPC, zero DB reads, zero React Fiber access, zero Node built-in imports.
 */

export const HOST_SELECTORS = Object.freeze({
  shell: Object.freeze([
    '.agy-shell',
    '[data-testid="agy-shell"]',
    '[data-testid="app-shell"]',
    '#root > .flex.h-screen',
    '#app > div'
  ]),
  sidebarSplit: Object.freeze([
    '[data-testid="sidebar-split"]',
    '[data-testid="left-sidebar"]',
    'aside.agy-sidebar',
    '.agy-shell > aside'
  ]),
  mainContentBody: Object.freeze([
    '[data-testid="main-content-body"]',
    '[data-testid="workspace-main"]',
    'main.agy-main',
    '.agy-shell main'
  ]),
  conversationView: Object.freeze([
    '[data-testid="conversation-view"]',
    '[data-testid="cascade-conversation-view"]',
    '[data-testid="message-list"]',
    '.agy-conversation-stream'
  ]),
  composerBox: Object.freeze([
    '[data-testid="agent-input-box"]',
    '[data-testid="composer-box"]',
    '[data-testid="chat-input-box"]',
    'form[data-composer]'
  ]),
  composerFooter: Object.freeze([
    '[data-testid="composer-footer"]',
    '[data-testid="agent-input-footer"]',
    '[data-testid="agent-input-box"] footer',
    '.at-composer-footer'
  ]),
  modelSelectorTrigger: Object.freeze([
    '[data-testid="model-selector-trigger"]',
    '[data-testid="model-picker-trigger"]',
    'button[aria-haspopup="listbox"][data-model-trigger]',
    '[data-testid="composer-footer"] button[aria-haspopup]'
  ]),
  modelSelectorPanel: Object.freeze([
    '[data-testid="model-selector-panel"]',
    '[data-testid="model-picker-panel"]',
    '[role="listbox"][data-model-panel]',
    '[data-radix-popper-content-wrapper] [role="menu"]'
  ]),
  effortGroupRow: Object.freeze([
    '[data-testid="model-selector-effort-group"]',
    '[data-testid="effort-group-row"]',
    '[data-effort-group]',
    '[data-testid="model-selector-panel"] [role="radiogroup"]',
    '.at-stock-effort-group'
  ]),
  effortOption: Object.freeze([
    '[data-testid="model-selector-effort-option"]',
    '[data-testid="effort-option"]',
    '[data-testid="model-selector-panel"] [data-effort-level]',
    '[data-testid="model-selector-effort-group"] button',
    '[data-testid="model-selector-panel"] [role="radio"]',
    '[data-testid="model-selector-panel"] [role="menuitemradio"]'
  ]),
  overviewPanelHost: Object.freeze([
    '[data-testid="overview-panel-host"]',
    '[data-testid="workspace-overview-panel"]',
    '.at-overview-host'
  ]),
  conversationList: Object.freeze([
    '[data-testid="conversation-list-sidebar"]',
    '[data-testid="conversation-list"]',
    '.at-nav-list',
    '[data-testid="sidebar-split"] nav',
    '[data-testid="sidebar-split"] ul'
  ]),
  conversationItem: Object.freeze([
    '[data-testid="conversation-row-sidebar"]',
    '[data-testid="conversation-item"]',
    '[data-testid="sidebar-conversation-item"]',
    '[data-conversation-id]',
    '.at-nav-item'
  ]),
  conversationTitle: Object.freeze([
    '[data-testid="conversation-title"]',
    '.at-nav-label',
    '.at-conv-title'
  ]),
  conversationTime: Object.freeze([
    '[data-testid="conversation-time"]',
    '.at-nav-time',
    '.at-nav-meta',
    'time'
  ]),
  newChatButton: Object.freeze([
    '[data-testid="new-chat-button"]',
    '[data-testid="new-conversation-button"]',
    '[data-action="new-chat"]',
    '.at-new-chat-btn'
  ])
});

export const SELECTORS = HOST_SELECTORS;
export const REQUIRED_SELECTOR_KEYS = Object.freeze(Object.keys(HOST_SELECTORS));

const CANONICAL_EFFORT_ORDER = Object.freeze(['low', 'medium', 'high', 'xhigh']);

const EFFORT_LABEL_MATCHERS = Object.freeze([
  ['xhigh', /^(?:·\s*)?(?:extra\s*high|x-?high|max(?:imum)?)(?:\s*[✓✔])?$/i],
  ['low', /^(?:·\s*)?low(?:\s*[✓✔])?$/i],
  ['medium', /^(?:·\s*)?med(?:ium)?(?:\s*[✓✔])?$/i],
  ['high', /^(?:·\s*)?high(?:\s*[✓✔])?$/i]
]);

const MODEL_ROW_NOISE_RE = /\b(?:gemini|claude|gpt|opus|sonnet|neon|carbon|hydrogen|orchestrator|usage|upgrade|limit)\b/i;

export function getSelectorTiers(key) {
  if (typeof key !== 'string' || !Object.hasOwn(HOST_SELECTORS, key)) {
    return Object.freeze([]);
  }
  return HOST_SELECTORS[key];
}

export function queryHost(doc, key) {
  const root = doc ?? (typeof globalThis.document !== 'undefined' ? globalThis.document : null);
  if (!root || typeof root.querySelector !== 'function') {
    return null;
  }

  const tiers = getSelectorTiers(key);
  for (let i = 0; i < tiers.length; i += 1) {
    try {
      const found = root.querySelector(tiers[i]);
      if (found) {
        return found;
      }
    } catch {
      // Ignore unsupported CSS selector syntax in older host environments.
    }
  }
  return null;
}

export function queryHostAll(doc, key) {
  const root = doc ?? (typeof globalThis.document !== 'undefined' ? globalThis.document : null);
  if (!root || typeof root.querySelectorAll !== 'function') {
    return [];
  }

  const tiers = getSelectorTiers(key);
  for (let i = 0; i < tiers.length; i += 1) {
    try {
      const nodeList = root.querySelectorAll(tiers[i]);
      if (nodeList && nodeList.length > 0) {
        if (nodeList.length === 1) {
          return [nodeList[0]];
        }
        const unique = [];
        const seen = new Set();
        for (let j = 0; j < nodeList.length; j += 1) {
          const item = nodeList[j];
          if (!seen.has(item)) {
            seen.add(item);
            unique.push(item);
          }
        }
        return unique;
      }
    } catch {
      // Ignore unsupported CSS selector syntax in older host environments.
    }
  }
  return [];
}

function readAttr(el, name) {
  if (!el || typeof el.getAttribute !== 'function') {
    return '';
  }
  const val = el.getAttribute(name);
  return typeof val === 'string' ? val : '';
}

function collapseText(raw) {
  return typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
}

function isHiddenByAtelier(el) {
  if (!el) return false;
  if (readAttr(el, 'data-ag-atelier-hidden-native') === '1') return true;
  if (typeof el.closest === 'function' && el.closest('[data-ag-atelier-hidden-native="1"]')) {
    return true;
  }
  return false;
}

function isElementUnavailable(el) {
  if (!el) return true;
  if (el.hidden === true || el.disabled === true) return true;
  if (readAttr(el, 'aria-disabled') === 'true' || readAttr(el, 'aria-hidden') === 'true') return true;
  if (readAttr(el, 'data-disabled') !== '' && readAttr(el, 'data-disabled') !== 'false') return true;
  if (readAttr(el, 'data-unavailable') === 'true') return true;
  if (el.style && el.style.display === 'none' && !isHiddenByAtelier(el)) {
    return true;
  }
  return false;
}

function isOptionSelected(el) {
  if (!el) return false;
  if (el.checked === true) return true;
  if (readAttr(el, 'aria-pressed') === 'true') return true;
  if (readAttr(el, 'aria-checked') === 'true') return true;
  if (readAttr(el, 'aria-selected') === 'true') return true;
  if (typeof el.hasAttribute === 'function' && el.hasAttribute('data-checked')) return true;
  if (readAttr(el, 'data-state') === 'checked' || readAttr(el, 'data-state') === 'on') return true;
  if (readAttr(el, 'data-active') === 'true' || readAttr(el, 'data-active') === '1') return true;
  if (el.classList && typeof el.classList.contains === 'function') {
    if (el.classList.contains('is-active') || el.classList.contains('active') || el.classList.contains('is-selected')) {
      return true;
    }
  }
  return false;
}

function resolveInteractiveOptionEl(el, panelEl) {
  if (!el || typeof el.closest !== 'function') return el;
  const hostItem = el.closest('[role="menuitemradio"], [role="menuitem"], [role="radio"], [role="option"], button');
  if (hostItem && hostItem !== panelEl) {
    if (!panelEl || typeof panelEl.contains !== 'function' || panelEl.contains(hostItem)) {
      return hostItem;
    }
  }
  return el;
}

export function normalizeEffortLevelFromElement(el) {
  if (!el) return null;
  const rawAttr = (
    readAttr(el, 'data-effort') ||
    readAttr(el, 'data-effort-level') ||
    readAttr(el, 'data-value') ||
    ''
  ).trim().toLowerCase();

  if (rawAttr === 'low' || rawAttr === 'medium' || rawAttr === 'high' || rawAttr === 'xhigh') {
    return rawAttr;
  }
  if (rawAttr === 'extra-high' || rawAttr === 'extra_high' || rawAttr === 'extrahigh' || rawAttr === 'max') {
    return 'xhigh';
  }
  if (rawAttr === 'med') return 'medium';

  const textLabel = collapseText(el.textContent || '');
  const ariaLabel = collapseText(readAttr(el, 'aria-label'));
  const combined = `${ariaLabel} ${textLabel}`.trim();
  // Never misclassify a model picker row (e.g. "Gemini 4 Neon Extra High") as a standalone effort option
  if (MODEL_ROW_NOISE_RE.test(combined)) {
    return null;
  }

  for (const candidate of [textLabel, ariaLabel]) {
    if (!candidate || candidate.length > 28) continue;
    for (const [level, re] of EFFORT_LABEL_MATCHERS) {
      if (re.test(candidate)) return level;
    }
  }
  return null;
}

/**
 * Inspects a host model selector panel and returns the REAL, enabled native
 * effort options currently offered by the active model.
 *
 * @param {Element | Document | null | undefined} panelEl
 * @returns {{
 *   groupEl: Element | null,
 *   options: Array<{ level: string, el: Element, selected: boolean }>,
 *   levels: string[],
 *   activeLevel: string | null
 * }}
 */
export function inspectNativeEffortOptions(panelEl) {
  if (!panelEl) {
    return { groupEl: null, options: [], levels: [], activeLevel: null };
  }

  let groupEl = queryHost(panelEl, 'effortGroupRow');
  const rawList =
    (groupEl && groupEl !== panelEl ? queryHostAll(groupEl, 'effortOption') : []) || [];
  let candidates = rawList.length > 0 ? rawList : queryHostAll(panelEl, 'effortOption');

  if (candidates.length === 0 && typeof panelEl.querySelectorAll === 'function') {
    candidates = Array.from(
      panelEl.querySelectorAll('[role="menuitemradio"], [role="menuitem"], [role="radio"], [role="option"], button')
    );
  }

  const byLevel = new Map();
  let activeLevel = null;

  for (let i = 0; i < candidates.length; i += 1) {
    const rawEl = candidates[i];
    const rowEl = resolveInteractiveOptionEl(rawEl, panelEl);
    if (isElementUnavailable(rawEl) || isElementUnavailable(rowEl)) continue;
    // Never inspect Atelier-owned slider buttons as native host controls
    if (readAttr(rawEl, 'data-ag-atelier-owned') === '1' || readAttr(rowEl, 'data-ag-atelier-owned') === '1') continue;
    if (typeof rawEl.closest === 'function' && rawEl.closest('[data-ag-atelier-owned="1"]')) continue;

    const level = normalizeEffortLevelFromElement(rawEl) || (rowEl !== rawEl ? normalizeEffortLevelFromElement(rowEl) : null);
    if (!level) continue;

    const selected = isOptionSelected(rawEl) || (rowEl !== rawEl && isOptionSelected(rowEl));
    if (!byLevel.has(level)) {
      byLevel.set(level, { level, el: rowEl, selected });
    }
    if (selected) {
      activeLevel = level;
    }
  }

  const options = [];
  for (const lvl of CANONICAL_EFFORT_ORDER) {
    const entry = byLevel.get(lvl);
    if (entry) options.push(entry);
  }
  const levels = options.map((item) => item.level);

  if (!groupEl && options.length >= 2 && typeof options[0].el?.closest === 'function') {
    const candidateGroup = options[0].el.closest('[role="group"], [role="radiogroup"]');
    if (
      candidateGroup &&
      candidateGroup !== panelEl &&
      (typeof panelEl.contains !== 'function' || panelEl.contains(candidateGroup)) &&
      options.every((opt) => typeof candidateGroup.contains === 'function' && candidateGroup.contains(opt.el))
    ) {
      groupEl = candidateGroup;
    }
  }

  if (activeLevel && !levels.includes(activeLevel)) {
    activeLevel = levels.length > 0 ? levels[levels.length - 1] : null;
  }

  return { groupEl, options, levels, activeLevel };
}

/**
 * Finds the active effort-bearing host panel: prefers a standalone native
 * "Thinking effort" submenu (as used in Live Antigravity) over the outer model
 * panel so model rows are never overlapped or replaced.
 *
 * @param {Document | null | undefined} doc
 * @returns {{
 *   panelEl: Element,
 *   isSubmenu: boolean,
 *   nativeInfo: ReturnType<typeof inspectNativeEffortOptions>
 * } | null}
 */
export function findNativeEffortPanel(doc) {
  const root = doc ?? (typeof globalThis.document !== 'undefined' ? globalThis.document : null);
  if (!root || typeof root.querySelectorAll !== 'function') {
    return null;
  }

  const menus = root.querySelectorAll('[role="menu"], [role="listbox"], [data-testid="model-selector-panel"]');
  for (let i = menus.length - 1; i >= 0; i -= 1) {
    const m = menus[i];
    if (!m || !m.isConnected || isElementUnavailable(m)) continue;
    if (readAttr(m, 'data-ag-atelier-owned') === '1') continue;
    if (typeof m.closest === 'function' && m.closest('[data-ag-atelier-owned="1"]')) continue;

    const menuText = collapseText(m.textContent || '');
    const isOuterModelList = MODEL_ROW_NOISE_RE.test(menuText);
    const nativeInfo = inspectNativeEffortOptions(m);
    if (nativeInfo.levels.length < 2) continue;

    if (!isOuterModelList) {
      return { panelEl: m, isSubmenu: true, nativeInfo };
    }
    if (
      nativeInfo.groupEl &&
      nativeInfo.groupEl !== m &&
      !MODEL_ROW_NOISE_RE.test(collapseText(nativeInfo.groupEl.textContent || ''))
    ) {
      return { panelEl: m, isSubmenu: false, nativeInfo };
    }
  }

  return null;
}

/**
 * Activates the real native host effort option matching `level` via genuine DOM
 * events + `.click()`, ensuring React, Radix UI, and vanilla controls respond.
 *
 * @param {string} level
 * @param {Element | Document | null | undefined} panelEl
 * @returns {{ activated: boolean, level: string | null }}
 */
export function activateNativeEffortOption(level, panelEl) {
  if (!panelEl || typeof level !== 'string') {
    return { activated: false, level: null };
  }
  const info = inspectNativeEffortOptions(panelEl);
  if (info.options.length === 0) {
    return { activated: false, level: null };
  }

  const match =
    info.options.find((opt) => opt.level === level) ||
    (level === 'xhigh' ? info.options[info.options.length - 1] : null);

  if (!match || !match.el) {
    return { activated: false, level: null };
  }

  const el = match.el;
  try {
    if (typeof el.dispatchEvent === 'function') {
      if (typeof globalThis.PointerEvent === 'function') {
        el.dispatchEvent(new globalThis.PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
      }
      if (typeof globalThis.MouseEvent === 'function') {
        el.dispatchEvent(new globalThis.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
      }
    }
    if (typeof el.click === 'function') {
      el.click();
    }
    if (typeof el.dispatchEvent === 'function') {
      if (typeof globalThis.PointerEvent === 'function') {
        el.dispatchEvent(new globalThis.PointerEvent('pointerup', { bubbles: true, cancelable: true, button: 0 }));
      }
      if (typeof globalThis.MouseEvent === 'function') {
        el.dispatchEvent(new globalThis.MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }));
      }
    }
    return { activated: true, level: match.level };
  } catch {
    return { activated: false, level: null };
  }
}
