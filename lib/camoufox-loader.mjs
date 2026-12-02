// The single door through which this process imports camoufox.
//
// Why this file exists: camoufox's paths.js computes INSTALL_DIR from
// LOCALAPPDATA (Windows), os.homedir()/Library/Caches (macOS — honors $HOME in
// both Node and Bun) or XDG_CACHE_HOME (Linux) at module-evaluation time and
// freezes it. A redirect that wraps the import with a try/finally env restore
// only works if the module has not been evaluated yet — any earlier import
// anywhere (the fingerprint loader in account-identity, the browser host in
// browser-launcher, a previous install) freezes INSTALL_DIR forever and the
// redirect silently becomes a no-op, so the browser install lands in the
// user's real shared cache.
//
// Routing every import through `loadCamoufoxSandboxed` makes the first
// evaluation deterministic: the redirect is applied BEFORE the import (and
// narrowed strictly to the `import("camoufox")` window) and the cached promise
// is shared by every caller, so there is exactly one INSTALL_DIR and it is
// always inside the plugin's own browser directory.

import { existsSync, lstatSync, mkdirSync, readlinkSync, realpathSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { ensureImpitNativeBinding } from "./impit-native.mjs";

// How each platform is steered into the sandbox. camoufox offers NO env var
// for the install root (paths.js picks it at module-eval), so the redirect
// has to hit whatever primitive paths.js reads:
//  - win32: LOCALAPPDATA — honored when absolute; INSTALL_DIR becomes
//    <LOCALAPPDATA>/camoufox/camoufox/Cache, so we pass `dir` itself.
//  - linux: XDG_CACHE_HOME — honored as-is.
//  - darwin: os.homedir() honors process.env.HOME in both Node and Bun, so
//    paths.js computes INSTALL_DIR = <HOME>/Library/Caches/camoufox and freezes
//    it at module-evaluation time. Redirecting HOME narrowly around
//    `import("camoufox")` (and restoring it in finally) keeps INSTALL_DIR
//    inside `dir` without ever touching the user's real ~/Library/Caches/camoufox
//    and without leaving Firefox child processes with a fake $HOME.
//
// The persistent env-var half of the redirect for forked browser hosts.
// Forked hosts need LOCALAPPDATA / XDG_CACHE_HOME in their process env so
// runtime writes (fontconfig, camoufox's own cache) land under the same sandbox
// root. darwin deliberately returns {} so Firefox child processes keep the
// real $HOME (native CoreText/LaunchServices behavior); the forked host still
// imports camoufox through loadCamoufoxSandboxed(browserEnvironmentRoot()),
// which applies the narrow HOME redirect during module evaluation only.
export function camoufoxCacheEnv(dir, platform = process.platform) {
  if (platform === "darwin") return {};
  if (platform === "win32") return { LOCALAPPDATA: dir };
  return { XDG_CACHE_HOME: dir };
}

function cacheRedirect(dir, platform) {
  if (platform === "darwin") return { key: "HOME", value: dir };
  const [key, value] = Object.entries(camoufoxCacheEnv(dir, platform))[0];
  return { key, value };
}

export class CamoufoxSandboxError extends Error {
  constructor(message) {
    super(message);
    this.name = "CamoufoxSandboxError";
  }
}

// @deprecated Legacy macOS symlink helper retained for backward compatibility.
// `withCamoufoxCacheDir` and `loadCamoufoxSandboxed` no longer call this: on
// darwin they redirect `HOME` narrowly during `import("camoufox")` so the real
// `~/Library/Caches/camoufox` is never created, migrated, or modified.
export function ensureDarwinInstallSymlink(dir, { fs, home } = {}) {
  const fsOps = fs ?? { existsSync, lstatSync, mkdirSync, readlinkSync, renameSync, rmSync, symlinkSync, realpathSync };
  const realInstall = join(home ?? homedir(), "Library", "Caches", "camoufox");
  const sandboxInstall = join(dir, "camoufox");
  const link = () => {
    // Create the target first: a dangling link is invisible to realpath, so
    // isInsideSandbox could never prove INSTALL_DIR stays in the sandbox.
    fsOps.mkdirSync(sandboxInstall, { recursive: true });
    fsOps.mkdirSync(dirname(realInstall), { recursive: true });
    fsOps.symlinkSync(sandboxInstall, realInstall, "dir");
  };
  try {
    const stat = fsOps.lstatSync(realInstall);
    if (stat.isSymbolicLink()) {
      if (canonical(realInstall) === canonical(sandboxInstall)) return;
      // Re-linkable debris is either a dead target (our plugin dir was
      // deleted) or one under os.tmpdir() — only this plugin's test sandboxes
      // live there, never a user's real install. Anything else is foreign.
      const target = fsOps.readlinkSync ? fsOps.readlinkSync(realInstall) : canonical(realInstall);
      if (!fsOps.existsSync(realInstall) || isInsideSandbox(target, tmpdir())) {
        fsOps.rmSync(realInstall);
        link();
        return;
      }
      throw new CamoufoxSandboxError(`${realInstall} is a symlink to somewhere else (target: ${target})`);
    }
    // A real directory from a pre-sandbox install: migrate its bytes into the
    // sandbox, then link so other camoufox consumers keep working.
    if (fsOps.existsSync(sandboxInstall)) {
      throw new CamoufoxSandboxError(`${sandboxInstall} already exists; cannot migrate ${realInstall}`);
    }
    fsOps.mkdirSync(dirname(sandboxInstall), { recursive: true });
    fsOps.renameSync(realInstall, sandboxInstall);
    link();
  } catch (error) {
    if (error instanceof CamoufoxSandboxError) throw error;
    if (error?.code === "ENOENT") {
      // Nothing at the real path yet — a (possibly dangling) symlink is
      // enough; INSTALL_DIR resolves through it once the target exists.
      link();
      return;
    }
    throw error;
  }
}

// Point camoufox's cache root at `dir` in `env` for the duration of `work`,
// restoring the previous value afterwards. The redirect only matters on the
// first import; it is kept narrow so other code that reads these variables
// later (including Firefox child processes on macOS) still sees the real user
// environment.
export async function withCamoufoxCacheDir(dir, work, { env = process.env, platform = process.platform } = {}) {
  const { key, value } = cacheRedirect(dir, platform);
  const previous = env[key];
  env[key] = value;
  try {
    return await work();
  } finally {
    if (previous === undefined) delete env[key];
    else env[key] = previous;
  }
}

// Factory exported for unit tests so loader caching, env scoping, and heal
// ordering can be exercised in isolation without poisoning the process-wide
// singleton cache.
export function createCamoufoxLoader({
  ensureImpit = ensureImpitNativeBinding,
  importCamoufox = () => import("camoufox"),
} = {}) {
  let cached = null;

  // Import camoufox with its install root pinned inside `dir`. The promise is
  // cached: once camoufox has evaluated, the redirect is pointless anyway, so
  // every later call hands back the same module. `dir` is the plugin's sandbox
  // browser directory (browserEnvironmentRoot).
  //
  // Before the very first import, impit's native binding is healed if missing:
  // camoufox's ip.js statically imports `impit`, whose prebuilt binding is an
  // optional dependency that a reinstall can drop (issue #134). The heal runs
  // BEFORE `withCamoufoxCacheDir` so process.env (LOCALAPPDATA / XDG_CACHE_HOME
  // / HOME) is NEVER mutated while fetching npm tarballs over the network — only
  // `import("camoufox")` itself runs inside the narrowed env redirect.
  //
  // A failed load must NOT poison the cache: the rejection is dropped from the
  // cache slot so the next caller re-runs the heal instead of reusing the dead
  // promise forever.
  return function loadCamoufoxSandboxed(
    dir,
    { env = process.env, platform = process.platform, processEnv = process.env } = {},
  ) {
    if (!cached) {
      cached = (async () => {
        await ensureImpit({ env, platform });
        return withCamoufoxCacheDir(dir, importCamoufox, { env: processEnv, platform });
      })();
      // A rejection here means either the heal failed or camoufox genuinely
      // cannot load; either way the next attempt must re-run the heal instead
      // of reusing the dead promise forever.
      const attempt = cached;
      attempt.catch(() => {
        if (cached === attempt) cached = null;
      });
    }
    return cached;
  };
}

export const loadCamoufoxSandboxed = createCamoufoxLoader();

// Safety net for the install path: after loading (and after any install that
// was already imported by someone else), verify the directory camoufox will
// actually write to sits inside the sandbox. Callers map a false return to
// EnvironmentError("install_dir_mismatch") — better to refuse than to fill the
// user's real cache with a second browser.
export function camoufoxInstallDir(camoufox) {
  return camoufox?.INSTALL_DIR ?? null;
}

function canonical(path) {
  // The sandbox lives under os.tmpdir(), which macOS symlinks (/var ->
  // /private/var); camoufox resolves INSTALL_DIR through the real path, so
  // the comparison must follow links too. The install dir itself does not
  // exist yet (and on macOS sits several nonexistent levels deep, under
  // Library/Caches), so realpath the deepest ancestor that does exist and
  // reattach the missing tail.
  let candidate = resolve(path);
  const tail = [];
  for (;;) {
    try {
      return join(realpathSync(candidate), ...tail.reverse());
    } catch {
      const parent = dirname(candidate);
      if (parent === candidate) return resolve(path);
      tail.push(basename(candidate));
      candidate = parent;
    }
  }
}

export function isInsideSandbox(installDir, sandboxDir) {
  if (!installDir || !sandboxDir) return false;
  const root = canonical(sandboxDir);
  const target = canonical(installDir);
  if (target === root) return true;
  return target.startsWith(root.endsWith(sep) ? root : `${root}${sep}`);
}
