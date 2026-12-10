/**
 * Antigravity Atelier — Loopback CDP Injector & Persistent Watch Daemon
 *
 * Supports:
 *   - One-shot injection:   node src/runtime/injector.mjs [--port=N]
 *   - Persistent watch:     node src/runtime/injector.mjs --watch [--port=N]
 *
 * Enforces top-level-frame verification on the __agAtelierControl CDP binding
 * for live setConfig persistence and 1-click lossless uninstall & revert.
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitizeConfig } from '../config/schema.mjs';
import { getDefaultConfigPath, loadConfig, updateConfig } from '../config/store.mjs';
import {
  ATELIER_BINDING_NAME,
  buildInjectBundle,
  createBundleTemplate,
  DESTROY_EXPRESSION
} from './bundle-builder.mjs';
import { connectToPageTarget, listPageTargets } from './cdp-client.mjs';
import {
  getDefaultLockFilePath,
  getDefaultPluginDir,
  patchShortcutsWithDebugFlag,
  stopWatcherDaemon,
  uninstallAtelier
} from './uninstall.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..', '..');

const MAX_BINDING_PAYLOAD_CHARS = 16384;

/**
 * Parses CLI flags for injector.mjs.
 * @param {string[]} argv
 */
export function parseInjectorArgs(argv = process.argv.slice(2)) {
  const result = {
    watch: false,
    port: undefined,
    portFile: undefined,
    configPath: undefined,
    homeDir: undefined,
    lockFilePath: undefined,
    quiet: false,
    help: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--watch' || arg === '-w') {
      result.watch = true;
    } else if (arg === '--quiet' || arg === '-q') {
      result.quiet = true;
    } else if (arg === '--help' || arg === '-h') {
      result.help = true;
    } else if (arg.startsWith('--port=')) {
      result.port = arg.slice('--port='.length);
    } else if (arg === '--port' && argv[i + 1]) {
      result.port = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--port-file=')) {
      result.portFile = arg.slice('--port-file='.length);
    } else if (arg.startsWith('--config=')) {
      result.configPath = arg.slice('--config='.length);
    } else if (arg.startsWith('--home-dir=')) {
      result.homeDir = arg.slice('--home-dir='.length);
    } else if (arg.startsWith('--lock-file=')) {
      result.lockFilePath = arg.slice('--lock-file='.length);
    }
  }

  return result;
}

/**
 * Performs a one-shot loopback CDP injection across all open Antigravity windows.
 * @param {{
 *   rootDir?: string,
 *   configPath?: string,
 *   config?: Record<string, unknown>,
 *   port?: number | string,
 *   portFile?: string,
 *   timeoutMs?: number
 * }} [options]
 */
export async function injectOnce(options = {}) {
  const rootDir = options.rootDir ? path.resolve(options.rootDir) : DEFAULT_ROOT_DIR;
  const config = options.config
    ? sanitizeConfig(options.config)
    : await loadConfig(options.configPath);
  const bundle = buildInjectBundle({ rootDir, config });
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 3500;

  let discovery;
  try {
    discovery = await listPageTargets({
      port: options.port,
      portFile: options.portFile,
      timeoutMs
    });
  } catch (err) {
    return {
      ok: false,
      connected: false,
      injectedCount: 0,
      targets: [],
      error: err instanceof Error ? err.message : String(err)
    };
  }

  if (!discovery.endpoint || discovery.targets.length === 0) {
    return {
      ok: false,
      connected: Boolean(discovery.endpoint),
      port: discovery.endpoint?.port ?? null,
      injectedCount: 0,
      targets: [],
      reason: 'no-eligible-page-targets'
    };
  }

  const targetResults = [];

  for (const target of discovery.targets) {
    let session = null;
    try {
      session = await connectToPageTarget(target, { timeoutMs });
      await session.send('Page.enable', {}, { timeoutMs });
      await session.send('Runtime.enable', {}, { timeoutMs });

      const docRes = await session.send(
        'Page.addScriptToEvaluateOnNewDocument',
        { source: bundle },
        { timeoutMs }
      );
      const identifier = typeof docRes?.identifier === 'string' ? docRes.identifier : null;

      await session.evaluate(bundle, { timeoutMs });

      if (identifier) {
        await session
          .evaluate(
            `(() => {
              const list = Array.isArray(window.__agAtelierDocScriptIds) ? window.__agAtelierDocScriptIds : [];
              if (!list.includes(${JSON.stringify(identifier)})) list.push(${JSON.stringify(identifier)});
              window.__agAtelierDocScriptIds = list;
            })()`,
            { timeoutMs }
          )
          .catch(() => {});
      }

      targetResults.push({
        id: target.id,
        title: target.title,
        injected: true,
        scriptId: identifier
      });
    } catch (err) {
      targetResults.push({
        id: target.id,
        title: target.title,
        injected: false,
        error: err instanceof Error ? err.message : String(err)
      });
    } finally {
      if (session) {
        await session.close();
      }
    }
  }

  const injectedCount = targetResults.filter((t) => t.injected).length;
  return {
    ok: injectedCount > 0,
    connected: true,
    port: discovery.endpoint.port,
    injectedCount,
    targets: targetResults
  };
}

/**
 * Compares two hex/ASCII secret strings in constant time.
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
function safeTokenEquals(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function shouldSelfHealShortcuts(rootDir) {
  try {
    const raw = await fs.readFile(path.join(rootDir, 'atelier-install.json'), 'utf8');
    const manifest = JSON.parse(raw);
    return manifest && manifest.patchShortcuts === true;
  } catch {
    return false;
  }
}

/**
 * Starts the persistent Atelier watcher daemon with PID lock file, top-level-frame-verified
 * __agAtelierControl binding, live config sync, and 1-click lossless uninstall handling.
 * @param {{
 *   rootDir?: string,
 *   homeDir?: string,
 *   configPath?: string,
 *   pluginDir?: string,
 *   lockFilePath?: string,
 *   port?: number | string,
 *   portFile?: string,
 *   pollIntervalMs?: number,
 *   onLog?: (msg: string) => void,
 *   onUninstalled?: (report: any) => void
 * }} [options]
 */
export async function startWatchDaemon(options = {}) {
  const rootDir = options.rootDir ? path.resolve(options.rootDir) : DEFAULT_ROOT_DIR;
  const configPath = options.configPath || getDefaultConfigPath();
  const pluginDir = options.pluginDir || getDefaultPluginDir(options);
  const lockFilePath = options.lockFilePath || getDefaultLockFilePath(options);
  const explicitPollMs = Number.isFinite(options.pollIntervalMs)
    ? Math.max(400, options.pollIntervalMs)
    : null;
  const idlePollMs = explicitPollMs ?? 1000;
  const activePollMs = explicitPollMs ?? 2500;
  const log = typeof options.onLog === 'function' ? options.onLog : () => {};

  // Cleanly stop any prior watcher instance before acquiring the lock
  await stopWatcherDaemon({ lockFilePath, skipCurrentPid: true }).catch(() => {});

  const secretToken = crypto.randomBytes(24).toString('hex');
  let stopping = false;
  let currentConfig = await loadConfig(configPath);
  /** @type {Map<string, { rootDir: string, version: string, render: (config?: Record<string, unknown>) => string }>} */
  const bundleTemplateCache = new Map();
  function renderDaemonBundle(config) {
    let template = bundleTemplateCache.get(rootDir);
    if (!template) {
      template = createBundleTemplate({ rootDir });
      bundleTemplateCache.set(rootDir, template);
    }
    return template.render(config);
  }
  let currentBundle = renderDaemonBundle(currentConfig);
  let lastKnownConfigJson = JSON.stringify(currentConfig);

  /** @type {Map<string, { target: any, session: any, mainFrameId: string | null, contexts: Map<number, { frameId: string | null, isDefault: boolean }>, docScriptId: string | null }>} */
  const managedTargets = new Map();

  async function refreshDocumentScriptOnEntry(entry) {
    if (stopping || !entry || !entry.session) return;
    const prevId = entry.docScriptId;
    const res = await entry.session.send('Page.addScriptToEvaluateOnNewDocument', {
      source: currentBundle
    });
    entry.docScriptId = typeof res?.identifier === 'string' ? res.identifier : null;

    if (prevId) {
      await entry.session
        .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: prevId })
        .catch(() => {});
    }

    if (entry.docScriptId) {
      await entry.session
        .evaluate(
          `window.__agAtelierDocScriptIds = [${JSON.stringify(entry.docScriptId)}];`
        )
        .catch(() => {});
    }
  }

  async function broadcastConfigToTargets(excludeTargetId = null) {
    const expr = `if (window.__agAtelier && typeof window.__agAtelier.applyConfig === 'function') { window.__agAtelier.applyConfig(${JSON.stringify(currentConfig)}); }`;
    for (const [targetId, entry] of managedTargets.entries()) {
      try {
        await refreshDocumentScriptOnEntry(entry);
        if (targetId !== excludeTargetId) {
          await entry.session.evaluate(expr);
        }
      } catch {
        // Disconnected targets will be pruned by close handler.
      }
    }
  }

  async function detachAllSessions({ revertUi = false } = {}) {
    const entries = [...managedTargets.values()];
    managedTargets.clear();

    for (const entry of entries) {
      try {
        if (entry.docScriptId) {
          await entry.session
            .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.docScriptId })
            .catch(() => {});
        }
        await entry.session
          .send('Runtime.removeBinding', { name: ATELIER_BINDING_NAME })
          .catch(() => {});
        if (revertUi) {
          await entry.session.evaluate(DESTROY_EXPRESSION).catch(() => {});
        }
      } finally {
        await entry.session.close().catch(() => {});
      }
    }
  }

  // Ephemeral loopback-only control server for authenticated graceful shutdown
  const controlServer = http.createServer(async (req, res) => {
    const tokenHeader = String(req.headers['x-atelier-token'] || '');
    if (req.method !== 'POST' || !safeTokenEquals(tokenHeader, secretToken)) {
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: false }));
      return;
    }

    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    if (reqUrl.pathname === '/shutdown') {
      const revertUi = reqUrl.searchParams.get('revert') === '1';
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      await stop({ revertUi });
      return;
    }

    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: false }));
  });

  const controlPort = await new Promise((resolve, reject) => {
    controlServer.once('error', reject);
    controlServer.listen(0, '127.0.0.1', () => {
      const addr = controlServer.address();
      resolve(typeof addr === 'object' && addr ? addr.port : 0);
    });
  });

  await fs.mkdir(path.dirname(lockFilePath), { recursive: true, mode: 0o700 });
  const lockPayload = {
    app: 'antigravity-atelier-watch',
    pid: process.pid,
    controlPort,
    token: secretToken,
    startedAt: new Date().toISOString()
  };
  await fs.writeFile(lockFilePath, `${JSON.stringify(lockPayload, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600
  });

  async function handleOneClickUninstallFromUi() {
    if (stopping) return;
    stopping = true;
    log('1-click uninstall triggered from Antigravity UI; reverting to 100% stock...');

    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }

    await detachAllSessions({ revertUi: true });

    const report = await uninstallAtelier({
      homeDir: options.homeDir,
      configPath,
      pluginDir,
      lockFilePath,
      port: options.port,
      portFile: options.portFile,
      skipCurrentPid: true
    });

    await fs.rm(lockFilePath, { force: true }).catch(() => {});
    await new Promise((resolve) => controlServer.close(() => resolve()));

    if (typeof options.onUninstalled === 'function') {
      options.onUninstalled(report);
    }
  }

  let configFlushTimer = null;
  let pendingConfigPatch = null;
  let pendingExcludeTargetId = null;

  async function flushPendingConfigUpdate() {
    if (stopping || !pendingConfigPatch) return;
    const patch = pendingConfigPatch;
    const excludeId = pendingExcludeTargetId;
    pendingConfigPatch = null;
    pendingExcludeTargetId = null;
    const saved = await updateConfig(patch, configPath);
    currentConfig = saved;
    lastKnownConfigJson = JSON.stringify(currentConfig);
    currentBundle = renderDaemonBundle(currentConfig);
    await broadcastConfigToTargets(excludeId);
  }

  async function handleControlBindingMessage(entry, event) {
    if (stopping || !event || event.name !== ATELIER_BINDING_NAME) {
      return;
    }

    // Strict top-level main-world execution context verification
    const ctxMeta = entry.contexts.get(event.executionContextId);
    if (!ctxMeta || !ctxMeta.isDefault) {
      return;
    }
    if (entry.mainFrameId && ctxMeta.frameId && ctxMeta.frameId !== entry.mainFrameId) {
      return;
    }

    if (typeof event.payload !== 'string' || event.payload.length > MAX_BINDING_PAYLOAD_CHARS) {
      return;
    }

    let message;
    try {
      message = JSON.parse(event.payload);
    } catch {
      return;
    }

    if (!message || typeof message !== 'object') {
      return;
    }

    if (message.action === 'setConfig') {
      const incoming = message.patch && typeof message.patch === 'object'
        ? message.patch
        : message.config;
      if (incoming && typeof incoming === 'object') {
        pendingConfigPatch = { ...(pendingConfigPatch || {}), ...incoming };
        pendingExcludeTargetId = entry.target.id;
        if (configFlushTimer) {
          clearTimeout(configFlushTimer);
        }
        configFlushTimer = setTimeout(() => {
          configFlushTimer = null;
          flushPendingConfigUpdate().catch(() => {});
        }, 120);
      }
    } else if (message.action === 'uninstall') {
      if (configFlushTimer) {
        clearTimeout(configFlushTimer);
        configFlushTimer = null;
      }
      pendingConfigPatch = null;
      await handleOneClickUninstallFromUi();
    }
  }

  async function attachTarget(target) {
    if (stopping || managedTargets.has(target.id)) {
      return;
    }

    const session = await connectToPageTarget(target, { timeoutMs: 4000 });
    const entry = {
      target,
      session,
      mainFrameId: null,
      contexts: new Map(),
      docScriptId: null
    };
    managedTargets.set(target.id, entry);

    session.on('close', () => {
      managedTargets.delete(target.id);
    });

    session.on('Runtime.executionContextCreated', (params) => {
      const ctx = params?.context;
      if (!ctx || typeof ctx.id !== 'number') return;
      const aux = ctx.auxData || {};
      entry.contexts.set(ctx.id, {
        frameId: typeof aux.frameId === 'string' ? aux.frameId : null,
        isDefault: aux.isDefault !== false
      });
    });

    session.on('Runtime.executionContextDestroyed', (params) => {
      if (typeof params?.executionContextId === 'number') {
        entry.contexts.delete(params.executionContextId);
      }
    });

    session.on('Runtime.executionContextsCleared', () => {
      entry.contexts.clear();
    });

    session.on('Page.frameNavigated', (params) => {
      const frame = params?.frame;
      if (frame && !frame.parentId && typeof frame.id === 'string') {
        entry.mainFrameId = frame.id;
      }
    });

    session.on('Runtime.bindingCalled', (params) => {
      handleControlBindingMessage(entry, params).catch(() => {});
    });

    try {
      await session.send('Page.enable');
      const frameTreeRes = await session.send('Page.getFrameTree').catch(() => null);
      if (typeof frameTreeRes?.frameTree?.frame?.id === 'string') {
        entry.mainFrameId = frameTreeRes.frameTree.frame.id;
      }

      await session.send('Runtime.enable');
      await session.send('Runtime.addBinding', { name: ATELIER_BINDING_NAME });

      await refreshDocumentScriptOnEntry(entry);
      await session.evaluate(currentBundle);

      log(`Attached Atelier runtime to target "${target.title || target.id}"`);
    } catch (err) {
      managedTargets.delete(target.id);
      await session.close().catch(() => {});
      throw err;
    }
  }

  let pollInFlight = false;
  let pollTimer = null;
  let hadAttachedWindows = false;
  let healedSinceDetach = false;

  function pruneClosedTargets() {
    for (const [targetId, entry] of managedTargets.entries()) {
      if (!entry || !entry.session || entry.session._closed) {
        managedTargets.delete(targetId);
      }
    }
  }

  async function maybeHealShortcutsAfterDetach() {
    if (stopping || healedSinceDetach || managedTargets.size > 0 || !hadAttachedWindows) {
      return;
    }
    healedSinceDetach = true;
    if (!(await shouldSelfHealShortcuts(rootDir))) {
      return;
    }
    try {
      const res = await patchShortcutsWithDebugFlag({
        homeDir: options.homeDir,
        backupDir: path.join(rootDir, 'backups')
      });
      if (res.patchedCount > 0) {
        log(`Restored debug flag on ${res.patchedCount} Antigravity shortcut(s) after app update.`);
      }
    } catch {
      // Non-fatal: keep watching quietly.
    }
  }

  function scheduleNextPoll() {
    if (stopping) return;
    const delayMs = managedTargets.size > 0 ? activePollMs : idlePollMs;
    pollTimer = setTimeout(() => {
      pollTimer = null;
      pollTick()
        .catch(() => {})
        .finally(() => scheduleNextPoll());
    }, delayMs);
  }

  async function pollTick() {
    if (stopping || pollInFlight) return;
    pollInFlight = true;

    try {
      pruneClosedTargets();

      // Check for external config edits on disk
      const diskConfig = await loadConfig(configPath);
      const diskJson = JSON.stringify(diskConfig);
      if (diskJson !== lastKnownConfigJson) {
        currentConfig = diskConfig;
        lastKnownConfigJson = diskJson;
        currentBundle = renderDaemonBundle(currentConfig);
        await broadcastConfigToTargets(null);
      }

      // Discover any newly opened Antigravity page targets
      const isIsolatedHome =
        Boolean(options.homeDir) &&
        path.resolve(options.homeDir) !== path.resolve(os.homedir());
      const discovery = await listPageTargets({
        port: options.port,
        portFile: options.portFile,
        homeDir: options.homeDir,
        ...(isIsolatedHome && !options.port && !options.portFile ? { env: {} } : {}),
        timeoutMs: 2000
      });

      if (discovery.endpoint && discovery.targets.length > 0) {
        const liveIds = new Set(discovery.targets.map((t) => t.id));
        for (const [targetId, entry] of managedTargets.entries()) {
          if (!liveIds.has(targetId)) {
            managedTargets.delete(targetId);
            await entry.session.close().catch(() => {});
          }
        }
        for (const target of discovery.targets) {
          if (!managedTargets.has(target.id)) {
            await attachTarget(target).catch(() => {});
          }
        }
        if (managedTargets.size > 0) {
          hadAttachedWindows = true;
          healedSinceDetach = false;
        }
      } else {
        await maybeHealShortcutsAfterDetach();
      }
    } catch {
      pruneClosedTargets();
      await maybeHealShortcutsAfterDetach();
      // Keep watching quietly while Antigravity is closed or restarting.
    } finally {
      pollInFlight = false;
    }
  }

  await pollTick();
  scheduleNextPoll();

  async function stop({ revertUi = false } = {}) {
    if (stopping) return;
    stopping = true;
    if (configFlushTimer) {
      clearTimeout(configFlushTimer);
      configFlushTimer = null;
    }
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
    await detachAllSessions({ revertUi });
    await fs.rm(lockFilePath, { force: true }).catch(() => {});
    await new Promise((resolve) => controlServer.close(() => resolve()));
  }

  return {
    pid: process.pid,
    controlPort,
    lockFilePath,
    getAttachedCount() {
      return managedTargets.size;
    },
    stop
  };
}

/**
 * CLI entrypoint for `node src/runtime/injector.mjs` and `node src/runtime/injector.mjs --watch`.
 */
async function runCli() {
  const args = parseInjectorArgs(process.argv.slice(2));

  if (args.help) {
    process.stdout.write(
      [
        'Antigravity Atelier — Loopback CDP Injector',
        'Usage:',
        '  node src/runtime/injector.mjs [--port=N]           One-shot live injection',
        '  node src/runtime/injector.mjs --watch [--port=N]   Persistent watch daemon',
        ''
      ].join('\n')
    );
    return;
  }

  const log = (msg) => {
    if (!args.quiet) {
      process.stdout.write(`[Atelier] ${msg}\n`);
    }
  };

  if (args.watch) {
    log('Starting background watch daemon on 127.0.0.1...');
    const daemon = await startWatchDaemon({
      port: args.port,
      portFile: args.portFile,
      configPath: args.configPath,
      homeDir: args.homeDir,
      lockFilePath: args.lockFilePath,
      onLog: log,
      onUninstalled: () => {
        log('Uninstall complete: stock Antigravity UI has been restored.');
        process.exit(0);
      }
    });

    log(
      `Watch daemon active (PID ${daemon.pid}, attached windows: ${daemon.getAttachedCount()}). Press Ctrl+C to detach.`
    );

    const handleSignal = () => {
      daemon
        .stop({ revertUi: false })
        .catch(() => {})
        .finally(() => process.exit(0));
    };

    process.once('SIGINT', handleSignal);
    process.once('SIGTERM', handleSignal);
    return;
  }

  const result = await injectOnce({
    port: args.port,
    portFile: args.portFile,
    configPath: args.configPath
  });

  if (result.ok) {
    log(
      `Connected to Antigravity (127.0.0.1:${result.port}) — injected ${result.injectedCount} window(s).`
    );
  } else {
    log(
      'No active Antigravity window found with a debug port. Run `node src/cli/install.mjs` or relaunch Antigravity via its shortcut.'
    );
    process.exitCode = 1;
  }
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  runCli().catch((err) => {
    process.stderr.write(
      `[Atelier] Injector error: ${err instanceof Error ? err.message : String(err)}\n`
    );
    process.exitCode = 1;
  });
}
