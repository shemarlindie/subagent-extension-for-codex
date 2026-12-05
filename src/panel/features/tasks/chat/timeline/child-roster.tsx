import { Accordion } from "@base-ui/react/accordion";

import type { ChatChild } from "../../../../../core/shared/tasks/conversation/child-chat.ts";
import { Chevron } from "../../../../shared/components/chevron.tsx";
import { ChildHistory } from "./child-history.tsx";
import { childStatus } from "./child-turns.ts";

type ChildRosterProps = {
  watchFocus: (node: HTMLElement | null) => (() => void) | undefined;
  agents: ChatChild[];
  selected?: string;
  onSelect: (id?: string) => void;
};

/** One inspectable history at a time, in first-delivery order. */
export function ChildRoster({
  watchFocus,
  agents,
  selected,
  onSelect,
}: ChildRosterProps) {
  return (
    <Accordion.Root
      className="child-roster scroll-fade"
      value={selected ? [selected] : []}
      onValueChange={(ids) => onSelect(ids[0])}
    >
      {agents.map((child) => (
        <Accordion.Item
          ref={watchFocus}
          key={child.id}
          value={child.id}
          data-agent={child.id}
        >
          <Accordion.Header className="child-roster-heading">
            <Accordion.Trigger
              aria-label={`${child.name} ${childStatus(child, true)}`}
              className="child-roster-trigger"
            >
              <span className="chat-child-name text-ellipsis">
                {child.name}
              </span>
              <span className="chat-child-status text-ellipsis">
                {childStatus(child, true)}
              </span>
              <Chevron size={9} />
            </Accordion.Trigger>
          </Accordion.Header>
          <Accordion.Panel className="collapse-panel">
            <ChildHistory item={child} />
          </Accordion.Panel>
        </Accordion.Item>
      ))}
    </Accordion.Root>
  );
}
