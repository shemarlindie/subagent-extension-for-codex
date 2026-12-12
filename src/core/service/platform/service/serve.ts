import { chmodSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { Projects } from "../../features/projects/projects.ts";
import type { ProviderRegistration } from "../../features/providers/registration.ts";
import { Control } from "../../features/tasks/runtime/control.ts";
import {
  configureTimingLog,
  flushTimingLog,
} from "../../features/tasks/runtime/timing.ts";
import { Store } from "../../features/tasks/storage/store.ts";
import { fillTaskProjects } from "../../features/tasks/storage/task-projects.ts";
import { Workspaces } from "../../features/workspaces/workspace.ts";
import { backUpBeforeMigrating, maintainBackups } from "../database/backup.ts";
import { useIncrementalVacuum } from "../database/database.ts";
import type { HostAdapters } from "../host/host-adapter.ts";
import { configureLogging, flushLogs, logEvent } from "../logging/logger.ts";
import { setLogSecrets } from "../logging/redaction.ts";
import { startRuntimeMetrics } from "../logging/runtime-metrics.ts";
import { application } from "../server/app.ts";
import { Auth } from "../server/auth.ts";
import { dataDirectory, setting } from "./environment.ts";
import { serviceIdentity } from "./identity.ts";
import { lease } from "./lease.ts";
import { networkOrigins } from "./network.ts";
import { PortInUseError } from "./port.ts";
import { inspectProcessIdentity } from "./process-info.ts";
import { databasePath, defaultPort, packagePath } from "./runtime.ts";
import { adminToken } from "./token.ts";

export type ServeOptions = {
  /** The hosts the MCP servers serve. */
  hosts: HostAdapters;
  /** Opt in to an IPv4 listener reachable from other computers. */
  network?: boolean;
  registrations: ProviderRegistration[];
};

/** How long a draining service waits for running turns before interrupting them. */
const drainLimit = 10 * 60 * 1000;

/** How long a stopping service waits to answer calls it already received. */
const callDrainLimit = 10000;

/**
 * How long a plugin service stays unused, with no client, call or task,
 * before it exits. It also gives the proxy that started it time to connect.
 * Tests shorten it.
 */
const idleGrace = Number(setting("IDLE_GRACE_MS") ?? 15000);

/** Checks often enough that a short test grace isn't stretched by the interval. */
const idleCheck = Math.min(idleGrace / 4, 1000);

/** Streams a client holds open while it runs: proxy presence and console events. */
const clientStreams = ["/api/service/presence", "/api/events"];

/** Starts the HTTP service and runs it until a signal, a handoff or an idle stop. */
export async function serve({
  hosts,
  registrations,
  network = false,
}: ServeOptions) {
  const port = Number(process.env.PORT ?? defaultPort);

  const origin = setting("ORIGIN") ?? `http://127.0.0.1:${port}`;

  const lanOrigins = network ? networkOrigins(port) : [];

  const data = dataDirectory();
  mkdirSync(data, { recursive: true, mode: 0o700 });
  // mkdirSync's mode applies only on creation; tighten an existing directory too.
  chmodSync(data, 0o700);
  const release = await lease(data);
  process.once("exit", release);

  configureLogging(join(data, "service.jsonl"), setting("LOG_LEVEL"));

  configureTimingLog(join(data, "timing.jsonl"));

  logEvent("info", "service.starting", {
    node_version: process.version,
    version: serviceIdentity().version,
    api_version: serviceIdentity().apiVersion,
    launcher: serviceIdentity().launcher,
    network,
  });

  const processIdentity = inspectProcessIdentity(process.pid);

  if (
    !processIdentity &&
    (process.platform === "linux" || process.platform === "darwin")
  ) {
    logEvent("warn", "service.process_identity_unavailable");
  }

  const serviceFile = join(data, "service.json");
  const temporaryServiceFile = `${serviceFile}.${process.pid}.tmp`;

  writeFileSync(
    temporaryServiceFile,
    JSON.stringify({
      origin,
      pid: process.pid,
      ...serviceIdentity(),
      ...processIdentity,
    }),
    { mode: 0o600 },
  );

  renameSync(temporaryServiceFile, serviceFile);

  const token = adminToken(data);

  setLogSecrets([
    token,
    process.env.ANTHROPIC_API_KEY,
    process.env.CLAUDE_CODE_OAUTH_TOKEN,
  ]);

  await backUpBeforeMigrating(databasePath(data));
  const store = new Store(databasePath(data));
  useIncrementalVacuum(store.database);

  const providers = new Map(
    registrations.map(({ id, create }) => [id, create(store, data)]),
  );

  const concurrency = Number(setting("CONCURRENCY") ?? 3);

  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 20) {
    throw new Error("Concurrency must be between 1 and 20");
  }

  const c = new Control(
    store,
    new Workspaces(join(data, "worktrees"), []),
    providers,
    concurrency,
  );

  c.projects = new Projects(store.database, c.workspaces, () =>
    store.sharedChanged(),
  );

  for (const root of JSON.parse(setting("ALLOWED_ROOTS") ?? "[]")) {
    await c.projects.register(resolve(root), "parent");
  }

  const auth = new Auth(token);

  const app = application(
    c,
    auth,
    hosts,
    origin,
    packagePath("dist/app.html"),
    packagePath("dist/app.html"),
    lanOrigins,
  );

  // Reserve the listener before recovery can change durable tasks or launch workers.
  app.locals.ready = false;
  const server = app.listen(port, network ? "0.0.0.0" : "127.0.0.1");

  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
  } catch (error) {
    c.store.close();

    if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") {
      throw new PortInUseError(port, { cause: error });
    }

    throw error;
  }

  try {
    const recoveryStarted = performance.now();
    await fillTaskProjects(store, c.projects);
    await c.recover();

    logEvent("info", "service.recovered", {
      duration_ms: performance.now() - recoveryStarted,
    });

    app.locals.ready = true;
  } catch (error) {
    server.close();
    await c.close();
    throw error;
  }

  const tokenSource =
    setting("TOKEN") === undefined
      ? `file: ${join(data, "admin-token")}`
      : "from the environment";

  console.error(
    `Subagent Extension for Codex service: ${origin}\nLogin token ${tokenSource}`,
  );

  if (network) {
    console.error(
      `Network listener: 0.0.0.0:${port}\n${lanOrigins.join("\n")}`,
    );
  }

  logEvent("info", "service.ready", {
    port,
    concurrency,
    provider_count: providers.size,
  });

  void maintainBackups(databasePath(data));
  const stopMetrics = startRuntimeMetrics(() => c.active.size);

  const prune = setInterval(() => auth.prune(), 60000);
  // Calls are POSTs. GETs include event streams that never end on their own.
  let calls = 0;
  let clients = 0;
  // Updated as calls and clients end too, so a call between checks counts.
  let lastUse = performance.now();
  const use = () => (lastUse = performance.now());

  server.on("request", (req, res) => {
    if (req.method !== "GET") {
      calls++;

      res.once("close", () => {
        calls--;
        use();
      });
    } else if (clientStreams.includes(req.url?.split("?")[0] ?? "")) {
      clients++;

      res.once("close", () => {
        clients--;
        use();
      });
    }
  });

  let closing: Promise<void> | undefined;
  let idleStop: NodeJS.Timeout | undefined;

  function close(signal = "drain") {
    return (closing ??= (async () => {
      logEvent("info", "service.stopping", {
        signal,
        // 1 once the proxy that launched this service has exited.
        parent_pid: process.ppid,
        active_tasks: c.active.size,
      });

      stopMetrics();
      clearInterval(prune);
      clearInterval(idleStop);
      server.close();
      server.closeIdleConnections();
      // Answer calls already received, so a proxy sees a reset only for
      // calls the service never read.
      const deadline = Date.now() + callDrainLimit;

      while (calls && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }

      logEvent("info", "service.calls_drained", { open_calls: calls });
      app.locals.stopping = true;
      await app.locals.closeMcp();
      await c.close();
      logEvent("info", "service.stopped");
      await Promise.all([flushTimingLog(), flushLogs()]);
      process.exit(0);
    })());
  }

  let draining: Promise<void> | undefined;

  // A newer stdio launcher asks this service to hand over: finish running
  // turns (for at most drainLimit), then exit so it can start its own.
  app.locals.drain = () => {
    draining ??= (async () => {
      logEvent("info", "service.draining", { active_tasks: c.active.size });
      const started = performance.now();
      await c.drain(drainLimit);

      logEvent("info", "service.drained", {
        duration_ms: performance.now() - started,
        active_tasks: c.active.size,
      });

      await close();
    })();

    return c.active.size;
  };

  // A service the plugin started exits once Codex and the console have gone
  // and its tasks have finished. Others run until they're stopped.
  if (serviceIdentity().launcher === "stdio") {
    idleStop = setInterval(() => {
      if (clients || calls || draining || !c.idle()) use();
      else if (performance.now() - lastUse >= idleGrace) void close("idle");
    }, idleCheck);
  }

  process.on("SIGINT", () => void close("SIGINT"));
  process.on("SIGTERM", () => void close("SIGTERM"));
}
