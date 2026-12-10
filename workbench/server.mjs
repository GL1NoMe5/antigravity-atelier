import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CONFIG, mergeConfig, sanitizeConfig, isValidPatchKey } from '../src/config/schema.mjs';
import { ATELIER_VERSION, loadBundledSoundBank } from '../src/runtime/bundle-builder.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const SRC_ROOT = path.resolve(PROJECT_ROOT, 'src');
const WORKBENCH_INDEX = path.resolve(__dirname, 'index.html');

const HOST = '127.0.0.1';
const DEFAULT_PORT = 4173;
const MAX_BODY_BYTES = 32 * 1024;
const MAX_PORT_RETRIES = 20;

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
});

function parsePort(argv = process.argv.slice(2), env = process.env) {
  let rawPort = env.PORT;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--port=')) {
      rawPort = arg.slice('--port='.length);
    } else if (arg === '--port' && i + 1 < argv.length) {
      rawPort = argv[i + 1];
      i += 1;
    }
  }
  if (rawPort === undefined || rawPort === '') {
    return DEFAULT_PORT;
  }
  const parsed = Number.parseInt(String(rawPort), 10);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
    return DEFAULT_PORT;
  }
  return parsed;
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        settled = true;
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(Object.assign(new Error('JSON body must be an object'), { statusCode: 400 }));
          return;
        }
        resolve(parsed);
      } catch {
        reject(Object.assign(new Error('Malformed JSON body'), { statusCode: 400 }));
      }
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(Object.assign(err, { statusCode: 400 }));
    });
  });
}

async function resolveStaticFile(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return { status: 400, error: 'Invalid URL encoding' };
  }

  if (decoded.includes('\0') || decoded.includes('\\')) {
    return { status: 403, error: 'Forbidden path' };
  }

  if (
    decoded === '/' ||
    decoded === '/index.html' ||
    decoded === '/workbench' ||
    decoded === '/workbench/' ||
    decoded === '/workbench/index.html'
  ) {
    return { status: 200, filePath: WORKBENCH_INDEX, allowedRoot: __dirname };
  }

  if (!decoded.startsWith('/src/')) {
    return { status: 404, error: 'Not found' };
  }

  const relativePath = decoded.slice(1);
  const candidate = path.resolve(PROJECT_ROOT, relativePath);

  if (
    candidate !== SRC_ROOT &&
    !candidate.startsWith(SRC_ROOT + path.sep)
  ) {
    return { status: 403, error: 'Path traversal blocked' };
  }

  if (!candidate.startsWith(PROJECT_ROOT + path.sep)) {
    return { status: 403, error: 'Path traversal blocked' };
  }

  return { status: 200, filePath: candidate, allowedRoot: SRC_ROOT };
}

async function serveFile(res, method, resolved) {
  try {
    const [realRoot, realFile] = await Promise.all([
      fs.realpath(resolved.allowedRoot),
      fs.realpath(resolved.filePath),
    ]);

    if (
      realFile !== realRoot &&
      !realFile.startsWith(realRoot + path.sep)
    ) {
      sendJson(res, 403, { error: 'Path containment violation' });
      return;
    }

    const stat = await fs.stat(realFile);
    if (!stat.isFile()) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }

    const ext = path.extname(realFile).toLowerCase();
    const contentType = MIME_TYPES[ext];
    if (!contentType) {
      sendJson(res, 403, { error: 'Unsupported file type' });
      return;
    }

    const data = await fs.readFile(realFile);
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': data.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(method === 'HEAD' ? undefined : data);
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }
    sendJson(res, 500, { error: 'Internal server error' });
  }
}

export function createWorkbenchServer(initialConfig = DEFAULT_CONFIG) {
  const state = {
    installed: true,
    config: sanitizeConfig(initialConfig),
  };

  const server = http.createServer(async (req, res) => {
    const method = (req.method || 'GET').toUpperCase();
    const hostHeader = req.headers.host || `${HOST}:${DEFAULT_PORT}`;

    let reqUrl;
    try {
      reqUrl = new URL(req.url || '/', `http://${hostHeader}`);
    } catch {
      sendJson(res, 400, { error: 'Malformed request URL' });
      return;
    }

    if (reqUrl.pathname === '/api/config') {
      if (method === 'GET') {
        sendJson(res, 200, {
          ok: true,
          version: ATELIER_VERSION,
          installed: state.installed,
          config: state.config,
        });
        return;
      }

      if (method === 'POST') {
        try {
          const body = await readJsonBody(req);
          const candidate =
            body.config && typeof body.config === 'object' && !Array.isArray(body.config)
              ? body.config
              : body;

          const filteredPatch = {};
          for (const [key, value] of Object.entries(candidate)) {
            if (isValidPatchKey(key)) {
              filteredPatch[key] = value;
            }
          }

          state.config = mergeConfig(state.config, filteredPatch);
          state.installed = true;
          sendJson(res, 200, {
            ok: true,
            version: ATELIER_VERSION,
            installed: state.installed,
            config: state.config,
          });
        } catch (err) {
          sendJson(res, err?.statusCode || 400, {
            ok: false,
            error: err?.message || 'Invalid request',
          });
        }
        return;
      }

      sendJson(res, 405, { ok: false, error: 'Method not allowed' });
      return;
    }

    if (reqUrl.pathname === '/api/sound-bank') {
      if (method !== 'GET') {
        sendJson(res, 405, { ok: false, error: 'Method not allowed' });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        bank: loadBundledSoundBank(PROJECT_ROOT),
      });
      return;
    }

    if (reqUrl.pathname === '/api/demo-uninstall') {
      if (method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'Method not allowed' });
        return;
      }
      state.installed = false;
      sendJson(res, 200, {
        ok: true,
        installed: false,
        uninstalled: true,
        config: state.config,
      });
      return;
    }

    if (reqUrl.pathname === '/api/demo-restore') {
      if (method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'Method not allowed' });
        return;
      }
      try {
        const body = await readJsonBody(req);
        if (body.reset === true) {
          state.config = sanitizeConfig(DEFAULT_CONFIG);
        }
      } catch {
        // Ignore empty or malformed optional restore body and restore existing config
      }
      state.installed = true;
      sendJson(res, 200, {
        ok: true,
        version: ATELIER_VERSION,
        installed: true,
        config: state.config,
      });
      return;
    }

    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { error: 'Method not allowed' });
      return;
    }

    const resolved = await resolveStaticFile(reqUrl.pathname);
    if (resolved.status !== 200) {
      sendJson(res, resolved.status, { error: resolved.error });
      return;
    }

    await serveFile(res, method, resolved);
  });

  return server;
}

function listenOnPort(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve(server.address());
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, HOST);
  });
}

export async function startWorkbenchServer({ port = parsePort() } = {}) {
  const server = createWorkbenchServer();
  const portsToTry =
    port === 0
      ? [0]
      : [...Array.from({ length: MAX_PORT_RETRIES + 1 }, (_, i) => port + i).filter((p) => p <= 65535), 0];

  let address = null;
  let lastError = null;
  for (const candidatePort of portsToTry) {
    try {
      address = await listenOnPort(server, candidatePort);
      break;
    } catch (err) {
      lastError = err;
      if (err && err.code === 'EADDRINUSE') {
        continue;
      }
      throw err;
    }
  }

  if (!address) {
    throw lastError || new Error('Failed to bind workbench HTTP server');
  }

  const url = `http://${HOST}:${address.port}`;
  console.log(`WORKBENCH_URL=${url}`);
  return { server, port: address.port, url };
}

const isEntrypoint = (() => {
  if (!process.argv[1]) return false;
  const argPath = path.resolve(process.argv[1]);
  const selfPath = path.resolve(__filename);
  return process.platform === 'win32'
    ? argPath.toLowerCase() === selfPath.toLowerCase()
    : argPath === selfPath;
})();

if (isEntrypoint) {
  startWorkbenchServer().catch((err) => {
    console.error('Failed to start workbench server:', err);
    process.exitCode = 1;
  });
}
