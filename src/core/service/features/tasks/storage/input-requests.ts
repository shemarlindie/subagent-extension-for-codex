import { and, eq, ne, type SQL } from "drizzle-orm";

import type { InputAuthority, Task } from "../../../../shared/tasks/model.ts";
import { now } from "../../../../shared/time.ts";
import type { Database } from "../../../platform/database/database.ts";
import { openRequest, taskInputRequests, taskKey, tasks } from "./schema.ts";

type Orm = Database["orm"];

/** The open requests of the tasks matching `where`, by task. */
export function readOpenRequests(orm: Orm, where: SQL | undefined) {
  const rows = orm
    .select({ taskId: tasks.id, request: taskInputRequests })
    .from(taskInputRequests)
    .innerJoin(tasks, eq(tasks.key, taskInputRequests.task_key))
    .where(and(openRequest, where))
    .all();

  return new Map(
    rows.map(({ taskId, request: r }): [string, Task["pending_input"]] => [
      taskId,
      {
        id: r.id,
        tool: r.tool,
        kind: r.kind,
        input: r.input,
        ...(r.presentation && { presentation: r.presentation }),
        ...(r.required_decider && { required_decider: r.required_decider }),
      },
    ]),
  );
}

/**
 * Writes a task's `pending_input` as its open request. Any other request still
 * open ended without an answer, so it is dismissed.
 */
export function saveOpenRequest(orm: Orm, t: Task) {
  const request = t.pending_input;

  orm
    .update(taskInputRequests)
    .set({ status: "dismissed" })
    .where(
      and(
        eq(taskInputRequests.task_key, taskKey(t.id)),
        openRequest,
        request && ne(taskInputRequests.id, request.id),
      ),
    )
    .run();

  if (!request) return;

  orm
    .insert(taskInputRequests)
    .values({ ...request, task_key: taskKey(t.id), turn: t.turn })
    .onConflictDoNothing()
    .run();
}

/** Records who answered a request, with a question's answers. */
export function decideRequest(
  orm: Orm,
  id: string,
  approved: boolean,
  decidedBy: InputAuthority,
  response?: Record<string, string>,
) {
  orm
    .update(taskInputRequests)
    .set({
      status: approved ? "approved" : "denied",
      response,
      decided_by: decidedBy,
      decided_at: now(),
    })
    .where(eq(taskInputRequests.id, id))
    .run();
}
