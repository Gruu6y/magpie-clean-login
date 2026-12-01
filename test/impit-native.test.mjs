// Regression tests for issue #134: after a reinstall/upgrade that skips
// optional dependencies, impit's prebuilt native binding is gone and every
// camoufox import fails with "impit couldn't load native bindings". The
// self-healer must detect the missing binding, download the exact tarball,
// verify its sha512, install it atomically — and refuse to install bytes that
// do not match the registry's integrity digest. All tests use tmpdirs and a
// local HTTP server; nothing touches the real plugin data or the network.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  ImpitNativeError,
  ensureImpitNativeBinding,
  impitBindingStatus,
  impitBindingTarget,
  impitRegistryBase,
  installImpitBinding,
} from "../lib/impit-native.mjs";

import { makeHarness, makeBrokenTree as harnessBrokenTree } from "./fixtures/impit-heal-harness.mjs";

const REPO = join(import.meta.dir, "..");
const IMPIT_SOURCE = join(REPO, "node_modules", "impit");

let harness;
function makeWorkdir() { return harness.makeWorkdir(); }
function serveBinding(opts) { return harness.serveBinding(opts); }
function makeBrokenTree(opts) { return harnessBrokenTree(harness, IMPIT_SOURCE, opts); }

beforeEach(() => {
  harness = makeHarness();
});

afterEach(() => {
  harness.cleanup();
});

// --- Target / registry helpers -------------------------------------------

test("binding target mirrors impit's published napi-rs targets", () => {
  expect(impitBindingTarget("win32", "x64")).toEqual({ suffix: "win32-x64-msvc", pkg: "impit-win32-x64-msvc" });
  expect(impitBindingTarget("win32", "arm64").pkg).toBe("impit-win32-arm64-msvc");
  expect(impitBindingTarget("darwin", "arm64").pkg).toBe("impit-darwin-arm64");
  expect(impitBindingTarget("darwin", "x64").pkg).toBe("impit-darwin-x64");
  expect(impitBindingTarget("linux", "x64", "glibc").pkg).toBe("impit-linux-x64-gnu");
  expect(impitBindingTarget("linux", "x64", "musl").pkg).toBe("impit-linux-x64-musl");
  expect(impitBindingTarget("linux", "arm64", "glibc").pkg).toBe("impit-linux-arm64-gnu");
  expect(impitBindingTarget("linux", "arm64", "musl").pkg).toBe("impit-linux-arm64-musl");
  // Anything else is refused, not healed into garbage.
  expect(impitBindingTarget("win32", "ia32")).toBeNull();
  expect(impitBindingTarget("freebsd", "x64")).toBeNull();
  expect(impitBindingTarget("linux", "riscv64")).toBeNull();
});

test("registry base defaults to npm and honors the mirror override", () => {
  expect(impitRegistryBase({})).toBe("https://registry.npmjs.org");
  expect(impitRegistryBase({ CLEAN_LOGIN_IMPIT_REGISTRY: "http://localhost:4873/" })).toBe("http://localhost:4873/");
  expect(impitRegistryBase({ CLEAN_LOGIN_IMPIT_REGISTRY: "  " })).toBe("https://registry.npmjs.org");
});

// --- Presence detection ---------------------------------------------------

test("binding status reports present for both of impit's lookup locations", () => {
  const { impitRoot } = makeBrokenTree();
  const target = impitBindingTarget("win32", "x64");
  expect(impitBindingStatus({ impitRoot, target }).present).toBe(false);

  // Form 1: colocated inside node_modules/impit (impit's first lookup).
  const colocated = join(impitRoot, "impit-node.win32-x64-msvc.node");
  writeFileSync(colocated, "binary");
  const status = impitBindingStatus({ impitRoot, target });
  expect(status.present).toBe(true);
  expect(status.location).toBe(colocated);
});

test("binding status finds the platform package form via module resolution", () => {
  const { root, impitRoot } = makeBrokenTree();
  const target = impitBindingTarget("win32", "x64");
  const pkgDir = join(root, "node_modules", target.pkg);
  mkdirSync(pkgDir, { recursive: true });
  writeFileSync(join(pkgDir, "package.json"), JSON.stringify({ name: target.pkg, main: `impit-node.${target.suffix}.node` }));
  writeFileSync(join(pkgDir, `impit-node.${target.suffix}.node`), "binary");
  expect(impitBindingStatus({ impitRoot, target }).present).toBe(true);
});

test("a zero-byte binding counts as missing (interrupted write)", () => {
  const { impitRoot } = makeBrokenTree();
  const target = impitBindingTarget("win32", "x64");
  writeFileSync(join(impitRoot, "impit-node.win32-x64-msvc.node"), "");
  expect(impitBindingStatus({ impitRoot, target }).present).toBe(false);
});

test("no heal work when the binding is already present", async () => {
  const { entryFile, impitRoot } = makeBrokenTree();
  const target = impitBindingTarget("win32", "x64");
  writeFileSync(join(impitRoot, `impit-node.${target.suffix}.node`), "binary");
  const result = await ensureImpitNativeBinding({ platform: "win32", arch: "x64", fromFile: entryFile, registryBase: "http://localhost:1" });
  expect(result.state).toBe("present");
});

// --- Healing --------------------------------------------------------------

test("heals a missing binding: downloads, verifies, installs both lookup forms", async () => {
  const { root, entryFile, impitRoot } = makeBrokenTree();
  const target = impitBindingTarget("win32", "x64");
  const binaryName = `impit-node.${target.suffix}.node`;
  const registry = serveBinding({ pkg: target.pkg, binaryName });

  const result = await ensureImpitNativeBinding({ platform: "win32", arch: "x64", fromFile: entryFile, registryBase: registry.base });
  expect(result.state).toBe("healed");
  expect(result.version).toBe("0.14.9");

  // Form 2: the platform package impit requires as a fallback.
  const pkgBinary = join(root, "node_modules", target.pkg, binaryName);
  expect(existsSync(pkgBinary)).toBe(true);
  expect(readFileSync(pkgBinary, "utf8")).toBe("native-bytes");
  // The package.json must be there too, or module resolution cannot find it.
  expect(JSON.parse(readFileSync(join(root, "node_modules", target.pkg, "package.json"), "utf8")).name).toBe(target.pkg);
  // Form 1: colocated inside impit.
  expect(readFileSync(join(impitRoot, binaryName), "utf8")).toBe("native-bytes");
  // Detection now agrees the binding is present.
  expect(impitBindingStatus({ impitRoot, target }).present).toBe(true);
  // No staging debris is left behind.
  const leftovers = readdirSync(join(root, "node_modules")).filter((n) => n.startsWith(".cl-heal") || n.startsWith(".cl-retired"));
  expect(leftovers).toEqual([]);
});

test("a heal is idempotent: the second call downloads nothing", async () => {
  const { entryFile } = makeBrokenTree();
  const target = impitBindingTarget("win32", "x64");
  const registry = serveBinding({ pkg: target.pkg, binaryName: `impit-node.${target.suffix}.node` });
  await ensureImpitNativeBinding({ platform: "win32", arch: "x64", fromFile: entryFile, registryBase: registry.base });
  registry.tarball = null; // server would now 500 if it were asked again — it is not
  const second = await ensureImpitNativeBinding({ platform: "win32", arch: "x64", fromFile: entryFile, registryBase: registry.base });
  expect(second.state).toBe("present");
});

test("replaces a zero-byte binding left by an interrupted install", async () => {
  const { entryFile, impitRoot } = makeBrokenTree();
  const target = impitBindingTarget("win32", "x64");
  const binaryName = `impit-node.${target.suffix}.node`;
  writeFileSync(join(impitRoot, binaryName), "");
  const registry = serveBinding({ pkg: target.pkg, binaryName });
  const result = await ensureImpitNativeBinding({ platform: "win32", arch: "x64", fromFile: entryFile, registryBase: registry.base });
  expect(result.state).toBe("healed");
  expect(readFileSync(join(impitRoot, binaryName), "utf8")).toBe("native-bytes");
});

test("an unreadable impit package.json falls back to the pinned version", async () => {
  const { root, entryFile } = makeBrokenTree({ withPackageJson: false });
  const target = impitBindingTarget("win32", "x64");
  const registry = serveBinding({ pkg: target.pkg, binaryName: `impit-node.${target.suffix}.node` });
  const result = await ensureImpitNativeBinding({ platform: "win32", arch: "x64", fromFile: entryFile, registryBase: registry.base });
  expect(result.state).toBe("healed");
  expect(result.version).toBe("0.14.9");
  expect(existsSync(join(root, "node_modules", target.pkg, `impit-node.${target.suffix}.node`))).toBe(true);
});

// --- Failure paths --------------------------------------------------------

test("an integrity mismatch refuses to install anything", async () => {
  const { root, entryFile, impitRoot } = makeBrokenTree();
  const target = impitBindingTarget("win32", "x64");
  const binaryName = `impit-node.${target.suffix}.node`;
  const registry = serveBinding({ pkg: target.pkg, binaryName, tamper: true });
  await expect(
    ensureImpitNativeBinding({ platform: "win32", arch: "x64", fromFile: entryFile, registryBase: registry.base }),
  ).rejects.toMatchObject({ name: "ImpitNativeError", code: "impit_integrity_mismatch" });
  expect(existsSync(join(root, "node_modules", target.pkg))).toBe(false);
  expect(existsSync(join(impitRoot, binaryName))).toBe(false);
});

test("an unreachable registry reports a diagnosable error and writes nothing", async () => {
  const { root, entryFile } = makeBrokenTree();
  const target = impitBindingTarget("win32", "x64");
  const registry = serveBinding({ pkg: target.pkg, binaryName: "x.node" });
  registry.base = registry.base.replace(/localhost:\d+/, "localhost:1");
  await expect(
    ensureImpitNativeBinding({ platform: "win32", arch: "x64", fromFile: entryFile, registryBase: registry.base }),
  ).rejects.toMatchObject({ code: "impit_registry_unreachable" });
  expect(existsSync(join(root, "node_modules", target.pkg))).toBe(false);
});

test("a tarball network failure is named and writes nothing", async () => {
  const { root, entryFile } = makeBrokenTree();
  const target = impitBindingTarget("win32", "x64");
  const registry = serveBinding({
    pkg: target.pkg,
    binaryName: `impit-node.${target.suffix}.node`,
    tarballBase: "http://localhost:1",
  });
  await expect(
    ensureImpitNativeBinding({ platform: "win32", arch: "x64", fromFile: entryFile, registryBase: registry.base }),
  ).rejects.toMatchObject({ name: "ImpitNativeError", code: "impit_download_failed" });
  expect(existsSync(join(root, "node_modules", target.pkg))).toBe(false);
});

test("a tarball without the binary fails cleanly and leaves no debris", async () => {
  const { root, entryFile } = makeBrokenTree();
  const target = impitBindingTarget("win32", "x64");
  const registry = serveBinding({ pkg: target.pkg, binaryName: "x.node", dropBinary: true });
  await expect(
    ensureImpitNativeBinding({ platform: "win32", arch: "x64", fromFile: entryFile, registryBase: registry.base }),
  ).rejects.toMatchObject({ code: "impit_heal_failed" });
  const leftovers = readdirSync(join(root, "node_modules")).filter((n) => n.startsWith(".cl-heal") || n.startsWith(".cl-retired"));
  expect(leftovers).toEqual([]);
});

test("a path-traversal tarball cannot write outside the install tree", async () => {
  const { root, entryFile } = makeBrokenTree();
  const target = impitBindingTarget("win32", "x64");
  const binaryName = `impit-node.${target.suffix}.node`;
  const registry = serveBinding({
    pkg: target.pkg,
    binaryName,
    extraFiles: { "../evil.txt": "escape", "/absolute.txt": "escape" },
  });
  await ensureImpitNativeBinding({ platform: "win32", arch: "x64", fromFile: entryFile, registryBase: registry.base });
  expect(existsSync(join(root, "node_modules", "evil.txt"))).toBe(false);
  expect(existsSync(join(root, "evil.txt"))).toBe(false);
  // The legitimate binary still landed.
  expect(existsSync(join(root, "node_modules", target.pkg, binaryName))).toBe(true);
});

test("an unsupported platform is refused before any network access", async () => {
  const { entryFile } = makeBrokenTree();
  await expect(
    ensureImpitNativeBinding({ platform: "freebsd", arch: "x64", fromFile: entryFile, registryBase: "http://localhost:1" }),
  ).rejects.toMatchObject({ code: "impit_platform_unsupported" });
});

test("a missing impit package reports reinstall, not a silent heal", async () => {
  const root = makeWorkdir();
  mkdirSync(join(root, "lib"), { recursive: true });
  const entryFile = join(root, "lib", "healer.mjs");
  writeFileSync(entryFile, "export {};\n");
  await expect(
    ensureImpitNativeBinding({ platform: "win32", arch: "x64", fromFile: entryFile, registryBase: "http://localhost:1" }),
  ).rejects.toMatchObject({ code: "impit_package_missing" });
});

test("installImpitBinding uses the version it is given, not the fallback", async () => {
  const { root, impitRoot } = makeBrokenTree();
  const target = impitBindingTarget("win32", "x64");
  const binaryName = `impit-node.${target.suffix}.node`;
  const registry = serveBinding({ pkg: target.pkg, version: "9.9.9", binaryName });
  // The metadata endpoint only answers 9.9.9, so any other requested version
  // would 404 and fail this test.
  const installed = await installImpitBinding({ impitRoot, target, version: "9.9.9", registryBase: registry.base });
  expect(existsSync(installed.binary)).toBe(true);
  expect(statSync(installed.binary).size).toBeGreaterThan(0);
  expect(existsSync(join(root, "node_modules", target.pkg, binaryName))).toBe(true);
});
