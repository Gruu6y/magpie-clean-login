// H-5: camoufox freezes INSTALL_DIR at module-evaluation time, so the sandbox
// redirect must be in place BEFORE the first import. These tests verify the
// contract both ways: the pure path helper, and a real subprocess whose first
// camoufox import goes through the sandboxed loader (the parent process may
// already have camoufox evaluated, so the load-path proof needs a clean module
// cache).
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { verifySystemFontProbe } from "../scripts/macos-e2e.mjs";
import {
  CamoufoxSandboxError,
  camoufoxCacheEnv,
  createCamoufoxLoader,
  ensureDarwinInstallSymlink,
  isInsideSandbox,
  withCamoufoxCacheDir,
} from "../lib/camoufox-loader.mjs";

function safeRealpath(target) {
  try {
    return realpathSync(target);
  } catch {
    return null;
  }
}

function darwinHostDiagnostics(sandbox) {
  const home = homedir();
  const tmp = tmpdir();
  const cachePath = join(home, "Library", "Caches", "camoufox");
  const cacheLink = {
    path: cachePath,
    exists: false,
    isSymbolicLink: false,
    readlinkTarget: null,
    realpath: null,
    error: null,
  };
  try {
    const lst = lstatSync(cachePath);
    cacheLink.isSymbolicLink = lst.isSymbolicLink();
    cacheLink.exists = existsSync(cachePath);
    if (cacheLink.isSymbolicLink) {
      cacheLink.readlinkTarget = readlinkSync(cachePath);
    }
    cacheLink.realpath = safeRealpath(cachePath);
  } catch (error) {
    if (error?.code !== "ENOENT") {
      cacheLink.error = String(error?.message ?? error);
    }
  }
  return {
    platform: process.platform,
    arch: process.arch,
    homedir: home,
    tmpdir: tmp,
    realTmpdir: safeRealpath(tmp),
    sandbox,
    realSandbox: safeRealpath(sandbox),
    cacheLink,
  };
}

test("camoufoxCacheEnv mirrors the persistent cache redirect for forked hosts", () => {
  // win32 paths.js reads LOCALAPPDATA; linux reads XDG_CACHE_HOME (which also
  // redirects fontconfig's cache). darwin returns {} so Firefox child processes
  // keep the real $HOME (native CoreText/LaunchServices); the forked host still
  // runs loadCamoufoxSandboxed which redirects HOME narrowly around import.
  expect(camoufoxCacheEnv("/box", "win32")).toEqual({ LOCALAPPDATA: "/box" });
  expect(camoufoxCacheEnv("/box", "linux")).toEqual({ XDG_CACHE_HOME: "/box" });
  expect(camoufoxCacheEnv("/box", "darwin")).toEqual({});
});

test("withCamoufoxCacheDir redirects HOME narrowly on darwin without touching ~/Library/Caches/camoufox", async () => {
  const fakeHome = mkdtempSync(join(tmpdir(), "cl-darwin-home-"));
  const sandbox = mkdtempSync(join(tmpdir(), "cl-darwin-sandbox-"));
  try {
    const env = { HOME: fakeHome, OTHER: "keep" };
    let seenHomeDuringWork = null;

    const result = await withCamoufoxCacheDir(
      sandbox,
      async () => {
        seenHomeDuringWork = env.HOME;
        return "ok";
      },
      { env, platform: "darwin" },
    );

    expect(result).toBe("ok");
    expect(seenHomeDuringWork).toBe(sandbox);
    expect(env.HOME).toBe(fakeHome);
    expect(env.OTHER).toBe("keep");
    // Real/fake home's Library/Caches/camoufox must never be created or linked.
    expect(existsSync(join(fakeHome, "Library", "Caches", "camoufox"))).toBe(false);
    expect(() => lstatSync(join(fakeHome, "Library", "Caches", "camoufox"))).toThrow();

    // Restores HOME on error and deletes HOME when it was originally unset.
    const unsetEnv = {};
    let seenUnsetDuringWork = null;
    await expect(
      withCamoufoxCacheDir(
        sandbox,
        async () => {
          seenUnsetDuringWork = unsetEnv.HOME;
          throw new Error("boom");
        },
        { env: unsetEnv, platform: "darwin" },
      ),
    ).rejects.toThrow("boom");
    expect(seenUnsetDuringWork).toBe(sandbox);
    expect("HOME" in unsetEnv).toBe(false);
  } finally {
    rmSync(fakeHome, { recursive: true, force: true });
    rmSync(sandbox, { recursive: true, force: true });
  }
});

test("withCamoufoxCacheDir redirects and restores LOCALAPPDATA on win32 and XDG_CACHE_HOME on linux", async () => {
  const winEnv = { LOCALAPPDATA: "C:\\real\\local" };
  let winSeen = null;
  await withCamoufoxCacheDir("C:\\sandbox", async () => { winSeen = winEnv.LOCALAPPDATA; }, { env: winEnv, platform: "win32" });
  expect(winSeen).toBe("C:\\sandbox");
  expect(winEnv.LOCALAPPDATA).toBe("C:\\real\\local");

  const linEnv = { XDG_CACHE_HOME: "/real/cache" };
  let linSeen = null;
  await withCamoufoxCacheDir("/sandbox", async () => { linSeen = linEnv.XDG_CACHE_HOME; }, { env: linEnv, platform: "linux" });
  expect(linSeen).toBe("/sandbox");
  expect(linEnv.XDG_CACHE_HOME).toBe("/real/cache");
});

test("loadCamoufoxSandboxed runs ensureImpitNativeBinding OUTSIDE withCamoufoxCacheDir on all platforms", async () => {
  const cases = [
    { platform: "win32", key: "LOCALAPPDATA", real: "C:\\real\\local", sandbox: "C:\\sandbox" },
    { platform: "linux", key: "XDG_CACHE_HOME", real: "/real/cache", sandbox: "/sandbox" },
    { platform: "darwin", key: "HOME", real: "/Users/real", sandbox: "/tmp/sandbox" },
  ];

  for (const { platform, key, real, sandbox } of cases) {
    const processEnv = { [key]: real };
    const callerEnv = { CLEAN_LOGIN_IMPIT_REGISTRY: "http://mirror.local" };
    const events = [];

    const load = createCamoufoxLoader({
      ensureImpit: async ({ env, platform: p }) => {
        events.push({
          phase: "heal",
          platform: p,
          registry: env.CLEAN_LOGIN_IMPIT_REGISTRY,
          processEnvValue: processEnv[key],
        });
      },
      importCamoufox: async () => {
        events.push({
          phase: "import",
          processEnvValue: processEnv[key],
        });
        return { INSTALL_DIR: join(sandbox, "Library", "Caches", "camoufox") };
      },
    });

    const mod = await load(sandbox, { env: callerEnv, platform, processEnv });
    expect(mod.INSTALL_DIR).toBeTruthy();
    expect(events).toEqual([
      {
        phase: "heal",
        platform,
        registry: "http://mirror.local",
        // Env must NOT be mutated while healing/fetching npm tarballs!
        processEnvValue: real,
      },
      {
        phase: "import",
        // Env IS redirected during import("camoufox") even when callerEnv is a clone!
        processEnvValue: sandbox,
      },
    ]);
    // Env is restored immediately after import("camoufox") finishes.
    expect(processEnv[key]).toBe(real);
  }
});

test("loadCamoufoxSandboxed clears cache slot on failed heal or import without leaking env", async () => {
  const processEnv = { HOME: "/Users/real" };
  let healAttempts = 0;
  let importAttempts = 0;

  const load = createCamoufoxLoader({
    ensureImpit: async () => {
      healAttempts += 1;
      expect(processEnv.HOME).toBe("/Users/real");
      if (healAttempts === 1) throw new Error("registry down");
    },
    importCamoufox: async () => {
      importAttempts += 1;
      expect(processEnv.HOME).toBe("/sandbox");
      if (importAttempts === 1) throw new Error("transient import error");
      return { INSTALL_DIR: "/sandbox/Library/Caches/camoufox" };
    },
  });

  // Attempt 1: heal fails -> cache cleared, env untouched.
  await expect(load("/sandbox", { platform: "darwin", processEnv })).rejects.toThrow("registry down");
  expect(processEnv.HOME).toBe("/Users/real");
  expect(importAttempts).toBe(0);

  // Attempt 2: heal succeeds, import fails -> cache cleared, env restored.
  await expect(load("/sandbox", { platform: "darwin", processEnv })).rejects.toThrow("transient import error");
  expect(processEnv.HOME).toBe("/Users/real");

  // Attempt 3: succeeds and caches result for subsequent calls.
  const first = await load("/sandbox", { platform: "darwin", processEnv });
  const second = await load("/sandbox", { platform: "darwin", processEnv });
  expect(first).toBe(second);
  expect(processEnv.HOME).toBe("/Users/real");
  expect(healAttempts).toBe(3);
  expect(importAttempts).toBe(2);
});

test("isInsideSandbox accepts the sandbox itself and its children only", () => {
  const sandbox = join(tmpdir(), "cl-sandbox-x");
  expect(isInsideSandbox(sandbox, sandbox)).toBe(true);
  expect(isInsideSandbox(join(sandbox, "camoufox"), sandbox)).toBe(true);
  expect(isInsideSandbox(join(sandbox, "camoufox", "bin"), sandbox)).toBe(true);
  // darwin $HOME redirect produces <sandbox>/Library/Caches/camoufox
  expect(isInsideSandbox(join(sandbox, "Library", "Caches", "camoufox"), sandbox)).toBe(true);
  expect(isInsideSandbox(`${sandbox}-evil`, sandbox)).toBe(false);
  expect(isInsideSandbox(join(sandbox, "..", "outside"), sandbox)).toBe(false);
  expect(isInsideSandbox(null, sandbox)).toBe(false);
  expect(isInsideSandbox("/anywhere", null)).toBe(false);
});

// A clean Bun process: no test in this file (or a sibling file that Bun may
// run first) can have evaluated camoufox yet. The first import MUST see the
// redirected cache root, so INSTALL_DIR lands inside the sandbox directory,
// while leaving HOME restored and never touching ~/Library/Caches/camoufox.
test("loadCamoufoxSandboxed pins INSTALL_DIR inside the sandbox (fresh process)", () => {
  const sandbox = mkdtempSync(join(tmpdir(), "cl-camoufox-loader-"));
  const fakeHome = mkdtempSync(join(tmpdir(), "cl-camoufox-home-"));
  try {
    const result = spawnSync(
      process.execPath,
      [
        "-e",
        `import { loadCamoufoxSandboxed } from ${JSON.stringify(join(import.meta.dir, "..", "lib", "camoufox-loader.mjs").replace(/\\/g, "/"))};
         const dir = ${JSON.stringify(sandbox.replace(/\\/g, "/"))};
         const camoufox = await loadCamoufoxSandboxed(dir, { env: { ...process.env } });
         console.log(JSON.stringify({ installDir: camoufox.INSTALL_DIR ?? null, homeAfter: process.env.HOME ?? null }));`,
      ],
      {
        cwd: join(import.meta.dir, ".."),
        env: { ...process.env, HOME: fakeHome },
        encoding: "utf8",
        timeout: 30_000,
      },
    );
    if (result.error?.code === "ENOENT" || (result.status === null && /not found/i.test(result.stderr ?? ""))) {
      // camoufox not installed in this environment: skip with a named reason.
      console.log("skip: camoufox package not available in test environment");
      return;
    }
    if (result.status !== 0) {
      console.log(`subprocess failed: ${result.stderr ?? result.stdout}`);
      console.log(`hostDiagnostics=${JSON.stringify(darwinHostDiagnostics(sandbox))}`);
    }
    expect(result.status).toBe(0);
    const { installDir, homeAfter } = JSON.parse(result.stdout.trim().split("\n").pop());
    if (!isInsideSandbox(installDir, sandbox)) {
      // Diagnose before asserting: which of the two paths escaped the sandbox?
      console.log(`installDir=${installDir} homeAfter=${homeAfter} sandbox=${sandbox}`);
      console.log(`hostDiagnostics=${JSON.stringify(darwinHostDiagnostics(sandbox))}`);
    }
    expect(installDir).toBeTruthy();
    expect(isInsideSandbox(installDir, sandbox)).toBe(true);
    // HOME must be restored after import("camoufox") finishes.
    expect(homeAfter).toBe(fakeHome);
    // Zero touching of ~/Library/Caches/camoufox.
    expect(existsSync(join(fakeHome, "Library", "Caches", "camoufox"))).toBe(false);
    expect(() => lstatSync(join(fakeHome, "Library", "Caches", "camoufox"))).toThrow();
    if (process.platform === "darwin") {
      expect(installDir).toBe(join(sandbox, "Library", "Caches", "camoufox"));
    }
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
    rmSync(fakeHome, { recursive: true, force: true });
  }
});

// Deprecated legacy helper retained for backward compatibility; production
// darwin sandboxing now uses narrow $HOME redirect during import("camoufox").
// These tests drive the legacy helper with an in-memory fs so no real home is
// ever touched, whatever platform CI runs on.
function fakeFs(entries = {}) {
  // entries: path -> "dir" | {link: target} ; anything else throws ENOENT
  const calls = [];
  const enoent = (p) => Object.assign(new Error(`ENOENT ${p}`), { code: "ENOENT" });
  return {
    calls,
    lstatSync(p) {
      const e = entries[p];
      if (e === "dir") return { isSymbolicLink: () => false };
      if (e && typeof e === "object" && "link" in e) return { isSymbolicLink: () => true };
      throw enoent(p);
    },
    // existsSync follows symlinks (a dangling link reports false).
    existsSync: (p) => {
      const e = entries[p];
      if (e && typeof e === "object" && "link" in e) return e.link in entries;
      return p in entries;
    },
    rmSync: (p) => calls.push(["rm", p]),
    readlinkSync: (p) => entries[p].link,
    realpathSync: (p) => (entries[p] && entries[p].link) ?? p,
    mkdirSync: (p) => calls.push(["mkdir", p]),
    renameSync: (from, to) => calls.push(["rename", from, to]),
    symlinkSync: (to, at) => calls.push(["symlink", to, at]),
  };
}

const HOME = process.platform === "win32" ? "C:\\home" : "/home/user";
const REAL = join(HOME, "Library", "Caches", "camoufox");
const DIR = process.platform === "win32" ? "C:\\sandbox" : "/sandbox";
const SANDBOX_INSTALL = join(DIR, "camoufox");

test("darwin loader links a fresh cache path into the sandbox", () => {
  const fs = fakeFs();
  ensureDarwinInstallSymlink(DIR, { fs, home: HOME });
  expect(fs.calls).toContainEqual(["symlink", SANDBOX_INSTALL, REAL]);
  expect(fs.calls.filter(([op]) => op === "rename")).toEqual([]);
});

test("darwin loader migrates a pre-existing real install before linking", () => {
  const fs = fakeFs({ [REAL]: "dir" });
  ensureDarwinInstallSymlink(DIR, { fs, home: HOME });
  expect(fs.calls).toContainEqual(["rename", REAL, SANDBOX_INSTALL]);
  expect(fs.calls).toContainEqual(["symlink", SANDBOX_INSTALL, REAL]);
});

test("darwin loader repairs a dangling link it left behind", () => {
  // The plugin data dir was deleted after an earlier run: our symlink now
  // dangles. Relink instead of refusing — the debris is ours.
  const gone = join(HOME, "deleted-plugin-dir");
  const fs = fakeFs({ [REAL]: { link: gone }, [join(DIR, "parent")]: undefined });
  ensureDarwinInstallSymlink(DIR, { fs, home: HOME });
  expect(fs.calls).toContainEqual(["rm", REAL]);
  expect(fs.calls).toContainEqual(["symlink", SANDBOX_INSTALL, REAL]);
});

test("darwin loader refuses a foreign symlink and an occupied sandbox", () => {
  const elsewhere = join(HOME, "elsewhere");
  const foreign = fakeFs({ [REAL]: { link: elsewhere }, [elsewhere]: "dir" });
  expect(() => ensureDarwinInstallSymlink(DIR, { fs: foreign, home: HOME })).toThrow(CamoufoxSandboxError);

  // real dir exists AND the sandbox target is already occupied: no rename.
  const occupied = fakeFs({ [REAL]: "dir", [SANDBOX_INSTALL]: "dir" });
  expect(() => ensureDarwinInstallSymlink(DIR, { fs: occupied, home: HOME })).toThrow(CamoufoxSandboxError);
  expect(occupied.calls.filter(([op]) => op === "rename" || op === "symlink")).toEqual([]);
});

test("macos-e2e verifies real system fonts and never deletes ~/Library/Caches/camoufox", () => {
  expect(verifySystemFontProbe({ latinDetected: true, cjkDetected: true })).toEqual({ ok: true });
  expect(() => verifySystemFontProbe({ latinDetected: false, cjkDetected: true })).toThrow(/Latin/);
  expect(() => verifySystemFontProbe({ latinDetected: true, cjkDetected: false })).toThrow(/CJK/);
  expect(() => verifySystemFontProbe(null)).toThrow(/object/);

  const source = readFileSync(join(import.meta.dir, "..", "scripts", "macos-e2e.mjs"), "utf8");
  expect(source).not.toContain("preExistingCacheLink");
  expect(source).not.toContain("rmSync(realCachePath");
  expect(source).not.toContain("fontsCount:");
  expect(source).toContain("measureText");
});
