import { Accordion } from "@base-ui/react/accordion";

import type { ChatChild } from "../../../../../core/shared/tasks/conversation/child-chat.ts";
import { Chevron } from "../../../../shared/components/chevron.tsx";
import { ChildHistory } from "./child-history.tsx";
import { childStatus } from "./child-turns.ts";

type ChildRosterProps = {
  agents: ChatChild[];
  active: boolean;
  selected?: string;
  onSelect: (id?: string) => void;
};

/** One inspectable history at a time, in first-delivery order. */
export function ChildRoster({
  agents,
  active,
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
        <Accordion.Item key={child.id} value={child.id} data-agent={child.id}>
          <Accordion.Header className="child-roster-heading">
            <Accordion.Trigger
              aria-label={`${child.name} ${childStatus(child, active)}`}
              className="child-roster-trigger"
            >
              <span className="chat-child-name">{child.name}</span>
              <span className="chat-child-status">
                {childStatus(child, active)}
              </span>
              <Chevron size={10} />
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
