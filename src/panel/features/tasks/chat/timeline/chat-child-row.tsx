import { memo, useCallback, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { ChatChild } from "../../../../../core/shared/tasks/conversation/child-chat.ts";
import { ChildCard } from "./child-card.tsx";
import { ChildHistory } from "./child-history.tsx";
import { ChildRoster } from "./child-roster.tsx";
import { childPreview, childStatus, groupStatus } from "./child-turns.ts";

import "./chat-child-row.css";

type ChatChildRowProps = {
  agents: [ChatChild, ...ChatChild[]];
  activeTurn: boolean;
  footer: HTMLElement | null;
  arriving?: boolean;
};

/** Keep unfinished children pinned and completed children in their parent turn. */
export const ChatChildRow = memo(function ChatChildRow({
  agents,
  activeTurn,
  footer,
  arriving = false,
}: ChatChildRowProps) {
  const pinned: ChatChild[] = [];
  const history: ChatChild[] = [];

  for (const child of agents) {
    if (
      activeTurn &&
      child.lifecycle !== "completed" &&
      child.lifecycle !== "interrupted"
    ) {
      pinned.push(child);
    } else {
      history.push(child);
    }
  }

  history.sort(
    (a, b) => (a.ended_event_id ?? Infinity) - (b.ended_event_id ?? Infinity),
  );

  const [expanded, setExpanded] = useState<string[]>([]);
  const [rosterOpen, setRosterOpen] = useState(false);

  const selected = expanded.findLast((id) =>
    pinned.some((child) => child.id === id),
  );

  const region = useRef<HTMLDivElement>(null);

  const restore = useRef<string | null | undefined>(undefined);

  // React replaces a disclosure when it moves between the roster and history.
  const watchFocus = useCallback((node: HTMLElement | null) => {
    if (!node) return;

    return () => {
      const element = document.activeElement;

      if (element instanceof HTMLElement && node.contains(element)) {
        restore.current =
          element.closest<HTMLElement>("[data-agent]")?.dataset.agent ?? null;
      }
    };
  }, []);

  useLayoutEffect(() => {
    const previous = restore.current;
    if (previous === undefined) return;
    restore.current = undefined;
    if (document.activeElement !== document.body) return;

    const buttons = [
      ...(region.current?.querySelectorAll<HTMLButtonElement>(
        ".chat-child-trigger",
      ) ?? []),
      ...(footer?.querySelectorAll<HTMLButtonElement>(
        ".chat-child-trigger, .child-roster-trigger",
      ) ?? []),
    ];

    const same = buttons.find(
      (button) =>
        button.closest<HTMLElement>("[data-agent]")?.dataset.agent ===
        (previous ?? undefined),
    );

    (
      same ??
      footer?.querySelector<HTMLButtonElement>(".chat-child-trigger") ??
      buttons[0]
    )?.focus({ preventScroll: true });
  });

  function selectPinned(id?: string) {
    setExpanded((previous) => [
      ...previous.filter((key) => !pinned.some((child) => child.id === key)),
      ...(id ? [id] : []),
    ]);
  }

  function single(child: ChatChild, pinnedHere: boolean) {
    const last = child.rows.at(-1);

    const preview =
      pinnedHere || last?.kind === "result" ? last?.text : undefined;

    function changeOpen(open: boolean) {
      if (pinnedHere) {
        selectPinned(open ? child.id : undefined);
        setRosterOpen(open);
      } else {
        setExpanded((previous) =>
          open
            ? [...previous, child.id]
            : previous.filter((id) => id !== child.id),
        );
      }
    }

    return (
      <ChildCard
        watchFocus={watchFocus}
        key={child.id}
        id={child.id}
        title={child.name}
        status={childStatus(child, pinnedHere)}
        preview={preview}
        open={pinnedHere ? selected === child.id : expanded.includes(child.id)}
        onOpenChange={changeOpen}
        eventId={child.event_id}
        arriving={arriving && !pinnedHere}
      >
        <div
          className={
            pinnedHere ? "child-history-scroll scroll-fade" : undefined
          }
        >
          <ChildHistory item={child} />
        </div>
      </ChildCard>
    );
  }

  const live =
    pinned.length > 1 ? (
      <ChildCard
        watchFocus={watchFocus}
        title={`${pinned.length} agents`}
        status={groupStatus(pinned)}
        open={rosterOpen}
        onOpenChange={setRosterOpen}
        preview={childPreview(pinned, rosterOpen ? selected : undefined)}
      >
        <ChildRoster
          watchFocus={watchFocus}
          agents={pinned}
          selected={selected}
          onSelect={selectPinned}
        />
      </ChildCard>
    ) : (
      pinned[0] && single(pinned[0], true)
    );

  return (
    <div ref={region} className="chat-turn-children">
      {history.map((child) => single(child, false))}
      {footer && live && createPortal(live, footer)}
    </div>
  );
});
