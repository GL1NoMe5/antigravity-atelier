# Antigravity Atelier v0.4 — Design System & Component Spec

Visual language, token architecture, and DOM/CSS contracts for **Antigravity Atelier v0.4** — a zero-RPC, scene-driven quiet-luxury visual layer for Google Antigravity Desktop App.

---

## 1. Visual Direction

- **Scene-Native Atmosphere:** There is no separate theme toggle. The active background scene (`data-ag-scene`) governs every surface, specular hairline, elevation shadow, ink hierarchy, accent, and syntax color across the entire workspace.
- **Quiet-Luxury Optical Glass:** Frosted translucent surfaces use a balanced GPU blur sweet spot (`12px–18px`), specular top bevels, and calm ambient elevation so prose stays effortless to read over bright skies, water caustics, or galactic detail without muddy visual clutter.
- **Architectural Precision:** Refined radii (`12px` floating windows, `10px` cards/composer, `7px` controls/rows, `5px` compact chips). Pill radii (`999px`) are reserved strictly for the compact toggle switch track and circular slider knob.
- **Single Bespoke Vector System:** Every icon comes from `src/ui/icons.mjs` on a uniform `16x16` grid (`1.4px` stroke), paired with a custom Antigravity rising-arch logo mark rendered directly on chrome.
- **Hard Invariants:** Zero external network fetches, zero emojis in UI chrome, zero React Fiber or RPC calls, and 100% `[data-ag-atelier="1"]` CSS scoping so stripping the root attribute instantly restores stock Antigravity UI.

---

## 2. Root Attribute Contract (`document.documentElement`)

| Attribute | Values | Purpose |
| --- | --- | --- |
| `data-ag-atelier` | `"1"` | Master switch; removing reverts all Atelier CSS immediately |
| `data-ag-scene` | `"milkyway"` (default) \| `"underwater"` \| `"beach"` \| `"off"` | Drives both the WebGL2 ASCII canvas and all UI color tokens (`beach` activates soft daylight light mode) |
| `data-ag-effort-enabled` | `"1"` \| `"0"` | Toggles the elemental Effort Slider vs native host effort buttons |
| `data-ag-reduced-motion` | `"1"` (optional) | Mirrors `prefers-reduced-motion: reduce` from user configuration |

---

## 3. Scene-Driven Token Sets (`src/styles/tokens.css`)

All custom properties are scoped strictly under `[data-ag-atelier="1"]` and keyed by `[data-ag-scene="..."]`. All text pairings satisfy WCAG AA (>= 4.5:1) contrast across all four scenes.

| Token | `milkyway` (default) | `underwater` | `beach` (light) | `off` (neutral) |
| --- | --- | --- | --- | --- |
| `--at-sidebar-solid` | `#0A0B13` | `#071116` | `#EAF0F1` | `#0E0E11` |
| `--at-canvas` | `#0D0F18` | `#09151C` | `#9ECDE0` | `#121216` |
| `--at-card` | `#141724` | `#0F2029` | `#F3F1EB` | `#19191E` |
| `--at-raised` | `#1D2132` | `#172D38` | `rgba(245,243,237,0.90)` | `#232329` |
| `--at-code-bg` | `rgba(8,10,18,0.90)` | `rgba(6,15,21,0.91)` | `rgba(233,239,241,0.94)` | `#0E0E12` |
| `--at-border` | `rgba(226,232,255,0.095)` | `rgba(206,246,250,0.095)` | `rgba(16,58,84,0.125)` | `rgba(244,244,250,0.085)` |
| `--at-border-strong` | `rgba(226,232,255,0.165)` | `rgba(206,246,250,0.175)` | `rgba(16,58,84,0.205)` | `rgba(244,244,250,0.155)` |
| `--at-text` | `#F4F6FC` | `#EFF8FA` | `#102A3C` | `#F4F4F7` |
| `--at-text-2` | `#C6CDE3` | `#B8D6DE` | `#2C4C62` | `#C2C4CE` |
| `--at-muted` | `#939CBA` | `#85ABB6` | `#38556A` | `#9193A0` |
| `--at-accent` | `#A494F6` | `#45D5CC` | `#087292` | `#E6E8F0` |
| `--at-accent-2` | `#7E6CE0` | `#24A8A2` | `#065D78` | `#BFC3D2` |
| `--at-accent-fg` | `#0D0B18` | `#051618` | `#FAF8F3` | `#101014` |
| `--at-diff-add` | `#5DD19E` | `#50D8A0` | `#086442` | `#5AC890` |
| `--at-diff-del` | `#F07385` | `#F2787B` | `#A72636` | `#EB6E76` |
| `--at-effort-low` | `#A2E2FF` | `#A8EAFF` | `#066296` | `#AAE1F8` |
| `--at-effort-med` | `#6ADBD6` | `#45D5CC` | `#056C70` | `#75D5CD` |
| `--at-effort-high` | `#F3A982` | `#F7A987` | `#A54310` | `#EDA17B` |
| `--at-effort-xhigh` | `#C9BAFC` | `#C3ADFC` | `#5432C2` | `#CCBCF7` |

### Scene Canvas Palette Harmony (`src/effects/ascii-canvas.mjs`)
- **`milkyway`:** Night sky `#0C0E18`, galactic core `#E8C99B` / `#C4B5FD` / `#818CF8`, nebula hues `#7C6AF2` / `#C084FC` / `#38BDF8`, crescent moon and alpine horizon with lake reflection.
- **`underwater`:** Pelagic teal `#09151C`, caustic sun shafts `#67E8F9` / `#A5F3FC`, coral arch, manta silhouette, swaying kelp, jellyfish, and golden fish over seabed sand.
- **`beach`:** Bright coastal zenith sky, warm midday sun and clouds, turquoise lagoon with white sailboat, lush tropical island, gentle surf, golden shoreline sand, and palms.
- **`off`:** Pure `--at-canvas` `#121216` with the WebGL2 renderer paused at `0 FPS`.

---

## 4. Typography, Spacing & Radii

- **Sans (`--at-font-sans`):** `"Geist", "IBM Plex Sans", "Segoe UI Variable", "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif`
- **Mono (`--at-font-mono`):** `"JetBrains Mono", "Geist Mono", "Cascadia Code", "Cascadia Mono", Consolas, ui-monospace, monospace`
- **Type Scale:** `11px` micro/timestamps/ticks, `12px` labels/meta/code, `13px` navigation/controls/menu rows, `14px` body prose, `14.5px` brand wordmark. Weights `400`, `500`, `600` only, with `font-variant-numeric: tabular-nums` on timestamps, percentages, diffs, and counts.
- **4px Spacing Scale:** `4, 8, 12, 16, 20, 24, 32`.
- **Radii:** `--at-r-win: 12px`, `--at-r-card: 10px`, `--at-r-ctrl: 7px`, `--at-r-sm: 5px`, `--at-r-pill: 999px` (switches and circular thumb only).

---

## 5. Custom Icon Module (`src/ui/icons.mjs`)

Pure browser-ready ESM with zero `innerHTML`:
- `createLogoMark({ size = 20, className = 'at-logo-svg' })` — Sculpted rising Antigravity arch with flared terminals and a floating inner levitation point.
- `createIcon(name, { size = 16, className = 'at-icon', label })` — Strict `16x16` grid, `1.4px` stroke, `currentColor`.
- Available icon names: `chat`, `agent`, `settings`, `plus`, `send`, `chevron-down`, `chevron-right`, `check`, `search`, `sidebar`, `revert`, `thread`, `folder`, `code`, `eye-off`, `close`.

---

## 6. Component Anatomy & DOM Contracts

### A. Sidebar (`[data-testid="sidebar-split"]`)
- Width `248px` (`min 232px`, `max 272px`), frosted translucent surface with a `1px` hairline border.
- `.at-sidebar-header` (`48px`): `createLogoMark()` + `Antigravity` wordmark on the left; flat `26x26px` `+` icon button (`New conversation`) on the right.
- Sections: `Conversations` and `Projects`.
- `.at-nav-item` (`30px` tall): `15px` icon + truncated `.at-nav-label` + tabular relative time `.at-nav-time` (`2m`, `18m`, `1h`, `yesterday`).
- Active `.at-nav-item.is-active`: subtle elevated tint + crisp `2px` left `var(--at-accent)` indicator.
- `.at-sidebar-footer` (`36px`): status dot + `Local`.

### B. Composer (`[data-testid="agent-input-box"]`)
- Architectural translucent card (`border-radius: 10px`), focused rim highlight, placeholder `Ask anything or assign a task...`.
- `[data-testid="composer-footer"]`:
  - Left: `[data-testid="model-selector-trigger"]` displaying model name, `·` separator, effort badge (`Low` / `Medium` / `High` / `Extra High`) colored by `--at-effort-*`, and `chevron-down`.
  - Right: `.at-send-btn` crisp `28x28px` square action button (`var(--at-accent)` fill, `var(--at-accent-fg)` arrow icon).

### C. Model Selector Panel (`[data-testid="model-selector-panel"]`) & Effort Slider (`src/effects/effort-slider.mjs`)
- Editorial floating panel (`width: 316px`, `border-radius: 12px`, `position: relative; overflow: hidden`).
- `<canvas class="at-effort-backdrop">` at `z-index: 0`: renders the elemental atmosphere (`frost` / `liquid` / `vapor` / `cosmos`) anchored around the lower effort zone while keeping upper model rows crystal-clear.
- `.at-model-panel-head`: `Model` heading.
- `.at-model-list` -> `.at-model-row` (`[data-testid="model-selector-option"]`): clean `34px` row with model name and active selection accent.
- `.at-effort-section[data-effort="low|medium|high|xhigh"]`:
  - `.at-effort-header`: `Reasoning effort` left, active readout `.at-effort-badge` right (`Low Frost`, `Medium Liquid`, `High Vapor`, `Extra High Cosmos` with animated Codex Ultra prismatic opal sheen on `xhigh`).
  - `.at-effort-slider[role="slider"][tabindex="0"][data-dragging]`: `0%–100%` track geometry, `2–4` dynamic stops strictly matching real enabled native effort buttons.

### D. Settings Popover (`src/ui/settings-popover.mjs`)
- Compact `296px` macOS-style floating popover triggered by `Settings` (`aria-label="Atelier Settings"`).
- **Scene Picker (`Scene & Palette`):**
  - Active scene readout (`Milky Way`, `Underwater`, `Beach`, `Off`).
  - 3-column strip of live mini-thumbnail cards (`Underwater`, `Beach`, `Milky Way`) using cached offscreen static layers plus lightweight animated accents.
- **Control Rows (`.at-setting-row`):**
  - `Live background` (switch)
  - `Background opacity` (range + `%` readout)
  - `Effort effects` (switch)
  - `Effect intensity` (range + `%` readout)
- **Footer (`.at-popover-footer`):**
  - Ghost danger button `Uninstall & restore stock` -> inline confirmation `Restore stock Antigravity UI?` with `Yes, restore` and `Cancel`.

---

## 7. Performance & Motion Grammar (`src/styles/motion.css`, `src/runtime/bundle-builder.mjs`)

- **Motion Tokens:** `--at-ease: cubic-bezier(0.22, 1, 0.36, 1)`, `--at-ease-snap: cubic-bezier(0.16, 1, 0.3, 1)`, `--at-dur-fast: 150ms`, `--at-dur-med: 220ms`, `--at-dur-mode: 320ms`.
- **Compositor Hygiene:** Transitions animate non-layout properties only (`transform`, `opacity`, `color`, `background-color`, `border-color`), `.at-code-card` nested inside `.at-msg-assistant` avoids redundant nested `backdrop-filter`, CSS containment isolates cards and canvases, and `will-change: transform` is applied only during active interaction.
- **Runtime Hygiene:** `buildInjectBundle()` compacts injected CSS via `compactCss()`, ignores Atelier-owned DOM mutations in `MutationObserver`, coalesces model-panel mutations at `40ms` and routine background churn at `140ms`, and short-circuits redundant attribute writes.
- **Reduced Motion:** Strict `@media (prefers-reduced-motion: reduce)` and `[data-ag-reduced-motion="1"]` instant fallbacks pause all canvas loops at `0 FPS`.
