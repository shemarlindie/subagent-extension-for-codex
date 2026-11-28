// @vitest-environment jsdom
import assert from "node:assert/strict";

import { Tooltip } from "@base-ui/react/tooltip";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { expect, onTestFinished, test, vi } from "vitest";

import { ControllerContext } from "../../app/state/controller-context.tsx";
import { Controller } from "../../app/state/controller.ts";
import type { Task, Transport } from "../../app/state/types.ts";
import {
  changedFileDialog,
  ChangedFilePreview,
} from "./changed-file-preview.tsx";
import { parseFileDiff } from "./changed-files.ts";
import type {
  ChangedFileContent,
  ChangeList,
  FileDiffsState,
} from "./types.ts";

const task = { id: "task-1" } as Task;

const diffOf = (path: string, line: string) =>
  `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-old\n+${line}\n`;

const paths = ["a.ts", "b.ts", "c.ts"];

const data: ChangeList = {
  scope: "task",
  files: paths.map((path) => ({
    path,
    status: "modified",
    additions: 1,
    deletions: 1,
    source: "tool",
    incomplete: false,
    signature: path,
    hunks: 1,
    lines: 2,
  })),
  additions: 3,
  deletions: 3,
  revision: "r1",
};

const gone =
  "diff --git a/gone.ts b/gone.ts\ndeleted file mode 100644\n--- a/gone.ts\n+++ /dev/null\n@@ -1 +0,0 @@\n-gone\n";

/** Every file's diff, read. */
const readDiffs: FileDiffsState = {
  task: task.id,
  scope: "task",
  revision: "r1",
  files: new Map(
    [
      ...paths.map((path) => [path, diffOf(path, `${path} content`)]),
      ["gone.ts", gone],
    ].map(([path = "", diff]) => [
      path,
      { status: "ready", diff: parseFileDiff(diff) },
    ]),
  ),
};

function setup(
  path: string,
  changes: ChangeList = data,
  openFile?: (path: string) => Promise<void>,
  changeDiffs = readDiffs,
) {
  onTestFinished(cleanup);

  const controller = new Controller(
    { embedded: true, dispose() {}, openFile } as unknown as Transport,
    { hidden: () => false, wide: () => false },
  );

  onTestFinished(() => controller.dispose());

  const initial = controller.getSnapshot();

  const snapshot = {
    ...initial,
    host: { ...initial.host, canOpenFiles: Boolean(openFile) },
    conversation: "thread-one",
    changes: {
      task: task.id,
      scope: "task" as const,
      key: "",
      loading: false,
      data: changes,
    },
    changeDiffs,
  };

  vi.spyOn(controller, "getSnapshot").mockImplementation(() => snapshot);

  const loadDiff = vi
    .spyOn(controller.changes, "loadDiff")
    .mockResolvedValue(undefined);

  // Each file reads as its own content; b.ts never finishes, gone.ts is deleted.
  vi.spyOn(controller, "tool").mockImplementation((async (
    name: string,
    args: { path: string },
  ) => {
    if (name === "app_get_task_file_path") return { path: `/w/${args.path}` };
    if (args.path === "b.ts") return new Promise(() => {});

    if (args.path === "gone.ts") {
      return {
        path: args.path,
        state: "deleted",
        size: 0,
      } satisfies ChangedFileContent;
    }

    return {
      path: args.path,
      state: "present",
      size: 0,
      content: `${args.path} content`,
    } satisfies ChangedFileContent;
  }) as typeof controller.tool);

  const show = vi
    .spyOn(controller, "showChangedFile")
    .mockImplementation(() => {});

  const preview = (path: string) => (
    <ControllerContext.Provider value={controller}>
      <Tooltip.Provider>
        <div className="dialog" data-kind="file">
          <div className="dialog-heading">
            <h2>
              {changedFileDialog.title({ kind: "file", task, path, scope: 0 })}
            </h2>
            {/* Mirror DialogHost: navigation and options join the heading. */}
            {changedFileDialog.headingActions?.({
              kind: "file",
              task,
              path,
              scope: 0,
            })}
          </div>
          <ChangedFilePreview task={task} path={path} />
        </div>
      </Tooltip.Provider>
    </ControllerContext.Provider>
  );

  const view = render(preview(path));

  return {
    view,
    show,
    loadDiff,
    async moveTo(path: string) {
      await act(async () => view.rerender(preview(path)));
    },
  };
}

test("the preview steps through the changed files in order, wrapping at the ends", async () => {
  const { view, show, moveTo } = setup("a.ts");

  await act(async () => {});

  const position = () =>
    view.container.querySelector(".step-nav-position")?.textContent;

  const previous = view.getByRole("button", { name: "Previous file" });
  const next = view.getByRole("button", { name: "Next file" });

  assert.equal(position(), "1 / 3");
  // Back from the first file goes round to the last.
  fireEvent.click(previous);
  assert.deepEqual(show.mock.lastCall, ["c.ts"]);

  fireEvent.click(next);
  assert.deepEqual(show.mock.lastCall, ["b.ts"]);

  // The chosen view carries over to the next file.
  fireEvent.click(view.getByRole("button", { name: "Diff" }));
  await moveTo("b.ts");

  // The last file stays until the next is read, marked as stale.
  const root = view.container.querySelector(".changed-file-preview");

  assert.equal(position(), "2 / 3");
  assert.ok(view.getByRole("progressbar", { name: "Loading b.ts" }));
  assert.equal(root?.getAttribute("data-stale"), "true");
  assert.match(view.container.textContent ?? "", /a\.ts content/);

  await moveTo("c.ts");
  assert.equal(position(), "3 / 3");
  assert.equal(root?.getAttribute("data-stale"), "false");
  assert.match(view.container.textContent ?? "", /c\.ts content/);
  // On from the last file goes round to the first.
  fireEvent.click(next);
  assert.deepEqual(show.mock.lastCall, ["a.ts"]);

  assert.equal(
    view.getByRole("button", { name: "Diff" }).hasAttribute("data-pressed"),
    true,
  );

  fireEvent.click(previous);
  assert.deepEqual(show.mock.lastCall, ["b.ts"]);
});

test("the preview reads a file's diff it doesn't have yet", async () => {
  const { loadDiff } = setup("a.ts", data, undefined, {
    ...readDiffs,
    files: new Map(),
  });

  await act(async () => {});
  expect(loadDiff.mock.calls).toEqual([["a.ts"]]);
});

test("Open shows a file that still exists, once per click while it opens", async () => {
  let finish = () => {};

  const openFile = vi.fn(
    (_path: string) =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );

  const { view } = setup("a.ts", data, openFile);
  await act(async () => {});
  const open = view.getByRole("button", { name: "Open in Codex" });

  fireEvent.click(open);
  fireEvent.click(open);
  await vi.waitFor(() => expect(openFile).toHaveBeenCalledOnce());
  expect(open.getAttribute("aria-busy")).toBe("true");

  await act(async () => finish());
  expect(open.getAttribute("aria-busy")).toBeNull();
  expect(openFile.mock.calls).toEqual([["/w/a.ts"]]);

  fireEvent.click(open);
  await vi.waitFor(() => expect(openFile).toHaveBeenCalledTimes(2));

  cleanup();
  const deleted = setup("gone.ts", data, openFile);
  await act(async () => {});

  expect(
    deleted.view.queryByRole("button", { name: "Open in Codex" }),
  ).toBeNull();
});

test("marking a file viewed moves on to the next unread one", async () => {
  const { view, show, moveTo } = setup("a.ts");

  await act(async () => {});

  const toggle = (path: string) =>
    view.getByRole("checkbox", { name: `Viewed ${path}` });

  await act(async () => fireEvent.click(toggle("a.ts")));
  assert.equal(toggle("a.ts").getAttribute("aria-checked"), "true");
  assert.deepEqual(show.mock.lastCall, ["b.ts"]);

  // From the last file, it wraps to the first one still unread.
  await moveTo("c.ts");
  await act(async () => fireEvent.click(toggle("c.ts")));
  assert.deepEqual(show.mock.lastCall, ["b.ts"]);

  // Unmarking stays put.
  const calls = show.mock.calls.length;

  await act(async () => fireEvent.click(toggle("c.ts")));
  assert.equal(toggle("c.ts").getAttribute("aria-checked"), "false");
  assert.equal(show.mock.calls.length, calls);
});

test("moving on from Viewed keeps focus on Viewed, unless the user moved it", async () => {
  // A deleted file among them, so moving on remounts the toolbar.
  const { view, moveTo } = setup("gone.ts", {
    ...data,
    files: [
      ...data.files,
      {
        path: "gone.ts",
        status: "deleted",
        additions: 0,
        deletions: 1,
        source: "tool",
        incomplete: false,
        signature: "gone",
        hunks: 1,
        lines: 2,
      },
    ],
  });

  await act(async () => {});

  const toggle = (path: string) =>
    view.getByRole("checkbox", { name: `Viewed ${path}` });

  // By name, so a failure prints the name rather than the whole element.
  const focused = () => document.activeElement?.getAttribute("aria-label");

  toggle("gone.ts").focus();
  await act(async () => fireEvent.click(toggle("gone.ts")));
  await moveTo("c.ts");
  await act(async () => {});
  assert.equal(focused(), "Viewed c.ts");

  // Focus taken to Previous while the next file loads stays there.
  await act(async () => fireEvent.click(toggle("c.ts")));

  const previous = view.getByRole("button", { name: "Previous file" });

  previous.focus();
  await moveTo("a.ts");
  await act(async () => {});
  assert.equal(focused(), "Previous file");
});

test("does not reuse another task's preview when the path matches", async () => {
  let resolveFirst!: (file: ChangedFileContent) => void;
  let resolveSecond!: (file: ChangedFileContent) => void;

  const reads = new Map([
    [
      "task-a",
      new Promise<ChangedFileContent>((resolve) => (resolveFirst = resolve)),
    ],
    [
      "task-b",
      new Promise<ChangedFileContent>((resolve) => (resolveSecond = resolve)),
    ],
  ]);

  const controller = new Controller(
    {
      embedded: true,
      async tool<T>(_name: string, args: Record<string, unknown>) {
        return (await reads.get(String(args.task_id))) as T;
      },
      dispose() {},
    } as unknown as Transport,
    { hidden: () => false, wide: () => false },
  );

  onTestFinished(cleanup);
  onTestFinished(() => controller.dispose());

  const panel = (id: string) => (
    <ControllerContext.Provider value={controller}>
      <ChangedFilePreview task={{ ...task, id }} path="src/core/shared.txt" />
    </ControllerContext.Provider>
  );

  const view = render(panel("task-a"));

  await act(async () =>
    resolveFirst({
      path: "src/core/shared.txt",
      state: "present",
      size: 15,
      content: "Task A content",
    }),
  );

  expect(view.container.textContent).toContain("Task A content");

  view.rerender(panel("task-b"));

  expect(
    view.getByRole("status", { name: "Loading file preview" }),
  ).toBeTruthy();

  expect(view.container.textContent).not.toContain("Task A content");

  await act(async () =>
    resolveSecond({
      path: "src/core/shared.txt",
      state: "present",
      size: 15,
      content: "Task B content",
    }),
  );

  expect(view.container.textContent).toContain("Task B content");

  expect(
    view.queryByRole("status", { name: "Loading file preview" }),
  ).toBeNull();
});
