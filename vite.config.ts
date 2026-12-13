// Development server for the panel UI: React Fast Refresh inside a mock MCP
// Apps host (dev/panel/host/). Production bundles still come from scripts/build-panel.mjs.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import { claudePreview } from "./dev/claude-code/dev-host.ts";
import {
  DEV_HOST,
  DEV_HOST_CHECKOUT_HEADER,
  devHostCheckout,
} from "./dev/panel/dev-host.ts";
import { fixtureServicePlugin } from "./dev/panel/fixture-service/plugin.ts";
import {
  dataDirectory,
  setting,
} from "./src/core/service/platform/service/environment.ts";

const root = import.meta.dirname;
// Same optional .env as npm run dev/start; shell variables take precedence.
if (existsSync(join(root, ".env"))) process.loadEnvFile(join(root, ".env"));

// Mirrors connectService(), except PORT: in this process it is the dev host's
// own port, which launchers set. The origin is read at startup (restart Vite
// if the service moves); the token is read per request.
function serviceOrigin() {
  const configured = setting("URL") ?? setting("ORIGIN");

  if (configured) return configured;

  try {
    return JSON.parse(
      readFileSync(join(dataDirectory(), "service.json"), "utf8"),
    ).origin as string;
  } catch {}

  return "http://127.0.0.1:17317";
}

function serviceToken() {
  try {
    return (
      setting("TOKEN") ??
      readFileSync(join(dataDirectory(), "admin-token"), "utf8").trim()
    );
  } catch {
    return undefined;
  }
}

export default defineConfig({
  root: "dev/panel/host",
  plugins: [react(), fixtureServicePlugin(), claudePreview()],
  define: {
    // Codex sends sandboxCwd as a file URI; plain paths are ignored.
    __DEV_HOST_CWD__: JSON.stringify(pathToFileURL(root).href),
  },
  server: {
    ...DEV_HOST,
    strictPort: true,
    headers: { [DEV_HOST_CHECKOUT_HEADER]: devHostCheckout(root) },
    fs: { allow: [root] },
    proxy: {
      // The mock host talks MCP to the real service, as Codex does. The admin
      // token is added here so it never reaches the browser.
      "/service": {
        target: serviceOrigin(),
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/service/, ""),
        configure: (proxy) =>
          proxy.on("proxyReq", (request) => {
            // The service only accepts its own origin; this request is server-side.
            request.removeHeader("origin");
            request.removeHeader("referer");
            const token = serviceToken();
            if (token) request.setHeader("Authorization", `Bearer ${token}`);
          }),
      },
    },
  },
});
