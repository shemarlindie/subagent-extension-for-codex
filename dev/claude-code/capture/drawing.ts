import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

import type { Size } from "../../panel/capture/panel-layout.ts";
import { cli, type Session } from "./session.ts";

type Element = {
  props?: { key?: string; label?: string };
  press?: { plugin: string; handle: number };
  children?: (Element | string)[];
};

type Reply = {
  request_id: string;
  error?: string;
  response?: { tree?: Element; handled?: boolean };
};

function find(tree: Element, key: string): Element | undefined {
  if (
    tree.props?.key === key ||
    tree.props?.label === key ||
    tree.children?.includes(key)
  ) {
    return tree;
  }

  for (const child of tree.children ?? []) {
    if (typeof child === "string") continue;
    const match = find(child, key);
    if (match) return match;
  }

  return undefined;
}

/** Keep the CLI's stream-json UI protocol out of the scenario definitions. */
export async function drawing(
  { plugin, start }: Session,
  surface: string,
  { width: columns, height: rows }: Size,
  steps: (string | { wait: string; absent?: string })[],
) {
  const child = start(cli, [
    "-p",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    "--setting-sources",
    "project",
    "--plugin-dir",
    plugin,
  ]);

  const send = (message: object) =>
    child.stdin.write(JSON.stringify(message) + "\n");

  const lines = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]();

  const request = async (subtype: string, fields: object = {}) => {
    const id = crypto.randomUUID();

    send({
      type: "control_request",
      request_id: id,
      request: { subtype, ...fields },
    });

    for (;;) {
      const { done, value } = await lines.next();
      if (done) throw new Error(`Claude Code stopped during ${subtype}`);
      const msg = JSON.parse(value) as { type: string; response?: Reply };

      if (msg.type !== "control_response" || msg.response?.request_id !== id) {
        continue;
      }

      if (msg.response.error) throw new Error(msg.response.error);

      return msg.response.response;
    }
  };

  const client = { client_id: "capture", surface };

  await request("initialize");

  await request("ui_attach", {
    ...client,
    viewport: { columns, rows, isFullscreen: true },
    draws: ["Pane"],
  });

  await request("ui_panes", client);
  send({ type: "user", message: { role: "user", content: "/delegated-work" } });

  const props = {
    title: "Delegated Work",
    isFocused: true,
    bodyColumns: columns,
    bodyRows: rows,
    scroll: { offset: 0, bodyRows: rows },
  };

  let frame: Element | undefined;

  for (const step of steps) {
    const { wait: key, absent } =
      typeof step === "string" ? { wait: step } : step;

    const deadline = Date.now() + 10000;

    for (;;) {
      const view = await request("ui_render", {
        ...client,
        placement: "dock",
        component: "Pane",
        instance_id: "delegated-work",
        props,
      });

      const tree = view?.tree;
      const target = tree && find(tree, key);

      if (tree && target && !(absent && find(tree, absent))) {
        if (typeof step !== "string") {
          frame = tree;
          break;
        }

        const press = await request("ui_press", {
          ...client,
          ...target.press,
          key,
          press_id: crypto.randomUUID(),
        });

        if (!press?.handled) {
          throw new Error(`Claude Code missed the press on ${key}`);
        }

        break;
      }

      if (Date.now() > deadline) {
        throw new Error(
          `Timed out waiting for ${key}. Check the fixture's panel_call connection and navigation.`,
        );
      }

      await delay(80);
    }
  }

  if (!frame) throw new Error("Missing capture target");

  return frame;
}
