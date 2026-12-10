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
| `data-ag-atelier` | `"1"` | Master switch; removing reverts all Atelier CSS immediately (also temporarily cleared while Zen hide is active) |
| `data-ag-scene` | `"milkyway"` (default) \| `"underwater"` \| `"beach"` \| `"dragon"` \| `"kyoto"` \| `"off"` | Drives both the WebGL2 ASCII canvas (with 320 ms GPU dissolve) and all UI color tokens (`beach` and `dragon` activate soft daylight light modes; `kyoto` provides warm low-blue-light dark coding comfort) |
| `data-ag-platform` | `"windows"` \| `"macos"` \| `"linux"` | Applies platform-specific chrome positioning refinements (e.g. macOS traffic-light clearance) |
| `data-ag-effort-enabled` | `"1"` \| `"0"` | Toggles the elemental Effort Slider vs native host effort buttons |
| `data-ag-effort` | `"low"` \| `"medium"` \| `"high"` \| `"xhigh"` | Mirrors the active reasoning effort stop for composer Thinking Pulse tinting |
| `data-ag-message-boxes` | `"1"` \| `"0"` | Enables translucent liquid-glass message boxes (`--at-msg-box-opacity` controls density `0..1`) |
| `data-ag-reduced-motion` | `"1"` (optional) | Mirrors **Still mode** / `prefers-reduced-motion: reduce` from user configuration |
| `data-ag-agent-busy` | `"1"` (optional) | Pure-DOM signal when the agent is actively generating and `thinkingPulse` is enabled |
| `data-ag-zen` | `"1"` (optional) | Active during instant `Alt+Shift+Z` Zen / Screenshare hide (0% GPU/audio, config preserved) |

---

## 3. Scene-Driven Token Sets (`src/styles/tokens.css`)

All custom properties are scoped strictly under `[data-ag-atelier="1"]` and keyed by `[data-ag-scene="..."]`. All text pairings satisfy WCAG AA (>= 4.5:1) contrast across all six scenes.

| Token | `milkyway` (default) | `underwater` | `beach` (light) | `dragon` (light) | `kyoto` (warm dark) | `off` (neutral) |
| --- | --- | --- | --- | --- | --- | --- |
| `--at-sidebar-solid` | `#0A0B13` | `#071116` | `#EAF0F1` | `#E6F1ED` | `#120E0D` | `#0E0E11` |
| `--at-canvas` | `#0D0F18` | `#09151C` | `#9ECDE0` | `#B8CEC8` | `#100C0B` | `#121216` |
| `--at-card` | `#141724` | `#0F2029` | `#F3F1EB` | `#EFF5F2` | `#1D1715` | `#19191E` |
| `--at-raised` | `#1D2132` | `#172D38` | `rgba(245,243,237,0.90)` | `rgba(242,248,245,0.90)` | `#28201C` | `#232329` |
| `--at-code-bg` | `rgba(8,10,18,0.90)` | `rgba(6,15,21,0.91)` | `rgba(233,239,241,0.94)` | `rgba(227,238,234,0.94)` | `rgba(15,11,10,0.92)` | `#0E0E12` |
| `--at-border` | `rgba(226,232,255,0.095)` | `rgba(206,246,250,0.095)` | `rgba(16,58,84,0.125)` | `rgba(12,56,44,0.125)` | `rgba(255,224,184,0.10)` | `rgba(244,244,250,0.085)` |
| `--at-border-strong` | `rgba(226,232,255,0.165)` | `rgba(206,246,250,0.175)` | `rgba(16,58,84,0.205)` | `rgba(12,56,44,0.21)` | `rgba(255,224,184,0.18)` | `rgba(244,244,250,0.155)` |
| `--at-text` | `#F4F6FC` | `#EFF8FA` | `#081722` | `#091E19` | `#F8EFE4` | `#F4F4F7` |
| `--at-text-2` | `#C6CDE3` | `#B8D6DE` | `#152E42` | `#16362E` | `#D8C7B4` | `#C2C4CE` |
| `--at-muted` | `#939CBA` | `#85ABB6` | `#24435A` | `#2B5248` | `#AA9680` | `#9193A0` |
| `--at-accent` | `#A494F6` | `#45D5CC` | `#066080` | `#0A7855` | `#EAA24E` | `#E6E8F0` |
| `--at-accent-2` | `#7E6CE0` | `#24A8A2` | `#044D68` | `#075E42` | `#C87932` | `#BFC3D2` |
| `--at-accent-fg` | `#0D0B18` | `#051618` | `#FAF8F3` | `#F5FAF8` | `#18100A` | `#101014` |
| `--at-diff-add` | `#5DD19E` | `#50D8A0` | `#086442` | `#086644` | `#6CD098` | `#5AC890` |
| `--at-diff-del` | `#F07385` | `#F2787B` | `#A72636` | `#A62638` | `#F27C74` | `#EB6E76` |
| `--at-effort-low` | `#A2E2FF` | `#A8EAFF` | `#066296` | `#056191` | `#A8DFF5` | `#AAE1F8` |
| `--at-effort-med` | `#6ADBD6` | `#45D5CC` | `#056C70` | `#076D52` | `#77D8C0` | `#75D5CD` |
| `--at-effort-high` | `#F3A982` | `#F7A987` | `#A54310` | `#A34210` | `#F5AD7A` | `#EDA17B` |
| `--at-effort-xhigh` | `#C9BAFC` | `#C3ADFC` | `#5432C2` | `#5232BE` | `#D8B9FA` | `#CCBCF7` |

### Scene Canvas Palette Harmony (`src/effects/ascii-canvas.mjs`)
- **`milkyway`:** Night sky `#0C0E18`, galactic core `#E8C99B` / `#C4B5FD` / `#818CF8`, nebula hues `#7C6AF2` / `#C084FC` / `#38BDF8`, crescent moon and alpine horizon with lake reflection.
- **`underwater`:** Pelagic teal `#09151C`, caustic sun shafts `#67E8F9` / `#A5F3FC`, coral arch, manta silhouette, swaying kelp, jellyfish, and golden fish over seabed sand.
- **`beach`:** Bright coastal zenith sky, warm midday sun and clouds, turquoise lagoon with white sailboat, lush tropical island, gentle surf, golden shoreline sand, and palms.
- **`dragon`:** Misty celadon daylight `#B8CEC8`, porcelain-jade glass `#EFF5F2`, imperial jade accent `#0A7855`, pine-ink typography `#091E19`, terraced mountain village, and drifting celestial dragon silhouette.
- **`kyoto`:** Warm low-blue-light smoked cedar night `#100C0B`, burnished lantern amber `#EAA24E`, ivory parchment typography `#F8EFE4`, 3D perspective rainy Kyoto alley with receding machiya townhouses, projecting kawara eaves, glowing shoji & swaying noren curtains, restrained sakura-rose & electric-cyan neon blade signs, 8 receding chochin lanterns, overhead power cables, 5-tier Yasaka pagoda, mossy stone toro, and wet neon/amber flagstone rain ripples.
- **`off`:** Pure `--at-canvas` `#121216` with the WebGL2 renderer paused at `0 FPS` and all `--at-glass-filter*` / `--at-msg-box-filter*` tokens set to `none` for zero backdrop-blur passes.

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

### B. Composer (`[data-testid="agent-input-box"]`) & Thinking Pulse
- Architectural translucent card (`border-radius: 10px`), focused rim highlight, placeholder `Ask anything or assign a task...`.
- **Thinking Pulse:** When `html[data-ag-atelier="1"][data-ag-agent-busy="1"]:not([data-ag-reduced-motion="1"]):not([data-ag-zen="1"])` is active, `.surface-composer` / `.at-composer` displays a whisper-thin breathing specular rim (`@keyframes at-thinking-breathe`) subtly tinted by `data-ag-effort` (`low`, `medium`, `high`, `xhigh`).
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
- Compact `304px` macOS-style floating popover triggered by `Settings` (`aria-label="Atelier Settings"`) or `Alt+Shift+A`, with native Popover API + CSS Anchor Positioning and a viewport-clamped JS bounding-rect fallback when `position-area` is unavailable.
- **Scene Picker (`Scene & Palette`):**
  - Active scene readout (`Milky Way`, `Underwater`, `Beach`, `Jade Dragon`, `Kyoto Rain`, `Off`).
  - Balanced 5-card grid (`3 + 2`) of live mini-thumbnail previews (`Underwater`, `Beach`, `Milky Way`, `Jade Dragon`, `Kyoto Rain`) lazily initialized on first open (zero mount paint, zero synchronous repaints during slider drags).
- **Control Rows (`.at-setting-row`):**
  - `Background` (switch) & `Opacity` (range + `%` readout)
  - **`Still mode`** (`reducedMotion` switch — freezes 3D backdrop at 0% GPU)
  - `Message boxes` (switch) & `Box opacity` (range + `%` readout)
  - `Effort slider` (switch) & `Atmosphere` (range + `%` readout)
  - **`Sound`** 3-way segmented radio pill (`Off` | `Focused` | `Full`): `Focused` (default) keeps Effort cues, message send, scene switch, and completion/approval chimes while staying completely quiet on routine clicks and UI navigation; `Full` adds optional gentle Atelier popover cues
  - `Sound volume` (range + `%` readout)
  - **`Completion chime`** (switch — plays completion & approval chimes even when `document.hidden === true`)
  - **`Thinking pulse`** (switch — controls composer breathing rim while the agent is busy)
- **Footer (`.at-popover-footer`):**
  - Compact shortcut hint (`Alt+Shift+A Settings · Alt+Shift+Z Hide`) and ghost danger button `Uninstall & restore stock` -> inline confirmation `Restore stock Antigravity UI?` with `Yes, restore` and `Cancel`.

### E. Keyboard Shortcuts, Zen Mode & Read-Only Diagnostics
- **`Alt+Shift+A`**: Toggles the Atelier Settings popover (layout-independent via `KeyboardEvent.code === 'KeyA'`).
- **`Alt+Shift+Z`**: Toggles **Zen / Screenshare Hide** (`window.__agAtelier.toggleZen()`), temporarily restoring stock visuals, pausing WebGL2 (`setPaused(true)`) and audio, and showing a brief `.at-zen-toast` status notification without altering saved configuration.
- **Read-Only Diagnostics**: `window.__agAtelier.diagnose()` reports active scene, sound profile/decoded clip count, WebGL2 renderer status, and matched vs missed `HOST_SELECTORS`. Accessible via CLI (`npm run doctor` / `node src/cli/install.mjs --doctor`) and Setup Wizard (`GET /api/doctor`).

---

## 7. Performance & Motion Grammar (`src/styles/motion.css`, `src/runtime/bundle-builder.mjs`, `src/runtime/injector.mjs`)

- **Motion Tokens & Crossfade:** `--at-ease: cubic-bezier(0.22, 1, 0.36, 1)`, `--at-ease-snap: cubic-bezier(0.16, 1, 0.3, 1)`, `--at-dur-fast: 150ms`, `--at-dur-med: 220ms`, `--at-dur-mode: 320ms`. Scene changes trigger a 320 ms GPU cubic ease-out dissolve in `FRAG_ASCII_POST` (`uCrossfade` / `uPrevFrame`) synchronized with `--at-dur-mode`, and switch instantaneously when Still mode or `prefers-reduced-motion` is enabled.
- **Compositor Hygiene:** Transitions animate non-layout properties only (`transform`, `opacity`, `color`, `background-color`, `border-color`), `.at-code-card` nested inside `.at-msg-assistant` avoids redundant nested `backdrop-filter`, `Off` disables all backdrop-blur passes, CSS containment isolates cards and canvases, and `will-change: transform` is applied only during active interaction.
- **Runtime & Daemon Hygiene:** `createBundleTemplate({ rootDir })` precompiles CSS, JS modules, and the offline Opus sound bank once per daemon startup (`render(config)` splices updated config in `<1 ms` on live slider drags), `compactCss()` shrinks injected styles, `MutationObserver` ignores Atelier-owned nodes and coalesces updates (`40ms` panel / `140ms` routine), unfocused WebGL2 throttles to `3 FPS` (`BLURRED_FPS`), and watcher logs rotate automatically at `256 KB` (keeping the last `64 KB`).
- **Reduced Motion & Still Mode:** Strict `@media (prefers-reduced-motion: reduce)` and `[data-ag-reduced-motion="1"]` instant fallbacks pause all canvas loops and Thinking Pulse animations at `0 FPS`.
