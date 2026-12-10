/**
 * Antigravity Atelier — Local Loopback GUI Setup & Uninstall Server
 *
 * Usage:
 *   Atelier Setup.cmd
 *   npm run setup
 *   node src/cli/setup.mjs [--port=N] [--no-open] [--help]
 *
 * Strictly binds 127.0.0.1 only, protects every mutating endpoint with a
 * per-session random CSRF token and loopback Host/Origin checks, and opens
 * the user's default browser cleanly with zero AV redlines.
 */

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getInstallStatus, installAtelier, runDoctorDiagnostics } from './install.mjs';
import { startAtelierWatcher, stopAtelierWatcher } from './start.mjs';
import { uninstallAtelier } from '../runtime/uninstall.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..', '..');
const SETUP_HTML_PATH = path.join(__dirname, 'setup-ui.html');

export const SETUP_HOST = '127.0.0.1';
const MAX_BODY_BYTES = 8192;

/**
 * Parses CLI flags for setup.mjs.
 * @param {string[]} argv
 */
export function parseSetupArgs(argv = process.argv.slice(2)) {
  const parsed = {
    port: 0,
    openBrowser: true,
    help: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--no-open') {
      parsed.openBrowser = false;
    } else if (arg === '--help' || arg === '-h') {
      parsed.help = true;
    } else if (arg.startsWith('--port=')) {
      const n = Number.parseInt(arg.slice('--port='.length), 10);
      if (Number.isInteger(n) && n >= 0 && n <= 65535) {
        parsed.port = n;
      }
    }
  }

  return parsed;
}

function isLoopbackHeader(value) {
  if (!value) return true;
  return /^(?:https?:\/\/)?(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(String(value).trim());
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

/**
 * Opens a loopback URL in the system default browser without hidden shells or AV redlines.
 * @param {string} url
 */
export function openInDefaultBrowser(url) {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/?$/i.test(url)) {
    return;
  }
  try {
    let child;
    if (process.platform === 'win32') {
      child = spawn('cmd.exe', ['/c', 'start', '""', url], {
        stdio: 'ignore',
        detached: true,
        windowsHide: true
      });
    } else if (process.platform === 'darwin') {
      child = spawn('open', [url], { stdio: 'ignore', detached: true });
    } else {
      child = spawn('xdg-open', [url], { stdio: 'ignore', detached: true });
    }
    child.unref();
  } catch {
    // Non-fatal: URL is still printed to stdout.
  }
}

/**
 * Starts the local loopback Setup GUI server.
 * @param {{
 *   port?: number,
 *   rootDir?: string,
 *   homeDir?: string,
 *   shortcutPaths?: string[],
 *   skipCdp?: boolean,
 *   openBrowser?: boolean,
 *   onShutdown?: () => void
 * }} [options]
 */
export async function startSetupServer(options = {}) {
  const port = Number.isInteger(options.port) ? options.port : 0;
  const rootDir = path.resolve(options.rootDir || DEFAULT_ROOT_DIR);
  const setupToken = crypto.randomBytes(16).toString('hex');
  const rawHtml = await fs.readFile(SETUP_HTML_PATH, 'utf8');
  const html = rawHtml.replace('__ATELIER_SETUP_TOKEN__', setupToken);

  const envOpts = {
    rootDir,
    platform: options.platform,
    homeDir: options.homeDir,
    configPath: options.configPath,
    pluginDir: options.pluginDir,
    lockFilePath: options.lockFilePath,
    watchLogPath: options.watchLogPath,
    shortcutPaths: options.shortcutPaths,
    startupDir: options.startupDir,
    startupShortcutPath: options.startupShortcutPath,
    macLauncherAppPath: options.macLauncherAppPath,
    antigravityAppPath: options.antigravityAppPath,
    portFile: options.portFile,
    ...(options.cdpPort !== undefined ? { port: options.cdpPort } : {}),
    skipCdp: Boolean(options.skipCdp)
  };

  let closing = false;
  const server = http.createServer(async (req, res) => {
    try {
      if (!isLoopbackHeader(req.headers.host) || !isLoopbackHeader(req.headers.origin)) {
        sendJson(res, 403, { ok: false, error: 'Forbidden host or origin' });
        return;
      }

      const urlObj = new URL(req.url || '/', `http://${SETUP_HOST}`);
      const pathname = urlObj.pathname;

      if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff'
        });
        res.end(html);
        return;
      }

      if (req.method === 'GET' && pathname === '/api/status') {
        const status = await getInstallStatus(envOpts);
        sendJson(res, 200, { ok: true, status });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/doctor') {
        const doctor = await runDoctorDiagnostics(envOpts);
        sendJson(res, 200, { ok: true, doctor });
        return;
      }

      if (req.method === 'POST' && pathname.startsWith('/api/')) {
        const provided = String(req.headers['x-atelier-setup-token'] || '');
        if (!provided || provided !== setupToken) {
          sendJson(res, 403, { ok: false, error: 'Invalid setup session token' });
          return;
        }

        const body = await readJsonBody(req);

        if (pathname === '/api/install') {
          const report = await installAtelier({
            rootDir,
            platform: options.platform,
            homeDir: options.homeDir,
            shortcutPaths: options.shortcutPaths,
            startupDir: options.startupDir,
            startupShortcutPath: options.startupShortcutPath,
            macLauncherAppPath: options.macLauncherAppPath,
            antigravityAppPath: options.antigravityAppPath,
            patchShortcuts: body.patchShortcuts !== false,
            enableStartup: body.enableStartup !== false,
            injectIfLive: !options.skipCdp,
            startWatcher: body.startWatcher !== false,
            restartIfRunning: true
          });
          const status = await getInstallStatus(envOpts);
          sendJson(res, 200, { ok: true, report, status });
          return;
        }

        if (pathname === '/api/watcher/start') {
          const report = await startAtelierWatcher({
            rootDir,
            homeDir: options.homeDir,
            mode: 'background'
          });
          const status = await getInstallStatus(envOpts);
          sendJson(res, 200, { ok: true, report, status });
          return;
        }

        if (pathname === '/api/watcher/stop') {
          const report = await stopAtelierWatcher({ homeDir: options.homeDir });
          const status = await getInstallStatus(envOpts);
          sendJson(res, 200, { ok: true, report, status });
          return;
        }

        if (pathname === '/api/uninstall') {
          const report = await uninstallAtelier({
            platform: options.platform,
            homeDir: options.homeDir,
            shortcutPaths: options.shortcutPaths,
            startupDir: options.startupDir,
            startupShortcutPath: options.startupShortcutPath,
            macLauncherAppPath: options.macLauncherAppPath,
            skipCdp: Boolean(options.skipCdp),
            dryRun: false
          });
          const status = await getInstallStatus(envOpts);
          sendJson(res, 200, { ok: true, report, status });
          return;
        }

        if (pathname === '/api/shutdown') {
          sendJson(res, 200, { ok: true, closing: true });
          if (!closing) {
            closing = true;
            setTimeout(() => {
              server.close(() => {
                if (typeof options.onShutdown === 'function') {
                  options.onShutdown();
                }
              });
            }, 80);
          }
          return;
        }
      }

      sendJson(res, 404, { ok: false, error: 'Not found' });
    } catch (err) {
      sendJson(res, 500, {
        ok: false,
        error: err instanceof Error ? err.message : String(err)
      });
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, SETUP_HOST, () => {
      server.off('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const url = `http://${SETUP_HOST}:${actualPort}/`;

  if (options.openBrowser) {
    openInDefaultBrowser(url);
  }

  return {
    server,
    port: actualPort,
    url,
    token: setupToken
  };
}

async function runCli() {
  const args = parseSetupArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(
      [
        'Antigravity Atelier — Local GUI Setup Wizard',
        'Usage:',
        '  Atelier Setup.cmd      (Windows)',
        '  Atelier Setup.command  (macOS)',
        '  npm run setup',
        '  node src/cli/setup.mjs [--port=N] [--no-open]',
        ''
      ].join('\n')
    );
    return;
  }

  const instance = await startSetupServer({
    port: args.port,
    openBrowser: args.openBrowser,
    onShutdown: () => {
      process.stdout.write('[Atelier Setup] Closed.\n');
      process.exit(0);
    }
  });

  process.stdout.write(`ATELIER_SETUP_URL=${instance.url}\n`);
  process.stdout.write('Opening Antigravity Atelier Setup in your browser. Press Ctrl+C to close.\n');

  const stop = () => {
    instance.server.close(() => process.exit(0));
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  runCli().catch((err) => {
    process.stderr.write(
      `[Atelier Setup] Error: ${err instanceof Error ? err.message : String(err)}\n`
    );
    process.exitCode = 1;
  });
}
