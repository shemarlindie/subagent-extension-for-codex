import { useRef } from "react";

import { useSnapshot } from "../../app/state/controller-context.tsx";
import { useSessionState } from "../../app/state/session/use-session-state.ts";
import { CommandLine } from "../../shared/components/command-line/command-line.tsx";
import { LoadingSwap } from "../../shared/components/loading-skeleton/loading-swap.tsx";
import { useAnimatedHeight } from "../../shared/components/motion/use-animated-height.ts";
import { ScrollLatestButton } from "../../shared/components/scroll-latest-button/scroll-latest-button.tsx";
import { gitInitCommand } from "../projects/selectors.ts";
import type { Task } from "../tasks/types.ts";
import { ChangesHeader } from "./changes-header.tsx";
import { ChangesHeaderSkeleton, ChangesSkeleton } from "./changes-skeleton.tsx";
import { ChangesView } from "./changes-view.tsx";
import { useChangesScroll } from "./use-changes-scroll.ts";

type ChangesPanelProps = { task?: Task; taskId?: string };

/** The Changes tab: what the task changed, from recorded tool edits. */
export function ChangesPanel({ task, taskId }: ChangesPanelProps) {
  const id = task?.id ?? taskId ?? "";

  const current = useSnapshot((state) => state.changes);
  const changes = task && current?.task === task.id ? current : undefined;
  const data = changes?.data;
  const loading = !task || (changes?.loading ?? (!data && !changes?.error));
  const headerLoading = !task || (loading && !data);

  const reserveEmptyHeight =
    (!data && loading) || Boolean(data && !data.files.length);

  // Kept per task, so the reader's place survives tab and task switches.
  const [reading] = useSessionState(
    "task",
    id,
    (state) => state.reading.changes,
  );

  const { viewportRef, scrolled, scrollToTop, activePath } = useChangesScroll(
    reading,
    Boolean(data),
    Boolean(data?.files.length),
  );

  const headerRef = useRef<HTMLDivElement>(null);

  useAnimatedHeight(headerRef, headerLoading);

  return (
    <div className="changes" ref={viewportRef}>
      <div className="changes-scroll-top-anchor">
        <ScrollLatestButton
          show={Boolean(data) && scrolled}
          direction="up"
          label="Scroll to top"
          className="changes-scroll-top"
          onClick={scrollToTop}
        />
      </div>
      <div className="changes-body">
        <div ref={headerRef}>
          <LoadingSwap
            className="changes-header-loading-swap"
            loading={headerLoading}
            busy={false}
            skeleton={<ChangesHeaderSkeleton />}
          >
            {!headerLoading ? (
              <ChangesHeader task={task} changes={changes} />
            ) : null}
          </LoadingSwap>
        </div>
        {changes?.error && (
          <p className="form-error changes-error" role="alert">
            {data &&
              "Couldn’t refresh changes. Showing the last loaded changes. "}
            {changes.error}
          </p>
        )}
        <div
          className="changes-content"
          data-preserve-empty-height={reserveEmptyHeight || undefined}
          aria-busy={loading}
        >
          <LoadingSwap
            loading={!data && loading}
            busy={false}
            skeleton={<ChangesSkeleton />}
          >
            {data && task ? (
              <>
                {data.unrecorded_commands &&
                  (task.no_git ? (
                    <div className="changes-note">
                      <p className="help">
                        Edits made by commands may be missing because this
                        folder has no Git. <code>git init</code> records them
                        from the next turn.
                      </p>
                      <CommandLine
                        label="Set up Git"
                        command={gitInitCommand(task.repository)}
                      />
                    </div>
                  ) : (
                    <p className="help changes-note">
                      Some changes made by commands weren't recorded.
                    </p>
                  ))}
                {data.files.length ? (
                  <ChangesView
                    task={task}
                    changes={data}
                    reading={reading}
                    activePath={activePath}
                  />
                ) : (
                  <p className="help changes-empty">
                    {data.scope === "turn"
                      ? "No recorded edits from this turn."
                      : "No recorded edits."}
                  </p>
                )}
              </>
            ) : null}
          </LoadingSwap>
        </div>
      </div>
    </div>
  );
}
