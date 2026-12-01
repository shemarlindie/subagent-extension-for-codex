import type { ChatChild } from "../../../../../core/shared/tasks/conversation/child-chat.ts";
import { MarkdownView } from "../../../file-preview/markdown/markdown-view.tsx";

const rowLabels = { tool: "Tool", result: "Result", message: "Message" };

export function ChildHistory({ item }: { item: ChatChild }) {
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
