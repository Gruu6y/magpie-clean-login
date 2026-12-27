// Multi-instance noVNC viewer service for the CloakBrowser engine, adapted
// from the magpie-cloakbrowser-vnc plugin (MIT, see
// ui/cloakbrowser-vnc/THIRD-PARTY-NOTICES.md). Unlike the plugin's single
// controller, this service addresses browsers per instance id
// (`/vnc/<id>/`, `/api/<id>/state`, ...) and asks the registry for live VNC
// endpoints instead of holding one session.
import { createServer, get as httpGet } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { WebSocket, WebSocketServer } from "ws";

const require = createRequire(import.meta.url);
const SERVICE_ID = "magpie-clean-login-cloakbrowser";
const TOKEN_HEADER = "x-cloak-token";
const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

export async function resolveNovncDir() {
  const entry = require.resolve("@novnc/novnc");
  return path.resolve(path.dirname(entry), "..");
}

function tokenOK(got, want) {
  if (typeof got !== "string" || got.length !== want.length) return false;
  const a = Buffer.from(got);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

function headers(port, extra = {}) {
  return {
    "cache-control": "no-store",
    "cross-origin-resource-policy": "cross-origin",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    ...extra,
  };
}

function text(response, port, status, body, extra) {
  response.writeHead(
    status,
    headers(port, { "content-type": "text/plain; charset=utf-8", ...extra }),
  );
  response.end(body);
}

function json(response, port, status, value) {
  response.writeHead(
    status,
    headers(port, { "content-type": "application/json; charset=utf-8" }),
  );
  response.end(JSON.stringify(value));
}

function inside(root, relative) {
  const full = path.resolve(root, relative);
  const prefix = path.resolve(root) + path.sep;
  return full.startsWith(prefix) ? full : null;
}

function bridgeTCPSocket(ws, target) {
  const vnc = net.createConnection({ host: target.host, port: target.port });
  let connected = false;
  const pending = [];
  ws.on("message", (data, isBinary) => {
    if (!isBinary) return;
    const frame = Buffer.from(data);
    if (connected) vnc.write(frame);
    else pending.push(frame);
  });
  vnc.on("connect", () => {
    connected = true;
    for (const frame of pending.splice(0)) vnc.write(frame);
  });
  vnc.on("data", (frame) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(frame, { binary: true });
  });
  vnc.on("close", () => {
    if (ws.readyState === WebSocket.OPEN) ws.close(1011, "VNC stream closed");
  });
  vnc.on("error", () => {
    if (ws.readyState === WebSocket.OPEN) ws.close(1011, "VNC unavailable");
  });
  ws.on("close", () => vnc.destroy());
  ws.on("error", () => vnc.destroy());
}

// registry: { list(): [{id, label}], vncTarget(id): {host, port} | null,
//             state(id): object, close(id): Promise }
export async function startCloakViewerService({
  port = 0,
  registry,
  viewerDir,
  novncDir,
  token = randomBytes(32).toString("hex"),
} = {}) {
  if (!registry) throw new Error("registry is required");
  if (!viewerDir) throw new Error("viewerDir is required");
  const noVncRoot = novncDir || (await resolveNovncDir());
  const template = await readFile(path.join(viewerDir, "viewer.html"), "utf8");
  const wss = new WebSocketServer({ noServer: true, maxPayload: 0 });

  const server = createServer(async (request, response) => {
    const url = new URL(request.url || "/", `http://${request.headers.host}`);
    const match =
      url.pathname.match(/^\/api\/instances\/?$/) ||
      url.pathname.match(/^\/(?:vnc|api)\/([^/]+)(?:\/(.*))?$/);
    const id = match?.[1] ? decodeURIComponent(match[1]) : "";
    const rest = match?.[2] ?? (url.pathname.match(/^\/api\/instances\/?$/) ? "instances" : "");

    if (
      (request.method === "GET" || request.method === "HEAD") &&
      !rest &&
      !url.pathname.startsWith("/api/")
    ) {
      const html = template
        .replaceAll("__CLOAK_TOKEN__", token)
        .replaceAll("__BROWSER_VERSION__", "cloakbrowser")
        .replaceAll("__TIMEOUT_MINUTES__", "0");
      response.writeHead(
        200,
        headers(port, { "content-type": "text/html; charset=utf-8" }),
      );
      response.end(request.method === "HEAD" ? undefined : html);
      return;
    }

    if ((request.method === "GET" || request.method === "HEAD") && rest) {
      const file =
        rest === "viewer.js" || rest === "poll-state.js" || rest === "style.css"
          ? inside(viewerDir, rest)
          : null;
      if (file) {
        try {
          const body = await readFile(file);
          response.writeHead(
            200,
            headers(port, {
              "content-type": CONTENT_TYPES[path.extname(file)] || "application/octet-stream",
              "cache-control": "no-cache",
            }),
          );
          response.end(request.method === "HEAD" ? undefined : body);
          return;
        } catch {
          // Fall through to 404.
        }
      } else if (rest.startsWith("core/") || rest.startsWith("vendor/")) {
        try {
          const body = await readFile(path.join(noVncRoot, rest));
          response.writeHead(
            200,
            headers(port, {
              "content-type": CONTENT_TYPES[path.extname(rest)] || "application/octet-stream",
              "cache-control": "no-cache",
            }),
          );
          response.end(body);
          return;
        } catch {
          // Fall through to 404.
        }
      }
    }

    if (url.pathname.startsWith("/api/")) {
      if (!tokenOK(request.headers[TOKEN_HEADER], token)) {
        text(response, port, 403, "Forbidden");
        return;
      }
      if (request.method === "GET" && rest === "state") {
        json(response, port, 200, registry.state(id));
        return;
      }
      if (request.method === "POST" && rest === "close") {
        await registry.close(id);
        json(response, port, 200, { ok: true });
        return;
      }
      if (request.method === "GET" && !id && rest === "instances") {
        json(response, port, 200, registry.list());
        return;
      }
      text(response, port, 404, "Not found");
      return;
    }

    text(response, port, 404, "Not found");
  });

  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
    const match = url.pathname.match(/^\/vnc\/([^/]+)\/websockify$/);
    const id = match?.[1] ? decodeURIComponent(match[1]) : "";
    const valid =
      id &&
      tokenOK(url.searchParams.get("token"), token) &&
      Boolean(registry.vncTarget(id));
    if (!valid) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      bridgeTCPSocket(ws, registry.vncTarget(id));
    });
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  const boundPort = server.address().port;

  return {
    port: boundPort,
    token,
    url: `http://127.0.0.1:${boundPort}/`,
    instanceUrl(id) {
      return `http://127.0.0.1:${boundPort}/vnc/${encodeURIComponent(id)}/`;
    },
    async close() {
      for (const client of wss.clients) client.terminate();
      await new Promise((resolve) => server.close(resolve));
      await new Promise((resolve) => wss.close(() => resolve()));
    },
  };
}
