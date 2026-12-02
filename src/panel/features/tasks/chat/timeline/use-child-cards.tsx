import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

import type { ChatChild } from "../../../../../core/shared/tasks/conversation/child-chat.ts";
import { ChildCard } from "./child-card.tsx";
import { ChildHistory } from "./child-history.tsx";
import { ChildRoster } from "./child-roster.tsx";
import { childPreview, childStatus, groupStatus } from "./child-turns.ts";

import "./chat-child-row.css";

const childIcons = {
  Running: "child-agent",
  "Activity observed": "child-agent",
  Finished: "child-agent-finished",
  Interrupted: "child-agent-interrupted",
  "Outcome not reported": "child-agent-unknown",
} as const;

/** Share disclosure state and keyboard focus as children move between Chat and the footer. */
export function useChildCards(
  pinned: ChatChild[],
  region: RefObject<HTMLDivElement | null>,
  footer: HTMLElement | null,
  arriving = false,
) {
  const [expanded, setExpanded] = useState<string[]>([]);
  const [openTurn, setOpenTurn] = useState<number>();
  const rosterOpen = openTurn !== undefined && openTurn === pinned[0]?.turn;

  const setRosterOpen = (open: boolean) =>
    setOpenTurn(open ? pinned[0]?.turn : undefined);

  const selected = expanded.findLast((id) =>
    pinned.some((child) => child.id === id),
  );

  const firstPinned = useRef<string>(undefined);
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
    const groupChild = firstPinned.current;
    firstPinned.current = pinned[0]?.id;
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

    const triggerFor = (id: string | null | undefined) =>
      id
        ? buttons.find(
            (button) =>
              button.closest<HTMLElement>("[data-agent]")?.dataset.agent === id,
          )
        : undefined;

    (
      triggerFor(previous) ??
      footer?.querySelector<HTMLButtonElement>(".chat-child-trigger") ??
      triggerFor(groupChild)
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
    const status = childStatus(child, pinnedHere);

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
        icon={childIcons[status]}
        title={child.name}
        status={status}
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

  return { live, historyCard: (child: ChatChild) => single(child, false) };
}
