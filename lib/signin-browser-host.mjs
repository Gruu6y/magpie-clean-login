// The isolated login browser's host process.
//
// It is forked by `launchSignInBrowser` and reads its JSON payload from
// stdin. It imports camoufox, opens the persistent profile and the
// sign-in URL, tells the parent it is ready, and then stays alive holding the
// browser until the parent asks it to close. Everything that imports the
// browser stack lives here, not in the service process.
//
// Lifecycle handlers (`disconnect` and `close`) are registered before launch so
// a parent death mid-launch never strands a Camoufox process or leaves a
// persistent Firefox profile lock behind.

import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { navigationWarning, openSignInBrowser } from "./browser-launcher.mjs";

// The launch input arrives on stdin, not as a file path: it can carry a proxy
// credential, and a credential never belongs in a file inside the profile
// directory. The parent ends the stream after one JSON line.
async function readPayload(stdin = process.stdin) {
  const chunks = [];
  for await (const chunk of stdin) chunks.push(chunk);
  const line = Buffer.concat(chunks).toString("utf8");
  return JSON.parse(line.trim() || "{}");
}

function defaultSend(proc, message) {
  if (typeof proc?.send !== "function") return Promise.resolve();
  return new Promise((resolveSend) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveSend();
    };
    const timer = setTimeout(finish, 250);
    timer.unref?.();
    try {
      const sent = proc.send(message, finish);
      if (sent === false) finish();
    } catch {
      // The parent is gone; the process is about to exit anyway.
      finish();
    }
  });
}

function isDirectEntry(metaUrl, argv1 = process.argv[1]) {
  if (!argv1) return false;
  const selfPath = resolve(fileURLToPath(metaUrl));
  const entryPath = resolve(argv1);
  return process.platform === "win32"
    ? selfPath.toLowerCase() === entryPath.toLowerCase()
    : selfPath === entryPath;
}

export async function runSignInHost({
  proc = process,
  readPayload: readInput = () => readPayload(proc.stdin),
  openBrowser = openSignInBrowser,
  send: sendFn,
  exit = (code) => proc.exit(code),
} = {}) {
  const send = sendFn ?? ((message) => defaultSend(proc, message));
  let handle = null;
  let launching = false;
  let closeRequested = false;
  let shutdownPromise = null;
  let exited = false;

  const finishExit = (code) => {
    if (exited) return;
    exited = true;
    exit(code);
  };

  const shutdown = (code = 0) => {
    closeRequested = true;
    if (!handle) {
      if (!launching) finishExit(code);
      return Promise.resolve();
    }
    if (!shutdownPromise) {
      shutdownPromise = (async () => {
        try {
          await handle.close?.();
        } catch {
          // Best-effort cleanup on exit.
        }
        finishExit(code);
      })();
    }
    return shutdownPromise;
  };

  // A persistent Firefox profile holds a lock while the window is open; a
  // forced exit leaves it behind, so register shutdown BEFORE launching
  // Camoufox so parent death mid-launch still cleans up cleanly.
  proc.on("message", (message) => {
    if (message?.type === "close") void shutdown(0);
  });
  proc.on("disconnect", () => {
    void shutdown(0);
  });

  if (typeof proc.send === "function" && proc.connected === false) {
    await shutdown(0);
    return;
  }

  try {
    const payload = await readInput();
    if (closeRequested) {
      await shutdown(0);
      return;
    }
    launching = true;
    handle = await openBrowser(payload);
    launching = false;
  } catch (error) {
    launching = false;
    if (closeRequested) {
      finishExit(0);
      return;
    }
    await send({
      type: "error",
      code: typeof error?.code === "string" ? error.code : "launch_failed",
      status: Number.isFinite(error?.status) ? error.status : 502,
      message: String(error?.message ?? error),
    });
    proc.exitCode = 1;
    finishExit(1);
    return;
  }

  if (closeRequested) {
    await shutdown(0);
    return;
  }

  handle.context?.on?.("close", () => {
    if (!shutdownPromise) finishExit(0);
  });

  const warning = navigationWarning(handle?.navigationError);
  await send({ type: "ready", pid: proc.pid, ...(warning ? { warning } : {}) });
  if (closeRequested) {
    await shutdown(0);
  }
}

if (import.meta.main || isDirectEntry(import.meta.url)) {
  runSignInHost();
}
