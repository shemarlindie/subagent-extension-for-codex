import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import express from "express";

import type { DraftUpdate } from "../../../shared/tasks/conversation/drafts.ts";
import { SendRejectedError } from "../../../shared/tasks/conversation/send-errors.ts";
import { type Control } from "../../features/tasks/runtime/control.ts";
import {
  boundedDirectory,
  panelHost,
  requestHost,
  type HostAdapters,
} from "../host/host-adapter.ts";
import { logError, logEvent } from "../logging/logger.ts";
import {
  preloadPanelHtml,
  readPanelHtml,
  withPanelHost,
} from "../panel/panel-html.ts";
import {
  challengeHeader,
  healthProof,
  validChallenge,
} from "../service/health-proof.ts";
import { serviceIdentity } from "../service/identity.ts";
import { Auth } from "./auth.ts";
import { mcp } from "./mcp.ts";
import { authRejectionLogger, requestLogging } from "./request-logging.ts";
import { callTool } from "./tools.ts";

/**
 * The host directory a stdio proxy forwards. Malformed values are ignored.
 * Proxies from before the neutral name send only `X-Codex-Host-Directory` to
 * a service with the same API version. Drop it when the API version changes.
 */
function hostDirectory(headers: express.Request["headers"]) {
  const header =
    headers["x-host-directory"] ?? headers["x-codex-host-directory"];

  if (typeof header !== "string") return undefined;

  try {
    return boundedDirectory(decodeURIComponent(header));
  } catch {
    return undefined;
  }
}

export function application(
  c: Control,
  auth: Auth,
  hosts: HostAdapters,
  origin: string,
  htmlPath: string,
  nativeHtmlPath = htmlPath,
  additionalOrigins: string[] = [],
) {
  preloadPanelHtml(htmlPath);
  preloadPanelHtml(nativeHtmlPath);
  const app = express();
  const logAuthRejection = authRejectionLogger();
  const allowed = new Set([origin, ...additionalOrigins]);
  app.disable("x-powered-by");
  app.use(requestLogging);

  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    // A draining service is about to exit, so clients shouldn't reuse its connections.
    if (c.draining) res.setHeader("Connection", "close");
    const requestOrigin = req.headers.origin;

    if (requestOrigin && !allowed.has(requestOrigin)) {
      logAuthRejection(req, "origin_denied");
      res.status(403).json({ error: "Origin not permitted" });

      return;
    }

    if (requestOrigin) {
      res.setHeader("Access-Control-Allow-Origin", requestOrigin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Vary", "Origin");

      res.setHeader(
        "Access-Control-Allow-Headers",
        "Content-Type, Authorization, X-Subagent-Extension-For-Codex, X-Host, MCP-Protocol-Version, MCP-Session-Id, Mcp-Method, Mcp-Name",
      );

      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    }

    if (req.method === "OPTIONS") {
      res.sendStatus(204);

      return;
    }

    next();
  });

  app.use((req, res, next) => {
    if (app.locals.stopping && req.path !== "/health") {
      res.status(503).json({ error: "The service is stopping" });

      return;
    }

    if (app.locals.ready === false && req.path !== "/health") {
      res.status(503).json({ error: "Service recovery is still in progress" });

      return;
    }

    next();
  });

  // Use a LAN page's origin only when startup explicitly allowed its address.
  const consoleOrigin = (req: express.Request) => {
    const pageOrigin = `${req.protocol}://${req.get("host")}`;

    return allowed.has(pageOrigin) ? pageOrigin : origin;
  };

  const cookie = (res: express.Response, key: string, sessionOrigin: string) =>
    res.setHeader(
      "Set-Cookie",
      `ac_session=${key}; HttpOnly; Path=/; Max-Age=3600; SameSite=${sessionOrigin.startsWith("https:") ? "None; Secure" : "Strict"}`,
    );

  // The install root stays in service.json: /health may be reachable from the network.
  const { version, apiVersion, launcher } = serviceIdentity();

  app.get("/health", (req, res) => {
    const challenge = req.headers[challengeHeader];
    let status = "ok";

    if (app.locals.stopping) {
      status = "stopping";
    } else if (app.locals.ready === false) {
      status = "starting";
    } else if (c.draining) {
      status = "draining";
    }

    res
      .status(app.locals.ready === false || app.locals.stopping ? 503 : 200)
      .json({
        service: "subagent-extension-for-codex",
        status,
        version,
        apiVersion,
        launcher,
        providers: c.workers().map((w) => w.provider),
        ...(validChallenge(challenge)
          ? { proof: healthProof(auth.token, challenge) }
          : {}),
      });
  });

  app.get("/", async (req, res) => {
    const apiOrigin = consoleOrigin(req);

    // The page is self-contained. Worker Markdown can't load remote images,
    // which could carry data out in their URLs, and other sites can't frame it.
    res.setHeader(
      "Content-Security-Policy",
      `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'self' ${apiOrigin}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    );

    // A console link from a host's panel tool names the host in `?host=`.
    const host = panelHost(requestHost(hosts, req.query.host));

    res.type("html").send(
      // Inject the template's origin once; preserve the bundled runtime sentinel.
      withPanelHost(await readPanelHtml(htmlPath), host).replace(
        "__API_ORIGIN__",
        () => apiOrigin,
      ),
    );
  });

  app.post("/api/login", express.json({ limit: "256kb" }), (req, res) => {
    const token: unknown = req.body?.token;

    if (typeof token !== "string" || !auth.matches(token)) {
      logAuthRejection(req, token ? "invalid_token" : "missing_token");
      res.status(401).json({ error: "Invalid console token" });

      return;
    }

    logEvent("info", "auth.login");

    // Origin passed the allowlist above; an HTTP LAN login needs an HTTP cookie
    // even when the canonical console origin is configured for HTTPS.
    cookie(
      res,
      auth.session(auth.owner),
      req.headers.origin ?? consoleOrigin(req),
    );

    res.json({ ok: true });
  });

  app.post("/api/logout", (req, res) => {
    const key = (req.headers.cookie ?? "").match(/ac_session=([^;]+)/)?.[1];
    if (key) auth.sessions.delete(key);

    res.setHeader(
      "Set-Cookie",
      "ac_session=; HttpOnly; Path=/; Max-Age=0; SameSite=Strict",
    );

    res.json({ ok: true });
  });

  const bearer = (req: express.Request) =>
    auth.matches((req.headers.authorization ?? "").replace(/^Bearer /, ""))
      ? auth.owner
      : undefined;

  const handler = createMcpHandler(() =>
    mcp(c, auth.owner, hosts[0], htmlPath, nativeHtmlPath),
  );

  const nodeHandler = toNodeHandler(handler);
  app.locals.closeMcp = () => handler.close();

  app.use("/mcp", (req, res, next) => {
    if (!bearer(req)) {
      logAuthRejection(req);
      res.status(401).json({ error: "Authentication required" });

      return;
    }

    next();
  });

  app.use("/api", (req, res, next) => {
    const owner = bearer(req) ?? auth.ownerFor(req.headers.cookie);

    if (!owner) {
      logAuthRejection(req);
      res.status(401).json({ error: "Authentication required" });

      return;
    }

    res.locals.owner = owner;

    if (
      req.method === "POST" &&
      req.headers["x-subagent-extension-for-codex"] !== "1"
    ) {
      logAuthRejection(req, "csrf_header_missing");
      res.status(403).json({ error: "CSRF header required" });

      return;
    }

    next();
  });

  // Bodies are parsed only after authentication, so unauthenticated clients
  // can't make the service buffer upload-sized bodies. 50 MiB of uploads
  // expand to about 67 MiB in base64.
  app.use(
    [
      "/mcp",
      "/api/tools/app_start_task",
      "/api/user-tools/app_start_task",
      "/api/tools/app_send_message",
      "/api/user-tools/app_send_message",
      "/api/tools/app_stage_file",
      "/api/user-tools/app_stage_file",
    ],
    express.json({ limit: "70mb" }),
  );

  // A message's inline attachments can reach about 1 MiB as JSON. The service
  // reads referenced files from disk.
  app.use(
    ["/api/tools/start_task", "/api/tools/send_message"],
    express.json({ limit: "2mb" }),
  );

  app.use(express.json({ limit: "256kb" }));

  app.all("/mcp", async (req, res) => {
    await nodeHandler(req, res, req.body);
  });

  // Only an administrator token may hand the service over. Console sessions can't.
  app.post("/api/service/drain", (req, res) => {
    if (!bearer(req)) {
      logAuthRejection(req, "admin_bearer_required");
      res.status(403).json({ error: "Administrator token required" });

      return;
    }

    if (!app.locals.drain) {
      res.status(501).json({ error: "This service cannot drain" });

      return;
    }

    res.status(202).json({ status: "draining", running: app.locals.drain() });
  });

  // A stdio proxy holds this open while it runs, so an idle plugin service
  // knows a client remains.
  app.get("/api/service/presence", (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.flushHeaders();
    // Fetch aborts a response body that stays silent for five minutes.
    const heartbeat = setInterval(() => res.write(": heartbeat\n\n"), 15000);
    req.on("close", () => clearInterval(heartbeat));
  });

  app.post(["/api/tools/:name", "/api/user-tools/:name"], async (req, res) => {
    try {
      // The raw token is an administrator credential. MCP hosts must enforce
      // app-only tool visibility; console users authenticate with a session cookie.
      const userRoute = req.path.startsWith("/api/user-tools/");

      const result = await callTool(
        c,
        res.locals.owner,
        String(req.params.name),
        req.body,
        userRoute || (!bearer(req) && auth.ownerFor(req.headers.cookie))
          ? "user"
          : "parent",
        bearer(req) ? hostDirectory(req.headers) : undefined,
        requestHost(hosts, req.headers["x-host"]),
        userRoute,
      );

      res.json({ result });
    } catch (e) {
      res.status(400).json({
        error: e instanceof Error ? e.message : String(e),
        ...(e instanceof SendRejectedError ? { send_rejected: true } : {}),
      });
    }
  });

  app.get("/api/events", (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();
    const owner = res.locals.owner;

    // A hint to refresh: the owner's revision now, then after each change.
    const sendChange = (changedOwner?: string) => {
      if (changedOwner === undefined || changedOwner === owner) {
        res.write(`event: change\ndata: ${c.store.revision(owner)}\n\n`);
      }
    };

    const sendDraft = (update: DraftUpdate, updateOwner: string) => {
      if (owner === updateOwner) {
        res.write(`event: delta\ndata: ${JSON.stringify(update)}\n\n`);
      }
    };

    c.store.bus.on("change", sendChange);
    c.store.bus.on("draft", sendDraft);
    sendChange();

    // A client that connects mid-message gets the draft so far.
    for (const draft of c.drafts.forOwner(owner)) {
      sendDraft({ ...draft, offset: 0 }, owner);
    }

    const heartbeat = setInterval(() => {
      if (!bearer(req) && !auth.ownerFor(req.headers.cookie)) {
        res.end();

        return;
      }

      res.write(": heartbeat\n\n");
    }, 15000);

    req.on("close", () => {
      clearInterval(heartbeat);
      c.store.bus.off("change", sendChange);
      c.store.bus.off("draft", sendDraft);
    });
  });

  app.use(
    (
      error: Error,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      logError("http.failed", error);

      if (res.headersSent) {
        _next(error);

        return;
      }

      // Body parsing rejects an oversized or malformed request with a client status.
      const client =
        "status" in error &&
        typeof error.status === "number" &&
        error.status < 500;

      res
        .status(client ? Number(error.status) : 500)
        .json({ error: error.message });
    },
  );

  return app;
}
