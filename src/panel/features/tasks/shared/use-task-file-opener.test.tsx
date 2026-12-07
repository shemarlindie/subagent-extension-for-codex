// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { ControllerContext } from "../../../app/state/controller-context.tsx";
import type { Controller } from "../../../app/state/controller.ts";
import { FileCitationContext } from "../../file-preview/markdown/file-link-context.ts";
import { MarkdownView } from "../../file-preview/markdown/markdown-view.tsx";
import { useHostFileOpener } from "./use-task-file-opener.ts";

Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
  configurable: true,
  writable: true,
  value: true,
});

afterEach(cleanup);

// The recorded reply cites its stored upload, which has no attachment record
// under this path, and the second citation names a file outside any workspace.
const pdf =
  "/Users/me/repo/.subagent-extension-for-codex/live/attachments/task_2fe48022/request-1-waiver-built-for-chatgpt-hackathon-cereb.pdf";

const notes = "/tmp/notes/cache.md";

const reply = [
  `This is a plain-language summary, not a legal opinion. :codex-file-citation{path="${pdf}" purpose="source"}`,
  `See the notes :codex-file-citation{path="${notes}" purpose="source"} too.`,
  'Cite a file with `:codex-file-citation{path="a.md"}`.',
].join("\n\n");

function Reply() {
  return (
    <FileCitationContext value={useHostFileOpener()}>
      <MarkdownView content={reply} />
    </FileCitationContext>
  );
}

test("Codex file citations open their own paths, and a declined open is reported", async () => {
  const openFile = vi.fn(async (path: string) => {
    if (path === notes) throw new Error("Codex can't open this file.");
  });

  const reportActionFailure = vi.fn();

  const controller = {
    transport: { openFile },
    reportActionFailure,
    subscribe: () => () => {},
    getSnapshot: () => ({ host: { canOpenFiles: true } }),
  } as unknown as Controller;

  render(
    <ControllerContext value={controller}>
      <Reply />
    </ControllerContext>,
  );

  fireEvent.click(
    screen.getByRole("button", {
      name: "request-1-waiver-built-for-chatgpt-hackathon-cereb.pdf",
    }),
  );

  fireEvent.click(screen.getByRole("button", { name: "cache.md" }));

  await vi.waitFor(() =>
    expect(reportActionFailure).toHaveBeenCalledWith(
      "Codex can't open this file.",
    ),
  );

  expect(openFile.mock.calls).toEqual([[pdf], [notes]]);

  expect(screen.getByText(/See the notes/).textContent).toBe(
    "See the notes cache.md too.",
  );

  // Code keeps a directive example literal.
  expect(screen.getByText(/^:codex-file-citation/).tagName).toBe("CODE");
});
