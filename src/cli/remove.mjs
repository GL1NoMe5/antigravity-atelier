/**
 * Antigravity Atelier — 1-Click Remove & Stock Revert CLI Entrypoint
 *
 * Usage:
 *   npm run remove
 *   node src/cli/remove.mjs [--dry-run] [--json]
 *
 * Invokes uninstallAtelier() from src/runtime/uninstall.mjs and outputs
 * a clear English status summary of every reverted artifact.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { uninstallAtelier } from '../runtime/uninstall.mjs';

const __filename = fileURLToPath(import.meta.url);

/**
 * Parses CLI flags for remove.mjs.
 * @param {string[]} argv
 */
export function parseRemoveArgs(argv = process.argv.slice(2)) {
  const parsed = {
    dryRun: false,
    json: false,
    port: undefined,
    help: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run' || arg === '-n') {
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

/**
 * Formats an English status summary of an uninstallAtelier() report.
 * @param {Awaited<ReturnType<typeof uninstallAtelier>>} report
 * @returns {string}
 */
export function formatUninstallSummary(report) {
  const title = report.dryRun
    ? 'Antigravity Atelier — Uninstall Dry Run (--dry-run)'
    : 'Antigravity Atelier — 100% Stock UI Restored';

  const watcherStatus = report.watcher.stopped
    ? `stopped watcher daemon (PID ${report.watcher.pid})`
    : report.watcher.foundLock
      ? 'stale lock file cleaned'
      : 'not running';

  const liveStatus = report.liveWindows.connected
    ? `reverted ${report.liveWindows.revertedTargets} open window(s) live without restart`
    : 'no active CDP windows attached';

  const shortcutStatus = report.macLauncherApp?.supported
    ? report.macLauncherApp.removed
      ? `removed macOS launcher app (${report.macLauncherApp.path})`
      : report.macLauncherApp.wouldRemove
        ? `would remove macOS launcher app (${report.macLauncherApp.path})`
        : 'macOS launcher app not present'
    : `cleaned ${report.shortcuts.revertedCount} of ${report.shortcuts.scanned} shortcut(s)`;

  const startupStatus = report.startupAutoStart?.removed
    ? `removed (${report.startupAutoStart.path})`
    : report.startupAutoStart?.wouldRemove
      ? `would remove (${report.startupAutoStart.path})`
      : 'not present';

  const configStatus = report.configFile.removed
    ? `removed (${report.configFile.path})`
    : report.configFile.wouldRemove
      ? `would remove (${report.configFile.path})`
      : 'not present';

  const pluginStatus = report.pluginDir.removed
    ? `removed (${report.pluginDir.path})`
    : report.pluginDir.wouldRemove
      ? `would remove (${report.pluginDir.path})`
      : 'not present';

  return [
    title,
    `  1. Watcher:     ${watcherStatus}`,
    `  2. Live UI:     ${liveStatus}`,
    `  3. Shortcuts:   ${shortcutStatus}`,
    `  4. Auto-start:  ${startupStatus}`,
    `  5. Config JSON: ${configStatus}`,
    `  6. Plugin dir:  ${pluginStatus}`,
    ''
  ].join('\n');
}

/**
 * Runs the CLI uninstall flow.
 * @param {string[]} [argv]
 */
export async function runRemoveCli(argv = process.argv.slice(2)) {
  const args = parseRemoveArgs(argv);

  if (args.help) {
    process.stdout.write(
      [
        'Antigravity Atelier — 1-Click Lossless Uninstaller',
        'Usage:',
        '  npm run remove',
        '  node src/cli/remove.mjs [--dry-run] [--json] [--port=N]',
        ''
      ].join('\n')
    );
    return null;
  }

  const report = await uninstallAtelier({
    dryRun: args.dryRun,
    port: args.port
  });

  if (args.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(formatUninstallSummary(report));
  }

  return report;
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  runRemoveCli().catch((err) => {
    process.stderr.write(
      `[Atelier] Uninstall error: ${err instanceof Error ? err.message : String(err)}\n`
    );
    process.exitCode = 1;
  });
}
