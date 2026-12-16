// @vitest-environment jsdom
import { Tooltip } from "@base-ui/react/tooltip";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";

import type { ChatViewedImage } from "../../../../../core/shared/tasks/conversation/chat.ts";
import { ControllerContext } from "../../../../app/state/controller-context.tsx";
import type { Controller } from "../../../../app/state/controller.ts";
import type { SaveResult } from "../../../../app/state/types.ts";
import { ViewedImagesRow } from "./viewed-images-row.tsx";

afterEach(cleanup);

const image = (id: number, name: string): ChatViewedImage => ({
  kind: "image",
  id: `evt_${id}`,
  event_id: id,
  timestamp: "",
  name,
  file: `${id}.png`,
  mime_type: "image/png",
});

test("a thumbnail opens its image in a gallery that steps through the group, zooms, downloads and returns focus", async () => {
  const files: File[] = [];
  let saved: SaveResult = "saved";

  const controller = {
    transport: {
      saveFile: async (file: File) => {
        files.push(file);

        return saved;
      },
    },
    // Each image's content is its file name.
    tool: vi.fn(async (_tool: string, { file }: { file: string }) => ({
      state: "present",
      mime_type: "image/png",
      content: btoa(file),
    })),
  } as unknown as Controller;

  const user = userEvent.setup();

  render(
    <ControllerContext.Provider value={controller}>
      <Tooltip.Provider>
        <ViewedImagesRow
          taskId="task"
          group={{
            kind: "images",
            id: "evt_1",
            event_id: 1,
            images: [image(1, "wide.png"), image(2, "square.png")],
          }}
        />
      </Tooltip.Provider>
    </ControllerContext.Provider>,
  );

  screen.getByRole("button", { name: "Viewed 2 images", expanded: true });
  const thumbnail = screen.getByRole("button", { name: "Open square.png" });
  await user.click(thumbnail);

  const shown = async (name: string) => {
    await screen.findByRole("dialog", { name });

    // jsdom loads no images, so the image stays hidden from roles.
    return screen.findByAltText(name);
  };

  expect((await shown("square.png")).getAttribute("src")).toBe(
    `data:image/png;base64,${btoa("2.png")}`,
  );

  await user.click(screen.getByRole("button", { name: "Zoom in" }));
  expect(screen.getByRole("status").textContent).toBe("125%");

  // The last image steps back to the first, at its fitted size.
  await user.keyboard("{ArrowRight}");
  await shown("wide.png");
  expect(screen.getByRole("status").textContent).toBe("100%");

  const download = () =>
    user.click(screen.getByRole("button", { name: "Download" }));

  await download();
  expect([files[0]?.name, files[0]?.type]).toEqual(["wide.png", "image/png"]);
  expect(await files[0]?.text()).toBe("1.png");

  saved = "unsupported";
  await download();

  expect((await screen.findByRole("alert")).textContent).toBe(
    "This host can't save files.",
  );

  await user.click(screen.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(thumbnail);
});
