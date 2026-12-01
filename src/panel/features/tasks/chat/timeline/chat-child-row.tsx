import { Collapsible } from "@base-ui/react/collapsible";
import { memo, useCallback, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { ChatChild } from "../../../../../core/shared/tasks/conversation/child-chat.ts";
import { Chevron } from "../../../../shared/components/chevron.tsx";
import { Icon } from "../../../../shared/components/icons/icons.tsx";
import { useAnimatedHeight } from "../../../../shared/components/motion/use-animated-height.ts";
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

/** The same turn owns the disclosure before, during and after its time in the footer. */
export const ChatChildRow = memo(function ChatChildRow({
  agents,
  activeTurn,
  footer,
  arriving = false,
}: ChatChildRowProps) {
  const first = agents[0];
  const grouped = agents.length > 1;
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string>();
  const root = useRef<HTMLDivElement | null>(null);
  const restore = useRef<string | undefined>(undefined);

  // A portal move replaces the DOM. Remember focus only if this card owned it.
  const mount = useCallback((node: HTMLDivElement | null) => {
    const focused = document.activeElement;

    if (
      !node &&
      focused instanceof HTMLElement &&
      root.current?.contains(focused)
    ) {
      restore.current =
        focused.closest<HTMLElement>("[data-agent]")?.dataset.agent ??
        root.current.dataset.single ??
        "group";
    }

    root.current = node;
  }, []);

  useLayoutEffect(() => {
    const target = restore.current;
    if (!target || !root.current) return;

    const buttons = root.current.querySelectorAll<HTMLButtonElement>("button");

    const button = [...buttons].find(
      (b) => b.closest<HTMLElement>("[data-agent]")?.dataset.agent === target,
    );

    (button ?? buttons[0])?.focus({ preventScroll: true });
    restore.current = undefined;
  }, [activeTurn, grouped, open, footer]);

  // The outer trigger survives grouping. Move focus from the replaced history to its agent.
  const singleHistory = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;

      return () => {
        if (node.contains(document.activeElement)) restore.current = first.id;
      };
    },
    [first.id],
  );

  const status = grouped
    ? groupStatus(agents, activeTurn)
    : childStatus(first, activeTurn);

  const preview = activeTurn
    ? childPreview(agents, open ? selected : undefined)
    : undefined;

  function changeOpen(next: boolean) {
    setOpen(next);
    if (!grouped) setSelected(next ? first.id : undefined);
  }

  useAnimatedHeight(
    root,
    grouped ? undefined : first.event_id,
    arriving && !grouped,
  );

  const card = (
    <Collapsible.Root
      ref={mount}
      className="chat-child"
      data-chat-item={first.id}
      data-single={grouped ? undefined : selected}
      open={open}
      onOpenChange={changeOpen}
    >
      <Collapsible.Trigger className="chat-child-trigger">
        <Icon name="child-agent" size={16} />
        <span className="chat-child-name">
          {grouped ? `${agents.length} agents` : first.name}
        </span>
        <span className="chat-child-status" title={status}>
          {status}
        </span>
        <Chevron size={10} />
        {preview && <span className="chat-child-latest">{preview}</span>}
      </Collapsible.Trigger>
      <Collapsible.Panel className="collapse-panel">
        {grouped ? (
          <ChildRoster
            agents={agents}
            active={activeTurn}
            selected={selected}
            onSelect={setSelected}
          />
        ) : (
          <div
            ref={singleHistory}
            className={
              activeTurn ? "child-history-scroll scroll-fade" : undefined
            }
          >
            <ChildHistory item={first} />
          </div>
        )}
      </Collapsible.Panel>
    </Collapsible.Root>
  );

  if (!activeTurn) return card;

  return footer && createPortal(card, footer);
});
