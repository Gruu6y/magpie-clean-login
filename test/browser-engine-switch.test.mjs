import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openSignInBrowser } from "../lib/browser-launcher.mjs";

test("MAGPIE_BROWSER_ENGINE=cloakbrowser routes the launch through CDP", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "ckb-switch-"));
  try {
    const endpoints = [];
    const stopped = [];
    const context = { pages: [{ url: () => "about:blank", goto: async () => {} }] };
    const browser = {
      contexts: () => [context],
      close: async () => {
        browser.closed = true;
      },
    };
    const deps = {
      loadPlaywright: () => ({
        chromium: {
          connectOverCDP: async (endpoint) => {
            endpoints.push(endpoint);
            return browser;
          },
        },
      }),
      // The real stack spawns Xvfb/x11vnc/chrome; fake it so the test only
      // exercises the switch and the CDP attach contract.
      startInstanceStack: async ({ instanceDir }) => ({
        debugPort: 9222,
        vncPort: 5900,
        instanceDir,
        chromePid: 4321,
        xvfbPid: 4322,
        vncPid: 4323,
      }),
    };
    const saved = process.env.MAGPIE_BROWSER_ENGINE;
    process.env.MAGPIE_BROWSER_ENGINE = "cloakbrowser";
    process.env.MAGPIE_CLOAKBROWSER_BINARY = "/bin/true";
    try {
      const handle = await openSignInBrowser({
        url: "about:blank",
        profileDir: path.join(root, "profile"),
        purpose: "signin",
        deps,
      });
      assert.equal(endpoints.length, 1);
      assert.match(endpoints[0], /^http:\/\/127\.0\.0\.1:9222$/);
      assert.ok(handle.context);
      await handle.close();
      assert.equal(browser.closed, true);
      assert.equal(stopped.length, 0);
    } finally {
      if (saved === undefined) delete process.env.MAGPIE_BROWSER_ENGINE;
      else process.env.MAGPIE_BROWSER_ENGINE = saved;
      delete process.env.MAGPIE_CLOAKBROWSER_BINARY;
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
