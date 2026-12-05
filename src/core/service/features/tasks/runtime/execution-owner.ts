import { randomUUID } from "node:crypto";
import { linkSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { z } from "zod";

/** A restored service data directory keeps its owner even if its hostname changes. */
export function executionOwner(directory: string) {
  const file = join(directory, "execution-owner");

  try {
    return z.uuid().parse(readFileSync(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  const owner = randomUUID();
  const temporary = join(directory, ".owner-" + owner);
  writeFileSync(temporary, owner, { mode: 0o600, flag: "wx" });

  try {
    linkSync(temporary, file);

    return owner;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;

    return z.uuid().parse(readFileSync(file, "utf8"));
  } finally {
    unlinkSync(temporary);
  }
}
