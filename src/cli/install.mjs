/**
 * Antigravity Atelier — Clean CLI Installer & Status Inspector
 *
 * Usage:
 *   node src/cli/install.mjs [--install] [--dry-run] [--no-shortcuts] [--json]
 *   node src/cli/install.mjs --status [--json]
 *   node src/cli/install.mjs --doctor [--json]
 *
 * Deploys Atelier to ~/.gemini/config/plugins/antigravity-atelier, optionally
 * adds --remote-debugging-port=0 to Antigravity Windows .lnk shortcuts with
 * lossless reversibility, and checks live CDP status without stopping Antigravity.
 */

import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitizeConfig } from '../config/schema.mjs';
import { getDefaultConfigPath, loadConfig, saveConfig } from '../config/store.mjs';
import { ATELIER_VERSION } from '../runtime/bundle-builder.mjs';
import { connectToPageTarget, discoverCdpEndpoint, listPageTargets } from '../runtime/cdp-client.mjs';
import { injectOnce } from '../runtime/injector.mjs';
import { MAX_WATCH_LOG_BYTES, startAtelierWatcher } from './start.mjs';
import {
  createMacLauncherScript,
  discoverAntigravityShortcuts,
  getDefaultLockFilePath,
  getDefaultPluginDir,
  getDefaultWatchLogPath,
  getMacLauncherAppStatus,
  getStartupAutoStartStatus,
  installMacLauncherApp,
  installStartupAutoStart,
  parseLnkBuffer,
  patchShortcutsWithDebugFlag,
  REMOTE_DEBUG_FLAG,
  removeMacLauncherApp,
  removeStartupAutoStart
} from '../runtime/uninstall.mjs';

function escapePosixSingleQuoted(value) {
  return `'${String(value ?? '').replaceAll("'", "'\\''")}'`;
}

function buildPosixCommandScript(nodePath, scriptPath, extraArgs = '"$@"') {
  const nodeDir = path.posix.dirname(String(nodePath).replaceAll('\\', '/'));
  return [
    '#!/bin/sh',
    'set -eu',
    `export PATH=${escapePosixSingleQuoted(`${nodeDir}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin`)}:"$PATH"`,
    `NODE_BIN=${escapePosixSingleQuoted(nodePath)}`,
    'if [ ! -x "$NODE_BIN" ]; then',
    '  NODE_BIN="$(command -v node || true)"',
    'fi',
    `exec "$NODE_BIN" ${escapePosixSingleQuoted(scriptPath)} ${extraArgs}`,
    ''
  ].join('\n');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..', '..');

const DEPLOY_ENTRIES = Object.freeze(['package.json', 'src', 'assets']);

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
  }
}

/**
 * Parses CLI flags for install.mjs.
 * Defaults to mode = 'install' when neither --install nor --status is passed.
 * @param {string[]} argv
 */
export function parseInstallArgs(argv = process.argv.slice(2)) {
  const parsed = {
    mode: 'install',
    dryRun: false,
    patchShortcuts: true,
    enableStartup: true,
    injectIfLive: true,
    startWatcher: false,
    port: undefined,
    json: false,
    help: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--status' || arg === '-s') {
      parsed.mode = 'status';
    } else if (arg === '--doctor') {
      parsed.mode = 'doctor';
    } else if (arg === '--install' || arg === '-i') {
      parsed.mode = 'install';
    } else if (arg === '--dry-run' || arg === '-n') {
      parsed.dryRun = true;
    } else if (arg === '--no-shortcuts') {
      parsed.patchShortcuts = false;
    } else if (arg === '--no-startup') {
      parsed.enableStartup = false;
    } else if (arg === '--no-inject') {
      parsed.injectIfLive = false;
    } else if (arg === '--start') {
      parsed.startWatcher = true;
    } else if (arg === '--json') {
      parsed.json = true;
    } else if (arg === '--help' || arg === '-h') {
      parsed.help = true;
    } else if (arg.startsWith('--port=')) {
      parsed.port = arg.slice('--port='.length);
    }
  }

  return parsed;
}

/**
 * Recursively copies a file or directory to destination.
 * @param {string} srcPath
 * @param {string} destPath
 */
async function copyTree(srcPath, destPath) {
  const stat = await fs.stat(srcPath);
  if (stat.isDirectory()) {
    await fs.mkdir(destPath, { recursive: true });
    const entries = await fs.readdir(srcPath, { withFileTypes: true });
    for (const entry of entries) {
      await copyTree(path.join(srcPath, entry.name), path.join(destPath, entry.name));
    }
    return;
  }
  await fs.mkdir(path.dirname(destPath), { recursive: true });
  await fs.copyFile(srcPath, destPath);
}

/**
 * Inspects current installation, shortcut flags, watcher lock, and live CDP reachability
 * without modifying any files or processes.
 * @param {{
 *   homeDir?: string,
 *   configPath?: string,
 *   pluginDir?: string,
 *   lockFilePath?: string,
 *   shortcutPaths?: string[],
 *   platform?: string,
 *   env?: Record<string, string | undefined>,
 *   port?: number | string,
 *   portFile?: string,
 *   skipCdp?: boolean
 * }} [options]
 */
export async function getInstallStatus(options = {}) {
  const platform = options.platform || process.platform;
  const homeDir = options.homeDir || os.homedir();
  const configPath =
    options.configPath ||
    (options.homeDir
      ? path.join(homeDir, '.gemini', 'config', 'antigravity-atelier.json')
      : getDefaultConfigPath());
  const pluginDir = options.pluginDir || getDefaultPluginDir({ homeDir });
  const lockFilePath = options.lockFilePath || getDefaultLockFilePath({ homeDir });

  const pluginInstalled = fsSync.existsSync(path.join(pluginDir, 'package.json'));
  const configExists = fsSync.existsSync(configPath);
  const config = await loadConfig(configPath);

  let watcherLock = null;
  if (fsSync.existsSync(lockFilePath)) {
    try {
      watcherLock = JSON.parse(await fs.readFile(lockFilePath, 'utf8'));
    } catch {
      watcherLock = { corrupt: true };
    }
  }

  const shortcutFiles = Array.isArray(options.shortcutPaths)
    ? options.shortcutPaths
    : await discoverAntigravityShortcuts({
        platform: options.platform,
        homeDir,
        env: options.env
      });

  const shortcuts = [];
  for (const lnkPath of shortcutFiles) {
    try {
      const buf = await fs.readFile(lnkPath);
      const parsed = parseLnkBuffer(buf);
      const args = parsed.isValid && typeof parsed.arguments === 'string' ? parsed.arguments : '';
      const hasDebugFlag = /--remote-debugging-port(?:=\S+)?/i.test(args);
      shortcuts.push({
        path: lnkPath,
        hasDebugFlag,
        arguments: args
      });
    } catch {
      shortcuts.push({
        path: lnkPath,
        hasDebugFlag: false,
        arguments: ''
      });
    }
  }

  let cdp = { active: false, port: null, windowCount: 0, windows: [] };
  if (!options.skipCdp) {
    try {
      const endpoint = await discoverCdpEndpoint({
        port: options.port,
        portFile: options.portFile,
        platform: options.platform,
        homeDir,
        env: options.env
      });
      if (endpoint) {
        const listed = await listPageTargets({ endpoint, timeoutMs: 1800 });
        cdp = {
          active: listed.targets.length > 0,
          port: endpoint.port,
          source: endpoint.source,
          windowCount: listed.targets.length,
          windows: listed.targets.map((t) => ({ id: t.id, title: t.title }))
        };
      }
    } catch {
      cdp = { active: false, port: null, windowCount: 0, windows: [] };
    }
  }

  const startupAutoStart = await getStartupAutoStartStatus({
    platform,
    homeDir,
    env: options.env,
    startupDir: options.startupDir,
    startupShortcutPath: options.startupShortcutPath
  });

  const macLauncherApp = await getMacLauncherAppStatus({
    platform,
    homeDir,
    macLauncherAppPath: options.macLauncherAppPath,
    antigravityAppPath: options.antigravityAppPath
  });

  const rawWatcherPid = Number(watcherLock?.pid);
  const watcherActive =
    Number.isInteger(rawWatcherPid) && rawWatcherPid > 0 && isPidAlive(rawWatcherPid);

  return {
    version: ATELIER_VERSION,
    platform,
    pluginInstalled,
    pluginDir,
    configExists,
    configPath,
    config,
    watcherActive,
    watcherPid: watcherActive ? rawWatcherPid : null,
    lockFilePath,
    shortcuts,
    startupAutoStart,
    macLauncherApp,
    cdp
  };
}

const DOCTOR_LIVE_EXPRESSION = `(() => {
  const api = typeof window !== 'undefined' ? window.__agAtelier : null;
  if (!api) return { attached: false };
  if (typeof api.diagnose === 'function') {
    return { attached: true, hasDiagnose: true, diagnose: api.diagnose() };
  }
  return {
    attached: true,
    hasDiagnose: false,
    diagnose: {
      version: api.version || null,
      config: typeof api.getConfig === 'function' ? api.getConfig() : null,
      sound: typeof api.getSoundStats === 'function' ? api.getSoundStats() : null
    }
  };
})()`;

function formatBytes(bytes) {
  const value = Number.isFinite(bytes) && bytes >= 0 ? bytes : 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
}

function summarizeLiveDiagnose(rawDiagnose) {
  const matchedSelectors = [];
  const missedSelectors = [];
  const selectorCounts =
    rawDiagnose && rawDiagnose.selectors && typeof rawDiagnose.selectors === 'object'
      ? rawDiagnose.selectors
      : null;

  if (selectorCounts) {
    for (const [key, val] of Object.entries(selectorCounts)) {
      const count =
        typeof val === 'number'
          ? val
          : val && typeof val === 'object' && typeof val.count === 'number'
            ? val.count
            : val
              ? 1
              : 0;
      if (count > 0) {
        matchedSelectors.push(key);
      } else {
        missedSelectors.push(key);
      }
    }
  }

  const webgl =
    rawDiagnose && rawDiagnose.webgl && typeof rawDiagnose.webgl === 'object'
      ? rawDiagnose.webgl
      : null;
  const sound =
    rawDiagnose && rawDiagnose.sound && typeof rawDiagnose.sound === 'object'
      ? rawDiagnose.sound
      : null;
  const config =
    rawDiagnose && rawDiagnose.config && typeof rawDiagnose.config === 'object'
      ? rawDiagnose.config
      : null;

  const scene = rawDiagnose?.scene || config?.asciiScene || null;
  const soundProfile = sound?.profile || config?.soundProfile || null;
  const soundEnabled =
    typeof config?.soundEffects === 'boolean'
      ? config.soundEffects
      : typeof sound?.enabled === 'boolean'
        ? sound.enabled
        : null;
  const soundMode = soundEnabled === false ? 'off' : soundProfile || 'full';

  return {
    version: rawDiagnose?.version || null,
    platform: rawDiagnose?.platform || null,
    scene,
    soundMode,
    soundProfile,
    zenHidden: Boolean(rawDiagnose?.zenHidden),
    agentBusy: Boolean(rawDiagnose?.agentBusy),
    awaitingApproval: Boolean(rawDiagnose?.awaitingApproval),
    matchedSelectors,
    missedSelectors,
    selectorCounts,
    webgl,
    sound,
    config
  };
}

/**
 * Runs a strictly read-only end-to-end health diagnostic covering plugin installation
 * & version match, config JSON validity, watcher daemon & log size, launch integration,
 * loopback CDP connectivity, and live window `window.__agAtelier?.diagnose?.()` inspection.
 * Never mutates files, shortcuts, or processes.
 * @param {{
 *   homeDir?: string,
 *   configPath?: string,
 *   pluginDir?: string,
 *   lockFilePath?: string,
 *   watchLogPath?: string,
 *   shortcutPaths?: string[],
 *   startupDir?: string,
 *   startupShortcutPath?: string,
 *   macLauncherAppPath?: string,
 *   antigravityAppPath?: string,
 *   platform?: string,
 *   env?: Record<string, string | undefined>,
 *   port?: number | string,
 *   portFile?: string,
 *   skipCdp?: boolean,
 *   timeoutMs?: number
 * }} [options]
 */
export async function runDoctorDiagnostics(options = {}) {
  const platform = options.platform || process.platform;
  const homeDir = options.homeDir || os.homedir();
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 2000;
  const watchLogPath = options.watchLogPath || getDefaultWatchLogPath({ homeDir });

  const baseStatus = await getInstallStatus({
    ...options,
    platform,
    homeDir,
    skipCdp: true
  });

  const checks = [];

  // 1. Plugin install & version match
  let installedVersion = null;
  let pluginPackageValid = false;
  if (baseStatus.pluginInstalled) {
    try {
      const pkgRaw = await fs.readFile(path.join(baseStatus.pluginDir, 'package.json'), 'utf8');
      const pkg = JSON.parse(pkgRaw);
      if (pkg && typeof pkg === 'object') {
        pluginPackageValid = true;
        if (typeof pkg.version === 'string' && pkg.version.trim()) {
          installedVersion = pkg.version.trim();
        }
      }
    } catch {
      pluginPackageValid = false;
    }
    if (!installedVersion) {
      try {
        const manRaw = await fs.readFile(
          path.join(baseStatus.pluginDir, 'atelier-install.json'),
          'utf8'
        );
        const manifest = JSON.parse(manRaw);
        if (typeof manifest?.version === 'string' && manifest.version.trim()) {
          installedVersion = manifest.version.trim();
        }
      } catch {
        // Manifest optional.
      }
    }
  }
  const versionMatch =
    baseStatus.pluginInstalled &&
    pluginPackageValid &&
    (!installedVersion || installedVersion === ATELIER_VERSION);

  const pluginInfo = {
    installed: baseStatus.pluginInstalled,
    pluginDir: baseStatus.pluginDir,
    expectedVersion: ATELIER_VERSION,
    installedVersion,
    versionMatch
  };

  if (!baseStatus.pluginInstalled) {
    checks.push({
      id: 'plugin',
      label: 'Plugin install',
      status: 'warn',
      summary: 'Not installed',
      detail: baseStatus.pluginDir
    });
  } else if (!pluginPackageValid) {
    checks.push({
      id: 'plugin',
      label: 'Plugin install',
      status: 'fail',
      summary: 'Installed package.json is unreadable or invalid JSON',
      detail: baseStatus.pluginDir
    });
  } else if (!versionMatch) {
    checks.push({
      id: 'plugin',
      label: 'Plugin install',
      status: 'warn',
      summary: `Version mismatch (installed v${installedVersion}, current v${ATELIER_VERSION})`,
      detail: 'Run reinstall/update to refresh plugin files'
    });
  } else {
    checks.push({
      id: 'plugin',
      label: 'Plugin install',
      status: 'ok',
      summary: `Installed v${installedVersion || ATELIER_VERSION} (matches current)`,
      detail: baseStatus.pluginDir
    });
  }

  // 2. Config file validity
  let configValid = true;
  let configError = null;
  let sanitizedConfig = baseStatus.config;
  if (baseStatus.configExists) {
    try {
      const rawCfg = await fs.readFile(baseStatus.configPath, 'utf8');
      const parsedCfg = JSON.parse(rawCfg);
      if (!parsedCfg || typeof parsedCfg !== 'object' || Array.isArray(parsedCfg)) {
        configValid = false;
        configError = 'Config root must be a JSON object';
      } else {
        sanitizedConfig = sanitizeConfig(parsedCfg);
      }
    } catch (err) {
      configValid = false;
      configError = err instanceof Error ? err.message : String(err);
    }
  }

  const configSoundMode =
    sanitizedConfig.soundEffects === false
      ? 'off'
      : sanitizedConfig.soundProfile || 'full';

  const configInfo = {
    exists: baseStatus.configExists,
    valid: configValid,
    path: baseStatus.configPath,
    config: sanitizedConfig,
    error: configError
  };

  if (!configValid) {
    checks.push({
      id: 'config',
      label: 'Config file',
      status: 'fail',
      summary: 'Invalid config JSON',
      detail: configError || baseStatus.configPath
    });
  } else if (!baseStatus.configExists) {
    checks.push({
      id: 'config',
      label: 'Config file',
      status: 'ok',
      summary: `Default config active (scene: ${sanitizedConfig.asciiScene}, sound: ${configSoundMode})`,
      detail: baseStatus.configPath
    });
  } else {
    checks.push({
      id: 'config',
      label: 'Config file',
      status: 'ok',
      summary: `Valid (scene: ${sanitizedConfig.asciiScene}, sound: ${configSoundMode})`,
      detail: baseStatus.configPath
    });
  }

  // 3. Watcher PID / running status & log size
  const lockExists = fsSync.existsSync(baseStatus.lockFilePath);
  const staleLock = lockExists && !baseStatus.watcherActive;
  let logExists = false;
  let logSizeBytes = 0;
  try {
    const logStat = await fs.stat(watchLogPath);
    if (logStat.isFile()) {
      logExists = true;
      logSizeBytes = logStat.size;
    }
  } catch {
    logExists = false;
    logSizeBytes = 0;
  }
  const logOversized = logSizeBytes > MAX_WATCH_LOG_BYTES;

  const watcherInfo = {
    active: baseStatus.watcherActive,
    pid: baseStatus.watcherPid,
    lockFilePath: baseStatus.lockFilePath,
    staleLock,
    logPath: watchLogPath,
    logExists,
    logSizeBytes,
    maxLogBytes: MAX_WATCH_LOG_BYTES,
    logOversized
  };

  const logLabel = logExists
    ? `log ${formatBytes(logSizeBytes)}${logOversized ? ' (>256 KB cap)' : ''}`
    : 'no log yet';
  if (baseStatus.watcherActive) {
    checks.push({
      id: 'watcher',
      label: 'Watch daemon',
      status: logOversized ? 'warn' : 'ok',
      summary: `Running (PID ${baseStatus.watcherPid}), ${logLabel}`,
      detail: watchLogPath
    });
  } else if (staleLock) {
    checks.push({
      id: 'watcher',
      label: 'Watch daemon',
      status: 'warn',
      summary: `Stopped (stale lock file), ${logLabel}`,
      detail: baseStatus.lockFilePath
    });
  } else {
    checks.push({
      id: 'watcher',
      label: 'Watch daemon',
      status: baseStatus.pluginInstalled ? 'warn' : 'info',
      summary: `Stopped, ${logLabel}`,
      detail: watchLogPath
    });
  }

  // 4. Shortcuts / LaunchAgent / macOS Launcher App status
  const patchedShortcutsCount = baseStatus.shortcuts.filter((s) => s.hasDebugFlag).length;
  const integrationInfo = {
    platform,
    shortcuts: baseStatus.shortcuts,
    patchedShortcutsCount,
    startupAutoStart: baseStatus.startupAutoStart,
    macLauncherApp: baseStatus.macLauncherApp
  };

  if (platform === 'darwin') {
    const appReady = Boolean(baseStatus.macLauncherApp?.installed);
    const agentReady = Boolean(baseStatus.startupAutoStart?.enabled);
    checks.push({
      id: 'integration',
      label: 'macOS integration',
      status:
        appReady && agentReady
          ? 'ok'
          : baseStatus.pluginInstalled || appReady || agentReady
            ? 'warn'
            : 'info',
      summary: `Launcher app ${appReady ? 'ready' : 'not installed'}, LaunchAgent ${agentReady ? 'enabled' : 'disabled'}`,
      detail: baseStatus.startupAutoStart?.path || baseStatus.macLauncherApp?.path || ''
    });
  } else if (platform === 'win32') {
    const total = baseStatus.shortcuts.length;
    const startupEnabled = Boolean(baseStatus.startupAutoStart?.enabled);
    const shortcutPart =
      total > 0
        ? `${patchedShortcutsCount} of ${total} shortcut(s) ready`
        : 'no Antigravity .lnk shortcuts found';
    checks.push({
      id: 'integration',
      label: 'Shortcuts & auto-start',
      status:
        patchedShortcutsCount > 0 && startupEnabled
          ? 'ok'
          : baseStatus.pluginInstalled || total > 0
            ? 'warn'
            : 'info',
      summary: `${shortcutPart}; Startup ${startupEnabled ? 'enabled' : 'disabled'}`,
      detail: baseStatus.startupAutoStart?.path || ''
    });
  } else {
    checks.push({
      id: 'integration',
      label: 'Linux launch integration',
      status: 'info',
      summary: 'Manual launch flag (--remote-debugging-port=0)',
      detail: 'Start Antigravity with --remote-debugging-port=0 and run npm run start:atelier'
    });
  }

  // 5. Loopback CDP connectivity & 6. Live window runtime diagnose()
  let cdpInfo = {
    active: false,
    skipped: Boolean(options.skipCdp),
    port: null,
    source: null,
    windowCount: 0,
    windows: []
  };
  const liveWindows = [];

  if (options.skipCdp) {
    checks.push({
      id: 'cdp',
      label: 'Loopback CDP',
      status: 'info',
      summary: 'Skipped',
      detail: 'CDP probe skipped by option'
    });
    checks.push({
      id: 'runtime',
      label: 'Live runtime',
      status: 'info',
      summary: 'Skipped (CDP check skipped)',
      detail: ''
    });
  } else {
    let targets = [];
    try {
      const endpoint = await discoverCdpEndpoint({
        port: options.port,
        portFile: options.portFile,
        platform,
        homeDir,
        env: options.env
      });
      if (endpoint) {
        const listed = await listPageTargets({ endpoint, timeoutMs });
        targets = listed.targets;
        cdpInfo = {
          active: targets.length > 0,
          skipped: false,
          port: endpoint.port,
          source: endpoint.source,
          windowCount: targets.length,
          windows: targets.map((t) => ({ id: t.id, title: t.title }))
        };
      }
    } catch (err) {
      cdpInfo = {
        active: false,
        skipped: false,
        port: null,
        source: null,
        windowCount: 0,
        windows: [],
        error: err instanceof Error ? err.message : String(err)
      };
    }

    if (cdpInfo.active) {
      checks.push({
        id: 'cdp',
        label: 'Loopback CDP',
        status: 'ok',
        summary: `Connected on 127.0.0.1:${cdpInfo.port} (${cdpInfo.windowCount} window(s))`,
        detail: cdpInfo.source || `127.0.0.1:${cdpInfo.port}`
      });

      for (const target of targets) {
        let session = null;
        try {
          session = await connectToPageTarget(target, { timeoutMs });
          const result = await session.evaluate(DOCTOR_LIVE_EXPRESSION, { timeoutMs });
          if (result && result.attached) {
            const summary = summarizeLiveDiagnose(result.diagnose);
            liveWindows.push({
              id: target.id,
              title: target.title,
              attached: true,
              hasDiagnose: Boolean(result.hasDiagnose),
              ...summary
            });
          } else {
            liveWindows.push({
              id: target.id,
              title: target.title,
              attached: false
            });
          }
        } catch (err) {
          liveWindows.push({
            id: target.id,
            title: target.title,
            attached: false,
            error: err instanceof Error ? err.message : String(err)
          });
        } finally {
          if (session) {
            await session.close().catch(() => {});
          }
        }
      }

      const attachedWindows = liveWindows.filter((w) => w.attached);
      if (attachedWindows.length === 0) {
        checks.push({
          id: 'runtime',
          label: 'Live runtime',
          status: 'warn',
          summary: `Atelier not yet attached (${targets.length} open window(s))`,
          detail: 'Start the watch daemon or run `npm run inject` to attach'
        });
      } else {
        const primary = attachedWindows[0];
        const totalSelectors =
          primary.matchedSelectors.length + primary.missedSelectors.length;
        const selectorPart =
          totalSelectors > 0
            ? `selectors ${primary.matchedSelectors.length}/${totalSelectors}`
            : 'selectors n/a';
        const webglPart = primary.webgl
          ? `renderer ${primary.webgl.renderer || 'unknown'}${primary.webgl.paused ? ' (paused)' : ''}`
          : 'renderer n/a';
        const soundPart = primary.sound
          ? `sound ${primary.soundMode} (${primary.sound.decodedCount ?? 0} decoded)`
          : `sound ${primary.soundMode || 'n/a'}`;
        const scenePart = `scene ${primary.scene || 'unknown'}`;
        const hasMissingCritical =
          primary.missedSelectors.includes('shell') ||
          (primary.scene !== 'off' && primary.webgl?.renderer === 'none');
        checks.push({
          id: 'runtime',
          label: 'Live runtime',
          status: hasMissingCritical ? 'warn' : 'ok',
          summary: `${attachedWindows.length}/${targets.length} attached · ${scenePart} · ${soundPart} · ${webglPart} · ${selectorPart}`,
          detail:
            totalSelectors === 0
              ? 'Re-inject or reload window to enable full selector & WebGL2 diagnostics'
              : primary.missedSelectors.length > 0
                ? `Missed selectors: ${primary.missedSelectors.join(', ')}`
                : 'All tracked host selectors matched'
        });
      }
    } else {
      checks.push({
        id: 'cdp',
        label: 'Loopback CDP',
        status: baseStatus.pluginInstalled ? 'warn' : 'info',
        summary: 'Not connected',
        detail: cdpInfo.error || 'Waiting for Antigravity with --remote-debugging-port=0'
      });
      checks.push({
        id: 'runtime',
        label: 'Live runtime',
        status: 'info',
        summary: 'Skipped (no open Antigravity CDP window)',
        detail: ''
      });
    }
  }

  const ok = !checks.some((c) => c.status === 'fail');
  const healthy = checks.every((c) => c.status === 'ok' || c.status === 'info');

  return {
    ok,
    healthy,
    version: ATELIER_VERSION,
    platform,
    timestamp: new Date().toISOString(),
    checks,
    plugin: pluginInfo,
    config: configInfo,
    watcher: watcherInfo,
    integration: integrationInfo,
    cdp: cdpInfo,
    windows: liveWindows
  };
}

/**
 * Installs Antigravity Atelier cleanly to ~/.gemini/config/plugins/antigravity-atelier.
 * @param {{
 *   rootDir?: string,
 *   homeDir?: string,
 *   configPath?: string,
 *   pluginDir?: string,
 *   shortcutPaths?: string[],
 *   platform?: string,
 *   env?: Record<string, string | undefined>,
 *   patchShortcuts?: boolean,
 *   injectIfLive?: boolean,
 *   port?: number | string,
 *   portFile?: string,
 *   dryRun?: boolean
 * }} [options]
 */
export async function installAtelier(options = {}) {
  const dryRun = Boolean(options.dryRun);
  const platform = options.platform || process.platform;
  const isWin = platform === 'win32';
  const rootDir = options.rootDir ? path.resolve(options.rootDir) : DEFAULT_ROOT_DIR;
  const homeDir = options.homeDir || os.homedir();
  const pluginDir = path.resolve(options.pluginDir || getDefaultPluginDir({ homeDir }));
  const configPath =
    options.configPath ||
    (options.homeDir
      ? path.join(homeDir, '.gemini', 'config', 'antigravity-atelier.json')
      : getDefaultConfigPath());

  const deployedFiles = [];
  const startScriptPath = path.join(pluginDir, 'src', 'cli', 'start.mjs');
  const setupScriptPath = path.join(pluginDir, 'src', 'cli', 'setup.mjs');
  const launcherExt = isWin ? '.cmd' : '.command';
  const launcherPath = path.join(pluginDir, `Start Antigravity Atelier${launcherExt}`);
  const setupLauncherPath = path.join(pluginDir, `Atelier Setup${launcherExt}`);
  const macAppLaunchCmdPath = path.join(pluginDir, 'Launch Antigravity with Atelier.command');

  if (!dryRun) {
    await fs.mkdir(pluginDir, { recursive: true, mode: 0o700 });
    for (const rel of DEPLOY_ENTRIES) {
      const src = path.join(rootDir, rel);
      const dest = path.join(pluginDir, rel);
      if (path.resolve(src) !== path.resolve(dest)) {
        await copyTree(src, dest);
      }
      deployedFiles.push(dest);
    }

    const manifestPath = path.join(pluginDir, 'atelier-install.json');
    const manifest = {
      name: 'antigravity-atelier',
      version: ATELIER_VERSION,
      platform,
      installedAt: new Date().toISOString(),
      sourceDir: rootDir,
      debugFlag: REMOTE_DEBUG_FLAG,
      patchShortcuts: options.patchShortcuts !== false,
      enableStartup: options.enableStartup !== false
    };
    await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    deployedFiles.push(manifestPath);

    if (isWin) {
      const launcherContent = [
        '@echo off',
        'setlocal',
        `node "${startScriptPath}" %*`,
        ''
      ].join('\r\n');
      await fs.writeFile(launcherPath, launcherContent, 'utf8');
      deployedFiles.push(launcherPath);

      const setupCmdContent = [
        '@echo off',
        'setlocal',
        'title Antigravity Atelier Setup',
        `node "${setupScriptPath}" %*`,
        'if errorlevel 1 pause',
        ''
      ].join('\r\n');
      await fs.writeFile(setupLauncherPath, setupCmdContent, 'utf8');
      deployedFiles.push(setupLauncherPath);
    } else {
      const nodePath = path.resolve(options.nodePath || process.execPath);
      const startCmdContent = buildPosixCommandScript(nodePath, startScriptPath);
      await fs.writeFile(launcherPath, startCmdContent, { encoding: 'utf8', mode: 0o755 });
      try { await fs.chmod(launcherPath, 0o755); } catch {}
      deployedFiles.push(launcherPath);

      const setupCmdContent = buildPosixCommandScript(nodePath, setupScriptPath);
      await fs.writeFile(setupLauncherPath, setupCmdContent, { encoding: 'utf8', mode: 0o755 });
      try { await fs.chmod(setupLauncherPath, 0o755); } catch {}
      deployedFiles.push(setupLauncherPath);

      if (platform === 'darwin') {
        const launchAppScript = createMacLauncherScript({
          nodePath,
          startScriptPath,
          antigravityAppPath: options.antigravityAppPath
        });
        await fs.writeFile(macAppLaunchCmdPath, launchAppScript, { encoding: 'utf8', mode: 0o755 });
        try { await fs.chmod(macAppLaunchCmdPath, 0o755); } catch {}
        deployedFiles.push(macAppLaunchCmdPath);
      }
    }
  } else {
    for (const rel of DEPLOY_ENTRIES) {
      deployedFiles.push(path.join(pluginDir, rel));
    }
    deployedFiles.push(launcherPath);
    deployedFiles.push(setupLauncherPath);
    if (platform === 'darwin') {
      deployedFiles.push(macAppLaunchCmdPath);
    }
  }

  // Ensure config file exists while preserving any existing user customization
  const configExisted = fsSync.existsSync(configPath);
  const activeConfig = await loadConfig(configPath);
  if (!configExisted && !dryRun) {
    await saveConfig(activeConfig, configPath);
  }

  // Optionally patch Windows .lnk shortcuts with reversible backup inside pluginDir/backups
  let shortcutsReport = { scanned: 0, patchedCount: 0, skipped: true, items: [] };
  if (options.patchShortcuts !== false) {
    const backupDir = path.join(pluginDir, 'backups');
    const res = await patchShortcutsWithDebugFlag({
      shortcutPaths: options.shortcutPaths,
      platform,
      homeDir,
      env: options.env,
      backupDir,
      dryRun
    });
    shortcutsReport = { ...res, skipped: false };
  }

  // On macOS, create a Gatekeeper-safe ~/Applications/Antigravity Atelier.app wrapper
  // that starts the watcher and opens stock Antigravity.app with --remote-debugging-port=0
  let macLauncherApp = { supported: false, installed: false, wouldInstall: false, skipped: true, path: null };
  if (platform === 'darwin' || options.macLauncherAppPath) {
    if (options.patchShortcuts !== false) {
      const res = await installMacLauncherApp({
        pluginDir,
        startScriptPath,
        nodePath: options.nodePath,
        version: ATELIER_VERSION,
        platform,
        homeDir,
        macLauncherAppPath: options.macLauncherAppPath,
        antigravityAppPath: options.antigravityAppPath,
        dryRun
      });
      macLauncherApp = { ...res, skipped: false };
    } else {
      const removed = await removeMacLauncherApp({
        platform,
        homeDir,
        macLauncherAppPath: options.macLauncherAppPath,
        dryRun
      });
      macLauncherApp = { ...removed, installed: false, skipped: true };
    }
  }

  // Configure transparent sign-in auto-start (Windows Startup .lnk or macOS LaunchAgent .plist)
  let startupAutoStart;
  if (options.enableStartup !== false) {
    startupAutoStart = await installStartupAutoStart({
      pluginDir,
      startScriptPath,
      nodePath: options.nodePath,
      platform,
      homeDir,
      env: options.env,
      startupDir: options.startupDir,
      startupShortcutPath: options.startupShortcutPath,
      dryRun
    });
  } else {
    const removed = await removeStartupAutoStart({
      platform,
      homeDir,
      env: options.env,
      startupDir: options.startupDir,
      startupShortcutPath: options.startupShortcutPath,
      dryRun
    });
    startupAutoStart = { ...removed, installed: false, skipped: true };
  }

  // If Antigravity is already running with CDP active, inject live right away (never kills Antigravity)
  let liveInjection = { attempted: false, ok: false, injectedCount: 0 };
  if (!dryRun && options.injectIfLive !== false) {
    const injected = await injectOnce({
      rootDir: fsSync.existsSync(path.join(pluginDir, 'src')) ? pluginDir : rootDir,
      config: activeConfig,
      port: options.port,
      portFile: options.portFile,
      timeoutMs: 2000
    });
    liveInjection = {
      attempted: true,
      ...injected
    };
  }

  let watcherStart = { attempted: false, started: false, alreadyRunning: false, pid: null };
  if (!dryRun && options.startWatcher) {
    const startedRes = await startAtelierWatcher({
      rootDir: fsSync.existsSync(path.join(pluginDir, 'src')) ? pluginDir : rootDir,
      homeDir,
      lockFilePath: options.lockFilePath,
      watchLogPath: options.watchLogPath,
      configPath,
      port: options.port,
      mode: 'background',
      restartIfRunning: options.restartIfRunning !== false
    });
    watcherStart = {
      attempted: true,
      ...startedRes
    };
  }

  return {
    ok: true,
    dryRun,
    platform,
    version: ATELIER_VERSION,
    pluginDir,
    launcherPath,
    setupLauncherPath,
    deployedFiles,
    configPath,
    configCreated: !configExisted && !dryRun,
    shortcuts: shortcutsReport,
    macLauncherApp,
    startupAutoStart,
    liveInjection,
    watcherStart
  };
}

function printHumanStatus(status) {
  const startupLine = status.startupAutoStart?.supported
    ? status.startupAutoStart.enabled
      ? `Enabled -> ${status.startupAutoStart.path}`
      : 'Disabled'
    : 'Not applicable on this platform';

  const lines = [
    `Antigravity Atelier v${status.version} — Status`,
    `  Plugin:       ${status.pluginInstalled ? 'Installed' : 'Not installed'} -> ${status.pluginDir}`,
    `  Config:       ${status.configExists ? 'Present' : 'Default'} -> ${status.configPath}`,
    `  Watch daemon: ${status.watcherActive ? `Running (PID ${status.watcherPid})` : 'Stopped'}`,
    `  Auto-start:   ${startupLine}`,
    `  Loopback CDP: ${status.cdp.active ? `Connected on 127.0.0.1:${status.cdp.port} (${status.cdp.windowCount} window(s))` : 'Waiting for Antigravity with remote debugging enabled'}`
  ];

  if (status.macLauncherApp?.supported) {
    lines.push(
      `  macOS App:    ${status.macLauncherApp.installed ? `Ready -> ${status.macLauncherApp.path}` : 'Not installed'}`
    );
  }

  if (status.shortcuts.length > 0) {
    lines.push('  Shortcuts:');
    for (const item of status.shortcuts) {
      lines.push(
        `    - ${item.path} [${item.hasDebugFlag ? REMOTE_DEBUG_FLAG : 'stock'}]`
      );
    }
  }

  process.stdout.write(`${lines.join('\n')}\n`);
}

function printHumanInstall(report) {
  const header = report.dryRun
    ? `Antigravity Atelier v${report.version} — Dry Run (--dry-run)`
    : `Antigravity Atelier v${report.version} — Installed`;

  const lines = [
    header,
    `  Plugin dir:   ${report.pluginDir}`,
    `  Launcher:     ${report.launcherPath}`,
    `  Config file:  ${report.configPath}`
  ];

  if (!report.shortcuts.skipped && report.platform !== 'darwin') {
    lines.push(
      `  Shortcuts:    updated ${report.shortcuts.patchedCount} of ${report.shortcuts.scanned} (${REMOTE_DEBUG_FLAG})`
    );
  }

  if (report.macLauncherApp && report.macLauncherApp.supported) {
    if (report.macLauncherApp.installed) {
      lines.push(`  macOS App:    ready -> ${report.macLauncherApp.path}`);
    } else if (report.macLauncherApp.wouldInstall) {
      lines.push(`  macOS App:    would create -> ${report.macLauncherApp.path}`);
    } else if (report.macLauncherApp.removed) {
      lines.push('  macOS App:    removed');
    }
  }

  if (report.startupAutoStart && report.startupAutoStart.supported) {
    if (report.startupAutoStart.installed) {
      lines.push(`  Auto-start:   enabled -> ${report.startupAutoStart.path}`);
    } else if (report.startupAutoStart.wouldInstall) {
      lines.push(`  Auto-start:   would enable -> ${report.startupAutoStart.path}`);
    } else if (report.startupAutoStart.removed) {
      lines.push('  Auto-start:   disabled (auto-start entry removed)');
    }
  }

  if (report.watcherStart && report.watcherStart.attempted) {
    const watcherMsg = report.watcherStart.restarted
      ? `restarted in background (PID ${report.watcherStart.pid})`
      : report.watcherStart.alreadyRunning
        ? `already running (PID ${report.watcherStart.pid})`
        : `started in background (PID ${report.watcherStart.pid})`;
    lines.push(`  Watcher:      ${watcherMsg}`);
  }

  if (report.liveInjection.attempted && report.liveInjection.ok) {
    lines.push(
      `  Live CDP:     active in ${report.liveInjection.injectedCount} open window(s) (127.0.0.1:${report.liveInjection.port})`
    );
  } else if (!report.dryRun) {
    if (report.platform === 'darwin') {
      lines.push(
        '  Next step:    quit Antigravity (Cmd+Q) and open "Antigravity Atelier" from ~/Applications or Spotlight (or run `open -a "Antigravity" --args --remote-debugging-port=0`).'
      );
    } else if (report.platform === 'linux') {
      lines.push(
        '  Next step:    launch Antigravity with `--remote-debugging-port=0` and run `npm run start:atelier`.'
      );
    } else {
      lines.push(
        '  Next step:    relaunch Antigravity via its shortcut and run `npm run start:atelier` (or open Start Antigravity Atelier.cmd).'
      );
    }
  }

  lines.push('  Revert:       run `node src/cli/remove.mjs` or click "Uninstall & restore stock" in Settings.');
  process.stdout.write(`${lines.join('\n')}\n`);
}

function printHumanDoctor(report) {
  const badges = { ok: 'OK  ', warn: 'WARN', fail: 'FAIL', info: 'INFO' };
  const lines = [
    `Antigravity Atelier v${report.version} — Doctor Diagnostics (${report.platform})`,
    ''
  ];

  for (const check of report.checks) {
    const badge = badges[check.status] || 'INFO';
    lines.push(`  [${badge}] ${check.label}: ${check.summary}`);
    if (check.detail) {
      lines.push(`         ${check.detail}`);
    }
  }

  if (Array.isArray(report.windows) && report.windows.length > 0) {
    lines.push('');
    lines.push('  Live windows:');
    for (const win of report.windows) {
      const title = win.title || win.id || 'Antigravity';
      if (!win.attached) {
        lines.push(`    - ${title}: not attached${win.error ? ` (${win.error})` : ''}`);
        continue;
      }
      const totalSel = win.matchedSelectors.length + win.missedSelectors.length;
      const selLabel = totalSel > 0 ? `${win.matchedSelectors.length}/${totalSel}` : 'n/a';
      const webglLabel = win.webgl
        ? `${win.webgl.renderer || 'unknown'}${win.webgl.paused ? ' paused' : ''}`
        : 'n/a';
      const decoded = win.sound?.decodedCount ?? 0;
      lines.push(
        `    - ${title}: scene=${win.scene || 'n/a'} sound=${win.soundMode || 'n/a'} (decoded=${decoded}) webgl=${webglLabel} selectors=${selLabel}`
      );
      if (win.missedSelectors.length > 0) {
        lines.push(`      missed: ${win.missedSelectors.join(', ')}`);
      }
    }
  }

  lines.push('');
  lines.push(
    report.ok
      ? report.healthy
        ? '  Summary: All diagnostic checks passed.'
        : '  Summary: Diagnostics completed with warnings (read-only).'
      : '  Summary: One or more diagnostic checks failed (read-only).'
  );
  process.stdout.write(`${lines.join('\n')}\n`);
}

async function runCli() {
  const args = parseInstallArgs(process.argv.slice(2));

  if (args.help) {
    process.stdout.write(
      [
        'Antigravity Atelier — CLI Installer',
        'Usage:',
        '  node src/cli/install.mjs [--install] [--start] [--dry-run] [--no-shortcuts] [--no-startup] [--json]',
        '  node src/cli/install.mjs --status [--json]',
        '  node src/cli/install.mjs --doctor [--json]',
        ''
      ].join('\n')
    );
    return;
  }

  if (args.mode === 'doctor') {
    const report = await runDoctorDiagnostics({ port: args.port });
    if (args.json) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      printHumanDoctor(report);
    }
    if (!report.ok) {
      process.exitCode = 1;
    }
    return;
  }

  if (args.mode === 'status') {
    const status = await getInstallStatus({ port: args.port });
    if (args.json) {
      process.stdout.write(`${JSON.stringify(status, null, 2)}\n`);
    } else {
      printHumanStatus(status);
    }
    return;
  }

  const report = await installAtelier({
    dryRun: args.dryRun,
    patchShortcuts: args.patchShortcuts,
    enableStartup: args.enableStartup,
    injectIfLive: args.injectIfLive,
    startWatcher: args.startWatcher,
    port: args.port
  });

  if (args.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    printHumanInstall(report);
  }
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  runCli().catch((err) => {
    process.stderr.write(
      `[Atelier] Install error: ${err instanceof Error ? err.message : String(err)}\n`
    );
    process.exitCode = 1;
  });
}
