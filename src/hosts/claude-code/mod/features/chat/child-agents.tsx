import type { ChatChild } from "../../../../../core/shared/tasks/conversation/child-chat.ts";
import { childStatus } from "../../../../../panel/features/tasks/chat/timeline/child-turns.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { oneLine } from "../../ui/text.ts";
import { WorkerMarkdown } from "../files/worker-markdown.tsx";
import { inspect } from "../inspector/preview.ts";

const ROW_LABELS = { tool: "Tool", result: "Result", message: "Message" };

export function ChildRows({ child }: { child: ChatChild }) {
  if (!child.rows.length) return <Help>No recorded activity.</Help>;

  return (
    <Box flexDirection="column" gap="md">
      {child.rows.map((row) => (
        <Box flexDirection="column" gap="xs">
          <Text
            size="footnote"
            {...(row.failed ? { color: "error" } : { dimColor: true })}
          >
            {row.failed ? "Tool failed" : ROW_LABELS[row.kind]}
          </Text>
          {row.kind === "tool" ? (
            <Text>{row.text}</Text>
          ) : (
            <WorkerMarkdown text={row.text} />
          )}
        </Box>
      ))}
    </Box>
  );
}

/**
 * A child agent's status and result. A child of the running turn shows its
 * latest step. Its full record opens on its own page.
 */
export function ChildCard({ task, child }: { task: Task; child: ChatChild }) {
  const live =
    (task.status === "running" || task.status === "waiting") &&
    child.turn === task.turn;

  const last = child.rows.at(-1);
  const subtitle = live || last?.kind === "result" ? last?.text : undefined;

  return (
    <NavRow
      id={`child:${child.id}`}
      icon="agent"
      label={child.name}
      detail={childStatus(child, live)}
      subtitle={subtitle && oneLine(subtitle)}
      onPress={() => inspect(child)}
    />
  );
}
