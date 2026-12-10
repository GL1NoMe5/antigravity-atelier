/**
 * Antigravity Atelier — Minimal Zero-Dependency Loopback CDP Client
 *
 * Strictly binds and connects to 127.0.0.1 only, discovers Antigravity's
 * DevToolsActivePort (or explicit --port), enumerates eligible renderer page
 * targets, and enforces a runtime CDP domain allowlist (Page.*, Runtime.*, Target.*).
 */

import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

export const LOOPBACK_HOST = '127.0.0.1';
export const ALLOWED_CDP_DOMAINS = Object.freeze(['Page', 'Runtime', 'Target']);

const CDP_METHOD_RE = /^([A-Za-z]+)\.([A-Za-z0-9_]+)$/;

/**
 * Checks whether a CDP method string is permitted by the runtime allowlist.
 * Only Page.*, Runtime.*, and Target.* are permitted (plus Browser.close when explicitly opted in).
 * @param {string} method
 * @param {{ allowBrowserClose?: boolean }} [options]
 * @returns {boolean}
 */
export function isAllowedCdpMethod(method, options = {}) {
  if (typeof method !== 'string') {
    return false;
  }
  const match = CDP_METHOD_RE.exec(method);
  if (!match) {
    return false;
  }
  const domain = match[1];
  const action = match[2];
  if (ALLOWED_CDP_DOMAINS.includes(domain)) {
    return true;
  }
  if (Boolean(options?.allowBrowserClose) && domain === 'Browser' && action === 'close') {
    return true;
  }
  return false;
}

/**
 * Throws ERR_CDP_METHOD_DISALLOWED if a method is outside the strict allowlist.
 * @param {string} method
 * @param {{ allowBrowserClose?: boolean }} [options]
 */
export function assertAllowedCdpMethod(method, options = {}) {
  if (!isAllowedCdpMethod(method, options)) {
    const err = new Error(
      `Disallowed CDP method "${String(method)}". Only Page.*, Runtime.*, and Target.* are permitted.`
    );
    err.code = 'ERR_CDP_METHOD_DISALLOWED';
    throw err;
  }
}

/**
 * Validates and normalizes a loopback HTTP or WebSocket URL to 127.0.0.1.
 * Rejects any non-loopback host or unexpected protocol.
 * @param {string} rawUrl
 * @param {'ws' | 'http'} [expectedKind]
 * @returns {string}
 */
export function normalizeLoopbackUrl(rawUrl, expectedKind = 'ws') {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0) {
    throw new Error('Expected a non-empty loopback URL');
  }
  const parsed = new URL(rawUrl);
  const isLoopback = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  if (!isLoopback) {
    const err = new Error(`Refusing non-loopback CDP host "${parsed.hostname}"`);
    err.code = 'ERR_NON_LOOPBACK_CDP';
    throw err;
  }
  if (expectedKind === 'ws' && parsed.protocol !== 'ws:') {
    throw new Error(`Expected ws: loopback protocol, received "${parsed.protocol}"`);
  }
  if (expectedKind === 'http' && parsed.protocol !== 'http:') {
    throw new Error(`Expected http: loopback protocol, received "${parsed.protocol}"`);
  }
  parsed.hostname = LOOPBACK_HOST;
  return parsed.toString();
}

/**
 * Parses Chromium's two-line DevToolsActivePort file content.
 * @param {string} rawText
 * @returns {{ port: number, wsPath: string } | null}
 */
export function parseDevToolsActivePort(rawText) {
  if (typeof rawText !== 'string') {
    return null;
  }
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    return null;
  }

  const port = Number.parseInt(lines[0], 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535 || String(port) !== lines[0]) {
    return null;
  }

  const rawPath = lines[1] || '/devtools/browser';
  const wsPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  return { port, wsPath };
}

/**
 * Returns candidate paths for Antigravity's DevToolsActivePort file across platforms.
 * @param {{ platform?: string, homeDir?: string, env?: Record<string, string | undefined> }} [options]
 * @returns {string[]}
 */
export function getCandidateDevToolsPortFiles(options = {}) {
  const platform = options.platform || process.platform;
  const homeDir = options.homeDir || os.homedir();
  const env = options.env || process.env;
  const candidates = [];

  if (typeof env.AG_ATELIER_DEVTOOLS_PORT_FILE === 'string' && env.AG_ATELIER_DEVTOOLS_PORT_FILE.trim()) {
    candidates.push(env.AG_ATELIER_DEVTOOLS_PORT_FILE.trim());
  }

  if (platform === 'win32') {
    const appData = env.APPDATA || path.join(homeDir, 'AppData', 'Roaming');
    const localAppData = env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local');
    candidates.push(path.join(appData, 'Antigravity', 'DevToolsActivePort'));
    candidates.push(path.join(localAppData, 'Antigravity', 'DevToolsActivePort'));
    candidates.push(path.join(localAppData, 'antigravity', 'DevToolsActivePort'));
  } else if (platform === 'darwin') {
    const appSupport = path.join(homeDir, 'Library', 'Application Support');
    candidates.push(path.join(appSupport, 'Antigravity', 'DevToolsActivePort'));
    candidates.push(path.join(appSupport, 'antigravity', 'DevToolsActivePort'));
    candidates.push(path.join(appSupport, 'Google', 'Antigravity', 'DevToolsActivePort'));
  } else {
    const xdgConfig = env.XDG_CONFIG_HOME || path.join(homeDir, '.config');
    candidates.push(path.join(xdgConfig, 'Antigravity', 'DevToolsActivePort'));
    candidates.push(path.join(xdgConfig, 'antigravity', 'DevToolsActivePort'));
  }

  return [...new Set(candidates)];
}

/**
 * Discovers Antigravity's active loopback CDP port and optional browser WebSocket path.
 * @param {{ port?: number | string, portFile?: string, platform?: string, homeDir?: string, env?: Record<string, string | undefined> }} [options]
 * @returns {Promise<{ host: string, port: number, wsPath: string | null, browserWsUrl: string | null, source: string } | null>}
 */
export async function discoverCdpEndpoint(options = {}) {
  if (options.port !== undefined && options.port !== null && options.port !== '') {
    const parsedPort = Number.parseInt(String(options.port), 10);
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      throw new Error(`Invalid CDP port: ${String(options.port)}`);
    }
    return {
      host: LOOPBACK_HOST,
      port: parsedPort,
      wsPath: null,
      browserWsUrl: null,
      source: 'explicit-port'
    };
  }

  const files = options.portFile
    ? [options.portFile]
    : getCandidateDevToolsPortFiles(options);

  for (const filePath of files) {
    try {
      const content = await fs.readFile(filePath, 'utf8');
      const parsed = parseDevToolsActivePort(content);
      if (parsed) {
        const cleanPath = parsed.wsPath.replace(/^\/+/, '');
        return {
          host: LOOPBACK_HOST,
          port: parsed.port,
          wsPath: parsed.wsPath,
          browserWsUrl: `ws://127.0.0.1:${parsed.port}/${cleanPath}`,
          source: filePath
        };
      }
    } catch {
      // Continue scanning next candidate location.
    }
  }

  return null;
}

/**
 * Performs a loopback-only HTTP GET returning parsed JSON.
 * @param {number} port
 * @param {string} pathname
 * @param {number} [timeoutMs]
 * @returns {Promise<unknown>}
 */
function fetchLoopbackJson(port, pathname, timeoutMs = 2000) {
  const cleanPath = String(pathname || '').replace(/^\/+/, '');
  const url = normalizeLoopbackUrl(`http://127.0.0.1:${port}/${cleanPath}`, 'http');

  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode} from ${url}`));
        return;
      }
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        try {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve(JSON.parse(text));
        } catch (err) {
          reject(err);
        }
      });
    });

    req.on('timeout', () => {
      req.destroy(new Error(`Timeout connecting to ${url}`));
    });
    req.on('error', reject);
  });
}

/**
 * Determines whether a CDP target descriptor represents an eligible Antigravity renderer window.
 * Excludes DevTools frames, extension background pages, and non-page targets.
 * @param {{ type?: string, url?: string, title?: string }} target
 * @returns {boolean}
 */
export function isEligiblePageTarget(target) {
  if (!target || typeof target !== 'object') {
    return false;
  }
  if (target.type !== 'page') {
    return false;
  }
  const url = typeof target.url === 'string' ? target.url : '';
  if (
    url.startsWith('devtools://') ||
    url.startsWith('chrome-devtools://') ||
    url.startsWith('chrome-extension://') ||
    url.startsWith('chrome://') ||
    url.startsWith('chrome-untrusted://') ||
    url.startsWith('data:') ||
    url.startsWith('blob:') ||
    url === 'about:blank'
  ) {
    return false;
  }
  if (url.startsWith('http://') || url.startsWith('https://')) {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.toLowerCase();
      if (host !== '127.0.0.1' && host !== 'localhost' && host !== '[::1]' && host !== '::1') {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * Minimal zero-dependency Chrome DevTools Protocol session over built-in WebSocket.
 * Supports both direct target WebSockets and flattened Target.attachToTarget sessions.
 */
export class CdpSession {
  /**
   * @param {WebSocket} ws
   * @param {{ allowBrowserClose?: boolean, sessionId?: string | null, ownsSocket?: boolean, parentSession?: CdpSession | null, targetId?: string | null }} [options]
   */
  constructor(ws, options = {}) {
    this._ws = ws;
    this.allowBrowserClose = Boolean(options.allowBrowserClose);
    this.sessionId = options.sessionId || null;
    this._ownsSocket = options.ownsSocket !== false;
    this._parentSession = options.parentSession || null;
    this.targetId = options.targetId || null;
    this._nextId = 1;
    this._pending = new Map();
    this._listeners = new Map();
    this._closed = false;

    if (this._ownsSocket) {
      this._bindSocketEvents();
    }
  }

  /**
   * Opens a loopback WebSocket connection and returns a ready CdpSession.
   * @param {string} wsUrl
   * @param {{ timeoutMs?: number, allowBrowserClose?: boolean }} [options]
   * @returns {Promise<CdpSession>}
   */
  static connect(wsUrl, options = {}) {
    const safeUrl = normalizeLoopbackUrl(wsUrl, 'ws');
    const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 4000;
    const WebSocketCtor = globalThis.WebSocket;
    if (typeof WebSocketCtor !== 'function') {
      return Promise.reject(new Error('Built-in WebSocket is unavailable in this Node runtime'));
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocketCtor(safeUrl);

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          ws.close();
        } catch {
          // Ignore close errors after timeout.
        }
        reject(new Error(`Timed out connecting to CDP WebSocket ${safeUrl}`));
      }, timeoutMs);

      const onOpen = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        ws.removeEventListener('error', onError);
        resolve(new CdpSession(ws, { allowBrowserClose: options.allowBrowserClose }));
      };

      const onError = (event) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        ws.removeEventListener('open', onOpen);
        const detail = event?.error?.message || event?.message || 'WebSocket connection error';
        reject(new Error(`CDP WebSocket failed (${safeUrl}): ${detail}`));
      };

      ws.addEventListener('open', onOpen, { once: true });
      ws.addEventListener('error', onError, { once: true });
    });
  }

  _bindSocketEvents() {
    this._childSessions = new Map();

    this._onMessage = (event) => {
      let payload;
      try {
        const raw = typeof event.data === 'string'
          ? event.data
          : Buffer.from(event.data).toString('utf8');
        payload = JSON.parse(raw);
      } catch {
        return;
      }

      if (payload && typeof payload.sessionId === 'string' && this._childSessions.has(payload.sessionId)) {
        const child = this._childSessions.get(payload.sessionId);
        child._handleIncomingPayload(payload);
        return;
      }

      this._handleIncomingPayload(payload);
    };

    this._onClose = () => {
      this._handleSocketClosed('CDP WebSocket closed');
      for (const child of this._childSessions.values()) {
        child._handleSocketClosed('Parent CDP WebSocket closed');
      }
      this._childSessions.clear();
    };

    this._ws.addEventListener('message', this._onMessage);
    this._ws.addEventListener('close', this._onClose);
  }

  _allocateId() {
    if (this._parentSession) {
      return this._parentSession._allocateId();
    }
    const id = this._nextId;
    this._nextId += 1;
    return id;
  }

  _handleIncomingPayload(payload) {
    if (!payload || typeof payload !== 'object') {
      return;
    }

    if (typeof payload.id === 'number') {
      const entry = this._pending.get(payload.id);
      if (!entry) return;
      this._pending.delete(payload.id);
      clearTimeout(entry.timer);

      if (payload.error) {
        const err = new Error(
          `CDP ${entry.method} error (${payload.error.code}): ${payload.error.message}`
        );
        err.cdpError = payload.error;
        entry.reject(err);
      } else {
        entry.resolve(payload.result ?? {});
      }
      return;
    }

    if (typeof payload.method === 'string') {
      this._emit(payload.method, payload.params ?? {});
    }
  }

  _handleSocketClosed(reason) {
    if (this._closed) return;
    this._closed = true;
    for (const entry of this._pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error(reason));
    }
    this._pending.clear();
    this._emit('close', { reason });
  }

  _emit(eventName, params) {
    const set = this._listeners.get(eventName);
    if (!set || set.size === 0) return;
    for (const handler of [...set]) {
      try {
        handler(params);
      } catch {
        // Prevent listener errors from tearing down the CDP transport loop.
      }
    }
  }

  /**
   * Registers an event listener for a CDP event (e.g. "Runtime.bindingCalled" or "close").
   * Returns an unsubscribe function.
   * @param {string} eventName
   * @param {(params: any) => void} handler
   * @returns {() => void}
   */
  on(eventName, handler) {
    if (typeof eventName !== 'string' || typeof handler !== 'function') {
      return () => {};
    }
    let set = this._listeners.get(eventName);
    if (!set) {
      set = new Set();
      this._listeners.set(eventName, set);
    }
    set.add(handler);
    return () => this.off(eventName, handler);
  }

  /**
   * Removes a previously registered event listener.
   * @param {string} eventName
   * @param {(params: any) => void} handler
   */
  off(eventName, handler) {
    const set = this._listeners.get(eventName);
    if (set) {
      set.delete(handler);
      if (set.size === 0) {
        this._listeners.delete(eventName);
      }
    }
  }

  /**
   * Sends a strict-allowlisted CDP command and awaits its response.
   * @param {string} method
   * @param {Record<string, unknown>} [params]
   * @param {{ timeoutMs?: number, allowBrowserClose?: boolean }} [options]
   * @returns {Promise<any>}
   */
  send(method, params = {}, options = {}) {
    assertAllowedCdpMethod(method, {
      allowBrowserClose: this.allowBrowserClose || Boolean(options.allowBrowserClose)
    });

    if (this._closed) {
      return Promise.reject(new Error(`Cannot send "${method}" on a closed CDP session`));
    }

    const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 6000;
    const id = this._allocateId();
    const registerHost = this;

    const frame = this.sessionId
      ? { id, method, params, sessionId: this.sessionId }
      : { id, method, params };

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        registerHost._pending.delete(id);
        reject(new Error(`CDP command "${method}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      registerHost._pending.set(id, { method, resolve, reject, timer });

      try {
        this._ws.send(JSON.stringify(frame));
      } catch (err) {
        clearTimeout(timer);
        registerHost._pending.delete(id);
        reject(err);
      }
    });
  }

  /**
   * Evaluates a JavaScript expression in the page target via Runtime.evaluate.
   * @param {string} expression
   * @param {{ returnByValue?: boolean, awaitPromise?: boolean, userGesture?: boolean, raw?: boolean, timeoutMs?: number }} [options]
   * @returns {Promise<any>}
   */
  async evaluate(expression, options = {}) {
    const response = await this.send(
      'Runtime.evaluate',
      {
        expression,
        returnByValue: options.returnByValue !== false,
        awaitPromise: options.awaitPromise !== false,
        userGesture: Boolean(options.userGesture)
      },
      { timeoutMs: options.timeoutMs }
    );

    if (response?.exceptionDetails) {
      const detail =
        response.exceptionDetails.exception?.description ||
        response.exceptionDetails.text ||
        'Runtime.evaluate exception';
      const err = new Error(detail);
      err.exceptionDetails = response.exceptionDetails;
      throw err;
    }

    if (options.raw) {
      return response;
    }
    return response?.result?.value;
  }

  /**
   * Creates a flattened child CdpSession attached to a targetId on a browser-level WebSocket.
   * @param {string} targetId
   * @returns {Promise<CdpSession>}
   */
  async attachToTarget(targetId) {
    const res = await this.send('Target.attachToTarget', { targetId, flatten: true });
    const sessionId = res?.sessionId;
    if (typeof sessionId !== 'string' || !sessionId) {
      throw new Error(`Target.attachToTarget did not return a sessionId for target ${targetId}`);
    }
    const child = new CdpSession(this._ws, {
      allowBrowserClose: this.allowBrowserClose,
      sessionId,
      ownsSocket: false,
      parentSession: this,
      targetId
    });
    this._childSessions.set(sessionId, child);
    return child;
  }

  /**
   * Closes the session cleanly. If this is a child flattened session, detaches from target
   * (and closes the parent browser socket if closeParentOnClose is set).
   */
  async close() {
    if (this._closed) return;

    if (!this._ownsSocket && this._parentSession) {
      const parent = this._parentSession;
      const sid = this.sessionId;
      this._handleSocketClosed('CDP target session closed');
      if (sid && parent._childSessions) {
        parent._childSessions.delete(sid);
      }
      if (!parent._closed && sid) {
        await parent.send('Target.detachFromTarget', { sessionId: sid }).catch(() => {});
      }
      if (this._closeParentWithChild) {
        await parent.close();
      }
      return;
    }

    this._handleSocketClosed('CDP session closed by client');
    try {
      this._ws.removeEventListener('message', this._onMessage);
      this._ws.removeEventListener('close', this._onClose);
      this._ws.close();
    } catch {
      // Ignore WebSocket shutdown errors.
    }
  }
}

/**
 * Lists eligible Antigravity renderer page targets using loopback /json/list,
 * falling back to browser-level WebSocket Target.getTargets when DevToolsActivePort wsPath is active.
 * @param {{ port?: number | string, portFile?: string, endpoint?: { port: number, wsPath?: string | null, browserWsUrl?: string | null }, timeoutMs?: number }} [options]
 * @returns {Promise<{ endpoint: { host: string, port: number, wsPath: string | null, browserWsUrl: string | null, source: string }, targets: Array<{ id: string, targetId: string, type: string, title: string, url: string, webSocketDebuggerUrl: string | null, browserWsUrl: string | null }> }>}
 */
export async function listPageTargets(options = {}) {
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 2500;
  const endpoint = options.endpoint || (await discoverCdpEndpoint(options));
  if (!endpoint) {
    return { endpoint: null, targets: [] };
  }

  // Tier 1: Standard HTTP /json/list endpoint on 127.0.0.1
  try {
    const rawList = await fetchLoopbackJson(endpoint.port, '/json/list', timeoutMs);
    if (Array.isArray(rawList)) {
      const targets = rawList
        .filter((item) => isEligiblePageTarget(item))
        .map((item) => {
          const id = String(item.id || item.targetId || '');
          let wsUrl = null;
          if (typeof item.webSocketDebuggerUrl === 'string' && item.webSocketDebuggerUrl) {
            try {
              wsUrl = normalizeLoopbackUrl(item.webSocketDebuggerUrl, 'ws');
            } catch {
              wsUrl = null;
            }
          } else if (id) {
            wsUrl = `ws://127.0.0.1:${endpoint.port}/devtools/page/${id}`;
          }
          return {
            id,
            targetId: id,
            type: String(item.type || 'page'),
            title: String(item.title || ''),
            url: String(item.url || ''),
            webSocketDebuggerUrl: wsUrl,
            browserWsUrl: endpoint.browserWsUrl || null
          };
        });
      return { endpoint, targets };
    }
  } catch {
    // Fall back to browser-level WebSocket from DevToolsActivePort when HTTP /json/list is disabled.
  }

  // Tier 2: Browser-level WebSocket Target.getTargets
  if (endpoint.browserWsUrl) {
    let browserSession = null;
    try {
      browserSession = await CdpSession.connect(endpoint.browserWsUrl, { timeoutMs });
      const res = await browserSession.send('Target.getTargets', {}, { timeoutMs });
      const targetInfos = Array.isArray(res?.targetInfos) ? res.targetInfos : [];
      const targets = targetInfos
        .filter((info) => isEligiblePageTarget(info))
        .map((info) => {
          const id = String(info.targetId || '');
          return {
            id,
            targetId: id,
            type: String(info.type || 'page'),
            title: String(info.title || ''),
            url: String(info.url || ''),
            webSocketDebuggerUrl: null,
            browserWsUrl: endpoint.browserWsUrl
          };
        });
      return { endpoint, targets };
    } finally {
      if (browserSession) {
        await browserSession.close();
      }
    }
  }

  return { endpoint, targets: [] };
}

/**
 * Opens a CdpSession to a discovered page target, using direct target WebSocket when available
 * or flattened Target.attachToTarget over the browser WebSocket otherwise.
 * @param {{ id?: string, targetId?: string, webSocketDebuggerUrl?: string | null, browserWsUrl?: string | null }} target
 * @param {{ timeoutMs?: number }} [options]
 * @returns {Promise<CdpSession>}
 */
export async function connectToPageTarget(target, options = {}) {
  if (!target || typeof target !== 'object') {
    throw new Error('Invalid CDP page target descriptor');
  }

  if (typeof target.webSocketDebuggerUrl === 'string' && target.webSocketDebuggerUrl) {
    return CdpSession.connect(target.webSocketDebuggerUrl, options);
  }

  const targetId = target.targetId || target.id;
  if (typeof target.browserWsUrl === 'string' && target.browserWsUrl && targetId) {
    const browserSession = await CdpSession.connect(target.browserWsUrl, options);
    try {
      const child = await browserSession.attachToTarget(targetId);
      child._closeParentWithChild = true;
      return child;
    } catch (err) {
      await browserSession.close();
      throw err;
    }
  }

  throw new Error(`No loopback WebSocket path available for target "${String(targetId || '')}"`);
}
