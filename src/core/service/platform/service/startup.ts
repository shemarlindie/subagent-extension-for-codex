import { parseArgs } from "node:util";

import { recordCrash } from "../logging/crash-log.ts";
import { flushLogs, logError, logEvent } from "../logging/logger.ts";
import { handleExistingService } from "./existing-service.ts";
import { ExistingServiceError } from "./lease.ts";
import { PortInUseError } from "./port.ts";
import { serve, type ServeOptions } from "./serve.ts";
import { writeStartupOutput } from "./startup-output.ts";

export async function runServiceCli(options: Omit<ServeOptions, "network">) {
  process.on("uncaughtExceptionMonitor", recordCrash);
  const { values } = parseArgs({ options: { host: { type: "boolean" } } });

  try {
    await startService({ ...options, network: values.host });
  } catch (error) {
    logError("service.start_failed", error);
    await flushLogs();
    throw error;
  }
}

export async function startService(options: ServeOptions) {
  try {
    await serve(options);
  } catch (error) {
    if (error instanceof PortInUseError) return reportPortInUse(error);
    if (!(error instanceof ExistingServiceError)) throw error;
    if (await handleExistingService(error)) await retryService(options);
  }
}

/** Explains a taken port without a stack trace, and fails the command. */
async function reportPortInUse(error: PortInUseError) {
  logEvent("error", "service.port_in_use", { port: error.port });
  await flushLogs();
  writeStartupOutput([{ type: "message", text: error.message }]);
  process.exitCode = 1;
}

async function retryService(options: ServeOptions) {
  // Separate the retried service banner from the process-conflict output above.
  process.stderr.write("\n");

  try {
    await serve(options);
  } catch (error) {
    if (error instanceof PortInUseError) return reportPortInUse(error);
    if (!(error instanceof ExistingServiceError)) throw error;

    writeStartupOutput([
      {
        type: "message",
        text: "Another live service now owns the data directory.",
      },
      {
        type: "fields",
        fields: [
          { label: "PID", value: String(error.pid) },
          { label: "Lock file", value: error.lockFile },
        ],
      },
    ]);

    process.exitCode = 1;
  }
}
