import assert from "node:assert/strict";
import { test } from "node:test";

import {
  browserArguments,
  proxyServerArgument,
} from "../lib/cloakbrowser-runtime.mjs";

const BASE = { profileDir: "/tmp/p", debugPort: 9222 };

test("proxyServerArgument accepts strings and { server } records only", () => {
  assert.equal(proxyServerArgument("http://1.2.3.4:8080"), "http://1.2.3.4:8080");
  assert.equal(
    proxyServerArgument({ server: "socks5://[::1]:1080" }),
    "socks5://[::1]:1080",
  );
  // Field-form records carry no server authority; the caller must normalize.
  assert.equal(proxyServerArgument({ host: "p", port: 1 }), "");
  assert.equal(proxyServerArgument(null), "");
});

test("browserArguments: per-instance proxy wins over the global env", () => {
  const args = browserArguments(
    { ...BASE, proxy: { server: "http://10.0.0.1:3128" } },
    { MAGPIE_CLOAKBROWSER_PROXY: "http://global:1" },
  );
  const proxies = args.filter((a) => a.startsWith("--proxy-server="));
  assert.deepEqual(proxies, ["--proxy-server=http://10.0.0.1:3128"]);
});

test("browserArguments: falls back to MAGPIE_CLOAKBROWSER_PROXY", () => {
  const args = browserArguments(BASE, { MAGPIE_CLOAKBROWSER_PROXY: "http://global:1" });
  assert.ok(args.includes("--proxy-server=http://global:1"));
});

test("browserArguments: no proxy flag when nothing is configured", () => {
  const args = browserArguments(BASE, {});
  assert.equal(args.some((a) => a.startsWith("--proxy-server=")), false);
});

test("browserArguments: headless emits --headless=new", () => {
  assert.ok(browserArguments({ ...BASE, headless: true }, {}).includes("--headless=new"));
  assert.ok(!browserArguments({ ...BASE, headless: false }, {}).includes("--headless=new"));
});
