/**
 * Antigravity Atelier — 1-Click Lossless Uninstall & Revert Engine
 *
 * Includes:
 *   1. Pure-Node [MS-SHLLINK] binary Windows .lnk parser & lossless updater
 *      (adds and cleanly strips --remote-debugging-port=0 with zero external shells).
 *   2. Watcher daemon graceful shutdown via loopback control lock file (never kills Antigravity).
 *   3. Live CDP DOM & script revert across open Antigravity windows without restart.
 *   4. Config JSON (~/.gemini/config/antigravity-atelier.json) & plugin directory cleanup.
 */

import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { getDefaultConfigPath, removeConfigFile } from '../config/store.mjs';
import { ATELIER_BINDING_NAME, DESTROY_EXPRESSION } from './bundle-builder.mjs';
import { connectToPageTarget, listPageTargets, normalizeLoopbackUrl } from './cdp-client.mjs';

export { DESTROY_EXPRESSION };

export const REMOTE_DEBUG_FLAG = '--remote-debugging-port=0';
export const STARTUP_SHORTCUT_NAME = 'Antigravity Atelier.lnk';
export const MACOS_LAUNCH_AGENT_LABEL = 'com.antigravity.atelier';
export const MACOS_LAUNCH_AGENT_NAME = 'com.antigravity.atelier.plist';
export const MACOS_LAUNCHER_APP_NAME = 'Antigravity Atelier.app';

function escapeXml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function unescapeXml(value) {
  return String(value ?? '')
    .replaceAll('&apos;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&gt;', '>')
    .replaceAll('&lt;', '<')
    .replaceAll('&amp;', '&');
}

function escapePosixSingleQuoted(value) {
  return `'${String(value ?? '').replaceAll("'", "'\\''")}'`;
}

function runLaunchctl(args, timeoutMs = 4000) {
  return new Promise((resolve) => {
    try {
      execFile('/bin/launchctl', args, { timeout: timeoutMs }, (err) => {
        resolve(!err);
      });
    } catch {
      resolve(false);
    }
  });
}

function shouldSyncRealMacLaunchd(options, platform, isMacPlist, dryRun) {
  if (dryRun || !isMacPlist) return false;
  if (process.platform !== 'darwin' || platform !== 'darwin') return false;
  if (options.startupDir || options.startupShortcutPath) return false;
  const homeDir = options.homeDir || os.homedir();
  if (path.resolve(homeDir) !== path.resolve(os.homedir())) return false;
  return typeof process.getuid === 'function';
}

const LNK_HEADER_SIZE = 0x0000004c; // 76 bytes
const LNK_CLSID = Buffer.from([
  0x01, 0x14, 0x02, 0x00,
  0x00, 0x00, 0x00, 0x00,
  0xc0, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x46
]);

const LNK_FLAG_HAS_TARGET_ID_LIST = 0x00000001;
const LNK_FLAG_HAS_LINK_INFO = 0x00000002;
const LNK_FLAG_HAS_NAME = 0x00000004;
const LNK_FLAG_HAS_RELATIVE_PATH = 0x00000008;
const LNK_FLAG_HAS_WORKING_DIR = 0x00000010;
const LNK_FLAG_HAS_ARGUMENTS = 0x00000020;
const LNK_FLAG_HAS_ICON_LOCATION = 0x00000040;
const LNK_FLAG_IS_UNICODE = 0x00000080;
const LNK_FLAG_FORCE_NO_LINK_TRACK = 0x00000100;
const LNK_FLAG_HAS_EXP_STRING = 0x00000200;

const LNK_SW_SHOWMINNOACTIVE = 0x00000007;
const LNK_ENV_BLOCK_SIZE = 0x00000314; // 788 bytes
const LNK_ENV_BLOCK_SIG = 0xa0000001;

/**
 * Returns the default plugin install directory (~/.gemini/config/plugins/antigravity-atelier).
 * @param {{ homeDir?: string }} [options]
 * @returns {string}
 */
export function getDefaultPluginDir(options = {}) {
  const homeDir = options.homeDir || os.homedir();
  return path.join(homeDir, '.gemini', 'config', 'plugins', 'antigravity-atelier');
}

/**
 * Returns the default watcher PID lock file path (~/.gemini/config/antigravity-atelier-watch.lock.json).
 * @param {{ homeDir?: string }} [options]
 * @returns {string}
 */
export function getDefaultLockFilePath(options = {}) {
  const homeDir = options.homeDir || os.homedir();
  return path.join(homeDir, '.gemini', 'config', 'antigravity-atelier-watch.lock.json');
}

/**
 * Returns the default background watcher log path (~/.gemini/config/antigravity-atelier-watch.log).
 * @param {{ homeDir?: string }} [options]
 * @returns {string}
 */
export function getDefaultWatchLogPath(options = {}) {
  const homeDir = options.homeDir || os.homedir();
  return path.join(homeDir, '.gemini', 'config', 'antigravity-atelier-watch.log');
}

/**
 * Escapes regex metacharacters in a literal string.
 * @param {string} text
 * @returns {string}
 */
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Appends --remote-debugging-port=0 cleanly to a command-line arguments string
 * if no --remote-debugging-port flag is already present.
 * @param {string | null | undefined} rawArgs
 * @param {string} [flag]
 * @returns {string}
 */
export function addDebugFlagToArgs(rawArgs, flag = REMOTE_DEBUG_FLAG) {
  const current = typeof rawArgs === 'string' ? rawArgs.trim() : '';
  const targetFlag = typeof flag === 'string' && flag.trim() ? flag.trim() : REMOTE_DEBUG_FLAG;

  const existingPortRe = /(?:^|\s)"?--remote-debugging-port(?:=\S+?)?"?(?=\s|$)/i;
  const exactFlagRe = new RegExp(`(?:^|\\s)"?${escapeRegExp(targetFlag)}"?(?=\\s|$)`, 'i');

  if (exactFlagRe.test(current) || existingPortRe.test(current)) {
    return current;
  }

  return current.length > 0 ? `${current} ${targetFlag}` : targetFlag;
}

/**
 * Cleanly strips --remote-debugging-port=0 from a command-line arguments string
 * while preserving all other arguments in their original order.
 * @param {string | null | undefined} rawArgs
 * @param {string} [flag]
 * @returns {string}
 */
export function stripDebugFlagFromArgs(rawArgs, flag = REMOTE_DEBUG_FLAG) {
  if (typeof rawArgs !== 'string' || rawArgs.length === 0) {
    return '';
  }
  const targetFlag = typeof flag === 'string' && flag.trim() ? flag.trim() : REMOTE_DEBUG_FLAG;
  const quotedTarget = `"${targetFlag}"`;

  const tokens = rawArgs
    .trim()
    .split(/\s+/)
    .filter(
      (tok) =>
        tok.length > 0 &&
        tok.toLowerCase() !== targetFlag.toLowerCase() &&
        tok.toLowerCase() !== quotedTarget.toLowerCase()
    );

  return tokens.join(' ');
}

/**
 * Reads a null-terminated ANSI or UTF-16LE string safely inside a slice.
 * @param {Buffer} slice
 * @param {number} relOffset
 * @param {boolean} unicode
 * @returns {string}
 */
function readNullTerminatedInSlice(slice, relOffset, unicode) {
  if (!Number.isInteger(relOffset) || relOffset < 0 || relOffset >= slice.length) {
    return '';
  }
  if (unicode) {
    let end = relOffset;
    while (end + 1 < slice.length) {
      if (slice[end] === 0 && slice[end + 1] === 0) break;
      end += 2;
    }
    return slice.subarray(relOffset, end).toString('utf16le');
  }
  let end = relOffset;
  while (end < slice.length && slice[end] !== 0) {
    end += 1;
  }
  return slice.subarray(relOffset, end).toString('latin1');
}

/**
 * Encodes a CountedString entry according to [MS-SHLLINK] section 2.4.
 * @param {string} value
 * @param {boolean} isUnicode
 * @returns {Buffer}
 */
function encodeCountedString(value, isUnicode) {
  const strBuf = Buffer.from(value, isUnicode ? 'utf16le' : 'latin1');
  const charCount = isUnicode ? strBuf.length / 2 : strBuf.length;
  if (charCount > 0xffff) {
    throw new Error(`Shortcut string exceeds maximum 65535 characters (${charCount})`);
  }
  const countBuf = Buffer.allocUnsafe(2);
  countBuf.writeUInt16LE(charCount, 0);
  return Buffer.concat([countBuf, strBuf]);
}

/**
 * Parses a Windows Shell Link (.lnk) binary buffer according to [MS-SHLLINK].
 * @param {Buffer | Uint8Array} inputBuffer
 * @returns {{
 *   isValid: boolean,
 *   reason?: string,
 *   flags?: number,
 *   isUnicode?: boolean,
 *   name?: string | null,
 *   relativePath?: string | null,
 *   workingDir?: string | null,
 *   arguments?: string | null,
 *   iconLocation?: string | null,
 *   localBasePath?: string | null,
 *   argsSlotOffset?: number,
 *   afterArgsSlotOffset?: number
 * }}
 */
export function parseLnkBuffer(inputBuffer) {
  if (!inputBuffer || !(inputBuffer instanceof Uint8Array)) {
    return { isValid: false, reason: 'Input is not a Buffer or Uint8Array' };
  }

  const buf = Buffer.isBuffer(inputBuffer) ? inputBuffer : Buffer.from(inputBuffer);
  if (buf.length < LNK_HEADER_SIZE) {
    return { isValid: false, reason: 'Buffer shorter than 76-byte ShellLinkHeader' };
  }

  const headerSize = buf.readUInt32LE(0);
  if (headerSize !== LNK_HEADER_SIZE) {
    return { isValid: false, reason: `Unexpected ShellLinkHeader size 0x${headerSize.toString(16)}` };
  }

  if (Buffer.compare(buf.subarray(4, 20), LNK_CLSID) !== 0) {
    return { isValid: false, reason: 'Invalid ShellLink CLSID' };
  }

  const flags = buf.readUInt32LE(20);
  const isUnicode = (flags & LNK_FLAG_IS_UNICODE) !== 0;
  let offset = LNK_HEADER_SIZE;

  // 1. Optional LinkTargetIDList
  if ((flags & LNK_FLAG_HAS_TARGET_ID_LIST) !== 0) {
    if (offset + 2 > buf.length) {
      return { isValid: false, reason: 'Truncated LinkTargetIDList size' };
    }
    const idListSize = buf.readUInt16LE(offset);
    offset += 2 + idListSize;
    if (offset > buf.length) {
      return { isValid: false, reason: 'Truncated LinkTargetIDList body' };
    }
  }

  // 2. Optional LinkInfo
  let localBasePath = null;
  if ((flags & LNK_FLAG_HAS_LINK_INFO) !== 0) {
    if (offset + 4 > buf.length) {
      return { isValid: false, reason: 'Truncated LinkInfoSize' };
    }
    const linkInfoSize = buf.readUInt32LE(offset);
    if (linkInfoSize < 4 || offset + linkInfoSize > buf.length) {
      return { isValid: false, reason: 'Invalid LinkInfoSize bounds' };
    }

    if (linkInfoSize >= 0x1c) {
      const linkInfoSlice = buf.subarray(offset, offset + linkInfoSize);
      const linkInfoHeaderSize = linkInfoSlice.readUInt32LE(4);
      const linkInfoFlags = linkInfoSlice.readUInt32LE(8);
      // VolumeIDAndLocalBasePath = 0x01
      if ((linkInfoFlags & 0x01) !== 0) {
        if (linkInfoHeaderSize >= 0x24 && linkInfoSize >= 0x24) {
          const uniOff = linkInfoSlice.readUInt32LE(28);
          if (uniOff > 0 && uniOff < linkInfoSize) {
            localBasePath = readNullTerminatedInSlice(linkInfoSlice, uniOff, true) || null;
          }
        }
        if (!localBasePath) {
          const ansiOff = linkInfoSlice.readUInt32LE(16);
          if (ansiOff > 0 && ansiOff < linkInfoSize) {
            localBasePath = readNullTerminatedInSlice(linkInfoSlice, ansiOff, false) || null;
          }
        }
      }
    }

    offset += linkInfoSize;
  }

  function readCounted(bit) {
    if ((flags & bit) === 0) {
      return null;
    }
    if (offset + 2 > buf.length) {
      throw new Error('Truncated StringData CountCharacters');
    }
    const countChars = buf.readUInt16LE(offset);
    offset += 2;
    const byteLength = isUnicode ? countChars * 2 : countChars;
    if (offset + byteLength > buf.length) {
      throw new Error('Truncated StringData payload');
    }
    const value = buf
      .subarray(offset, offset + byteLength)
      .toString(isUnicode ? 'utf16le' : 'latin1');
    offset += byteLength;
    return value;
  }

  try {
    const name = readCounted(LNK_FLAG_HAS_NAME);
    const relativePath = readCounted(LNK_FLAG_HAS_RELATIVE_PATH);
    const workingDir = readCounted(LNK_FLAG_HAS_WORKING_DIR);

    const argsSlotOffset = offset;
    const args = readCounted(LNK_FLAG_HAS_ARGUMENTS);
    const afterArgsSlotOffset = offset;

    const iconLocation = readCounted(LNK_FLAG_HAS_ICON_LOCATION);

    return {
      isValid: true,
      flags,
      isUnicode,
      name,
      relativePath,
      workingDir,
      arguments: args,
      iconLocation,
      localBasePath,
      argsSlotOffset,
      afterArgsSlotOffset
    };
  } catch (err) {
    return {
      isValid: false,
      reason: err instanceof Error ? err.message : 'Malformed StringData'
    };
  }
}

/**
 * Constructs a valid [MS-SHLLINK] binary .lnk Buffer in memory (for tests & fixtures).
 * @param {{
 *   name?: string | null,
 *   relativePath?: string | null,
 *   workingDir?: string | null,
 *   arguments?: string | null,
 *   iconLocation?: string | null,
 *   isUnicode?: boolean,
 *   extraData?: Buffer
 * }} [options]
 * @returns {Buffer}
 */
export function createMockLnkBuffer(options = {}) {
  const isUnicode = options.isUnicode !== false;
  const name = options.name !== undefined ? options.name : 'Antigravity';
  const relativePath =
    options.relativePath !== undefined
      ? options.relativePath
      : '..\\AppData\\Local\\Programs\\antigravity\\Antigravity.exe';
  const workingDir =
    options.workingDir !== undefined
      ? options.workingDir
      : 'C:\\Users\\User\\AppData\\Local\\Programs\\antigravity';
  const args = options.arguments !== undefined ? options.arguments : null;
  const iconLocation =
    options.iconLocation !== undefined
      ? options.iconLocation
      : 'C:\\Users\\User\\AppData\\Local\\Programs\\antigravity\\Antigravity.exe';

  let flags = isUnicode ? LNK_FLAG_IS_UNICODE : 0;
  const stringChunks = [];

  if (typeof name === 'string' && name.length > 0) {
    flags |= LNK_FLAG_HAS_NAME;
    stringChunks.push(encodeCountedString(name, isUnicode));
  }
  if (typeof relativePath === 'string' && relativePath.length > 0) {
    flags |= LNK_FLAG_HAS_RELATIVE_PATH;
    stringChunks.push(encodeCountedString(relativePath, isUnicode));
  }
  if (typeof workingDir === 'string' && workingDir.length > 0) {
    flags |= LNK_FLAG_HAS_WORKING_DIR;
    stringChunks.push(encodeCountedString(workingDir, isUnicode));
  }
  if (typeof args === 'string' && args.length > 0) {
    flags |= LNK_FLAG_HAS_ARGUMENTS;
    stringChunks.push(encodeCountedString(args, isUnicode));
  }
  if (typeof iconLocation === 'string' && iconLocation.length > 0) {
    flags |= LNK_FLAG_HAS_ICON_LOCATION;
    stringChunks.push(encodeCountedString(iconLocation, isUnicode));
  }

  const header = Buffer.alloc(LNK_HEADER_SIZE, 0);
  header.writeUInt32LE(LNK_HEADER_SIZE, 0);
  LNK_CLSID.copy(header, 4);
  header.writeUInt32LE(flags >>> 0, 20);
  header.writeUInt32LE(0x00000001, 60); // SW_SHOWNORMAL

  const terminalBlock = Buffer.isBuffer(options.extraData)
    ? options.extraData
    : Buffer.alloc(4, 0); // 4-byte zero TerminalBlock

  return Buffer.concat([header, ...stringChunks, terminalBlock]);
}

export const buildLnkBuffer = createMockLnkBuffer;

/**
 * Losslessly updates COMMAND_LINE_ARGUMENTS inside a binary .lnk Buffer,
 * preserving LinkTargetIDList, LinkInfo, other StringData, and ExtraData blocks byte-for-byte.
 * @param {Buffer | Uint8Array} inputBuffer
 * @param {string | null | ((currentArgs: string) => string)} transformOrNextArgs
 * @returns {{ buffer: Buffer, changed: boolean, previousArgs: string, nextArgs: string }}
 */
export function updateLnkArguments(inputBuffer, transformOrNextArgs) {
  const original = Buffer.isBuffer(inputBuffer) ? inputBuffer : Buffer.from(inputBuffer);
  const parsed = parseLnkBuffer(original);
  if (!parsed.isValid) {
    throw new Error(`Invalid Windows .lnk shortcut buffer: ${parsed.reason || 'unknown error'}`);
  }

  const previousArgs = typeof parsed.arguments === 'string' ? parsed.arguments : '';
  const rawNext =
    typeof transformOrNextArgs === 'function'
      ? transformOrNextArgs(previousArgs)
      : transformOrNextArgs ?? '';
  const nextArgs = typeof rawNext === 'string' ? rawNext.trim() : '';

  const hadArgsFlag = (parsed.flags & LNK_FLAG_HAS_ARGUMENTS) !== 0;
  const shouldHaveArgsFlag = nextArgs.length > 0;

  if (previousArgs === nextArgs && hadArgsFlag === shouldHaveArgsFlag) {
    return {
      buffer: Buffer.from(original),
      changed: false,
      previousArgs,
      nextArgs
    };
  }

  const prefix = Buffer.from(original.subarray(0, parsed.argsSlotOffset));
  const nextFlags = shouldHaveArgsFlag
    ? (parsed.flags | LNK_FLAG_HAS_ARGUMENTS) >>> 0
    : (parsed.flags & ~LNK_FLAG_HAS_ARGUMENTS) >>> 0;
  prefix.writeUInt32LE(nextFlags, 20);

  const encodedArgs = shouldHaveArgsFlag
    ? encodeCountedString(nextArgs, parsed.isUnicode)
    : Buffer.alloc(0);

  const suffix = original.subarray(parsed.afterArgsSlotOffset);
  const updated = Buffer.concat([prefix, encodedArgs, suffix]);

  return {
    buffer: updated,
    changed: true,
    previousArgs,
    nextArgs
  };
}

/**
 * Losslessly adds --remote-debugging-port=0 to a binary .lnk Buffer.
 * @param {Buffer | Uint8Array} inputBuffer
 * @param {string} [flag]
 * @returns {{ buffer: Buffer, changed: boolean, previousArgs: string, nextArgs: string }}
 */
export function addDebugFlagToLnkBuffer(inputBuffer, flag = REMOTE_DEBUG_FLAG) {
  return updateLnkArguments(inputBuffer, (curr) => addDebugFlagToArgs(curr, flag));
}

/**
 * Losslessly strips --remote-debugging-port=0 from a binary .lnk Buffer.
 * If the shortcut originally had no arguments, clears HasArguments so the buffer
 * returns bit-for-bit to its original state.
 * @param {Buffer | Uint8Array} inputBuffer
 * @param {string} [flag]
 * @returns {{ buffer: Buffer, changed: boolean, previousArgs: string, nextArgs: string }}
 */
export function stripDebugFlagFromLnkBuffer(inputBuffer, flag = REMOTE_DEBUG_FLAG) {
  return updateLnkArguments(inputBuffer, (curr) => stripDebugFlagFromArgs(curr, flag));
}

/**
 * Returns the default auto-start entry path for Atelier:
 *   - Windows (win32): %APPDATA%\...\Startup\Antigravity Atelier.lnk
 *   - macOS (darwin):  ~/Library/LaunchAgents/com.antigravity.atelier.plist
 * Returns null on other platforms unless startupShortcutPath or startupDir is provided.
 * @param {{ platform?: string, homeDir?: string, env?: Record<string, string | undefined>, startupDir?: string, startupShortcutPath?: string }} [options]
 * @returns {string | null}
 */
export function getDefaultStartupShortcutPath(options = {}) {
  const platform = options.platform || process.platform;
  if (typeof options.startupShortcutPath === 'string' && options.startupShortcutPath.trim()) {
    return path.resolve(options.startupShortcutPath.trim());
  }
  if (typeof options.startupDir === 'string' && options.startupDir.trim()) {
    const fileName = platform === 'darwin' ? MACOS_LAUNCH_AGENT_NAME : STARTUP_SHORTCUT_NAME;
    return path.join(path.resolve(options.startupDir.trim()), fileName);
  }
  const homeDir = options.homeDir || os.homedir();
  const env = options.env || process.env;

  if (platform === 'darwin') {
    return path.join(homeDir, 'Library', 'LaunchAgents', MACOS_LAUNCH_AGENT_NAME);
  }
  if (platform !== 'win32') {
    return null;
  }

  const appData =
    options.homeDir && !options.env?.APPDATA
      ? path.join(homeDir, 'AppData', 'Roaming')
      : env.APPDATA || path.join(homeDir, 'AppData', 'Roaming');

  return path.join(
    appData,
    'Microsoft',
    'Windows',
    'Start Menu',
    'Programs',
    'Startup',
    STARTUP_SHORTCUT_NAME
  );
}

/**
 * Builds a clean Apple XML LaunchAgent plist for macOS sign-in auto-start.
 * Uses pure XML <plist version="1.0"> with zero external DTD URLs.
 * @param {{
 *   label?: string,
 *   nodePath: string,
 *   startScriptPath: string,
 *   workingDir?: string,
 *   logPath?: string,
 *   envPath?: string
 * }} options
 * @returns {string}
 */
export function createMacLaunchAgentPlist(options) {
  const label = String(options?.label || MACOS_LAUNCH_AGENT_LABEL).trim();
  const nodePath = String(options?.nodePath || '').trim();
  const startScriptPath = String(options?.startScriptPath || '').trim();
  if (!nodePath || !startScriptPath) {
    throw new Error('createMacLaunchAgentPlist requires non-empty nodePath and startScriptPath');
  }
  const workingDir = String(options?.workingDir || path.dirname(startScriptPath));
  const logPath = String(options?.logPath || '');
  const nodeDir = path.posix.dirname(nodePath.replaceAll('\\', '/'));
  const defaultPathParts = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'];
  if (nodeDir && nodeDir !== '.' && !defaultPathParts.includes(nodeDir)) {
    defaultPathParts.unshift(nodeDir);
  }
  const envPath = String(options?.envPath || defaultPathParts.join(':'));

  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<plist version="1.0">',
    '<dict>',
    '  <key>Label</key>',
    `  <string>${escapeXml(label)}</string>`,
    '  <key>ProgramArguments</key>',
    '  <array>',
    `    <string>${escapeXml(nodePath)}</string>`,
    `    <string>${escapeXml(startScriptPath)}</string>`,
    '  </array>',
    '  <key>WorkingDirectory</key>',
    `  <string>${escapeXml(workingDir)}</string>`,
    '  <key>RunAtLoad</key>',
    '  <true/>',
    '  <key>EnvironmentVariables</key>',
    '  <dict>',
    '    <key>PATH</key>',
    `    <string>${escapeXml(envPath)}</string>`,
    '  </dict>'
  ];

  if (logPath) {
    lines.push('  <key>StandardOutPath</key>');
    lines.push(`  <string>${escapeXml(logPath)}</string>`);
    lines.push('  <key>StandardErrorPath</key>');
    lines.push(`  <string>${escapeXml(logPath)}</string>`);
  }

  lines.push('</dict>', '</plist>', '');
  return lines.join('\n');
}

/**
 * Parses an Atelier macOS LaunchAgent XML plist string.
 * @param {string} rawText
 */
export function parseMacLaunchAgentPlist(rawText) {
  if (typeof rawText !== 'string' || !rawText.includes('<plist')) {
    return {
      isValid: false,
      label: null,
      programArguments: [],
      targetPath: null,
      arguments: null,
      workingDir: null,
      runAtLoad: false
    };
  }

  const labelMatch = /<key>\s*Label\s*<\/key>\s*<string>([^<]+)<\/string>/i.exec(rawText);
  const wdMatch = /<key>\s*WorkingDirectory\s*<\/key>\s*<string>([^<]+)<\/string>/i.exec(rawText);
  const runAtLoad = /<key>\s*RunAtLoad\s*<\/key>\s*<true\s*\/>/i.test(rawText);
  const progBlockMatch = /<key>\s*ProgramArguments\s*<\/key>\s*<array>([\s\S]*?)<\/array>/i.exec(rawText);
  const programArguments = [];
  if (progBlockMatch) {
    const strRe = /<string>([^<]*)<\/string>/gi;
    let m;
    while ((m = strRe.exec(progBlockMatch[1])) !== null) {
      programArguments.push(unescapeXml(m[1]));
    }
  }

  const label = labelMatch ? unescapeXml(labelMatch[1]).trim() : null;
  const workingDir = wdMatch ? unescapeXml(wdMatch[1]).trim() : null;
  const targetPath = programArguments[0] || null;
  const args = programArguments.length > 1 ? programArguments.slice(1).join(' ') : null;
  const isValid = Boolean(label && targetPath && programArguments.length >= 2);

  return {
    isValid,
    label,
    programArguments,
    targetPath,
    arguments: args,
    workingDir,
    runAtLoad
  };
}

/**
 * Returns the default macOS wrapper app bundle path (~/Applications/Antigravity Atelier.app).
 * Returns null on non-macOS platforms unless macLauncherAppPath is explicitly provided.
 * @param {{ platform?: string, homeDir?: string, macLauncherAppPath?: string }} [options]
 * @returns {string | null}
 */
export function getDefaultMacLauncherAppPath(options = {}) {
  if (typeof options.macLauncherAppPath === 'string' && options.macLauncherAppPath.trim()) {
    return path.resolve(options.macLauncherAppPath.trim());
  }
  const platform = options.platform || process.platform;
  if (platform !== 'darwin') {
    return null;
  }
  const homeDir = options.homeDir || os.homedir();
  return path.join(homeDir, 'Applications', MACOS_LAUNCHER_APP_NAME);
}

/**
 * Discovers an installed Antigravity.app bundle on macOS (read-only).
 * @param {{ platform?: string, homeDir?: string, antigravityAppPath?: string }} [options]
 * @returns {string | null}
 */
export function discoverMacAntigravityApp(options = {}) {
  if (typeof options.antigravityAppPath === 'string' && options.antigravityAppPath.trim()) {
    const resolved = path.resolve(options.antigravityAppPath.trim());
    return fsSync.existsSync(resolved) ? resolved : null;
  }
  const platform = options.platform || process.platform;
  if (platform !== 'darwin') {
    return null;
  }
  const homeDir = options.homeDir || os.homedir();
  const candidates = [
    '/Applications/Antigravity.app',
    path.join(homeDir, 'Applications', 'Antigravity.app')
  ];
  for (const candidate of candidates) {
    try {
      if (fsSync.existsSync(candidate) && fsSync.statSync(candidate).isDirectory()) {
        return candidate;
      }
    } catch {
      // Ignore inaccessible directories.
    }
  }
  return null;
}

/**
 * Builds the Info.plist for ~/Applications/Antigravity Atelier.app.
 * Sets LSUIElement=true so the wrapper itself does not leave a duplicate Dock icon.
 * @param {{ version?: string, iconFile?: string | null }} [options]
 * @returns {string}
 */
export function createMacLauncherInfoPlist(options = {}) {
  const version = String(options.version || '0.4.0');
  const iconFile = typeof options.iconFile === 'string' && options.iconFile.trim() ? options.iconFile.trim() : null;
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<plist version="1.0">',
    '<dict>',
    '  <key>CFBundleName</key>',
    '  <string>Antigravity Atelier</string>',
    '  <key>CFBundleDisplayName</key>',
    '  <string>Antigravity Atelier</string>',
    '  <key>CFBundleIdentifier</key>',
    '  <string>com.antigravity.atelier.launcher</string>',
    '  <key>CFBundleVersion</key>',
    `  <string>${escapeXml(version)}</string>`,
    '  <key>CFBundleShortVersionString</key>',
    `  <string>${escapeXml(version)}</string>`,
    '  <key>CFBundleExecutable</key>',
    '  <string>launch</string>',
    '  <key>CFBundlePackageType</key>',
    '  <string>APPL</string>',
    '  <key>LSMinimumSystemVersion</key>',
    '  <string>12.0</string>',
    '  <key>LSUIElement</key>',
    '  <true/>'
  ];
  if (iconFile) {
    lines.push('  <key>CFBundleIconFile</key>');
    lines.push(`  <string>${escapeXml(iconFile)}</string>`);
  }
  lines.push('</dict>', '</plist>', '');
  return lines.join('\n');
}

/**
 * Builds the POSIX /bin/sh executable launched by ~/Applications/Antigravity Atelier.app.
 * Starts the Atelier watcher and opens stock Antigravity.app with --remote-debugging-port=0
 * without ever modifying Antigravity.app or its code signature.
 * @param {{
 *   nodePath: string,
 *   startScriptPath: string,
 *   antigravityAppPath?: string | null,
 *   debugFlag?: string
 * }} options
 * @returns {string}
 */
export function createMacLauncherScript(options) {
  const nodePath = String(options?.nodePath || '/usr/local/bin/node');
  const startScriptPath = String(options?.startScriptPath || '');
  const debugFlag = String(options?.debugFlag || REMOTE_DEBUG_FLAG);
  const preferredApp = typeof options?.antigravityAppPath === 'string' ? options.antigravityAppPath.trim() : '';
  const nodeDir = path.posix.dirname(nodePath.replaceAll('\\', '/'));

  const lines = [
    '#!/bin/sh',
    'set -eu',
    `export PATH=${escapePosixSingleQuoted(`${nodeDir}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`)}:"$PATH"`,
    `NODE_BIN=${escapePosixSingleQuoted(nodePath)}`,
    'if [ ! -x "$NODE_BIN" ]; then',
    '  NODE_BIN="$(command -v node || true)"',
    'fi',
    `START_SCRIPT=${escapePosixSingleQuoted(startScriptPath)}`,
    'if [ -n "$NODE_BIN" ] && [ -f "$START_SCRIPT" ]; then',
    '  "$NODE_BIN" "$START_SCRIPT" >/dev/null 2>&1 || true',
    'fi',
    ''
  ];

  if (preferredApp) {
    lines.push(`TARGET_APP=${escapePosixSingleQuoted(preferredApp)}`);
    lines.push('if [ ! -d "$TARGET_APP" ]; then');
    lines.push('  TARGET_APP=""');
    lines.push('fi');
  } else {
    lines.push('TARGET_APP=""');
  }

  lines.push(
    'if [ -z "$TARGET_APP" ] && [ -d "/Applications/Antigravity.app" ]; then',
    '  TARGET_APP="/Applications/Antigravity.app"',
    'elif [ -z "$TARGET_APP" ] && [ -d "$HOME/Applications/Antigravity.app" ]; then',
    '  TARGET_APP="$HOME/Applications/Antigravity.app"',
    'elif [ -z "$TARGET_APP" ]; then',
    '  TARGET_APP="Antigravity"',
    'fi',
    `exec /usr/bin/open -a "$TARGET_APP" --args ${escapePosixSingleQuoted(debugFlag)}`,
    ''
  );
  return lines.join('\n');
}

/**
 * Inspects whether ~/Applications/Antigravity Atelier.app is installed on macOS.
 * @param {{ platform?: string, homeDir?: string, macLauncherAppPath?: string, antigravityAppPath?: string }} [options]
 */
export async function getMacLauncherAppStatus(options = {}) {
  const appPath = getDefaultMacLauncherAppPath(options);
  if (!appPath) {
    return {
      supported: false,
      installed: false,
      path: null,
      hasDebugFlag: false,
      antigravityAppPath: null
    };
  }

  const launchScriptPath = path.join(appPath, 'Contents', 'MacOS', 'launch');
  const infoPlistPath = path.join(appPath, 'Contents', 'Info.plist');
  const antigravityAppPath = discoverMacAntigravityApp(options);

  try {
    const scriptText = await fs.readFile(launchScriptPath, 'utf8');
    const hasPlist = fsSync.existsSync(infoPlistPath);
    const hasDebugFlag = scriptText.includes(REMOTE_DEBUG_FLAG);
    return {
      supported: true,
      installed: Boolean(hasPlist && hasDebugFlag),
      path: appPath,
      hasDebugFlag,
      antigravityAppPath
    };
  } catch {
    return {
      supported: true,
      installed: false,
      path: appPath,
      hasDebugFlag: false,
      antigravityAppPath
    };
  }
}

/**
 * Installs a lightweight, Gatekeeper-safe macOS launcher wrapper at
 * ~/Applications/Antigravity Atelier.app without touching /Applications/Antigravity.app.
 * @param {{
 *   pluginDir?: string,
 *   startScriptPath?: string,
 *   nodePath?: string,
 *   version?: string,
 *   platform?: string,
 *   homeDir?: string,
 *   macLauncherAppPath?: string,
 *   antigravityAppPath?: string,
 *   dryRun?: boolean
 * }} [options]
 */
export async function installMacLauncherApp(options = {}) {
  const dryRun = Boolean(options.dryRun);
  const appPath = getDefaultMacLauncherAppPath(options);
  if (!appPath) {
    return {
      supported: false,
      installed: false,
      wouldInstall: false,
      dryRun,
      path: null,
      antigravityAppPath: null
    };
  }

  const pluginDir = path.resolve(options.pluginDir || getDefaultPluginDir(options));
  const startScriptPath = path.resolve(
    options.startScriptPath || path.join(pluginDir, 'src', 'cli', 'start.mjs')
  );
  const nodePath = path.resolve(options.nodePath || process.execPath);
  const antigravityAppPath = discoverMacAntigravityApp(options);

  let iconFile = null;
  let sourceIconPath = null;
  if (antigravityAppPath) {
    try {
      const resDir = path.join(antigravityAppPath, 'Contents', 'Resources');
      const entries = await fs.readdir(resDir);
      const icns = entries.find((name) => name.toLowerCase().endsWith('.icns'));
      if (icns) {
        iconFile = icns;
        sourceIconPath = path.join(resDir, icns);
      }
    } catch {
      // Optional icon copy; proceed without icon if unavailable.
    }
  }

  if (!dryRun) {
    const macOsDir = path.join(appPath, 'Contents', 'MacOS');
    const resourcesDir = path.join(appPath, 'Contents', 'Resources');
    await fs.mkdir(macOsDir, { recursive: true, mode: 0o755 });
    await fs.mkdir(resourcesDir, { recursive: true, mode: 0o755 });

    if (sourceIconPath && iconFile) {
      try {
        await fs.copyFile(sourceIconPath, path.join(resourcesDir, iconFile));
      } catch {
        iconFile = null;
      }
    }

    const plistContent = createMacLauncherInfoPlist({
      version: options.version,
      iconFile
    });
    const launchScript = createMacLauncherScript({
      nodePath,
      startScriptPath,
      antigravityAppPath
    });

    const plistPath = path.join(appPath, 'Contents', 'Info.plist');
    const launchPath = path.join(macOsDir, 'launch');
    await fs.writeFile(plistPath, plistContent, { encoding: 'utf8', mode: 0o644 });
    await fs.writeFile(launchPath, launchScript, { encoding: 'utf8', mode: 0o755 });
    try {
      await fs.chmod(launchPath, 0o755);
    } catch {
      // Ignore chmod on filesystems without POSIX exec bits.
    }
  }

  return {
    supported: true,
    installed: !dryRun,
    wouldInstall: dryRun,
    dryRun,
    path: appPath,
    antigravityAppPath,
    copiedIcon: Boolean(iconFile)
  };
}

/**
 * Cleanly removes ~/Applications/Antigravity Atelier.app if present.
 * @param {{
 *   platform?: string,
 *   homeDir?: string,
 *   macLauncherAppPath?: string,
 *   allowCustomLauncherPath?: boolean,
 *   dryRun?: boolean
 * }} [options]
 */
export async function removeMacLauncherApp(options = {}) {
  const dryRun = Boolean(options.dryRun);
  const appPath = getDefaultMacLauncherAppPath(options);
  if (!appPath) {
    return {
      supported: false,
      removed: false,
      wouldRemove: false,
      dryRun,
      path: null
    };
  }

  const baseName = path.basename(appPath);
  if (baseName !== MACOS_LAUNCHER_APP_NAME && !options.allowCustomLauncherPath) {
    throw new Error(
      `Safety guard refused to remove unexpected macOS launcher app "${baseName}" (${appPath})`
    );
  }

  const exists = fsSync.existsSync(appPath);
  if (!exists) {
    return {
      supported: true,
      removed: false,
      wouldRemove: false,
      dryRun,
      path: appPath
    };
  }

  if (!dryRun) {
    await fs.rm(appPath, { recursive: true, force: true });
  }

  return {
    supported: true,
    removed: !dryRun,
    wouldRemove: dryRun,
    dryRun,
    path: appPath
  };
}

/**
 * Builds a minimal [MS-SHLLINK] LinkInfo structure (VolumeID + LocalBasePath ANSI & Unicode).
 * @param {string} targetPath
 * @returns {Buffer}
 */
function buildLinkInfoBuffer(targetPath) {
  const volumeId = Buffer.alloc(17, 0);
  volumeId.writeUInt32LE(17, 0); // VolumeIDSize
  volumeId.writeUInt32LE(3, 4); // DRIVE_FIXED
  volumeId.writeUInt32LE(0, 8); // DriveSerialNumber
  volumeId.writeUInt32LE(16, 12); // VolumeLabelOffset -> single null byte

  const ansiPath = Buffer.concat([Buffer.from(targetPath, 'latin1'), Buffer.from([0])]);
  const ansiSuffix = Buffer.from([0]);
  const uniPath = Buffer.concat([Buffer.from(targetPath, 'utf16le'), Buffer.from([0, 0])]);
  const uniSuffix = Buffer.from([0, 0]);

  const headerSize = 0x24; // 36 bytes including Unicode offsets
  const volumeIdOffset = headerSize;
  const localBasePathOffset = volumeIdOffset + volumeId.length;
  const commonPathSuffixOffset = localBasePathOffset + ansiPath.length;
  const localBasePathOffsetUnicode = commonPathSuffixOffset + ansiSuffix.length;
  const commonPathSuffixOffsetUnicode = localBasePathOffsetUnicode + uniPath.length;
  const totalSize = commonPathSuffixOffsetUnicode + uniSuffix.length;

  const header = Buffer.alloc(headerSize, 0);
  header.writeUInt32LE(totalSize, 0);
  header.writeUInt32LE(headerSize, 4);
  header.writeUInt32LE(0x00000001, 8); // VolumeIDAndLocalBasePath
  header.writeUInt32LE(volumeIdOffset, 12);
  header.writeUInt32LE(localBasePathOffset, 16);
  header.writeUInt32LE(0, 20);
  header.writeUInt32LE(commonPathSuffixOffset, 24);
  header.writeUInt32LE(localBasePathOffsetUnicode, 28);
  header.writeUInt32LE(commonPathSuffixOffsetUnicode, 32);

  return Buffer.concat([header, volumeId, ansiPath, ansiSuffix, uniPath, uniSuffix]);
}

/**
 * Builds an [MS-SHLLINK] EnvironmentVariableDataBlock (0xA0000001) so Windows Shell
 * resolves and executes the shortcut cleanly without needing a shell PIDL or WSH COM.
 * @param {string} targetPath
 * @returns {Buffer}
 */
function buildEnvVarDataBlock(targetPath) {
  const block = Buffer.alloc(LNK_ENV_BLOCK_SIZE, 0);
  block.writeUInt32LE(LNK_ENV_BLOCK_SIZE, 0);
  block.writeUInt32LE(LNK_ENV_BLOCK_SIG, 4);
  Buffer.from(targetPath, 'latin1').copy(block, 8, 0, 259);
  Buffer.from(targetPath, 'utf16le').copy(block, 268, 0, 518);
  return block;
}

/**
 * Creates a valid executable Windows .lnk shortcut Buffer in pure Node.js (zero COM/shells).
 * Defaults to SW_SHOWMINNOACTIVE (7) so the transient launcher never steals focus at sign-in.
 * @param {{
 *   targetPath: string,
 *   arguments?: string,
 *   workingDir?: string,
 *   description?: string,
 *   iconLocation?: string,
 *   showCommand?: number
 * }} options
 * @returns {Buffer}
 */
export function createStartupLnkBuffer(options) {
  const targetPath = String(options?.targetPath || '').trim();
  if (!targetPath) {
    throw new Error('createStartupLnkBuffer requires a non-empty targetPath');
  }
  const description = typeof options.description === 'string' ? options.description : '';
  const workingDir = typeof options.workingDir === 'string' ? options.workingDir : '';
  const args = typeof options.arguments === 'string' ? options.arguments : '';
  const iconLocation = typeof options.iconLocation === 'string' ? options.iconLocation : '';
  const showCommand = Number.isInteger(options.showCommand)
    ? options.showCommand
    : LNK_SW_SHOWMINNOACTIVE;

  let flags =
    LNK_FLAG_HAS_LINK_INFO |
    LNK_FLAG_IS_UNICODE |
    LNK_FLAG_FORCE_NO_LINK_TRACK |
    LNK_FLAG_HAS_EXP_STRING;

  const stringChunks = [];
  if (description.length > 0) {
    flags |= LNK_FLAG_HAS_NAME;
    stringChunks.push(encodeCountedString(description, true));
  }
  if (workingDir.length > 0) {
    flags |= LNK_FLAG_HAS_WORKING_DIR;
    stringChunks.push(encodeCountedString(workingDir, true));
  }
  if (args.length > 0) {
    flags |= LNK_FLAG_HAS_ARGUMENTS;
    stringChunks.push(encodeCountedString(args, true));
  }
  if (iconLocation.length > 0) {
    flags |= LNK_FLAG_HAS_ICON_LOCATION;
    stringChunks.push(encodeCountedString(iconLocation, true));
  }

  const header = Buffer.alloc(LNK_HEADER_SIZE, 0);
  header.writeUInt32LE(LNK_HEADER_SIZE, 0);
  LNK_CLSID.copy(header, 4);
  header.writeUInt32LE(flags >>> 0, 20);
  header.writeUInt32LE(showCommand >>> 0, 60);

  const linkInfo = buildLinkInfoBuffer(targetPath);
  const envBlock = buildEnvVarDataBlock(targetPath);
  const terminalBlock = Buffer.alloc(4, 0);

  return Buffer.concat([header, linkInfo, ...stringChunks, envBlock, terminalBlock]);
}

/**
 * Inspects whether Atelier's transparent sign-in auto-start entry is enabled
 * (Windows Startup .lnk or macOS LaunchAgent .plist).
 * @param {{ platform?: string, homeDir?: string, env?: Record<string, string | undefined>, startupDir?: string, startupShortcutPath?: string }} [options]
 */
export async function getStartupAutoStartStatus(options = {}) {
  const platform = options.platform || process.platform;
  const shortcutPath = getDefaultStartupShortcutPath(options);
  if (!shortcutPath) {
    return {
      supported: false,
      kind: null,
      enabled: false,
      path: null,
      targetPath: null,
      arguments: null
    };
  }

  const isMacPlist = platform === 'darwin' || shortcutPath.toLowerCase().endsWith('.plist');
  const kind = isMacPlist ? 'macos-launchagent' : 'windows-startup';

  try {
    if (isMacPlist) {
      const raw = await fs.readFile(shortcutPath, 'utf8');
      const parsed = parseMacLaunchAgentPlist(raw);
      return {
        supported: true,
        kind,
        enabled: Boolean(parsed.isValid),
        path: shortcutPath,
        label: parsed.label,
        targetPath: parsed.targetPath,
        arguments: parsed.arguments
      };
    }
    const buf = await fs.readFile(shortcutPath);
    const parsed = parseLnkBuffer(buf);
    return {
      supported: true,
      kind,
      enabled: Boolean(parsed.isValid),
      path: shortcutPath,
      targetPath: parsed.isValid ? parsed.localBasePath || null : null,
      arguments: parsed.isValid ? parsed.arguments || null : null
    };
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return {
        supported: true,
        kind,
        enabled: false,
        path: shortcutPath,
        targetPath: null,
        arguments: null
      };
    }
    return {
      supported: true,
      kind,
      enabled: false,
      path: shortcutPath,
      targetPath: null,
      arguments: null,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}

/**
 * Installs a transparent sign-in auto-start entry so the Atelier background watcher starts
 * automatically at login and attaches whenever Antigravity opens:
 *   - Windows: %APPDATA%\...\Startup\Antigravity Atelier.lnk
 *   - macOS:   ~/Library/LaunchAgents/com.antigravity.atelier.plist
 * @param {{
 *   pluginDir?: string,
 *   startScriptPath?: string,
 *   nodePath?: string,
 *   watchLogPath?: string,
 *   platform?: string,
 *   homeDir?: string,
 *   env?: Record<string, string | undefined>,
 *   startupDir?: string,
 *   startupShortcutPath?: string,
 *   dryRun?: boolean
 * }} [options]
 */
export async function installStartupAutoStart(options = {}) {
  const dryRun = Boolean(options.dryRun);
  const platform = options.platform || process.platform;
  const shortcutPath = getDefaultStartupShortcutPath(options);
  if (!shortcutPath) {
    return {
      supported: false,
      kind: null,
      installed: false,
      wouldInstall: false,
      dryRun,
      path: null
    };
  }

  const pluginDir = path.resolve(options.pluginDir || getDefaultPluginDir(options));
  const startScriptPath = path.resolve(
    options.startScriptPath || path.join(pluginDir, 'src', 'cli', 'start.mjs')
  );
  const nodePath = path.resolve(options.nodePath || process.execPath);
  const isMacPlist = platform === 'darwin' || shortcutPath.toLowerCase().endsWith('.plist');

  if (isMacPlist) {
    const logPath = options.watchLogPath || getDefaultWatchLogPath({ homeDir: options.homeDir });
    const plistText = createMacLaunchAgentPlist({
      label: MACOS_LAUNCH_AGENT_LABEL,
      nodePath,
      startScriptPath,
      workingDir: pluginDir,
      logPath
    });

    if (!dryRun) {
      await fs.mkdir(path.dirname(shortcutPath), { recursive: true, mode: 0o755 });
      await writeBufferAtomically(shortcutPath, Buffer.from(plistText, 'utf8'));
      if (shouldSyncRealMacLaunchd(options, platform, true, dryRun)) {
        const domain = `gui/${process.getuid()}`;
        const serviceTarget = `${domain}/${MACOS_LAUNCH_AGENT_LABEL}`;
        await runLaunchctl(['bootout', serviceTarget]);
        await runLaunchctl(['bootstrap', domain, shortcutPath]);
      }
    }

    return {
      supported: true,
      kind: 'macos-launchagent',
      installed: !dryRun,
      wouldInstall: dryRun,
      dryRun,
      path: shortcutPath,
      label: MACOS_LAUNCH_AGENT_LABEL,
      targetPath: nodePath,
      arguments: startScriptPath
    };
  }

  const args = `"${startScriptPath}"`;
  const buf = createStartupLnkBuffer({
    targetPath: nodePath,
    arguments: args,
    workingDir: pluginDir,
    description: 'Antigravity Atelier background watcher',
    iconLocation: nodePath,
    showCommand: LNK_SW_SHOWMINNOACTIVE
  });

  if (!dryRun) {
    await fs.mkdir(path.dirname(shortcutPath), { recursive: true });
    await writeBufferAtomically(shortcutPath, buf);
  }

  return {
    supported: true,
    kind: 'windows-startup',
    installed: !dryRun,
    wouldInstall: dryRun,
    dryRun,
    path: shortcutPath,
    targetPath: nodePath,
    arguments: args
  };
}

/**
 * Cleanly removes Atelier's sign-in auto-start entry (Windows Startup .lnk or macOS LaunchAgent .plist).
 * @param {{
 *   platform?: string,
 *   homeDir?: string,
 *   env?: Record<string, string | undefined>,
 *   startupDir?: string,
 *   startupShortcutPath?: string,
 *   dryRun?: boolean
 * }} [options]
 */
export async function removeStartupAutoStart(options = {}) {
  const dryRun = Boolean(options.dryRun);
  const platform = options.platform || process.platform;
  const shortcutPath = getDefaultStartupShortcutPath(options);
  if (!shortcutPath) {
    return {
      supported: false,
      kind: null,
      removed: false,
      wouldRemove: false,
      dryRun,
      path: null
    };
  }

  const isMacPlist = platform === 'darwin' || shortcutPath.toLowerCase().endsWith('.plist');
  const kind = isMacPlist ? 'macos-launchagent' : 'windows-startup';
  const exists = fsSync.existsSync(shortcutPath);
  if (!exists) {
    return {
      supported: true,
      kind,
      removed: false,
      wouldRemove: false,
      dryRun,
      path: shortcutPath
    };
  }

  if (!dryRun) {
    if (shouldSyncRealMacLaunchd(options, platform, isMacPlist, dryRun)) {
      const domain = `gui/${process.getuid()}`;
      const serviceTarget = `${domain}/${MACOS_LAUNCH_AGENT_LABEL}`;
      const bootedOut = await runLaunchctl(['bootout', serviceTarget]);
      if (!bootedOut) {
        await runLaunchctl(['bootout', domain, shortcutPath]);
      }
    }
    try {
      await fs.unlink(shortcutPath);
    } catch (err) {
      if (!err || err.code !== 'ENOENT') {
        throw err;
      }
    }
  }

  return {
    supported: true,
    kind,
    removed: !dryRun,
    wouldRemove: dryRun,
    dryRun,
    path: shortcutPath
  };
}

/**
 * Checks whether parsed .lnk metadata targets the Antigravity Desktop App executable.
 * Explicitly excludes Atelier's own Startup / watcher shortcuts targeting node.exe.
 * @param {ReturnType<typeof parseLnkBuffer>} parsed
 * @param {string} [filePath]
 * @returns {boolean}
 */
export function isAntigravityShortcutMeta(parsed, filePath = '') {
  if (!parsed || !parsed.isValid) {
    return false;
  }

  const baseName = path.basename(filePath || '');
  const targetPath = parsed.localBasePath || '';
  if (
    /atelier/i.test(baseName) ||
    /(?:^|[\\/])node(?:\.exe)?$/i.test(targetPath) ||
    /antigravity-atelier/i.test(parsed.arguments || '')
  ) {
    return false;
  }

  const fields = [
    baseName,
    parsed.name || '',
    parsed.relativePath || '',
    parsed.workingDir || '',
    parsed.iconLocation || '',
    targetPath
  ];

  return fields.some((field) => /antigravity(?:\.exe)?/i.test(field));
}

async function getCanonicalPathKey(targetPath, isWin) {
  let canonical;
  try {
    canonical = await fs.realpath(targetPath);
  } catch {
    canonical = path.resolve(targetPath);
  }
  return isWin ? canonical.toLowerCase() : canonical;
}

/**
 * Discovers Windows .lnk shortcuts targeting Antigravity across Desktop (including OneDrive),
 * 2-level nested Start Menu folders, and Taskbar.
 * Returns an empty array on non-Windows platforms unless explicit extraDirs are passed.
 * @param {{ platform?: string, homeDir?: string, env?: Record<string, string | undefined>, extraDirs?: string[] }} [options]
 * @returns {Promise<string[]>}
 */
export async function discoverAntigravityShortcuts(options = {}) {
  const platform = options.platform || process.platform;
  const isWin = platform === 'win32';
  const homeDir = options.homeDir || os.homedir();
  const isRealHome = path.resolve(homeDir) === path.resolve(os.homedir());
  const env = options.env || (isRealHome ? process.env : {});
  /** @type {Array<{ dir: string, maxDepth: number, matchAllSubdirs: boolean }>} */
  const searchRoots = [];

  if (Array.isArray(options.extraDirs)) {
    for (const dir of options.extraDirs) {
      if (dir) {
        searchRoots.push({ dir, maxDepth: 2, matchAllSubdirs: true });
      }
    }
  } else if (isWin) {
    const appData =
      options.homeDir && !options.env?.APPDATA
        ? path.join(homeDir, 'AppData', 'Roaming')
        : env.APPDATA || path.join(homeDir, 'AppData', 'Roaming');
    const publicDir = env.PUBLIC || (isRealHome && !options.env ? 'C:\\Users\\Public' : null);

    searchRoots.push({ dir: path.join(homeDir, 'Desktop'), maxDepth: 1, matchAllSubdirs: false });
    if (typeof env.OneDrive === 'string' && env.OneDrive.trim()) {
      searchRoots.push({
        dir: path.join(env.OneDrive.trim(), 'Desktop'),
        maxDepth: 1,
        matchAllSubdirs: false
      });
    }
    if (typeof env.OneDriveCommercial === 'string' && env.OneDriveCommercial.trim()) {
      searchRoots.push({
        dir: path.join(env.OneDriveCommercial.trim(), 'Desktop'),
        maxDepth: 1,
        matchAllSubdirs: false
      });
    }
    searchRoots.push({
      dir: path.join(homeDir, 'OneDrive', 'Desktop'),
      maxDepth: 1,
      matchAllSubdirs: false
    });
    if (publicDir) {
      searchRoots.push({
        dir: path.join(publicDir, 'Desktop'),
        maxDepth: 1,
        matchAllSubdirs: false
      });
    }
    searchRoots.push({
      dir: path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
      maxDepth: 2,
      matchAllSubdirs: true
    });
    searchRoots.push({
      dir: path.join(
        appData,
        'Microsoft',
        'Internet Explorer',
        'Quick Launch',
        'User Pinned',
        'TaskBar'
      ),
      maxDepth: 1,
      matchAllSubdirs: false
    });
  }

  const found = [];
  const seenFiles = new Set();
  const seenDirs = new Set();

  async function scanDirectory(dirPath, depth, maxDepth, matchAllSubdirs) {
    if (!dirPath) return;
    let entries;
    try {
      entries = await fs.readdir(dirPath, { withFileTypes: true });
    } catch {
      return;
    }

    const dirKey = await getCanonicalPathKey(dirPath, isWin);
    if (seenDirs.has(dirKey)) return;
    seenDirs.add(dirKey);

    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isFile() && entry.name.toLowerCase().endsWith('.lnk')) {
        const fileKey = await getCanonicalPathKey(fullPath, isWin);
        if (seenFiles.has(fileKey)) continue;
        try {
          const buf = await fs.readFile(fullPath);
          const parsed = parseLnkBuffer(buf);
          if (isAntigravityShortcutMeta(parsed, fullPath)) {
            seenFiles.add(fileKey);
            found.push(fullPath);
          }
        } catch {
          // Skip unreadable shortcut files.
        }
      } else if (entry.isDirectory() && depth < maxDepth) {
        if (matchAllSubdirs || /antigravity/i.test(entry.name)) {
          await scanDirectory(fullPath, depth + 1, maxDepth, matchAllSubdirs);
        }
      }
    }
  }

  for (const root of searchRoots) {
    await scanDirectory(root.dir, 0, root.maxDepth, root.matchAllSubdirs);
  }

  return found;
}

/**
 * Atomically writes a buffer to a target file via a temporary sibling file.
 * @param {string} targetPath
 * @param {Buffer} buffer
 */
async function writeBufferAtomically(targetPath, buffer) {
  const dir = path.dirname(targetPath);
  const tmpPath = path.join(dir, `.atelier-lnk.${process.pid}.${crypto.randomUUID()}.tmp`);
  try {
    await fs.writeFile(tmpPath, buffer);
    await fs.rename(tmpPath, targetPath);
  } catch (err) {
    await fs.rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }
}

/**
 * Adds --remote-debugging-port=0 to Antigravity Windows .lnk shortcuts with optional backup.
 * @param {{
 *   shortcutPaths?: string[],
 *   platform?: string,
 *   homeDir?: string,
 *   env?: Record<string, string | undefined>,
 *   backupDir?: string | null,
 *   dryRun?: boolean,
 *   flag?: string
 * }} [options]
 */
export async function patchShortcutsWithDebugFlag(options = {}) {
  const dryRun = Boolean(options.dryRun);
  const flag = options.flag || REMOTE_DEBUG_FLAG;
  const targets = Array.isArray(options.shortcutPaths)
    ? options.shortcutPaths
    : await discoverAntigravityShortcuts(options);

  const items = [];

  for (const lnkPath of targets) {
    try {
      const original = await fs.readFile(lnkPath);
      const result = addDebugFlagToLnkBuffer(original, flag);
      let backupPath = null;

      if (result.changed && !dryRun) {
        if (options.backupDir) {
          await fs.mkdir(options.backupDir, { recursive: true });
          const hash = crypto.createHash('sha256').update(lnkPath).digest('hex').slice(0, 12);
          backupPath = path.join(options.backupDir, `${path.basename(lnkPath)}.${hash}.bak`);
          if (!fsSync.existsSync(backupPath)) {
            await fs.writeFile(backupPath, original);
          }
        }
        await writeBufferAtomically(lnkPath, result.buffer);
      }

      items.push({
        path: lnkPath,
        patched: result.changed,
        dryRun,
        previousArgs: result.previousArgs,
        nextArgs: result.nextArgs,
        backupPath
      });
    } catch (err) {
      items.push({
        path: lnkPath,
        patched: false,
        dryRun,
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }

  return {
    scanned: targets.length,
    patchedCount: items.filter((i) => i.patched).length,
    items
  };
}

/**
 * Strips --remote-debugging-port=0 from Antigravity Windows .lnk shortcuts cleanly.
 * @param {{
 *   shortcutPaths?: string[],
 *   platform?: string,
 *   homeDir?: string,
 *   env?: Record<string, string | undefined>,
 *   dryRun?: boolean,
 *   flag?: string
 * }} [options]
 */
export async function revertShortcutsDebugFlag(options = {}) {
  const dryRun = Boolean(options.dryRun);
  const flag = options.flag || REMOTE_DEBUG_FLAG;
  const targets = Array.isArray(options.shortcutPaths)
    ? options.shortcutPaths
    : await discoverAntigravityShortcuts(options);

  const items = [];

  for (const lnkPath of targets) {
    try {
      const current = await fs.readFile(lnkPath);
      const result = stripDebugFlagFromLnkBuffer(current, flag);
      if (result.changed && !dryRun) {
        await writeBufferAtomically(lnkPath, result.buffer);
      }
      items.push({
        path: lnkPath,
        reverted: result.changed,
        dryRun,
        previousArgs: result.previousArgs,
        nextArgs: result.nextArgs
      });
    } catch (err) {
      items.push({
        path: lnkPath,
        reverted: false,
        dryRun,
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }

  return {
    scanned: targets.length,
    revertedCount: items.filter((i) => i.reverted).length,
    items
  };
}

/**
 * Sends an authenticated loopback shutdown request to a running Atelier watcher daemon.
 * @param {number} controlPort
 * @param {string} token
 * @param {number} [timeoutMs]
 * @returns {Promise<boolean>}
 */
function requestWatcherLoopbackShutdown(controlPort, token, timeoutMs = 1500) {
  if (!Number.isInteger(controlPort) || controlPort < 1 || controlPort > 65535) {
    return Promise.resolve(false);
  }
  const url = normalizeLoopbackUrl(`http://127.0.0.1:${controlPort}/shutdown`, 'http');

  return new Promise((resolve) => {
    const req = http.request(
      url,
      {
        method: 'POST',
        timeout: timeoutMs,
        headers: {
          'x-atelier-token': String(token || ''),
          'content-length': '0'
        }
      },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      }
    );

    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.on('error', () => {
      resolve(false);
    });
    req.end();
  });
}

/**
 * Checks whether an OS PID is currently alive without signaling termination.
 * @param {number} pid
 * @returns {boolean}
 */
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
 * Stops any running Atelier watcher daemon cleanly via its PID lock file (never touches Antigravity).
 * @param {{
 *   lockFilePath?: string,
 *   homeDir?: string,
 *   skipCurrentPid?: boolean,
 *   dryRun?: boolean,
 *   timeoutMs?: number
 * }} [options]
 */
export async function stopWatcherDaemon(options = {}) {
  const dryRun = Boolean(options.dryRun);
  const lockPath = options.lockFilePath || getDefaultLockFilePath(options);

  let rawText;
  try {
    rawText = await fs.readFile(lockPath, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return {
        lockPath,
        foundLock: false,
        stopped: false,
        removedLock: false
      };
    }
    throw err;
  }

  let lockData = null;
  try {
    lockData = JSON.parse(rawText);
  } catch {
    lockData = null;
  }

  const pid = Number.isInteger(lockData?.pid) ? lockData.pid : null;
  const isSelf = pid === process.pid;

  if (dryRun) {
    return {
      lockPath,
      foundLock: true,
      pid,
      stopped: false,
      removedLock: false,
      dryRun: true
    };
  }

  let stopped = false;

  if (pid && !(options.skipCurrentPid && isSelf) && !isSelf) {
    if (Number.isInteger(lockData?.controlPort) && typeof lockData?.token === 'string') {
      stopped = await requestWatcherLoopbackShutdown(
        lockData.controlPort,
        lockData.token,
        options.timeoutMs ?? 1500
      );
    }

    if (!stopped && lockData?.app === 'antigravity-atelier-watch' && isPidAlive(pid)) {
      try {
        process.kill(pid, 'SIGTERM');
        stopped = true;
      } catch {
        stopped = false;
      }
    }

    // Give watcher a brief window to close its CDP sessions cleanly
    if (stopped) {
      const deadline = Date.now() + 600;
      while (Date.now() < deadline && isPidAlive(pid)) {
        await new Promise((r) => setTimeout(r, 40));
      }
    }
  }

  let removedLock = false;
  try {
    await fs.unlink(lockPath);
    removedLock = true;
  } catch (err) {
    if (!err || err.code !== 'ENOENT') {
      throw err;
    }
  }

  return {
    lockPath,
    foundLock: true,
    pid,
    stopped,
    removedLock
  };
}

/**
 * Connects via loopback CDP (if Antigravity is currently running with a debug port)
 * to unregister document scripts, remove runtime bindings, and run DESTROY_EXPRESSION
 * so open Antigravity windows immediately revert to 100% stock UI without restart.
 * @param {{
 *   port?: number | string,
 *   portFile?: string,
 *   endpoint?: any,
 *   dryRun?: boolean,
 *   timeoutMs?: number
 * }} [options]
 */
export async function revertLiveAntigravityWindows(options = {}) {
  const dryRun = Boolean(options.dryRun);
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 2000;

  let discovery;
  try {
    discovery = await listPageTargets({
      port: options.port,
      portFile: options.portFile,
      endpoint: options.endpoint,
      timeoutMs
    });
  } catch (err) {
    return {
      connected: false,
      revertedTargets: 0,
      targets: [],
      note: err instanceof Error ? err.message : String(err)
    };
  }

  if (!discovery.endpoint || discovery.targets.length === 0) {
    return {
      connected: false,
      revertedTargets: 0,
      targets: []
    };
  }

  if (dryRun) {
    return {
      connected: true,
      dryRun: true,
      revertedTargets: 0,
      targets: discovery.targets.map((t) => ({ id: t.id, title: t.title, reverted: false }))
    };
  }

  const targetReports = [];

  for (const target of discovery.targets) {
    let session = null;
    try {
      session = await connectToPageTarget(target, { timeoutMs });
      await session.send('Page.enable', {}, { timeoutMs }).catch(() => {});
      await session.send('Runtime.enable', {}, { timeoutMs }).catch(() => {});

      const docScriptIds = await session
        .evaluate(
          'Array.isArray(window.__agAtelierDocScriptIds) ? window.__agAtelierDocScriptIds : []',
          { timeoutMs }
        )
        .catch(() => []);

      if (Array.isArray(docScriptIds)) {
        for (const identifier of docScriptIds) {
          if (typeof identifier === 'string' && identifier) {
            await session
              .send('Page.removeScriptToEvaluateOnNewDocument', { identifier }, { timeoutMs })
              .catch(() => {});
          }
        }
      }

      await session
        .send('Runtime.removeBinding', { name: ATELIER_BINDING_NAME }, { timeoutMs })
        .catch(() => {});

      await session.evaluate(DESTROY_EXPRESSION, { timeoutMs });

      targetReports.push({
        id: target.id,
        title: target.title,
        reverted: true
      });
    } catch (err) {
      targetReports.push({
        id: target.id,
        title: target.title,
        reverted: false,
        error: err instanceof Error ? err.message : String(err)
      });
    } finally {
      if (session) {
        await session.close();
      }
    }
  }

  return {
    connected: true,
    port: discovery.endpoint.port,
    revertedTargets: targetReports.filter((t) => t.reverted).length,
    targets: targetReports
  };
}

/**
 * Removes the installed plugin directory (~/.gemini/config/plugins/antigravity-atelier) safely.
 * Refuses to delete paths whose basename is not "antigravity-atelier" unless allowCustomPluginDir is true.
 * @param {{ pluginDir?: string, homeDir?: string, dryRun?: boolean, allowCustomPluginDir?: boolean }} [options]
 */
export async function removePluginDirectory(options = {}) {
  const dryRun = Boolean(options.dryRun);
  const targetDir = path.resolve(options.pluginDir || getDefaultPluginDir(options));
  const baseName = path.basename(targetDir);

  if (baseName !== 'antigravity-atelier' && !options.allowCustomPluginDir) {
    throw new Error(
      `Safety guard refused to remove unexpected plugin directory name "${baseName}" (${targetDir})`
    );
  }

  let exists = false;
  try {
    const stat = await fs.stat(targetDir);
    exists = stat.isDirectory() || stat.isFile();
  } catch (err) {
    if (!err || err.code !== 'ENOENT') {
      throw err;
    }
  }

  if (!exists) {
    return { removed: false, path: targetDir, dryRun };
  }

  if (!dryRun) {
    await fs.rm(targetDir, { recursive: true, force: true });
  }

  return { removed: !dryRun, wouldRemove: dryRun, path: targetDir, dryRun };
}

/**
 * Executes the complete 1-Click Lossless Uninstall & Revert sequence and returns
 * a structured JSON report of every cleaned artifact.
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
 *   skipCdp?: boolean,
 *   skipCurrentPid?: boolean,
 *   allowCustomPluginDir?: boolean,
 *   dryRun?: boolean
 * }} [options]
 */
export async function uninstallAtelier(options = {}) {
  const dryRun = Boolean(options.dryRun);
  const configPath = options.configPath || (options.homeDir
    ? path.join(options.homeDir, '.gemini', 'config', 'antigravity-atelier.json')
    : getDefaultConfigPath());

  // 1. Stop watcher daemon first so it cannot re-inject during live window revert
  const watcher = await stopWatcherDaemon({
    lockFilePath: options.lockFilePath,
    homeDir: options.homeDir,
    skipCurrentPid: options.skipCurrentPid,
    dryRun
  });

  // 2. Revert live open Antigravity windows via loopback CDP without restart
  const liveWindows = options.skipCdp
    ? { connected: false, skipped: true, revertedTargets: 0, targets: [] }
    : await revertLiveAntigravityWindows({
        port: options.port,
        portFile: options.portFile,
        homeDir: options.homeDir,
        env: options.env,
        platform: options.platform,
        dryRun
      });

  // 3. Strip --remote-debugging-port=0 from Antigravity Windows .lnk shortcuts
  const shortcuts = await revertShortcutsDebugFlag({
    shortcutPaths: options.shortcutPaths,
    platform: options.platform,
    homeDir: options.homeDir,
    env: options.env,
    dryRun
  });

  // 3b. Remove transparent sign-in auto-start entry (Windows Startup .lnk or macOS LaunchAgent .plist)
  const startupAutoStart = await removeStartupAutoStart({
    platform: options.platform,
    homeDir: options.homeDir,
    env: options.env,
    startupDir: options.startupDir,
    startupShortcutPath: options.startupShortcutPath,
    dryRun
  });

  // 3c. Remove macOS launcher wrapper app (~/Applications/Antigravity Atelier.app) if present
  const macLauncherApp = await removeMacLauncherApp({
    platform: options.platform,
    homeDir: options.homeDir,
    macLauncherAppPath: options.macLauncherAppPath,
    allowCustomLauncherPath: options.allowCustomLauncherPath,
    dryRun
  });

  // 4. Remove ~/.gemini/config/antigravity-atelier.json
  let configFile;
  if (dryRun) {
    const exists = fsSync.existsSync(configPath);
    configFile = { removed: false, wouldRemove: exists, path: configPath, dryRun: true };
  } else {
    configFile = await removeConfigFile(configPath);
  }

  // 5. Remove ~/.gemini/config/antigravity-atelier-watch.log if present
  const watchLogPath = options.watchLogPath || getDefaultWatchLogPath({ homeDir: options.homeDir });
  let watchLog;
  if (dryRun) {
    const exists = fsSync.existsSync(watchLogPath);
    watchLog = { removed: false, wouldRemove: exists, path: watchLogPath, dryRun: true };
  } else {
    let removedLog = false;
    try {
      await fs.unlink(watchLogPath);
      removedLog = true;
    } catch (err) {
      if (!err || err.code !== 'ENOENT') {
        throw err;
      }
    }
    watchLog = { removed: removedLog, wouldRemove: false, path: watchLogPath, dryRun: false };
  }

  // 6. Remove ~/.gemini/config/plugins/antigravity-atelier
  const pluginDir = await removePluginDirectory({
    pluginDir: options.pluginDir,
    homeDir: options.homeDir,
    allowCustomPluginDir: options.allowCustomPluginDir,
    dryRun
  });

  return {
    ok: true,
    dryRun,
    timestamp: new Date().toISOString(),
    watcher,
    liveWindows,
    shortcuts,
    startupAutoStart,
    macLauncherApp,
    configFile,
    watchLog,
    pluginDir
  };
}

export const runUninstall = uninstallAtelier;
export default uninstallAtelier;
