import type { TaskDeletionTarget } from "../../../../../core/shared/tasks/deletion-contract.ts";
import { INLINE_LIMIT } from "../../../../../panel/features/projects/project-removal.ts";
import {
  matchesReview,
  reviewLists,
} from "../../../../../panel/features/tasks/controls/removal-list.ts";
import { removalCount } from "../../../../../panel/features/tasks/controls/task-deletion.ts";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { SearchField } from "../../ui/field.tsx";
import { view } from "../../ui/view.ts";
import { Path, Target } from "./removal-target.tsx";

type ListProps = { folders: string[] } | { tasks: TaskDeletionTarget[] };

/** Page the review to bound the pane drawing. Filtering never changes the removal. */
export function RemovalList(props: ListProps) {
  const { local } = view();
  const folders = "folders" in props;
  const items = folders ? props.folders : props.tasks;
  if (!items.length) return null;
  const key = folders ? "dialog:folders" : "dialog:tasks";
  const changes = !folders && props.tasks.some((task) => task.changedFiles);
  const onlyChanges = changes && local.get(key + ":changes", false);
  const large = items.length > INLINE_LIMIT;
  const query = large ? local.get(key + ":query", "") : "";
  const search = query.trim().toLowerCase();

  const rows = items.filter(
    (item) =>
      (!onlyChanges || (typeof item !== "string" && item.changedFiles)) &&
      (!search || matchesReview(item, search)),
  );

  const taskList = onlyChanges ? reviewLists.changes : reviewLists.tasks;
  const list = folders ? reviewLists.folders : taskList;

  const page = Math.min(
    local.get(key, 0),
    Math.max(0, Math.ceil(rows.length / INLINE_LIMIT) - 1),
  );

  const start = page * INLINE_LIMIT;
  const end = Math.min(rows.length, start + INLINE_LIMIT);

  return (
    <Box flexDirection="column" gap="xs">
      <Text weight="medium">{list.title}</Text>
      {large && (
        <Box flexDirection="column" gap="xs">
          <SearchField
            id={key}
            placeholder={folders ? "Folder path" : "Task, path or branch"}
            value={query}
            onInput={(value) => {
              local.hold(key, 0);
              local.set(key + ":query", value);
            }}
          />
          {changes && (
            <Action
              id="review-changes"
              label={onlyChanges ? "All tasks" : "Worktrees with changes"}
              onPress={() => {
                local.hold(key, 0);
                local.set(key + ":changes", !onlyChanges);
              }}
            />
          )}
          <Help>
            {rows.length
              ? `${start + 1}–${end} of ${removalCount(rows.length, list.unit)}`
              : "No matches"}{" "}
            · Search only filters this review.
          </Help>
        </Box>
      )}
      {rows
        .slice(start, end)
        .map((row) =>
          typeof row === "string" ? (
            <Path path={row} />
          ) : (
            <Target task={row} open={items.length === 1} />
          ),
        )}
      {rows.length > INLINE_LIMIT && (
        <Actions>
          <Action
            id={key + ":prev"}
            label="Previous"
            disabled={!start}
            onPress={() => local.set(key, page - 1)}
          />
          <Action
            id={key + ":next"}
            label="Next"
            disabled={end === rows.length}
            onPress={() => local.set(key, page + 1)}
          />
        </Actions>
      )}
    </Box>
  );
}
