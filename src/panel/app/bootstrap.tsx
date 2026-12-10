import { applyDocumentTheme } from "@modelcontextprotocol/ext-apps";
import { createRoot } from "react-dom/client";

import { ConsoleTransport } from "../transports/console.ts";
import { HostTransport } from "../transports/host.ts";
import { applyBodyLayout, AppShell } from "./app-shell.tsx";
import { detectEnvironment, type Environment } from "./environment.ts";
import { ControllerContext } from "./state/controller-context.tsx";
import { Controller } from "./state/controller.ts";
import {
  browserUiState,
  embeddedDevHostUiState,
  hostUiState,
} from "./view-state.ts";

function viewStateFor(environment: Environment) {
  if (environment.kind === "http") return browserUiState();

  if (environment.kind === "host") {
    return embeddedDevHostUiState() ?? hostUiState();
  }

  return undefined;
}

export function mount() {
  const environment = detectEnvironment();

  // Only a host supplies a theme; a standalone page follows the system setting.
  if (environment.kind === "http") {
    const scheme = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => applyDocumentTheme(scheme.matches ? "dark" : "light");
    apply();
    scheme.addEventListener("change", apply);
  }

  const transport =
    environment.kind === "http"
      ? new ConsoleTransport(environment.origin)
      : new HostTransport();

  const viewState = viewStateFor(environment);

  const controller = new Controller(transport, undefined, viewState);

  applyBodyLayout(controller.getSnapshot(), transport.embedded);
  const container = document.getElementById("root");
  if (!container) throw new Error("The panel page has no root element.");
  const root = createRoot(container);

  root.render(
    <ControllerContext.Provider value={controller}>
      <AppShell />
    </ControllerContext.Provider>,
  );

  if (environment.kind === "unsupported") controller.showHostRequired();
  else void controller.start();

  window.addEventListener(
    "pagehide",
    () => {
      viewState?.flush?.();
      controller.dispose();
      root.unmount();
    },
    { once: true },
  );
}
