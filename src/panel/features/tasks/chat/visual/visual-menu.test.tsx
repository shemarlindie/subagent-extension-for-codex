// @vitest-environment jsdom
import { Tooltip } from "@base-ui/react/tooltip";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";

import { ControllerContext } from "../../../../app/state/controller-context.tsx";
import type { Controller } from "../../../../app/state/controller.ts";
import type { SaveResult } from "../../../../app/state/types.ts";
import type { ShownVisual } from "./visual-export.ts";
import { VisualMenu } from "./visual-menu.tsx";

afterEach(cleanup);

const item: ShownVisual = {
  visual: 2,
  title: "Monthly signups",
  file: "2-1.svg",
  mime_type: "image/svg+xml",
  content: "<svg><text>Jan</text></svg>",
  path: "/data/tasks/task/visuals/published/2-1.svg",
};

/** A later version of the visual. */
const version = (content: string, file = "2-2.svg") => ({
  ...item,
  file,
  content,
});

/**
 * Renders the menu with the host's save and file opener, and rerenders it
 * with a version.
 */
function renderMenu(
  saveFile: (file: File) => Promise<SaveResult>,
  visual: ShownVisual = item,
  openFile?: (path: string) => Promise<void>,
) {
  const controller = {
    transport: { saveFile },
    report: vi.fn(),
  } as unknown as Controller;

  const menu = (next: ShownVisual) => (
    <ControllerContext.Provider value={controller}>
      <Tooltip.Provider>
        <VisualMenu item={next} openFile={openFile} />
      </Tooltip.Provider>
    </ControllerContext.Provider>
  );

  const { rerender } = render(menu(visual));

  return {
    rerender: (next: ShownVisual) => rerender(menu(next)),
    user: userEvent.setup(),
  };
}

test("the menu saves the visual as a page, notes a host that can't save, and copies the latest code", async () => {
  const files: File[] = [];
  let result: SaveResult = "saved";

  const { rerender, user } = renderMenu(async (file) => {
    files.push(file);

    return result;
  });

  const choose = async (name: string) => {
    await user.click(screen.getByRole("button", { name: /Download|Copied/ }));
    await user.click(await screen.findByRole("menuitem", { name }));
  };

  await choose("Download HTML page");
  expect(files[0]?.name).toBe("monthly-signups.html");
  expect(files[0]?.type).toBe("text/html");
  expect(await files[0]?.text()).toContain(item.content);

  // A cancelled dialog looks like a refusal, so neither shows anything.
  result = "declined";
  await choose("Download HTML page");
  expect(screen.queryByRole("alert")).toBeNull();

  result = "unsupported";
  await choose("Download HTML page");

  expect((await screen.findByRole("alert")).textContent).toBe(
    "This host can't save files.",
  );

  const latest = version("<svg><text>Feb</text></svg>");
  rerender(latest);
  expect(screen.queryByRole("alert")).toBeNull();

  await choose("Copy code");
  expect(await navigator.clipboard.readText()).toBe(latest.content);
  expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
});

test("an open menu offers a PNG when the current version can draw one", async () => {
  const sized = version('<svg viewBox="0 0 4 2"><text>Jan</text></svg>');

  const { rerender, user } = renderMenu(vi.fn(), sized);
  await user.click(screen.getByRole("button", { name: /Download/ }));
  await screen.findByRole("menuitem", { name: /PNG/ });

  rerender(item);
  expect(screen.queryByRole("menuitem", { name: /PNG/ })).toBeNull();
  expect(screen.getByRole("menuitem", { name: /HTML/ })).toBeTruthy();

  rerender(sized);
  expect(await screen.findByRole("menuitem", { name: /PNG/ })).toBeTruthy();
});

test("an image visual and a lone data URL image save with their own bytes and format, and only the image visual opens", async () => {
  // Wrapped, as base64 often is.
  const base64 = "/9j/4AAQ\nSkZJRgABAQ==";
  const files: File[] = [];
  const openFile = vi.fn(async () => {});
  const path = "/data/tasks/task/visuals/published/2-1.jpg";

  const { rerender, user } = renderMenu(
    async (file) => {
      files.push(file);

      return "saved";
    },
    {
      ...item,
      file: "2-1.jpg",
      mime_type: "image/jpeg",
      content: base64,
      path,
    },
    openFile,
  );

  const saveJpeg = async () => {
    await user.click(screen.getByRole("button", { name: /Download/ }));
    const jpeg = await screen.findByRole("menuitem", { name: /JPEG/ });
    const items = screen.getAllByRole("menuitem").length;
    await user.click(jpeg);

    return items;
  };

  // An image visual has no code to copy or page to save, and it opens.
  expect(await saveJpeg()).toBe(2);
  await user.click(screen.getByRole("button", { name: /Download or open/ }));
  await user.click(await screen.findByRole("menuitem", { name: "Open" }));
  expect(openFile).toHaveBeenCalledWith(path);

  // HTML runs only in the sandboxed frame, so it copies and saves but doesn't
  // open.
  rerender(version(`<img src="data:image/jpeg;base64,${base64}" alt="">`));
  expect(await saveJpeg()).toBe(3);

  for (const file of files) {
    expect(file.name).toBe("monthly-signups.jpg");
    expect(file.type).toBe("image/jpeg");

    expect(new Uint8Array(await file.arrayBuffer())).toEqual(
      new Uint8Array(Buffer.from(base64, "base64")),
    );
  }

  expect(files).toHaveLength(2);
});

test("a save that finishes after a later one leaves the later outcome in place", async () => {
  const pending: ((result: SaveResult) => void)[] = [];

  const { rerender, user } = renderMenu(
    () => new Promise<SaveResult>((resolve) => pending.push(resolve)),
  );

  const save = async () => {
    await user.click(screen.getByRole("button", { name: /Download/ }));

    await user.click(
      await screen.findByRole("menuitem", { name: "Download HTML page" }),
    );
  };

  await save();
  rerender(version("<svg><text>Feb</text></svg>"));
  await save();
  await act(async () => pending[1]?.("unsupported"));
  await act(async () => pending[0]?.("unsupported"));

  expect(screen.getByRole("alert").textContent).toBe(
    "This host can't save files.",
  );
});
