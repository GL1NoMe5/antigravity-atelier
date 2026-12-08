# Antigravity Atelier

**Zero-RPC, zero-ban-risk visual layer for Google Antigravity Desktop App (v0.4).**

Built on pure Node.js ESM (`>= 22.0.0`) with **zero external npm dependencies** and **zero outbound network requests**.

---

## Features

- **Scene-Driven Quiet-Luxury Palette**
  - The active living scene automatically drives the entire workspace color system, optical glass materiality, and syntax highlighting through `data-ag-scene`, maintaining WCAG AA (>= 4.5:1) contrast across all four states:
    - **Milky Way** (`milkyway`, default): high-altitude obsidian (`#0D0F18`) paired with Starlight Iris (`#A494F6`).
    - **Underwater** (`underwater`): deep pelagic marine (`#09151C`) paired with bioluminescent aqua (`#45D5CC`).
    - **Beach** (`beach`): soft daylight light mode in coastal linen and travertine glass (`#EAF0F1` / `#F3F1EB`, glare-free surfaces) paired with coastal teal (`#087292`).
    - **Off** (`off`): anodized carbon studio (`#121216`) at `0 FPS`.
- **Fast 3D WebGL2 ASCII Scenes**
  - Asynchronous parallel shader compilation (`KHR_parallel_shader_compile`) with background pre-warming for instantaneous scene switching, anchored camera without pointer parallax, cell-matched FBO rendering, and adaptive frame pacing (`24 FPS` focused, throttled when unfocused, `0 FPS` when hidden, `off`, or `prefers-reduced-motion`):
    - **Underwater:** calm pelagic reef, coral arch, gliding manta ray, soft caustic sun shafts, drifting jellyfish, and golden reef fish.
    - **Beach (light mode):** zenith midday sun with soft clouds, turquoise lagoon with a white sailboat, clean open horizon, coastal surf, warm sand, sculpted palms, and translucent frosted liquid-glass surfaces.
    - **Milky Way:** galactic core and dust rift, crescent moon, subtle aurora, alpine peaks with pine treeline, glowing campfire tent, and mountain lake reflection.
- **Functional Precision Glass Effort Slider**
  - Full `0%–100%` track travel with dynamic stops (`2–4`) driven strictly by the real native reasoning-effort options exposed by the active model (`Low` Frost, `Medium` Liquid, `High` Vapor, `Extra High` Cosmos with prismatic Codex Ultra opal ribbon; `Extra High` is automatically omitted on models without xhigh support). The composer model trigger badge mirrors the active effort ink.
- **Compact Settings Popover & 1-Click Lossless Revert**
  - macOS-style floating popover with cached HiDPI live scene thumbnails, `Live background`, `Background opacity`, `Effort effects`, `Effect intensity`, and 1-click **Uninstall & restore stock** (`node src/cli/remove.mjs`), which immediately strips `[data-ag-atelier="1"]`, stops watchers, and restores stock Antigravity UI without restarting.
- **Lean Runtime Injection**
  - Safe CSS payload compaction at bundle time, Atelier-owned mutation filtering in `MutationObserver`, coalesced DOM reconciliation, and debounced atomic config persistence.

---

## Quickstart

### 1. Interactive Visual Workbench (no Antigravity install required)

Launch the local loopback server (`127.0.0.1:4173`) to preview and interact with all live `src/` modules:

```powershell
node workbench/server.mjs
# or via npm: npm.cmd run workbench
```

The server prints `WORKBENCH_URL=http://127.0.0.1:4173`. Query parameters let you jump straight into any state:

```text
http://127.0.0.1:4173/?scene=milkyway&menu=open&effort=xhigh
http://127.0.0.1:4173/?scene=underwater&effort=medium
http://127.0.0.1:4173/?scene=beach&menu=open&effort=high
```

Supported query parameters:
- `scene`: `milkyway` | `underwater` | `beach` | `off`
- `menu`: `open` (opens the model panel and effort slider on boot)
- `effort`: `low` | `medium` | `high` | `xhigh`
- `model`: `neon` | `carbon` | `hydrogen` | `sonnet` | `opus`
- `reducedMotion`: `1` | `true`

### 2. Install & Uninstall (GUI Setup Wizard or CLI)

**Easiest way (Windows):** double-click **`Atelier Setup.cmd`** in the project root (or run `npm run setup`) to open the local `127.0.0.1` Setup & Uninstall GUI in your browser — 1-click install, shortcut toggle, watcher start/stop, live Antigravity connection status, and 1-click lossless stock revert.

**CLI alternative:**

```powershell
# Launch local GUI Setup Wizard
npm run setup

# Or install directly via CLI (--start, --status, --dry-run, --no-shortcuts, --json)
node src/cli/install.mjs --start

# Inspect installation and CDP status without modifying files
node src/cli/install.mjs --status

# Start or stop the set-and-forget background watch daemon
npm run start:atelier
npm run stop:atelier

# Or double-click the generated launcher inside the plugin folder:
# ~/.gemini/config/plugins/antigravity-atelier/Start Antigravity Atelier.cmd

# One-shot live injection into open Antigravity windows
node src/runtime/injector.mjs
```

User configuration is stored locally at `~/.gemini/config/antigravity-atelier.json` (`0600`), and background watcher logs write to `~/.gemini/config/antigravity-atelier-watch.log` (automatically removed on uninstall).

### 3. 1-Click Revert & Uninstall

- **From the UI:** open **Settings** -> **Uninstall & restore stock** -> **Yes, restore**.
- **From the CLI:**

```powershell
node src/cli/remove.mjs
# Preview all revert actions without modifying anything:
node src/cli/remove.mjs --dry-run
```

---

## Zero-Ban-Risk Security Architecture

- **Zero RPC:** never invokes internal Antigravity or Google backend services.
- **Zero Host File Patching:** `app.asar`, application binaries, `state.vscdb`, and conversation databases are never touched.
- **Zero Credential Access:** never reads auth tokens, cookies, or OS credential stores.
- **Zero Outbound Network:** all styles, fonts, and vectors are local; no external CDN URLs or fetches.
- **Loopback Only:** both the Workbench server and CDP client connect strictly to `127.0.0.1` with a narrow CDP allowlist (`Page.*`, `Runtime.*`, `Target.*`).
- **Scoped CSS & Clean Bundle:** all styling lives under `[data-ag-atelier="1"]`; zero `eval()` or `new Function()`.

---

## Verification

```powershell
node --test test/security-invariants.test.mjs test/unit.test.mjs
```

---

## Project Layout

- `docs/DESIGN_SYSTEM.md` — v0.4 design tokens, materiality rules, and DOM contracts
- `src/styles/` — `tokens.css`, `enhancer.css`, `motion.css`
- `src/effects/` — `ascii-canvas.mjs` (WebGL2 3D ASCII engine), `effort-slider.mjs` (elemental slider)
- `src/ui/` — `icons.mjs` (bespoke SVG icon set), `settings-popover.mjs` (settings UI + thumbnail previews)
- `src/config/` — `schema.mjs` (browser-safe config schema), `store.mjs` (atomic local persistence)
- `src/compat/selectors.mjs` — resilient host DOM selector tiers and native effort inspector
- `src/runtime/` & `src/cli/` — runtime bundle compiler, loopback CDP client, watch injector, and install/remove CLIs
- `workbench/` — local loopback server (`server.mjs`) and interactive Visual Workbench (`index.html`)
- `test/` — security invariant gate tests and unit tests
