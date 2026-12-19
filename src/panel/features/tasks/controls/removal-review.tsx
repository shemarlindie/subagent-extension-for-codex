import { useState, type KeyboardEvent } from "react";

import type { TaskDeletionTarget } from "../../../../core/shared/tasks/deletion-contract.ts";
import { Button } from "../../../shared/components/button/button.tsx";
import { Icon } from "../../../shared/components/icons/icons.tsx";
import { BackButton } from "../../../shared/components/navigation/back-button.tsx";
import { SearchField } from "../../../shared/components/search/search-field.tsx";
import { DialogHeading } from "../../../shared/dialogs/dialog-heading.tsx";
import { ReviewRows } from "./review-rows.tsx";
import { removalCount } from "./task-deletion.ts";

const lists = {
  tasks: {
    title: "Tasks to remove",
    unit: "task",
    searchLabel: "Search tasks, paths or branches",
  },
  changes: {
    title: "Worktrees with changes",
    unit: "worktree",
    searchLabel: "Search worktrees with changes",
  },
  folders: {
    title: "Missing folders",
    unit: "folder",
    searchLabel: "Search folder paths",
  },
};

export type ReviewKind = keyof typeof lists;

type RemovalReviewProps = {
  kind: ReviewKind;
  tasks: TaskDeletionTarget[];
  changed: TaskDeletionTarget[];
  folders?: string[];
  onChange: (kind?: ReviewKind) => void;
};

function matchesReview(item: TaskDeletionTarget | string, search: string) {
  if (typeof item === "string") return item.toLowerCase().includes(search);

  const { title, id, repository, worktree, branch, retainedWorktree } = item;

  return [
    title,
    id,
    repository,
    worktree,
    branch,
    retainedWorktree?.worktree,
    retainedWorktree?.branch,
  ].some((value) => value?.toLowerCase().includes(search));
}

/** Search only filters the review. The confirmation covers the full selection. */
export function RemovalReview({
  kind,
  tasks,
  changed,
  folders = [],
  onChange,
}: RemovalReviewProps) {
  const [query, setQuery] = useState("");
  const items = { tasks, changes: changed, folders }[kind];
  const search = query.trim().toLowerCase();

  const matches = search
    ? items.filter((item) => matchesReview(item, search))
    : items;

  const { title, unit, searchLabel } = lists[kind];

  function handleKey(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    onChange();
  }

  const total = removalCount(items.length, unit);

  const count = search
    ? `${matches.length.toLocaleString()} of ${total}`
    : total;

  return (
    <div
      className="removal-review motion-swap"
      tabIndex={-1}
      onKeyDown={handleKey}
    >
      <DialogHeading title={title}>
        <BackButton
          label="project removal"
          aria-label="Back to project removal"
          onClick={() => onChange()}
        />
      </DialogHeading>
      <SearchField
        autoFocus
        label={searchLabel}
        clearLabel="Clear search"
        value={query}
        onValueChange={setQuery}
      />
      <div className="review-count">
        <span role="status">{matches.length ? count : "No matches"}</span>
        {kind !== "folders" && changed.length > 0 && (
          <Button
            variant="text"
            onClick={() => onChange(kind === "tasks" ? "changes" : "tasks")}
          >
            {kind === "changes" ? (
              "All tasks"
            ) : (
              <>
                <Icon name="alert-triangle" size={12} />
                {changed.length.toLocaleString()} with changes
              </>
            )}
          </Button>
        )}
      </div>
      <ReviewRows items={matches} search={search} />
    </div>
  );
}
