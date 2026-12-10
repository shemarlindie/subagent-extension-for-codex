import { useCallback, useRef, useState } from "react";

import {
  useController,
  useSnapshot,
} from "../../app/state/controller-context.tsx";
import { findTask } from "../../app/state/selectors.ts";
import { scrollContainer } from "../../shared/utils/scroll-container.ts";
import type { Task } from "../tasks/types.ts";
import { ChangedFileNavigator } from "./changed-file-navigator.tsx";
import { ChangedFileSection } from "./changed-file-section.tsx";
import { listedDiffs, opensByDefault } from "./changed-files.ts";
import {
  FILE_ATTRIBUTE,
  measurePosition,
  type ChangesReading,
} from "./changes-reading.ts";
import type { ChangeList } from "./types.ts";
import { useViewedFiles } from "./use-viewed-files.ts";
import { changedSinceViewed, isViewed } from "./viewed-files.ts";

type ChangesViewProps = {
  task: Task;
  changes: ChangeList;
  /** Remembers which files the reader opened or closed. */
  reading: ChangesReading;
  activePath?: string;
};

/** A file the reader picked in the file tree, counted so picking it again reveals it again. */
type Reveal = { path: string; count: number };

/** Every changed file, in Git's order, each collapsible and read when opened. */
export function ChangesView({
  task,
  changes,
  reading,
  activePath,
}: ChangesViewProps) {
  const controller = useController();
  const [viewed, setViewed] = useViewedFiles(task.id);
  const { files } = changes;
  const fileDiffs = useSnapshot((state) => listedDiffs(state, task.id));

  const listRef = useRef<HTMLDivElement>(null);
  const diffsRef = useRef<HTMLDivElement>(null);
  const positionedReveal = useRef<Reveal>(undefined);
  const [reveal, setReveal] = useState<Reveal>();

  const taskId = task.id;

  // Stable, so a change to one file renders only that file's section.
  const openChange = useCallback(
    (path: string, open: boolean) => reading.open.set(path, open),
    [reading],
  );

  const loadDiff = useCallback(
    (path: string) => controller.run(() => controller.changes.loadDiff(path)),
    [controller],
  );

  const preview = useCallback(
    (path: string) => {
      const current = findTask(controller.getSnapshot(), taskId);
      if (current) controller.open({ kind: "file", task: current, path });
    },
    [controller, taskId],
  );

  /** Opens a file the reader picked in the tree, and scrolls to it below. */
  function revealFile(path: string) {
    reading.open.set(path, true);
    setReveal((previous) => ({ path, count: (previous?.count ?? 0) + 1 }));
  }

  const scrollToRevealed = useCallback(() => {
    const list = listRef.current;
    if (!reveal || !list || positionedReveal.current === reveal) return;

    const file = list.querySelector<HTMLElement>(
      `[${FILE_ATTRIBUTE}="${CSS.escape(reveal.path)}"]`,
    );

    const container = scrollContainer(list);

    // Move only the Changes scroller, leaving the floating navigator in place.
    if (file) {
      const offset =
        file.getBoundingClientRect().top -
        container.getBoundingClientRect().top;

      const diffs = diffsRef.current;

      // scrollHeight is whole pixels while the offset can be fractional, so
      // round up or the file stops a pixel short of the top.
      const shortfall = Math.ceil(
        container.scrollTop +
          offset +
          container.clientHeight -
          container.scrollHeight,
      );

      // A file near the end can't reach the top, so it would stay under the
      // open navigator and the file above would read as current. Add space
      // after the last file so it can.
      if (diffs && shortfall > 0) {
        diffs.style.paddingBottom = `${(parseFloat(diffs.style.paddingBottom) || 0) + shortfall}px`;
      }

      container.scrollTop += offset;

      // A pending layout restore must use the reader's new destination too.
      reading.position = measurePosition(list, container);
      positionedReveal.current = reveal;
    }
  }, [reading, reveal]);

  const [first] = files;

  return (
    <div className="changes-files" ref={listRef}>
      {first && files.length > 1 && (
        <ChangedFileNavigator
          files={files}
          viewed={viewed}
          activePath={
            files.find((file) => file.path === activePath)?.path ?? first.path
          }
          onSelect={revealFile}
        />
      )}
      <div className="diff-view" ref={diffsRef}>
        {files.map((file, index) => {
          const { path } = file;

          return (
            <ChangedFileSection
              key={path}
              file={file}
              diff={fileDiffs?.get(path)}
              remembered={reading.open.get(path)}
              openByDefault={opensByDefault(files.length, index)}
              viewed={isViewed(viewed, file)}
              changedSinceViewed={changedSinceViewed(viewed, file)}
              onOpenChange={openChange}
              revealed={reveal?.path === path ? reveal.count : undefined}
              onContentReady={
                reveal?.path === path ? scrollToRevealed : undefined
              }
              onViewedChange={setViewed}
              onPreview={preview}
              onLoadDiff={loadDiff}
            />
          );
        })}
      </div>
    </div>
  );
}
