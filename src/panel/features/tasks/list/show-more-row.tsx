import { READ_COMPLETED_PAGE_SIZE } from "../../../../core/shared/tasks/read-completed-pages.ts";
import type { Task } from "../../../app/state/types.ts";
import { Button } from "../../../shared/components/button/button.tsx";
import { LoadingSpinner } from "../../../shared/components/loading-spinner/loading-spinner.tsx";
import { GroupSignals } from "./group-signals.tsx";

type ShowMoreRowProps = {
  /** Loaded rows the list hides, which it shows first. */
  hidden?: Task[];
  /** Read completed tasks left to load after them. */
  unloaded: number;
  loading: boolean;
  onShowMore: () => void;
};

/**
 * The "Show more" row that ends a project's tasks. It shows hidden rows
 * first, then loads read completed tasks a page at a time. Its dots flag
 * hidden tasks that are unread, need attention or work.
 */
export function ShowMoreRow({
  hidden = [],
  unloaded,
  loading,
  onShowMore,
}: ShowMoreRowProps) {
  const count = hidden.length || Math.min(unloaded, READ_COMPLETED_PAGE_SIZE);

  const left = hidden.length + unloaded;

  return (
    <Button
      variant="ghost"
      className="task-group-more"
      aria-disabled={loading || undefined}
      onClick={loading ? undefined : onShowMore}
    >
      {loading ? (
        <>
          <LoadingSpinner />
          Loading…
        </>
      ) : (
        <>
          Show {count} more{left > count && ` · ${left} left`}
          <GroupSignals tasks={hidden} tooltips />
        </>
      )}
    </Button>
  );
}
