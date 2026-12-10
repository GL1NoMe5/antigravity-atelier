/**
 * Antigravity Atelier — Transparent Set-and-Forget Watcher Launcher
 *
 * Usage:
 *   npm run start:atelier
 *   node src/cli/start.mjs [--background|--foreground] [--stop] [--dry-run] [--json] [--port=N]
 *
 * Starts the local loopback CDP watch daemon cleanly in the background using
 * pure Node.js child_process.spawn (detached, idempotent via PID lock file).
 * Zero hidden system services, zero registry edits, zero AV redlines.
 */

import { spawn } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ATELIER_VERSION } from '../runtime/bundle-builder.mjs';
import { startWatchDaemon } from '../runtime/injector.mjs';
import {
  getDefaultLockFilePath,
  getDefaultWatchLogPath,
  patchShortcutsWithDebugFlag,
  stopWatcherDaemon
} from '../runtime/uninstall.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..', '..');

export const MAX_WATCH_LOG_BYTES = 262144; // 256 KB
export const WATCH_LOG_KEEP_BYTES = 65536; // 64 KB

export { getDefaultWatchLogPath };

/**
 * Truncates/trims the background watcher log file to keep only the trailing
 * ~64 KB whenever it exceeds 256 KB so long-lived daemons never grow unboundedly.
 * @param {string} watchLogPath
 * @param {{ maxBytes?: number, keepBytes?: number }} [options]
 * @returns {Promise<{ rotated: boolean, previousSize: number, newSize: number }>}
 */
export async function rotateWatchLogIfNeeded(watchLogPath, options = {}) {
  const maxBytes =
    Number.isFinite(options.maxBytes) && options.maxBytes > 0
      ? Math.floor(options.maxBytes)
      : MAX_WATCH_LOG_BYTES;
  const rawKeep =
    Number.isFinite(options.keepBytes) && options.keepBytes > 0
      ? Math.floor(options.keepBytes)
      : WATCH_LOG_KEEP_BYTES;
  const keepBytes = Math.min(rawKeep, maxBytes);

  let stat;
  try {
    stat = await fs.stat(watchLogPath);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { rotated: false, previousSize: 0, newSize: 0 };
    }
    throw err;
  }

  if (!stat.isFile() || stat.size <= maxBytes) {
    return { rotated: false, previousSize: stat.size, newSize: stat.size };
  }

  const bytesToRead = Math.min(stat.size, keepBytes);
  const startOffset = Math.max(0, stat.size - bytesToRead);
  const tailBuffer = Buffer.allocUnsafe(bytesToRead);

  let fh = null;
  let bytesRead = 0;
  try {
    fh = await fs.open(watchLogPath, 'r');
    const res = await fh.read(tailBuffer, 0, bytesToRead, startOffset);
    bytesRead = res.bytesRead;
  } finally {
    if (fh) {
      await fh.close().catch(() => {});
    }
  }

  let kept = tailBuffer.subarray(0, bytesRead);
  // Align to the next newline when possible so we keep whole UTF-8 log lines.
  const searchLimit = Math.min(kept.length - 1, 4096);
  if (searchLimit > 0) {
    const nlIdx = kept.indexOf(0x0a);
    if (nlIdx >= 0 && nlIdx < searchLimit) {
      kept = kept.subarray(nlIdx + 1);
    }
  }

  await fs.writeFile(watchLogPath, kept);
  return {
    rotated: true,
    previousSize: stat.size,
    newSize: kept.length
  };
}

/**
 * Parses CLI flags for start.mjs.
 * @param {string[]} argv
 */
export function parseStartArgs(argv = process.argv.slice(2)) {
  const parsed = {
    mode: 'background',
    stop: false,
    dryRun: false,
    json: false,
    port: undefined,
    help: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--foreground' || arg === '-f') {
      parsed.mode = 'foreground';
    } else if (arg === '--background' || arg === '-b') {
      parsed.mode = 'background';
    } else if (arg === '--stop') {
      parsed.stop = true;
    } else if (arg === '--dry-run' || arg === '-n') {
      parsed.dryRun = true;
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

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
  }
}

async function readActiveLock(lockFilePath) {
  try {
    const raw = await fs.readFile(lockFilePath, 'utf8');
    const data = JSON.parse(raw);
    const pid = Number(data?.pid);
    if (isPidAlive(pid)) {
      return { active: true, pid, data };
    }
    return { active: false, pid: null, data };
  } catch {
    return { active: false, pid: null, data: null };
  }
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function healShortcutsIfOptedIn(rootDir, homeDir) {
  try {
    const raw = await fs.readFile(path.join(rootDir, 'atelier-install.json'), 'utf8');
    const manifest = JSON.parse(raw);
    if (manifest && manifest.patchShortcuts === true) {
      await patchShortcutsWithDebugFlag({
        homeDir,
        backupDir: path.join(rootDir, 'backups')
      });
    }
  } catch {
    // Non-fatal: continue launching watcher even if manifest is absent or unreadable.
  }
}

/**
 * Starts the Atelier watch daemon cleanly (idempotent if already active, or
 * cleanly restarts an active daemon when restartIfRunning is true).
 * @param {{
 *   rootDir?: string,
 *   homeDir?: string,
 *   lockFilePath?: string,
 *   watchLogPath?: string,
 *   configPath?: string,
 *   port?: number | string,
 *   mode?: 'background' | 'foreground',
 *   restartIfRunning?: boolean,
 *   dryRun?: boolean
 * }} [options]
 */
export async function startAtelierWatcher(options = {}) {
  const rootDir = path.resolve(options.rootDir || DEFAULT_ROOT_DIR);
  const homeDir = options.homeDir || os.homedir();
  const lockFilePath = options.lockFilePath || getDefaultLockFilePath({ homeDir });
  const watchLogPath = options.watchLogPath || getDefaultWatchLogPath({ homeDir });
  const injectorPath = path.join(rootDir, 'src', 'runtime', 'injector.mjs');
  const mode = options.mode === 'foreground' ? 'foreground' : 'background';
  const restartIfRunning = Boolean(options.restartIfRunning);
  const dryRun = Boolean(options.dryRun);

  let restarted = false;
  let previousPid = null;

  const existing = await readActiveLock(lockFilePath);
  if (existing.active) {
    if (!restartIfRunning) {
      if (!dryRun) {
        await healShortcutsIfOptedIn(rootDir, homeDir);
      }
      return {
        ok: true,
        version: ATELIER_VERSION,
        mode,
        dryRun,
        started: false,
        alreadyRunning: true,
        restarted: false,
        pid: existing.pid,
        lockFilePath,
        watchLogPath
      };
    }

    if (dryRun) {
      return {
        ok: true,
        version: ATELIER_VERSION,
        mode,
        dryRun: true,
        started: false,
        wouldStart: true,
        wouldRestart: true,
        alreadyRunning: true,
        restarted: false,
        previousPid: existing.pid,
        pid: existing.pid,
        injectorPath,
        lockFilePath,
        watchLogPath
      };
    }

    previousPid = existing.pid;
    await stopAtelierWatcher({ homeDir, lockFilePath });
    if (previousPid && previousPid !== process.pid) {
      const stopDeadline = Date.now() + 800;
      while (Date.now() < stopDeadline && isPidAlive(previousPid)) {
        await delay(50);
      }
    }
    restarted = true;
  }

  if (dryRun) {
    return {
      ok: true,
      version: ATELIER_VERSION,
      mode,
      dryRun: true,
      started: false,
      wouldStart: true,
      alreadyRunning: false,
      restarted: false,
      pid: null,
      injectorPath,
      lockFilePath,
      watchLogPath
    };
  }

  await healShortcutsIfOptedIn(rootDir, homeDir);

  if (mode === 'foreground') {
    const daemon = await startWatchDaemon({
      rootDir,
      homeDir,
      lockFilePath,
      configPath: options.configPath,
      port: options.port,
      onLog: (msg) => process.stdout.write(`[Atelier] ${msg}\n`),
      onUninstalled: () => {
        process.stdout.write('[Atelier] Uninstall complete: stock Antigravity UI restored.\n');
        process.exit(0);
      }
    });

    const handleSignal = () => {
      daemon
        .stop({ revertUi: false })
        .catch(() => {})
        .finally(() => process.exit(0));
    };

    process.once('SIGINT', handleSignal);
    process.once('SIGTERM', handleSignal);

    return {
      ok: true,
      version: ATELIER_VERSION,
      mode: 'foreground',
      dryRun: false,
      started: true,
      alreadyRunning: false,
      restarted,
      ...(previousPid !== null ? { previousPid } : {}),
      pid: daemon.pid,
      lockFilePath,
      watchLogPath
    };
  }

  await fs.mkdir(path.dirname(watchLogPath), { recursive: true });
  await rotateWatchLogIfNeeded(watchLogPath).catch(() => {});
  const logFd = fsSync.openSync(watchLogPath, 'a');

  const childArgs = [injectorPath, '--watch'];
  if (options.port !== undefined && options.port !== '') {
    childArgs.push(`--port=${options.port}`);
  }
  if (options.configPath) {
    childArgs.push(`--config=${options.configPath}`);
  }
  if (options.homeDir) {
    childArgs.push(`--home-dir=${homeDir}`);
  }
  if (options.lockFilePath) {
    childArgs.push(`--lock-file=${lockFilePath}`);
  }

  let child;
  try {
    child = spawn(process.execPath, childArgs, {
      cwd: rootDir,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', logFd, logFd]
    });
    child.unref();
  } finally {
    try {
      fsSync.closeSync(logFd);
    } catch {
      // Ignore close errors.
    }
  }

  const childPid = child.pid || null;
  let lockReady = false;
  const deadline = Date.now() + 1400;
  while (Date.now() < deadline) {
    const lock = await readActiveLock(lockFilePath);
    if (lock.active) {
      lockReady = true;
      break;
    }
    if (childPid && !isPidAlive(childPid)) {
      break;
    }
    await delay(90);
  }

  const alive = childPid ? isPidAlive(childPid) : false;

  return {
    ok: lockReady || alive,
    version: ATELIER_VERSION,
    mode: 'background',
    dryRun: false,
    started: lockReady || alive,
    alreadyRunning: false,
    restarted,
    ...(previousPid !== null ? { previousPid } : {}),
    pid: childPid,
    lockReady,
    lockFilePath,
    watchLogPath
  };
}

/**
 * Stops the background Atelier watch daemon cleanly without affecting Antigravity.
 * @param {{ homeDir?: string, lockFilePath?: string, dryRun?: boolean }} [options]
 */
export async function stopAtelierWatcher(options = {}) {
  const result = await stopWatcherDaemon({
    homeDir: options.homeDir,
    lockFilePath: options.lockFilePath,
    dryRun: Boolean(options.dryRun)
  });
  return {
    ok: true,
    version: ATELIER_VERSION,
    ...result
  };
}

function printHumanStart(report) {
  if (report.dryRun) {
    process.stdout.write(
      [
        `Antigravity Atelier v${report.version} — Launcher Dry Run (--dry-run)`,
        `  Mode:      ${report.mode}`,
        `  Status:    ${report.alreadyRunning ? `already running (PID ${report.pid})` : 'would launch background watch daemon'}`,
        `  Log file:  ${report.watchLogPath}`,
        ''
      ].join('\n')
    );
    return;
  }

  if (report.alreadyRunning) {
    process.stdout.write(
      [
        `Antigravity Atelier v${report.version} — Watcher Already Active`,
        `  PID:       ${report.pid}`,
        `  Log file:  ${report.watchLogPath}`,
        '  Stop:      run `npm run stop:atelier` (or `node src/cli/start.mjs --stop`).',
        ''
      ].join('\n')
    );
    return;
  }

  if (report.mode === 'foreground') {
    process.stdout.write(
      `[Atelier] Watch daemon active in foreground (PID ${report.pid}). Press Ctrl+C to stop.\n`
    );
    return;
  }

  process.stdout.write(
    [
      `Antigravity Atelier v${report.version} — Background Watcher ${report.restarted ? 'Restarted' : 'Started'}`,
      `  PID:       ${report.pid ?? 'unknown'}`,
      `  Log file:  ${report.watchLogPath}`,
      '  Stop:      run `npm run stop:atelier` (or `node src/cli/start.mjs --stop`).',
      '  Revert:    run `npm run remove` or click "Uninstall & restore stock" in Settings.',
      ''
    ].join('\n')
  );
}

function printHumanStop(report) {
  const status = report.dryRun
    ? report.foundLock
      ? `would stop watcher daemon (PID ${report.pid})`
      : 'not running'
    : report.stopped
      ? `stopped watcher daemon (PID ${report.pid})`
      : report.foundLock
        ? 'cleaned stale lock file'
        : 'not running';

  process.stdout.write(`Antigravity Atelier v${report.version} — Watcher ${status}\n`);
}

/**
 * Runs the CLI entrypoint for start.mjs.
 * @param {string[]} [argv]
 */
export async function runStartCli(argv = process.argv.slice(2)) {
  const args = parseStartArgs(argv);

  if (args.help) {
    process.stdout.write(
      [
        'Antigravity Atelier — Set-and-Forget Watcher Launcher',
        'Usage:',
        '  npm run start:atelier',
        '  npm run stop:atelier',
        '  node src/cli/start.mjs [--background|--foreground] [--stop] [--dry-run] [--json] [--port=N]',
        ''
      ].join('\n')
    );
    return null;
  }

  if (args.stop) {
    const stopReport = await stopAtelierWatcher({ dryRun: args.dryRun });
    if (args.json) {
      process.stdout.write(`${JSON.stringify(stopReport, null, 2)}\n`);
    } else {
      printHumanStop(stopReport);
    }
    return stopReport;
  }

  const startReport = await startAtelierWatcher({
    mode: args.mode,
    dryRun: args.dryRun,
    port: args.port
  });

  if (args.json) {
    process.stdout.write(`${JSON.stringify(startReport, null, 2)}\n`);
  } else {
    printHumanStart(startReport);
  }

  if (!startReport.ok) {
    process.exitCode = 1;
  }
  return startReport;
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  runStartCli().catch((err) => {
    process.stderr.write(
      `[Atelier] Launcher error: ${err instanceof Error ? err.message : String(err)}\n`
    );
    process.exitCode = 1;
  });
}
