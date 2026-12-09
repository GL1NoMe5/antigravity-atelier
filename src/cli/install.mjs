/**
 * Antigravity Atelier — Clean CLI Installer & Status Inspector
 *
 * Usage:
 *   node src/cli/install.mjs [--install] [--dry-run] [--no-shortcuts] [--json]
 *   node src/cli/install.mjs --status [--json]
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
import { getDefaultConfigPath, loadConfig, saveConfig } from '../config/store.mjs';
import { ATELIER_VERSION } from '../runtime/bundle-builder.mjs';
import { discoverCdpEndpoint, listPageTargets } from '../runtime/cdp-client.mjs';
import { injectOnce } from '../runtime/injector.mjs';
import { startAtelierWatcher } from './start.mjs';
import {
  createMacLauncherScript,
  discoverAntigravityShortcuts,
  getDefaultLockFilePath,
  getDefaultPluginDir,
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
      configPath,
      port: options.port,
      mode: 'background'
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
    lines.push(
      `  Watcher:      ${report.watcherStart.alreadyRunning ? `already running (PID ${report.watcherStart.pid})` : `started in background (PID ${report.watcherStart.pid})`}`
    );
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
    } else {
      lines.push(
        '  Next step:    relaunch Antigravity via its shortcut and run `npm run start:atelier` (or open Start Antigravity Atelier.cmd).'
      );
    }
  }

  lines.push('  Revert:       run `node src/cli/remove.mjs` or click "Uninstall & restore stock" in Settings.');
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
        ''
      ].join('\n')
    );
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
