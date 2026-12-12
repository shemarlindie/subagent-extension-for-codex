import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

import type { TaskDeletionTarget } from "../../../../core/shared/tasks/deletion-contract.ts";
import { Button } from "../../../shared/components/button/button.tsx";
import { Icon } from "../../../shared/components/icons/icons.tsx";
import { MotionContent } from "../../../shared/components/motion/motion-content.tsx";
import { BackButton } from "../../../shared/components/navigation/back-button.tsx";
import { SearchField } from "../../../shared/components/search/search-field.tsx";
import { DialogHeading } from "../../../shared/dialogs/dialog-heading.tsx";
import { ReviewRows } from "./review-rows.tsx";
import { removalCount } from "./task-deletion.ts";

const titles = {
  tasks: "Tasks to remove",
  changes: "Worktrees with changes",
  folders: "Missing folders",
};

export type ReviewKind = keyof typeof titles;

type RemovalReviewProps = {
  initial: ReviewKind;
  tasks: TaskDeletionTarget[];
  changed: TaskDeletionTarget[];
  folders?: string[];
  onBack: () => void;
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
  initial,
  tasks,
  changed,
  folders = [],
  onBack,
}: RemovalReviewProps) {
  const [kind, setKind] = useState(initial);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const items = { tasks, changes: changed, folders }[kind];
  const search = query.trim().toLowerCase();

  const matches = search
    ? items.filter((item) => matchesReview(item, search))
    : items;

  const unit = { tasks: "task", changes: "worktree", folders: "folder" }[kind];

  useLayoutEffect(() => {
    root.current?.querySelector("input")?.focus({ preventScroll: true });
  }, [kind]);

  function handleKey(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    onBack();
  }

  function switchList() {
    setKind(kind === "tasks" ? "changes" : "tasks");
    setQuery("");
  }

  const total = removalCount(items.length, unit);

  const count = search
    ? matches.length.toLocaleString() + " of " + total
    : total;

  return (
    <div
      className="removal-review motion-swap"
      tabIndex={-1}
      ref={root}
      onKeyDown={handleKey}
    >
      <DialogHeading title={titles[kind]}>
        <BackButton
          label="project removal"
          aria-label="Back to project removal"
          onClick={onBack}
        />
      </DialogHeading>
      <SearchField
        label={
          kind === "folders"
            ? "Search folder paths"
            : "Search tasks, paths or branches"
        }
        clearLabel="Clear search"
        value={query}
        onValueChange={setQuery}
      />
      <div className="review-count">
        <span role="status">{matches.length ? count : "No matches"}</span>
        {kind !== "folders" && changed.length > 0 && (
          <Button variant="text" onClick={switchList}>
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
      <MotionContent as="div" className="review-results" changeKey={kind}>
        <ReviewRows items={matches} search={search} />
      </MotionContent>
    </div>
  );
}
