import { Collapsible } from "@base-ui/react/collapsible";
import { memo, useRef } from "react";

import type { ChatChild } from "../../../../../core/shared/tasks/conversation/child-chat.ts";
import { Chevron } from "../../../../shared/components/chevron.tsx";
import { Icon } from "../../../../shared/components/icons/icons.tsx";
import { useAnimatedHeight } from "../../../../shared/components/motion/use-animated-height.ts";
import { MarkdownView } from "../../../file-preview/markdown/markdown-view.tsx";

import "./chat-child-row.css";

type ChatChildRowProps = {
  item: ChatChild;
  activeTurn: boolean;
  arriving: boolean;
};

/** A child stays in its parent turn as new actions and its result arrive. */
export const ChatChildRow = memo(function ChatChildRow({
  item,
  activeTurn,
  arriving,
}: ChatChildRowProps) {
  const ref = useRef<HTMLDivElement>(null);
  let status = activeTurn ? "Activity observed" : "Outcome not reported";
  if (item.lifecycle === "started" && activeTurn) status = "Running";
  if (item.lifecycle === "completed") status = "Finished";
  if (item.lifecycle === "interrupted") status = "Interrupted";

  const latest =
    activeTurn && (item.lifecycle === "started" || !item.lifecycle)
      ? item.rows.at(-1)?.text
      : undefined;

  useAnimatedHeight(ref, `${item.event_id}:${status}`, arriving);

  return (
    <Collapsible.Root ref={ref} className="chat-child" data-chat-item={item.id}>
      <Collapsible.Trigger className="chat-child-trigger">
        <Icon name="child-agent" size={16} />
        <span className="chat-child-name">{item.name}</span>
        <span className="chat-child-status">{status}</span>
        <Chevron size={10} />
        {latest && <span className="chat-child-latest">{latest}</span>}
      </Collapsible.Trigger>
      <Collapsible.Panel className="collapse-panel">
        <ChildHistory item={item} />
      </Collapsible.Panel>
    </Collapsible.Root>
  );
});

const rowLabels = { tool: "Tool", result: "Result", message: "Message" };

function ChildHistory({ item }: { item: ChatChild }) {
  if (!item.rows.length) {
    return <p className="chat-child-empty">No recorded activity.</p>;
  }

  return (
    <ol className="chat-child-history">
      {item.rows.map((row) => (
        <li key={row.id}>
          <span className="chat-child-label">
            {row.failed ? "Tool failed" : rowLabels[row.kind]}
          </span>
          {row.kind === "tool" ? (
            <span className="chat-child-command">{row.text}</span>
          ) : (
            <MarkdownView content={row.text} />
          )}
        </li>
      ))}
    </ol>
  );
}
