/**
 * Antigravity Atelier — Atomic Node Config Store
 *
 * Persists user preferences under ~/.gemini/config/antigravity-atelier.json
 * using private permissions (0o600) and atomic temp-file + rename writes.
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { DEFAULT_CONFIG, mergeConfig, sanitizeConfig } from './schema.mjs';

export function getDefaultConfigPath() {
  return path.join(os.homedir(), '.gemini', 'config', 'antigravity-atelier.json');
}

function resolveConfigPath(pathOrOptions) {
  if (typeof pathOrOptions === 'string' && pathOrOptions.length > 0) {
    return pathOrOptions;
  }
  if (
    pathOrOptions &&
    typeof pathOrOptions === 'object' &&
    typeof pathOrOptions.configPath === 'string' &&
    pathOrOptions.configPath.length > 0
  ) {
    return pathOrOptions.configPath;
  }
  return getDefaultConfigPath();
}

/**
 * Loads and sanitizes configuration from disk.
 * Falls back gracefully to DEFAULT_CONFIG on missing or corrupt files.
 * @param {string | { configPath?: string }} [pathOrOptions]
 * @returns {Promise<typeof DEFAULT_CONFIG>}
 */
export async function loadConfig(pathOrOptions) {
  const targetPath = resolveConfigPath(pathOrOptions);
  try {
    const rawText = await fs.readFile(targetPath, 'utf8');
    const parsed = JSON.parse(rawText);
    return sanitizeConfig(parsed);
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

/**
 * Atomically writes sanitized configuration to disk with 0o600 permissions.
 * @param {unknown} config
 * @param {string | { configPath?: string }} [pathOrOptions]
 * @returns {Promise<typeof DEFAULT_CONFIG>}
 */
export async function saveConfig(config, pathOrOptions) {
  const targetPath = resolveConfigPath(pathOrOptions);
  const clean = sanitizeConfig(config);
  const dir = path.dirname(targetPath);

  await fs.mkdir(dir, { recursive: true, mode: 0o700 });

  const tmpName = `.antigravity-atelier.${process.pid}.${crypto.randomUUID()}.tmp`;
  const tmpPath = path.join(dir, tmpName);
  const payload = `${JSON.stringify(clean, null, 2)}\n`;

  try {
    await fs.writeFile(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
    try {
      await fs.chmod(tmpPath, 0o600);
    } catch {
      // Ignore chmod failures on filesystems that do not enforce POSIX mode bits.
    }
    await fs.rename(tmpPath, targetPath);
    try {
      await fs.chmod(targetPath, 0o600);
    } catch {
      // Ignore chmod failures on filesystems that do not enforce POSIX mode bits.
    }
  } catch (err) {
    await fs.rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }

  return clean;
}

/**
 * Loads the current config, merges a patch, and saves atomically.
 * @param {unknown} patch
 * @param {string | { configPath?: string }} [pathOrOptions]
 * @returns {Promise<typeof DEFAULT_CONFIG>}
 */
export async function updateConfig(patch, pathOrOptions) {
  const targetPath = resolveConfigPath(pathOrOptions);
  const current = await loadConfig(targetPath);
  const next = mergeConfig(current, patch);
  return saveConfig(next, targetPath);
}

/**
 * Removes the persisted config file if present (used during 1-click uninstall).
 * @param {string | { configPath?: string }} [pathOrOptions]
 * @returns {Promise<{ removed: boolean, path: string }>}
 */
export async function removeConfigFile(pathOrOptions) {
  const targetPath = resolveConfigPath(pathOrOptions);
  try {
    await fs.unlink(targetPath);
    return { removed: true, path: targetPath };
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { removed: false, path: targetPath };
    }
    throw err;
  }
}
