// Cross-platform resolution for the `magpie` CLI executable.
//
// magpie can launch this plugin's host from a GUI app bundle (macOS) or desktop
// installer (Windows) with a minimal PATH that omits the `magpie` binary, or
// with `MAGPIE_CLI=1` set as a boolean environment flag. Filter boolean markers
// out of `MAGPIE_CLI` and probe PATH plus standard per-OS install locations
// before falling back to the bare executable name.

import { existsSync as fsExistsSync, statSync } from "node:fs";
import { homedir as osHomedir } from "node:os";
import { posix as posixPath, win32 as win32Path } from "node:path";

const BOOLEAN_FLAG = /^(?:1|0|true|false)$/i;

function defaultExists(filePath) {
  try {
    return fsExistsSync(filePath) && statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function readEnv(env, key, platform) {
  if (!env || typeof env !== "object") return "";
  if (typeof env[key] === "string") return env[key];
  if (platform === "win32") {
    const upper = key.toUpperCase();
    for (const k of Object.keys(env)) {
      if (k.toUpperCase() === upper && typeof env[k] === "string") {
        return env[k];
      }
    }
  }
  return "";
}

function resolvePathEntries(env, deps, platform) {
  if (typeof deps?.pathEntries === "function") {
    const entries = deps.pathEntries();
    return Array.isArray(entries)
      ? entries.filter((value) => typeof value === "string" && value.trim()).map((value) => value.trim())
      : [];
  }
  if (Array.isArray(deps?.pathEntries)) {
    return deps.pathEntries
      .filter((value) => typeof value === "string" && value.trim())
      .map((value) => value.trim());
  }
  const raw = readEnv(env, "PATH", platform);
  if (!raw) return [];
  const delimiter = platform === "win32" ? ";" : ":";
  return raw
    .split(delimiter)
    .map((entry) => entry.trim().replace(/^"(.*)"$/, "$1").trim())
    .filter(Boolean);
}

function resolveHomedir(env, deps, platform) {
  if (typeof deps?.homedir === "function") {
    const value = deps.homedir();
    return typeof value === "string" ? value.trim() : "";
  }
  if (typeof deps?.homedir === "string") return deps.homedir.trim();
  const fromEnv =
    platform === "win32"
      ? readEnv(env, "USERPROFILE", platform).trim()
      : readEnv(env, "HOME", platform).trim();
  if (fromEnv) return fromEnv;
  try {
    return osHomedir() || "";
  } catch {
    return "";
  }
}

function resolveLocalAppData(env, deps, platform) {
  const fromEnv = readEnv(env, "LOCALAPPDATA", platform).trim();
  if (fromEnv) return fromEnv;
  // Derive AppData\Local from USERPROFILE (when present in env) or an
  // explicitly injected homedir, avoiding host filesystem leakage when callers
  // pass a stripped env like `{ MAGPIE_CLI: "" }`.
  const profile =
    readEnv(env, "USERPROFILE", platform).trim() ||
    (typeof deps?.homedir === "function"
      ? String(deps.homedir() || "").trim()
      : typeof deps?.homedir === "string"
        ? deps.homedir.trim()
        : "");
  return profile ? win32Path.join(profile, "AppData", "Local") : "";
}

export function resolveMagpieCli(env = process.env, deps = {}) {
  const sourceEnv = env && typeof env === "object" ? env : {};
  const platform =
    typeof deps?.platform === "string" && deps.platform ? deps.platform : process.platform;
  const checkExists = typeof deps?.existsSync === "function" ? deps.existsSync : defaultExists;

  const own = readEnv(sourceEnv, "MAGPIE_CLI", platform).trim();
  if (own && !BOOLEAN_FLAG.test(own)) return own;

  const pathApi = platform === "win32" ? win32Path : posixPath;
  const pathNames = platform === "win32" ? ["magpie.com", "magpie.exe"] : ["magpie"];
  const candidates = [];

  for (const dir of resolvePathEntries(sourceEnv, deps, platform)) {
    for (const name of pathNames) {
      candidates.push(pathApi.join(dir, name));
    }
  }

  if (platform === "darwin") {
    const home = resolveHomedir(sourceEnv, deps, platform);
    candidates.push("/Applications/magpie.app/Contents/MacOS/magpie");
    if (home) {
      candidates.push(posixPath.join(home, "Applications", "magpie.app", "Contents", "MacOS", "magpie"));
      candidates.push(posixPath.join(home, ".local", "bin", "magpie"));
    }
  } else if (platform === "win32") {
    const localAppData = resolveLocalAppData(sourceEnv, deps, platform);
    if (localAppData) {
      candidates.push(win32Path.join(localAppData, "Programs", "magpie", "magpie.com"));
      candidates.push(win32Path.join(localAppData, "Programs", "magpie", "magpie.exe"));
    }
  } else {
    const home = resolveHomedir(sourceEnv, deps, platform);
    if (home) {
      candidates.push(posixPath.join(home, ".local", "bin", "magpie"));
    }
    candidates.push("/usr/local/bin/magpie");
  }

  const seen = new Set();
  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);
    try {
      if (checkExists(candidate)) return candidate;
    } catch {
      // Ignore probe errors (for example EACCES) and continue checking fallbacks.
    }
  }

  return platform === "win32" ? "magpie.exe" : "magpie";
}

export function magpieCli(env = process.env, deps = {}) {
  return resolveMagpieCli(env, deps);
}
