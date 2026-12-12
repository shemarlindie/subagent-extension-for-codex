import { Dialog } from "@base-ui/react/dialog";
import { useRef, useState } from "react";

import type { TaskDeletionTarget } from "../../../../core/shared/tasks/deletion-contract.ts";
import { Button } from "../../../shared/components/button/button.tsx";
import { MotionContent } from "../../../shared/components/motion/motion-content.tsx";
import { BackButton } from "../../../shared/components/navigation/back-button.tsx";
import { SearchField } from "../../../shared/components/search/search-field.tsx";
import { TaskDeletionTargetItem } from "./task-deletion-target.tsx";

export const REVIEW_PAGE_SIZE = 5;

type RemovalReviewProps = {
  items: TaskDeletionTarget[] | string[];
  label: string;
  title: string;
};

/** Only the review list is filtered. The confirmation always covers the full selection. */
export function RemovalReview({ items, label, title }: RemovalReviewProps) {
  const popup = useRef<HTMLDivElement>(null);

  return (
    <Dialog.Root>
      <Dialog.Trigger className="removal-review-trigger">
        {label}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop
          forceRender
          className="dialog-overlay removal-review-overlay"
        />
        <Dialog.Popup
          className="dialog removal-review"
          ref={popup}
          initialFocus={() =>
            popup.current?.querySelector<HTMLInputElement>(
              'input[type="search"]',
            ) ?? true
          }
        >
          <div className="dialog-heading">
            <Dialog.Close
              aria-label="Back to project removal"
              render={<BackButton label="project removal" />}
            />
            <Dialog.Title>{title}</Dialog.Title>
          </div>
          <ReviewList items={items} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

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

function ReviewList({ items }: Pick<RemovalReviewProps, "items">) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const search = query.trim().toLowerCase();

  const matches = search
    ? items.filter((item) => matchesReview(item, search))
    : items;

  const last = Math.max(0, Math.ceil(matches.length / REVIEW_PAGE_SIZE) - 1);
  const start = Math.min(page, last) * REVIEW_PAGE_SIZE;
  const end = Math.min(start + REVIEW_PAGE_SIZE, matches.length);
  const folders = typeof items[0] === "string";
  const range = end > start + 1 ? `${(start + 1).toLocaleString()}–` : "";
  const paged = items.length > REVIEW_PAGE_SIZE;
  const pageClass = folders ? "review-page review-folders" : "review-page";

  function searchChanged(value: string) {
    setQuery(value);
    setPage(0);
  }

  return (
    <>
      {paged && (
        <SearchField
          label={
            folders ? "Search folder paths" : "Search tasks, paths or branches"
          }
          clearLabel="Clear search"
          value={query}
          onValueChange={searchChanged}
        />
      )}
      <MotionContent
        as="div"
        changeKey={matches.length === 1 ? "single" : page}
        className={paged ? pageClass : undefined}
      >
        <ul className="task-deletion-targets">
          {matches.slice(start, end).map((item) =>
            typeof item === "string" ? (
              <li key={item}>
                <code>{item}</code>
              </li>
            ) : (
              <TaskDeletionTargetItem
                key={item.id}
                task={item}
                showRepository={!item.worktree}
                defaultOpen={matches.length === 1}
              />
            ),
          )}
        </ul>
      </MotionContent>
      {paged && (
        <footer>
          <span role="status">
            {matches.length
              ? `${range}${end.toLocaleString()} of ${matches.length.toLocaleString()}`
              : "No matches"}
          </span>
          <Button
            aria-disabled={!start}
            onClick={() => start && setPage(page - 1)}
          >
            Previous
          </Button>
          <Button
            aria-disabled={end === matches.length}
            onClick={() => page < last && setPage(page + 1)}
          >
            Next
          </Button>
        </footer>
      )}
    </>
  );
}
