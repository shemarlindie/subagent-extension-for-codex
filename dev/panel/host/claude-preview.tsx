import { useEffect, useRef, useState } from "react";

import type {
  PreviewCommand,
  PreviewEvent,
} from "../../claude-code/dev-host.ts";
import { previewTasks } from "../scenarios/fixtures.ts";
import type { ProjectEdits, Settings } from "./host-helpers.ts";

function linkedView(task?: string) {
  const params = new URLSearchParams(location.search);
  const page = params.get("dw_page");
  const tab = params.get("dw_tab");
  const section = params.get("dw_section");
  if (page === "settings") return { section: section ?? "" };

  if (page || section) {
    throw new Error("Use dw_page=settings to open a settings section.");
  }

  if (task && !previewTasks.some((t) => t.id === task)) {
    throw new Error("Unknown fixture task: " + task);
  }

  if (
    tab &&
    (!task || !["chat", "changes", "activity", "details"].includes(tab))
  ) {
    throw new Error(
      "Use dw_task with dw_tab=chat, changes, activity or details.",
    );
  }

  return { task, tab: tab ?? undefined };
}

type Props = {
  settings: Settings;
  task?: string;
  record: (kind: string, detail?: unknown) => void;
  onEdits: (edits: ProjectEdits) => void;
};

type Desktop = Window & {
  measured: Promise<object>;
  viewport: { width: number; height: number };
  paint: (tree: object, interactive: boolean) => void;
  relay: (method: string, fields: object) => Promise<unknown>;
  invalidate: () => void;
};

/** A fresh frame owns each launch. Width and theme can change in place. */
export function ClaudePreview({ settings, task, record, onEdits }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [starting, setStarting] = useState(true);
  const [error, setError] = useState("");
  const theme = useRef(settings.theme);

  useEffect(() => {
    theme.current = settings.theme;
    const doc = frame.current?.contentDocument;
    if (doc) doc.documentElement.dataset.mode = settings.theme;
  }, [settings.theme]);

  useEffect(() => {
    const hot = import.meta.hot;
    const iframe = frame.current;
    if (!hot || !iframe) return;
    const key = crypto.randomUUID();
    const pending = new Map<string, PromiseWithResolvers<unknown>>();
    let view: Desktop | undefined;
    let closed = false;

    const send = (command: PreviewCommand) =>
      hot.send("preview:command", { key, command });

    const timeout = setTimeout(
      () =>
        fail(
          "Claude Code did not start. Check the CLI and Claude Desktop versions, then relaunch.",
        ),
      15000,
    );

    const fail = (message: string) => {
      if (closed) return;
      setError(message);
      record("error", message);
      close();
    };

    const receive = ({
      key: id,
      event,
    }: {
      key: string;
      event: PreviewEvent;
    }) => {
      if (key !== id || closed) return;

      switch (event.type) {
        case "error":
          fail(event.message);
          break;

        case "renderer": {
          iframe.onload = () => {
            const desktop = iframe.contentWindow as Desktop;
            view = desktop;
            desktop.document.documentElement.dataset.mode = theme.current;

            desktop.relay = (method, fields) => {
              const id = crypto.randomUUID();
              const call = Promise.withResolvers<unknown>();
              pending.set(id, call);
              send({ action: "request", id, method, fields });

              return call.promise;
            };

            void desktop.measured
              .then((fields) => {
                if (!closed) {
                  send({
                    action: "open",
                    host: settings,
                    ...linkedView(task),
                    size: desktop.viewport,
                    fields,
                  });
                }
              })
              .catch((e: Error) => fail(e.message));
          };

          iframe.srcdoc = event.html;
          break;
        }

        case "ready":
          clearTimeout(timeout);
          view?.paint(event.tree, true);
          view?.invalidate();
          setStarting(false);
          record("connected", "Claude Code fixtures");
          break;

        case "call": {
          const { name, args, result, error, edits } = event.call;
          if (edits) onEdits(edits);

          record(error ? "tool error" : "tool", {
            name,
            arguments: args,
            result,
            error,
          });

          break;
        }

        case "invalidate":
          view?.invalidate();
          break;
        case "response":
          pending.get(event.id)?.resolve(event.result);
          pending.delete(event.id);
          break;
      }
    };

    const disconnect = () =>
      fail("Dev server disconnected. Reconnect and relaunch.");

    const close = () => {
      if (closed) return;
      closed = true;
      clearTimeout(timeout);
      iframe.onload = null;
      hot.off("preview:event", receive);
      hot.off("vite:ws:disconnect", disconnect);
      send({ action: "close" });

      for (const call of pending.values()) {
        call.reject(new Error("Preview closed"));
      }

      pending.clear();
    };

    hot.on("preview:event", receive);
    hot.on("vite:ws:disconnect", disconnect);
    send({ action: "renderer" });

    return close;
    // The host remounts the frame when a launch setting changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <iframe ref={frame} title="Delegated Work" />
      {(starting || error) && (
        <div className="preview-status" role={error ? "alert" : "status"}>
          {error || "Starting Claude Code…"}
        </div>
      )}
    </>
  );
}
