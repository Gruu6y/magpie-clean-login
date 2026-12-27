// CloakBrowser engine: replaces the camoufox launch path behind
// MAGPIE_BROWSER_ENGINE=cloakbrowser. Each launch owns an isolated
// instance directory (user-data-dir, Xvfb, x11vnc) and attaches
// playwright-core to the browser over CDP, so the rest of the codebase
// keeps using the same { context, page, close } handle surface that the
// camoufox path produces.
import { mkdir } from "node:fs/promises";
import path from "node:path";

import {
  readInstanceState,
  startInstanceStack,
  stopInstanceState,
} from "./cloakbrowser-runtime.mjs";

let playwrightPromise = null;

async function loadPlaywright(deps) {
  if (deps.loadPlaywright) return deps.loadPlaywright();
  if (!playwrightPromise) {
    playwrightPromise = import("playwright-core").then((module) => module);
  }
  return playwrightPromise;
}

export function cloakBrowserEngineEnabled(env = process.env) {
  return String(env.MAGPIE_BROWSER_ENGINE || "").trim().toLowerCase() === "cloakbrowser";
}

// Instance directories live under the same profile the camoufox path would
// have used: <profileDir>.cloak/<purpose-slug>/ keeps each purpose's
// fingerprint stack separate while staying inside the caller's sandbox.
export function instanceDirFor(profileDir, purpose = "signin") {
  return path.join(`${profileDir}.cloak`, purpose === "account" ? "account" : "signin");
}

export async function openCloakBrowser({
  browserBinary,
  url,
  profileDir,
  purpose = "signin",
  headless = false,
  navTimeoutMs = 60_000,
  width = 1280,
  height = 720,
  // Either a `scheme://host:port` string or a Playwright-shaped
  // `{ server, username?, password? }` record; the runtime only forwards the
  // server address to --proxy-server.
  proxy,
  env = process.env,
  deps = {},
} = {}) {
  if (!browserBinary) {
    const error = new Error("CloakBrowser binary is not configured");
    error.code = "executable_missing";
    throw error;
  }
  if (!profileDir) {
    const error = new Error("The account has no browser profile directory.");
    error.code = "profile_missing";
    throw error;
  }
  const instanceDir = instanceDirFor(profileDir, purpose);
  await mkdir(instanceDir, { recursive: true, mode: 0o700 });
  const startStack = deps.startInstanceStack ?? startInstanceStack;
  const state = await startStack({
    instanceDir,
    browserBinary,
    width,
    height,
    proxy,
    headless,
    env,
  });

  const { chromium } = await loadPlaywright(deps);
  const browser = await chromium.connectOverCDP(
    `http://127.0.0.1:${state.debugPort}`,
    { timeout: 30_000 },
  );
  const context =
    browser.contexts?.()[0] ??
    (await browser.newContext({ viewport: null }));
  let page = context.pages?.[0] ?? null;
  if (!page) {
    page = await context.newPage();
  }

  // Navigation mirrors the camoufox path: a slow page is a warning, not a
  // failed launch.
  let navigationError = null;
  if (url && url !== "about:blank") {
    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: navTimeoutMs });
    } catch (error) {
      navigationError = new Error(
        `The browser is open, but the page did not finish loading within ${Math.ceil(navTimeoutMs / 1000)} seconds.`,
      );
      navigationError.detail = String(error?.message ?? error);
    }
  }

  let closed = false;
  return {
    context,
    page,
    navigationError,
    instance: {
      debugPort: state.debugPort,
      vncPort: state.vncPort,
      instanceDir,
    },
    close: async () => {
      if (closed) return;
      closed = true;
      try {
        await browser.close();
      } catch {
        // The browser may already be gone.
      } finally {
        await stopInstanceState(instanceDir);
      }
    },
  };
}

export const _internal = { loadPlaywright };
