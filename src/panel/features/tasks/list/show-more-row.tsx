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
 * The "Show more" row that ends a project's tasks. Each press shows up to a
 * page more, hidden rows first, then read completed tasks it loads. Its dots
 * flag hidden tasks that are unread, need attention or work.
 */
export function ShowMoreRow({
  hidden = [],
  unloaded,
  loading,
  onShowMore,
}: ShowMoreRowProps) {
  const left = hidden.length + unloaded;
  const count = Math.min(left, READ_COMPLETED_PAGE_SIZE);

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
          <span className="text-ellipsis">
            Show {count} more{left > count && ` · ${left} left`}
          </span>
          <GroupSignals tasks={hidden} tooltips />
        </>
      )}
    </Button>
  );
}
