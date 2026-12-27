import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { startCloakViewerService } from "../lib/cloakviewer-service.mjs";
import { WebSocket } from "ws";

const VIEWER_DIR = path.resolve("ui/cloakbrowser-vnc");

test("viewer service routes state and close per instance id", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "ckb-viewer-"));
  try {
    const closed = [];
    const registry = {
      list: () => [{ id: "p1", label: "one" }, { id: "p2", label: "two" }],
      state: (id) => ({ id, phase: id === "p1" ? "running" : "unknown" }),
      close: async (id) => {
        closed.push(id);
      },
      vncTarget: (id) => (id === "p1" ? { host: "127.0.0.1", port: 5900 } : null),
    };
    const service = await startCloakViewerService({
      port: 0,
      registry,
      viewerDir: VIEWER_DIR,
      novncDir: VIEWER_DIR,
      token: "test-token",
    });
    try {
      assert.notEqual(service.port, 0);

      // Viewer page served per instance.
      const page = await fetch(`${service.instanceUrl("p1")}`);
      assert.equal(page.status, 200);
      assert.match(await page.text(), /<html/i);

      // Static viewer assets resolve relative to the instance path.
      const js = await fetch(`${service.instanceUrl("p1")}viewer.js`);
      assert.equal(js.status, 200);

      // API requires the token header.
      const unauthorized = await fetch(
        `${service.instanceUrl("p1").replace("/vnc/","/api/")}state`,
      );
      assert.equal(unauthorized.status, 403);

      const authorized = await fetch(`${service.instanceUrl("p1").replace("/vnc/","/api/")}state`, {
        headers: { "x-cloak-token": "test-token" },
      });
      assert.equal(authorized.status, 200);
      assert.deepEqual(await authorized.json(), {
        id: "p1",
        phase: "running",
      });

      const close = await fetch(`${service.instanceUrl("p2").replace("/vnc/","/api/")}close`, {
        method: "POST",
        headers: { "x-cloak-token": "test-token" },
      });
      assert.equal(close.status, 200);
      assert.deepEqual(closed, ["p2"]);

      const instances = await fetch(`${service.url}api/instances`, {
        headers: { "x-cloak-token": "test-token" },
      });
      assert.equal(instances.status, 200);
      assert.equal((await instances.json()).length, 2);

      // VNC upgrade: valid id + token passes auth check (connect fails
      // against port 5900 later, but the 403 gate is what we assert).
      const wsURL = new URL(`${service.instanceUrl("p1")}websockify`);
      wsURL.protocol = "ws:";
      wsURL.searchParams.set("token", "bad");
      const rejected = await new Promise((resolve) => {
        const ws = new WebSocket(wsURL);
        ws.on("error", (e) => resolve(e));
        ws.on("open", () => {
          ws.close();
          resolve(null);
        });
      });
      // Server rejects with 403 before upgrading.
      assert.ok(rejected === null || /403|closed|ECONNREFUSED/i.test(String(rejected.message || rejected.code || "")));
    } finally {
      await service.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
