// Shared X11 helpers for the CloakBrowser engine.
import { existsSync } from "node:fs";

// Resolve a free X display the same way the runtime does, so a test or
// supervisor can ask without racing the launcher.
export function displayInUse(display) {
  return existsSync(`/tmp/.X11-unix/X${display}`);
}

// The child processes need a bare environment; camoufox-era fontconfig
// overrides from the host must not leak into Chromium.
export function x11Env(env = process.env) {
  const clean = { ...env };
  delete clean.FONTCONFIG_PATH;
  delete clean.FONTCONFIG_FILE;
  return clean;
}
