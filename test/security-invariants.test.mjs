import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const SCAN_ROOTS = ['src', 'workbench'];
const TEXT_EXTENSIONS = new Set([
  '.mjs',
  '.js',
  '.cjs',
  '.ts',
  '.html',
  '.htm',
  '.css',
  '.json',
  '.svg',
  '.ps1',
  '.bat',
  '.cmd',
  '.vbs',
  '.sh',
]);

/**
 * Recursively collect all scannable files under SCAN_ROOTS.
 */
function collectProjectFiles() {
  const results = [];
  for (const relRoot of SCAN_ROOTS) {
    const absRoot = path.join(ROOT_DIR, relRoot);
    if (!fs.existsSync(absRoot)) continue;
    const stack = [absRoot];
    while (stack.length > 0) {
      const current = stack.pop();
      const entries = fs.readdirSync(current, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name === 'node_modules' || entry.name === '.git') continue;
        const fullPath = path.join(current, entry.name);
        if (entry.isDirectory()) {
          stack.push(fullPath);
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (TEXT_EXTENSIONS.has(ext)) {
            const relPath = path.relative(ROOT_DIR, fullPath).replaceAll('\\', '/');
            results.push({
              absPath: fullPath,
              relPath,
              ext,
              raw: fs.readFileSync(fullPath, 'utf8'),
            });
          }
        }
      }
    }
  }
  results.sort((a, b) => a.relPath.localeCompare(b.relPath));
  return results;
}

/**
 * Strip comments while preserving string literals and line numbers so violations
 * report accurate line locations and string literals are still fully inspected.
 */
function stripCommentsPreservingLines(source, ext) {
  if (ext === '.html' || ext === '.htm' || ext === '.svg') {
    return source.replace(/<!--[\s\S]*?-->/g, (match) =>
      match.replace(/[^\n]/g, ' ')
    );
  }
  if (ext === '.css') {
    return source.replace(/\/\*[\s\S]*?\*\//g, (match) =>
      match.replace(/[^\n]/g, ' ')
    );
  }
  if (ext === '.json') {
    return source;
  }

  // JS / MJS / CJS / TS comment stripper preserving single, double, and template strings.
  let out = '';
  let i = 0;
  const n = source.length;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;

  while (i < n) {
    const ch = source[i];
    const next = i + 1 < n ? source[i + 1] : '';

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        out += '\n';
      } else {
        out += ' ';
      }
      i += 1;
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        out += '  ';
        i += 2;
      } else {
        out += ch === '\n' ? '\n' : ' ';
        i += 1;
      }
      continue;
    }

    if (inSingle) {
      out += ch;
      if (ch === '\\' && i + 1 < n) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === "'") inSingle = false;
      i += 1;
      continue;
    }

    if (inDouble) {
      out += ch;
      if (ch === '\\' && i + 1 < n) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === '"') inDouble = false;
      i += 1;
      continue;
    }

    if (inTemplate) {
      out += ch;
      if (ch === '\\' && i + 1 < n) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === '`') inTemplate = false;
      i += 1;
      continue;
    }

    // Outside strings/comments
    if (ch === '/' && next === '/') {
      inLineComment = true;
      out += '  ';
      i += 2;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      out += '  ';
      i += 2;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '`') {
      inTemplate = true;
      out += ch;
      i += 1;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

function findLineNumber(text, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (text[i] === '\n') line += 1;
  }
  return line;
}

function scanPatterns(files, patterns) {
  const hits = [];
  for (const file of files) {
    const code = stripCommentsPreservingLines(file.raw, file.ext);
    for (const { label, regex, rawScan = false } of patterns) {
      const target = rawScan ? file.raw : code;
      const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
      const globalRe = new RegExp(regex.source, flags);
      let match;
      while ((match = globalRe.exec(target)) !== null) {
        const line = findLineNumber(target, match.index);
        hits.push(`${file.relPath}:${line} [${label}] matched "${match[0]}"`);
        if (match[0].length === 0) globalRe.lastIndex += 1;
      }
    }
  }
  return hits;
}

const ALLOWED_CDP_DOMAINS = new Set(['Page', 'Runtime', 'Target']);

test('security gate: project contains src/ and workbench/ source files', () => {
  const files = collectProjectFiles();
  const hasSrc = files.some((f) => f.relPath.startsWith('src/'));
  const hasWorkbench = files.some((f) => f.relPath.startsWith('workbench/'));
  assert.ok(hasSrc, 'Expected source files under src/');
  assert.ok(hasWorkbench, 'Expected source files under workbench/');
});

test('security gate: ZERO forbidden CDP domains (only Page.*, Runtime.*, Target.*, Browser.close allowed)', () => {
  const files = collectProjectFiles();
  const forbiddenCdpPatterns = [
    {
      label: 'forbidden-cdp-domain',
      regex:
        /\b(Network|Fetch|Debugger|Storage|DOMStorage|Cookies|IndexedDB|CacheStorage|Security|Audits|BackgroundService|ServiceWorker|WebAuthn|Autofill|Profiler|HeapProfiler|Tracing|FileSystem|FedCm|Extensions)\.[A-Za-z_][A-Za-z0-9_]*/,
    },
    {
      label: 'forbidden-browser-method',
      regex: /\bBrowser\.(?!close\b)[A-Za-z_][A-Za-z0-9_]*/,
    },
    {
      label: 'forbidden-cdp-cookie-or-storage-token',
      regex: /\b(getAllCookies|setCookie|deleteCookies|DOMStorage|IndexedDB)\b/,
    },
  ];

  const hits = scanPatterns(files, forbiddenCdpPatterns);

  // Also verify every string-literal CDP method passed to .send('Domain.method')
  const sendMethodRe = /\.send\(\s*(['"`])([A-Za-z]+)\.([A-Za-z0-9_]+)\1/g;
  for (const file of files) {
    if (!file.relPath.startsWith('src/')) continue;
    const code = stripCommentsPreservingLines(file.raw, file.ext);
    let match;
    while ((match = sendMethodRe.exec(code)) !== null) {
      const domain = match[2];
      const method = match[3];
      const full = `${domain}.${method}`;
      const allowed = ALLOWED_CDP_DOMAINS.has(domain) || full === 'Browser.close';
      if (!allowed) {
        const line = findLineNumber(code, match.index);
        hits.push(`${file.relPath}:${line} [cdp-send-allowlist] disallowed CDP method "${full}"`);
      }
    }
  }

  assert.deepEqual(hits, [], `Forbidden CDP domain usage detected:\n${hits.join('\n')}`);
});

test('security gate: ZERO internal Antigravity / Google RPC calls or CSRF tokens', () => {
  const files = collectProjectFiles();
  const hits = scanPatterns(files, [
    { label: 'rpc-language-server', regex: /\blanguage_server\b/i },
    { label: 'rpc-ls-service', regex: /\bLanguageServerService\b/i },
    { label: 'rpc-get-user-status', regex: /\bGetUserStatus\b/ },
    { label: 'rpc-quota-summary', regex: /\bRetrieveUserQuotaSummary\b/ },
    { label: 'rpc-cascade-trajectory', regex: /\bGetCascadeTrajectory\b/ },
    { label: 'rpc-csrf-header', regex: /x-codeium-csrf-token/i },
    { label: 'rpc-codeium-endpoint', regex: /\bexa\.language_server\b/i },
    { label: 'rpc-cloudcode-api', regex: /cloudcode-pa\.googleapis/i },
  ]);

  assert.deepEqual(hits, [], `Forbidden internal RPC references detected:\n${hits.join('\n')}`);
});

test('security gate: ZERO host integrity / SQLite DB / React Fiber violations', () => {
  const files = collectProjectFiles();
  const hits = scanPatterns(files, [
    { label: 'host-app-asar', regex: /app\.asar/i },
    { label: 'host-electron-asar', regex: /electron\.asar/i },
    { label: 'host-state-vscdb', regex: /state\.vscdb/i },
    { label: 'host-vscdb-any', regex: /\.vscdb\b/i },
    { label: 'host-conversations-db', regex: /conversations[/\\][^'"`\s]*\.db\b/i },
    { label: 'host-react-fiber', regex: /__reactFiber\$?/ },
    { label: 'host-react-props', regex: /__reactProps\$?/ },
  ]);

  assert.deepEqual(hits, [], `Host integrity or DB violation detected:\n${hits.join('\n')}`);
});

test('security gate: ZERO AV redline patterns (Windows stealth/LOLBins/process killers)', () => {
  const files = collectProjectFiles();
  const hits = scanPatterns(files, [
    { label: 'av-encoded-command', regex: /-EncodedCommand\b/i },
    { label: 'av-windowstyle-hidden', regex: /-WindowStyle\s+Hidden\b/i },
    { label: 'av-add-type', regex: /\bAdd-Type\b/i },
    { label: 'av-win32-process', regex: /\bWin32_Process\b/i },
    { label: 'av-get-ciminstance', regex: /\bGet-CimInstance\b/i },
    { label: 'av-get-wmiobject', regex: /\bGet-WmiObject\b/i },
    { label: 'av-wscript-shell', regex: /\bWScript\.Shell\b/i },
    { label: 'av-taskkill', regex: /\btaskkill\b/i },
    { label: 'av-invoke-expression', regex: /\bInvoke-Expression\b/i },
    { label: 'av-mshta', regex: /\bmshta\b/i },
    { label: 'av-certutil', regex: /\bcertutil\b/i },
    { label: 'av-rundll32', regex: /\brundll32\b/i },
  ]);

  assert.deepEqual(hits, [], `AV redline patterns detected:\n${hits.join('\n')}`);
});

test('security gate: ZERO external network URLs or fetches (only loopback and SVG XMLNS allowed)', () => {
  const files = collectProjectFiles();
  const hits = [];

  const urlRe = /\b(?:https?|wss?):\/\/[^\s'"`<>)]+/gi;
  const allowedLoopbackRe = /^(?:https?|wss?):\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+|:\$\{[^}]+\})?(?:\/|$)/i;
  const allowedXmlns = new Set([
    'http://www.w3.org/2000/svg',
    'http://www.w3.org/1999/xlink',
  ]);

  for (const file of files) {
    const code = stripCommentsPreservingLines(file.raw, file.ext);

    // Forbid node:https import completely
    const httpsImportRe = /from\s+['"](?:node:)?https['"]|require\(\s*['"](?:node:)?https['"]\s*\)/g;
    let m;
    while ((m = httpsImportRe.exec(code)) !== null) {
      const line = findLineNumber(code, m.index);
      hits.push(`${file.relPath}:${line} [external-https-import] "${m[0]}"`);
    }

    // Forbid sendBeacon / XMLHttpRequest
    const xhrRe = /\b(XMLHttpRequest|sendBeacon)\b/g;
    while ((m = xhrRe.exec(code)) !== null) {
      const line = findLineNumber(code, m.index);
      hits.push(`${file.relPath}:${line} [forbidden-net-api] "${m[0]}"`);
    }

    // Check every URL literal in code (strictly loopback or SVG XMLNS only)
    while ((m = urlRe.exec(code)) !== null) {
      const rawUrl = m[0].replace(/[.,;]+$/, '');
      if (allowedLoopbackRe.test(rawUrl)) continue;
      if (allowedXmlns.has(rawUrl)) continue;

      // Allow loopback host constant interpolated in template string, e.g. `http://${HOST}:${port}`
      const tmplHostMatch = rawUrl.match(/^(?:https?|wss?):\/\/\$\{([A-Za-z_$][A-Za-z0-9_$]*)\}(?::|\/|$)/i);
      if (tmplHostMatch) {
        const hostVar = tmplHostMatch[1];
        const constDefRe = new RegExp(
          `(?:const|let|var)\\s+${hostVar}\\s*=\\s*['"\`](?:127\\.0\\.0\\.1|localhost)['"\`]`
        );
        if (constDefRe.test(code)) continue;

        // Allow incoming server request URL parsing: new URL(req.url || '/', `http://${hostHeader}`)
        const beforeSlice = code.slice(Math.max(0, m.index - 48), m.index);
        if (/new\s+URL\s*\(\s*req\.url\b[^)]*,\s*`$/.test(beforeSlice)) {
          continue;
        }
      }

      const line = findLineNumber(code, m.index);
      hits.push(`${file.relPath}:${line} [external-url] "${rawUrl}"`);
    }

    // In src/ui/ and src/effects/, disallow fetch() completely
    if (file.relPath.startsWith('src/ui/') || file.relPath.startsWith('src/effects/')) {
      const fetchRe = /\bfetch\s*\(/g;
      while ((m = fetchRe.exec(code)) !== null) {
        const line = findLineNumber(code, m.index);
        hits.push(`${file.relPath}:${line} [ui-or-fx-fetch] "${m[0]}"`);
      }
    }
  }

  assert.deepEqual(hits, [], `Disallowed external network usage detected:\n${hits.join('\n')}`);
});

test('security gate: ALL local HTTP servers explicitly bind 127.0.0.1 or localhost', () => {
  const files = collectProjectFiles();
  const hits = [];

  for (const file of files) {
    if (!['.mjs', '.js', '.cjs'].includes(file.ext)) continue;
    const code = stripCommentsPreservingLines(file.raw, file.ext);

    // Reject explicit wildcard binds anywhere
    const wildcardRe = /['"`](?:0\.0\.0\.0|::)['"`]/g;
    let m;
    while ((m = wildcardRe.exec(code)) !== null) {
      const line = findLineNumber(code, m.index);
      hits.push(`${file.relPath}:${line} [wildcard-bind] "${m[0]}"`);
    }

    // Inspect every .listen(...) call
    const listenRe = /\.listen\s*\(([^)]*)\)/g;
    while ((m = listenRe.exec(code)) !== null) {
      const args = m[1];
      const hasInlineLoopback = /['"`](?:127\.0\.0\.1|localhost)['"`]/.test(args);
      // Also allow passing an identifier like HOST where HOST is defined as '127.0.0.1' or 'localhost'
      let hasLoopbackConst = false;
      const argParts = args.split(',').map((s) => s.trim());
      if (argParts.length >= 2) {
        const hostArg = argParts[1];
        if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(hostArg)) {
          const constDefRe = new RegExp(
            `(?:const|let|var)\\s+${hostArg}\\s*=\\s*['"\`](?:127\\.0\\.0\\.1|localhost)['"\`]`
          );
          if (constDefRe.test(code)) {
            hasLoopbackConst = true;
          }
        }
      }
      // Or object options: .listen({ port, host: '127.0.0.1' })
      const hasObjLoopback = /host\s*:\s*['"`](?:127\.0\.0\.1|localhost)['"`]/.test(args);
      let hasObjLoopbackConst = false;
      const objHostMatch = args.match(/host\s*:\s*([A-Za-z_$][A-Za-z0-9_$]*)/);
      if (objHostMatch) {
        const hostVar = objHostMatch[1];
        const constDefRe = new RegExp(
          `(?:const|let|var)\\s+${hostVar}\\s*=\\s*['"\`](?:127\\.0\\.0\\.1|localhost)['"\`]`
        );
        if (constDefRe.test(code)) {
          hasObjLoopbackConst = true;
        }
      }

      if (!hasInlineLoopback && !hasLoopbackConst && !hasObjLoopback && !hasObjLoopbackConst) {
        const line = findLineNumber(code, m.index);
        hits.push(`${file.relPath}:${line} [non-loopback-listen] ".listen(${args.trim()})"`);
      }
    }
  }

  assert.deepEqual(hits, [], `Unsafe server binding detected:\n${hits.join('\n')}`);
});

test('security gate: ZERO eval() or new Function() in runtime, effects, ui, or workbench', () => {
  const files = collectProjectFiles();
  const hits = scanPatterns(files, [
    { label: 'dynamic-eval', regex: /(?<![.\w$])eval\s*\(/ },
    { label: 'dynamic-new-function', regex: /\bnew\s+Function\s*\(/ },
    { label: 'dynamic-function-ctor', regex: /(?<![.\w$])Function\s*\(/ },
    { label: 'dynamic-timer-string', regex: /\b(?:setTimeout|setInterval)\s*\(\s*['"`]/ },
    { label: 'document-write', regex: /\bdocument\.write\s*\(/ },
  ]);

  assert.deepEqual(hits, [], `Dynamic code execution detected:\n${hits.join('\n')}`);
});

test('security gate: CdpSession runtime allowlist & loopback guard reject forbidden methods/hosts', async () => {
  const cdp = await import('../src/runtime/cdp-client.mjs');

  for (const allowed of [
    'Page.addScriptToEvaluateOnNewDocument',
    'Page.removeScriptToEvaluateOnNewDocument',
    'Runtime.evaluate',
    'Runtime.addBinding',
    'Target.getTargets',
    'Target.attachToTarget',
  ]) {
    assert.equal(cdp.isAllowedCdpMethod(allowed), true, `Expected ${allowed} to be allowed`);
  }

  // Browser.close only allowed when explicitly opted in
  assert.equal(cdp.isAllowedCdpMethod('Browser.close'), false);
  assert.equal(cdp.isAllowedCdpMethod('Browser.close', { allowBrowserClose: true }), true);
  assert.equal(cdp.isAllowedCdpMethod('Browser.getVersion', { allowBrowserClose: true }), false);

  for (const forbidden of [
    'Network.enable',
    'Network.getAllCookies',
    'Fetch.enable',
    'Debugger.enable',
    'Storage.getCookies',
    'DOMStorage.getDOMStorageItems',
    'IndexedDB.requestData',
    'Security.enable',
    'Emulation.setDeviceMetricsOverride',
  ]) {
    assert.equal(cdp.isAllowedCdpMethod(forbidden), false, `Expected ${forbidden} to be blocked`);
    assert.throws(
      () => cdp.assertAllowedCdpMethod(forbidden),
      (err) => err && err.code === 'ERR_CDP_METHOD_DISALLOWED'
    );
  }

  // Loopback URL enforcement
  assert.equal(
    cdp.normalizeLoopbackUrl('ws://localhost:9222/devtools/page/1', 'ws'),
    'ws://127.0.0.1:9222/devtools/page/1'
  );
  assert.throws(
    () => cdp.normalizeLoopbackUrl('ws://192.168.1.50:9222/devtools/page/1', 'ws'),
    (err) => err && err.code === 'ERR_NON_LOOPBACK_CDP'
  );
  assert.throws(
    () => cdp.normalizeLoopbackUrl('https://google.com/api', 'http'),
    (err) => err && err.code === 'ERR_NON_LOOPBACK_CDP'
  );
});

