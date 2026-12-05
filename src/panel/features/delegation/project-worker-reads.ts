import type { Snapshot, Worker } from "../../app/state/types.ts";
import { reuseUnchanged } from "../../shared/utils/reuse-unchanged.ts";

interface ProjectWorkerReadsContext {
  snapshot(): Snapshot;
  patch(patch: Partial<Snapshot>): void;
  tool<T>(name: string, args?: Record<string, unknown>): Promise<T>;
}

/**
 * The state a folder's read follows. Approving or removing a project changes
 * what the read finds, and new global workers, such as Claude becoming ready,
 * call for a reread. Earlier results stay until it lands, so forms stay usable.
 */
type ReadBasis = Pick<Snapshot, "projects" | "workers">;

const current = (basis: ReadBasis, state: Snapshot) =>
  basis.projects === state.projects && basis.workers === state.workers;

/**
 * Reads workers as tasks in a project folder would find them, when a new-task
 * form opens on the folder, and again when the project list or global workers
 * change.
 */
export class ProjectWorkerReads {
  private pending = new Map<string, ReadBasis & { refresh: boolean }>();

  constructor(private context: ProjectWorkerReadsContext) {}

  /**
   * Reads a folder's workers, unless a current read is pending. A failed read
   * keeps the folder's previous choices. On a first failure, ready global
   * workers without choices offer a catalog retry.
   */
  async load(repository: string, refresh = false) {
    const { pending, context } = this;
    const state = context.snapshot();
    const reading = pending.get(repository);

    if (reading && current(reading, state) && (!refresh || reading.refresh)) {
      return;
    }

    const basis = { projects: state.projects, workers: state.workers, refresh };
    pending.set(repository, basis);

    const workers = await context
      .tool<Worker[]>("list_workers", {
        ...(repository && { repository }),
        ...(refresh && { catalog: "refresh" }),
      })
      .catch(() => undefined);

    if (pending.get(repository) !== basis) return;
    pending.delete(repository);
    const now = context.snapshot();
    if (!current(basis, now)) return;
    const previous = now.projectWorkers[repository];

    const result =
      workers ??
      previous ??
      now.workers.map((worker) =>
        worker.readiness?.ready === false
          ? worker
          : {
              ...worker,
              model_discovery_error: "Could not load model choices.",
            },
      );

    context.patch({
      projectWorkers: {
        ...now.projectWorkers,
        [repository]: reuseUnchanged(previous ?? now.workers, result),
      },
    });
  }
}
