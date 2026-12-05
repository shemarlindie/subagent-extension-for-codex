import { z } from "zod";

/** Unified diff hunks accepted from workers and persisted change records. */
export const hunksSchema = z.array(
  z.object({
    oldStart: z.number().int().nonnegative(),
    oldLines: z.number().int().nonnegative(),
    newStart: z.number().int().nonnegative(),
    newLines: z.number().int().nonnegative(),
    lines: z.array(z.string()),
  }),
);
