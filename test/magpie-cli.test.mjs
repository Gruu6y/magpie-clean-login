import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { magpieCli, resolveMagpieCli } from "../lib/magpie-cli.mjs";
import { magpieCli as nativeMagpieCli } from "../lib/native-signin.mjs";

const neverExists = () => false;

test("native-signin re-exports the shared magpieCli resolver", () => {
  expect(nativeMagpieCli).toBe(magpieCli);
});

test("explicit MAGPIE_CLI path wins and is trimmed", () => {
  expect(
    resolveMagpieCli(
      { MAGPIE_CLI: "  /opt/custom/magpie  ", PATH: "/usr/bin" },
      { platform: "linux", existsSync: () => true },
    ),
  ).toBe("/opt/custom/magpie");
});

test("boolean MAGPIE_CLI flags and blank values are ignored and fall through to probing", () => {
  for (const raw of ["", "   ", "1", "0", "true", "false", "TRUE", "False", " 1 ", "  true  "]) {
    const resolved = resolveMagpieCli(
      { MAGPIE_CLI: raw, PATH: "/custom/bin" },
      {
        platform: "linux",
        homedir: () => "/home/alice",
        existsSync: (p) => p === "/custom/bin/magpie",
      },
    );
    expect(resolved).toBe("/custom/bin/magpie");
  }

  // Even when nothing exists on disk, boolean flags must never be returned as the binary.
  for (const raw of ["1", "0", "true", "false"]) {
    expect(resolveMagpieCli({ MAGPIE_CLI: raw }, { platform: "linux", homedir: () => "/home/alice", existsSync: neverExists })).toBe("magpie");
    expect(resolveMagpieCli({ MAGPIE_CLI: raw }, { platform: "win32", existsSync: neverExists })).toBe("magpie.exe");
  }
});

test("PATH entries are searched in order before OS-specific fallbacks", () => {
  const probed = [];
  const resolved = resolveMagpieCli(
    { PATH: "/first/bin:/second/bin" },
    {
      platform: "darwin",
      homedir: () => "/Users/alice",
      existsSync: (p) => {
        probed.push(p);
        return p === "/second/bin/magpie" || p === "/Applications/magpie.app/Contents/MacOS/magpie";
      },
    },
  );
  expect(resolved).toBe("/second/bin/magpie");
  expect(probed).toEqual(["/first/bin/magpie", "/second/bin/magpie"]);
});

test("injected pathEntries overrides env.PATH", () => {
  const resolved = resolveMagpieCli(
    { PATH: "/ignored/bin" },
    {
      platform: "linux",
      homedir: () => "/home/alice",
      pathEntries: ["/injected/bin"],
      existsSync: (p) => p === "/injected/bin/magpie",
    },
  );
  expect(resolved).toBe("/injected/bin/magpie");
});

test("macOS probes /Applications, ~/Applications, then ~/.local/bin in order", () => {
  const order = [];
  expect(
    resolveMagpieCli(
      { MAGPIE_CLI: "1" },
      {
        platform: "darwin",
        homedir: () => "/Users/alice",
        existsSync: (p) => {
          order.push(p);
          return false;
        },
      },
    ),
  ).toBe("magpie");
  expect(order).toEqual([
    "/Applications/magpie.app/Contents/MacOS/magpie",
    "/Users/alice/Applications/magpie.app/Contents/MacOS/magpie",
    "/Users/alice/.local/bin/magpie",
  ]);

  expect(
    resolveMagpieCli(
      {},
      {
        platform: "darwin",
        homedir: () => "/Users/alice",
        existsSync: (p) =>
          p === "/Applications/magpie.app/Contents/MacOS/magpie" ||
          p === "/Users/alice/Applications/magpie.app/Contents/MacOS/magpie",
      },
    ),
  ).toBe("/Applications/magpie.app/Contents/MacOS/magpie");

  expect(
    resolveMagpieCli(
      {},
      {
        platform: "darwin",
        homedir: () => "/Users/alice",
        existsSync: (p) => p === "/Users/alice/Applications/magpie.app/Contents/MacOS/magpie",
      },
    ),
  ).toBe("/Users/alice/Applications/magpie.app/Contents/MacOS/magpie");

  expect(
    resolveMagpieCli(
      {},
      {
        platform: "darwin",
        homedir: () => "/Users/alice",
        existsSync: (p) => p === "/Users/alice/.local/bin/magpie",
      },
    ),
  ).toBe("/Users/alice/.local/bin/magpie");
});

test("Windows prefers magpie.com over magpie.exe in PATH and %LOCALAPPDATA%\\Programs\\magpie", () => {
  const localAppData = "C:\\Users\\Alice\\AppData\\Local";
  const probed = [];
  const resolved = resolveMagpieCli(
    {
      MAGPIE_CLI: "1",
      Path: '"C:\\Tools\\Bin";C:\\Empty',
      LocalAppData: localAppData,
    },
    {
      platform: "win32",
      existsSync: (p) => {
        probed.push(p);
        return false;
      },
    },
  );
  expect(resolved).toBe("magpie.exe");
  expect(probed).toEqual([
    "C:\\Tools\\Bin\\magpie.com",
    "C:\\Tools\\Bin\\magpie.exe",
    "C:\\Empty\\magpie.com",
    "C:\\Empty\\magpie.exe",
    "C:\\Users\\Alice\\AppData\\Local\\Programs\\magpie\\magpie.com",
    "C:\\Users\\Alice\\AppData\\Local\\Programs\\magpie\\magpie.exe",
  ]);

  // When both magpie.com and magpie.exe exist in %LOCALAPPDATA%\Programs\magpie, magpie.com wins.
  expect(
    resolveMagpieCli(
      { LOCALAPPDATA: localAppData },
      {
        platform: "win32",
        existsSync: (p) =>
          p === "C:\\Users\\Alice\\AppData\\Local\\Programs\\magpie\\magpie.com" ||
          p === "C:\\Users\\Alice\\AppData\\Local\\Programs\\magpie\\magpie.exe",
      },
    ),
  ).toBe("C:\\Users\\Alice\\AppData\\Local\\Programs\\magpie\\magpie.com");

  // When only magpie.exe exists, magpie.exe is returned.
  expect(
    resolveMagpieCli(
      { LOCALAPPDATA: localAppData },
      {
        platform: "win32",
        existsSync: (p) => p === "C:\\Users\\Alice\\AppData\\Local\\Programs\\magpie\\magpie.exe",
      },
    ),
  ).toBe("C:\\Users\\Alice\\AppData\\Local\\Programs\\magpie\\magpie.exe");

  // PATH entry magpie.com wins over magpie.exe in the same directory.
  expect(
    resolveMagpieCli(
      { PATH: "C:\\Custom\\Magpie" },
      {
        platform: "win32",
        existsSync: (p) =>
          p === "C:\\Custom\\Magpie\\magpie.com" || p === "C:\\Custom\\Magpie\\magpie.exe",
      },
    ),
  ).toBe("C:\\Custom\\Magpie\\magpie.com");
});

test("Linux probes ~/.local/bin/magpie before /usr/local/bin/magpie", () => {
  const probed = [];
  expect(
    resolveMagpieCli(
      {},
      {
        platform: "linux",
        homedir: () => "/home/alice",
        existsSync: (p) => {
          probed.push(p);
          return false;
        },
      },
    ),
  ).toBe("magpie");
  expect(probed).toEqual(["/home/alice/.local/bin/magpie", "/usr/local/bin/magpie"]);

  expect(
    resolveMagpieCli(
      { HOME: "/home/bob" },
      {
        platform: "linux",
        existsSync: (p) => p === "/home/bob/.local/bin/magpie" || p === "/usr/local/bin/magpie",
      },
    ),
  ).toBe("/home/bob/.local/bin/magpie");

  expect(
    resolveMagpieCli(
      { HOME: "/home/bob" },
      {
        platform: "linux",
        existsSync: (p) => p === "/usr/local/bin/magpie",
      },
    ),
  ).toBe("/usr/local/bin/magpie");
});

test("probe errors on individual candidates are ignored while continuing fallback search", () => {
  const resolved = resolveMagpieCli(
    { PATH: "/restricted:/ok" },
    {
      platform: "linux",
      homedir: () => "/home/alice",
      existsSync: (p) => {
        if (p.startsWith("/restricted")) throw Object.assign(new Error("EACCES"), { code: "EACCES" });
        return p === "/ok/magpie";
      },
    },
  );
  expect(resolved).toBe("/ok/magpie");
});

test("real filesystem probing ignores directories named like the binary and picks the real file", () => {
  const root = mkdtempSync(join(tmpdir(), "cl-magpie-cli-"));
  try {
    const dirWithFolder = join(root, "first");
    const dirWithFile = join(root, "second");
    const binaryName = process.platform === "win32" ? "magpie.com" : "magpie";
    mkdirSync(join(dirWithFolder, binaryName), { recursive: true });
    mkdirSync(dirWithFile, { recursive: true });
    const realFile = join(dirWithFile, binaryName);
    writeFileSync(realFile, "");

    const delimiter = process.platform === "win32" ? ";" : ":";
    const resolved = magpieCli({
      MAGPIE_CLI: "1",
      PATH: `${dirWithFolder}${delimiter}${dirWithFile}`,
    });
    expect(resolved).toBe(realFile);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
