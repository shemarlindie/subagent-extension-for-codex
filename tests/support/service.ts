import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";

import { isServiceVariable } from "../../src/core/service/platform/service/environment.ts";
import { isProcessRunning } from "../../src/core/service/platform/service/process-info.ts";
import { adminToken } from "../../src/core/service/platform/service/token.ts";
import { waitForListening } from "./helpers.ts";

/** An isolated service, with a fixed port only when the test requires one. */
export type Service = { data: string; port?: number };

/** A loopback port that was free a moment ago. */
export async function freePort() {
  const reservation = createServer();
  await waitForListening(reservation.listen(0, "127.0.0.1"));
  const { port } = reservation.address() as import("node:net").AddressInfo;
  await new Promise<void>((done) => reservation.close(() => done()));

  return port;
}

/** Seed a private discovery address that the packaged launcher can move if occupied. */
export async function packagedService(data: string): Promise<Service> {
  await mkdir(data, { recursive: true, mode: 0o700 });
  // The launcher needs its own token if another service answers its first probe.
  adminToken(data, {});
  const origin = `http://127.0.0.1:${await freePort()}`;
  await writeFile(join(data, "service.json"), JSON.stringify({ origin }));

  return { data };
}

/** The address published by the launcher’s current service. */
export async function serviceOrigin({ data }: Service): Promise<string> {
  const metadata = JSON.parse(
    await readFile(join(data, "service.json"), "utf8"),
  );

  return metadata.origin;
}

/**
 * Use this fixture's data directory and discard inherited service overrides.
 * A supplied port pins the address. Otherwise the launcher discovers it.
 */
export function serviceEnv(
  service: Service,
  overrides: Record<string, string> = {},
) {
  const env: Record<string, string> = {};

  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !isServiceVariable(key) && key !== "PORT") {
      env[key] = value;
    }
  }

  return {
    ...env,
    SUBAGENT_PLATFORM_DATA: service.data,
    ...(service.port !== undefined && { PORT: String(service.port) }),
    ...overrides,
  };
}

/** Stops the service that owns the data directory, if one is running. */
export async function stopService({ data }: Pick<Service, "data">) {
  const pid = Number(await readFile(join(data, "service.pid"), "utf8"));

  try {
    process.kill(pid, "SIGTERM");
  } catch {
    return;
  }

  if (await waitForExit(pid)) return;

  try {
    process.kill(pid, "SIGKILL");
  } catch {
    return;
  }

  if (!(await waitForExit(pid))) {
    throw new Error(`Packaged service ${pid} did not exit after SIGKILL`);
  }
}

/** Waits for termination before callers remove files the service had open. */
async function waitForExit(pid: number) {
  for (let i = 0; i < 250; i++) {
    if (!isProcessRunning(pid)) return true;

    await new Promise((done) => setTimeout(done, 20));
  }

  return false;
}
