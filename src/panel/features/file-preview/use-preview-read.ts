import { useEffect, useState } from "react";

import { useController } from "../../app/state/controller-context.tsx";
import { errorMessage } from "../../shared/utils/error-message.ts";
import {
  readPreviewPages,
  type Page,
  type PreviewPages,
} from "./read-preview-pages.ts";

type Settled<P extends Page, A> = { args: A } & (
  | { status: "ready"; page: Omit<P, "next_cursor"> }
  | { status: "error"; message: string }
);

/** Keeps the last completed read and its request while the next file loads. */
export function usePreviewRead<
  N extends keyof PreviewPages,
  A extends Record<string, unknown>,
>(tool: N, args: A) {
  const controller = useController();
  const [read, setRead] = useState<Settled<PreviewPages[N], A>>();

  useEffect(() => {
    const abort = new AbortController();
    const { signal } = abort;

    readPreviewPages(
      (cursor) =>
        controller.tool<PreviewPages[N]>(
          tool,
          cursor ? { ...args, cursor } : args,
          signal,
        ),
      signal,
    ).then(
      (page) => !signal.aborted && setRead({ args, status: "ready", page }),
      (error: unknown) =>
        !signal.aborted &&
        setRead({ args, status: "error", message: errorMessage(error) }),
    );

    return () => abort.abort();
  }, [controller, tool, args]);

  return read;
}
