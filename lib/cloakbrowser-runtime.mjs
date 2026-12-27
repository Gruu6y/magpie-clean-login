// Per-profile CloakBrowser runtime: one Xvfb + openbox + x11vnc +
// CloakBrowser (Chromium) stack per profile directory. Adapted from the
// magpie-cloakbrowser-vnc plugin's local runtime, with the single
// runtime.json replaced by one state file per instance directory so
// multiple browsers can run side by side.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import {
  mkdir,
  open,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { x11Env } from "./cloakbrowser-env.mjs";

const PROCESS_STOP_TIMEOUT_MS = 5_000;
const STATE_FILE = "runtime.json";

export function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function socketAddress(host, port) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error(`Timed out connecting to ${host}:${port}`));
    }, 500);
    socket.once("connect", () => {
      clearTimeout(timer);
      socket.destroy();
      resolve();
    });
    socket.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

export async function waitFor(test, timeoutMs, message) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() <= deadline) {
    try {
      const value = await test();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await delay(150);
  }
  throw new Error(
    `${message}${lastError instanceof Error ? `: ${lastError.message}` : ""}`,
  );
}

export async function freeTCPPort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function freeDisplay() {
  for (let display = 90; display < 160; display++) {
    if (!existsSync(`/tmp/.X11-unix/X${display}`)) return display;
  }
  throw new Error("No free X display found for CloakBrowser");
}

async function writeState(instanceDir, state) {
  const target = path.join(instanceDir, STATE_FILE);
  const temporary = `${target}.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`;
  await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  await rename(temporary, target);
}

async function readState(instanceDir) {
  try {
    return JSON.parse(await readFile(path.join(instanceDir, STATE_FILE), "utf8"));
  } catch {
    return null;
  }
}

export async function startProcess(command, args, { env, logFile }) {
  await mkdir(path.dirname(logFile), { recursive: true, mode: 0o700 });
  const log = await open(logFile, "a", 0o600);
  let child;
  try {
    child = spawn(command, args, {
      detached: true,
      env,
      stdio: ["ignore", log.fd, log.fd],
    });
  } finally {
    void log.close();
  }
  await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("spawn", resolve);
  });
  child.unref();
  return child.pid;
}

export function terminateGroup(pid, signal) {
  if (!processAlive(pid)) return;
  try {
    process.kill(-pid, signal);
  } catch {
    try {
      process.kill(pid, signal);
    } catch {
      // The process exited between the liveness check and the signal.
    }
  }
}

export async function stopInstanceProcesses(instanceDir) {
  const state = await readState(instanceDir);
  if (!state) return;
  const pids = [
    state.chromePid,
    state.openboxPid,
    state.vncPid,
    state.xvfbPid,
  ].filter(Number.isInteger);
  for (const pid of pids) terminateGroup(pid, "SIGTERM");
  const deadline = Date.now() + PROCESS_STOP_TIMEOUT_MS;
  while (Date.now() < deadline && pids.some(processAlive)) await delay(100);
  for (const pid of pids) terminateGroup(pid, "SIGKILL");
  await rm(path.join(instanceDir, STATE_FILE), { force: true });
}

// Chromium's --proxy-server takes a bare `scheme://host:port` authority; the
// proxy credential cannot ride on the URL there. It is exported so the
// engine can pair the address with a local bridge or auth header when the
// caller supplies one.
export function proxyServerArgument(proxy) {
  if (!proxy) return "";
  if (typeof proxy === "string") return proxy;
  const server = typeof proxy.server === "string" ? proxy.server.trim() : "";
  return server;
}

// CloakBrowser is a fingerprinting Chromium build; the --fingerprint-* flags
// reproduce the camoufox identity controls (platform, screen, locale, tz).
// Proxy precedence: per-instance `instance.proxy` first, then the global
// MAGPIE_CLOAKBROWSER_PROXY. `headless` maps to Chromium's `--headless=new`.
export function browserArguments(instance, env) {
  const proxy = instance.proxy || env.MAGPIE_CLOAKBROWSER_PROXY || "";
  const proxyAddress = proxyServerArgument(
    typeof proxy === "string" || (proxy && typeof proxy === "object") ? proxy : null,
  );
  const width = instance.width || 1280;
  const height = instance.height || 720;
  const args = [
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--disable-gpu",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-default-apps",
    "--disable-extensions",
    "--disable-infobars",
    "--no-first-run",
    "--no-default-browser-check",
    "--password-store=basic",
    "--use-mock-keychain",
    `--window-size=${width},${height}`,
    `--user-data-dir=${instance.profileDir}`,
    "--remote-debugging-address=127.0.0.1",
    `--remote-debugging-port=${instance.debugPort}`,
    "--ozone-platform=x11",
    "--fingerprint-platform=windows",
    `--fingerprint-screen-width=${width}`,
    `--fingerprint-screen-height=${height}`,
    `--lang=${env.MAGPIE_CLOAKBROWSER_LOCALE || "zh_CN"}`,
    "--fingerprint-locale=zh_CN",
    "--fingerprint-timezone=Asia/Shanghai",
    "--test-type",
    "about:blank",
  ];
  if (instance.headless) args.unshift("--headless=new");
  if (proxyAddress) args.unshift(`--proxy-server=${proxyAddress}`);
  return args;
}

// Launch (or reuse) the per-instance process stack. `instanceDir` owns the
// state file, the user-data-dir and the logs, so each profile is fully
// isolated and restartable.
export async function startInstanceStack({
  instanceDir,
  browserBinary,
  width = 1280,
  height = 720,
  proxy = "",
  headless = false,
  env = process.env,
  logDir,
}) {
  await mkdir(instanceDir, { recursive: true, mode: 0o700 });
  if (logDir) await mkdir(logDir, { recursive: true, mode: 0o700 });
  const logs = logDir || instanceDir;

  let state = await readState(instanceDir);
  let healthy = false;
  if (
    state &&
    processAlive(state.xvfbPid) &&
    processAlive(state.vncPid) &&
    processAlive(state.chromePid)
  ) {
    try {
      await waitFor(
        () => socketAddress("127.0.0.1", state.vncPort).then(() => true),
        3_000,
        "VNC port is not ready",
      );
      healthy = true;
    } catch {
      healthy = false;
    }
  }
  if (healthy) return state;

  await stopInstanceProcesses(instanceDir);
  const display = await freeDisplay();
  const vncPort = await freeTCPPort();
  const debugPort = await freeTCPPort();
  const profileDir = path.join(instanceDir, "profile");
  const processEnv = {
    ...env,
    ...x11Env(env),
    DISPLAY: `:${display}`,
    HOME: profileDir,
  };
  state = {
    version: 1,
    display,
    vncPort,
    debugPort,
    profileDir,
    width,
    height,
    proxy: proxy || "",
    headless: Boolean(headless),
    startedAt: new Date().toISOString(),
  };
  try {
    state.xvfbPid = await startProcess(
      "Xvfb",
      [`:${display}`, "-screen", "0", `${width}x${height}x24`, "-nolisten", "tcp", "-ac"],
      { env: processEnv, logFile: path.join(logs, "xvfb.log") },
    );
    await writeState(instanceDir, state);
    await waitFor(
      () => existsSync(`/tmp/.X11-unix/X${display}`),
      8_000,
      "Xvfb did not start",
    );
    state.openboxPid = await startProcess("openbox", [], {
      env: processEnv,
      logFile: path.join(logs, "openbox.log"),
    });
    await writeState(instanceDir, state);
    state.vncPid = await startProcess(
      "x11vnc",
      [
        "-display",
        `:${display}`,
        "-rfbport",
        String(vncPort),
        "-localhost",
        "-forever",
        "-shared",
        "-nopw",
        "-noxdamage",
      ],
      { env: processEnv, logFile: path.join(logs, "x11vnc.log") },
    );
    await writeState(instanceDir, state);
    await waitFor(
      () => socketAddress("127.0.0.1", vncPort).then(() => true),
      8_000,
      "x11vnc did not start",
    );
    state.chromePid = await startProcess(
      browserBinary,
      browserArguments(state, env),
      { env: processEnv, logFile: path.join(logs, "chromium.log") },
    );
    await writeState(instanceDir, state);
    await waitFor(
      async () => {
        const response = await fetch(
          `http://127.0.0.1:${debugPort}/json/version`,
          { signal: AbortSignal.timeout(5_000) },
        ).catch(() => null);
        return response?.ok;
      },
      30_000,
      "CloakBrowser CDP did not start",
    );
  } catch (error) {
    await stopInstanceProcesses(instanceDir);
    throw error;
  }
  return state;
}

export async function readInstanceState(instanceDir) {
  const state = await readState(instanceDir);
  if (!state) return null;
  if (
    !processAlive(state.xvfbPid) ||
    !processAlive(state.vncPid) ||
    !processAlive(state.chromePid)
  ) {
    return null;
  }
  return state;
}

export async function stopInstanceState(instanceDir) {
  await stopInstanceProcesses(instanceDir);
}
