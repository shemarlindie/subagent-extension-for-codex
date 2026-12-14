import type { ChatChild } from "../../../../../core/shared/tasks/conversation/child-chat.ts";
import {
  childPreview,
  childStatus,
  groupStatus,
} from "../../../../../panel/features/tasks/chat/timeline/child-turns.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page } from "../../layout/page.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { WorkerMarkdown } from "../files/worker-markdown.tsx";
import { showPage, taskHeading, taskLinks } from "../inspector/navigation.ts";
import { inspect } from "../inspector/preview.ts";
import { chatTimeline } from "./chat-timeline.ts";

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

/** The full result opens away from the moving activity list. */
export function ChildCard({
  child,
  live = false,
}: {
  child: ChatChild;
  live?: boolean;
}) {
  const last = child.rows.at(-1);

  return (
    <NavRow
      id={`child:${child.id}`}
      icon="agent"
      label={child.name}
      detail={childStatus(child, live)}
      subtitle={live || last?.kind === "result" ? last?.text : undefined}
      onPress={() => inspect(child)}
    />
  );
}

/** A compact entry for the active agents. */
export function LiveChildren({ agents }: { agents: ChatChild[] }) {
  if (!agents.length) return null;

  return (
    <NavRow
      id="children"
      icon="agent"
      label="Child agents"
      detail={groupStatus(agents)}
      subtitle={childPreview(agents)}
      onPress={() => showPage("children")}
    />
  );
}

/** The working children and their latest actions. */
export function ChildrenPage({ task }: { task: Task }) {
  const agents = chatTimeline(task)?.pinned ?? [];

  return (
    <Page
      title="Child agents"
      {...taskHeading(task)}
      footer={
        <NavRow
          id="child-activity"
          {...taskLinks.activity}
          label="All activity"
        />
      }
    >
      {agents.length ? (
        <Box flexDirection="column">
          {agents.map((child) => (
            <ChildCard child={child} live />
          ))}
        </Box>
      ) : (
        <NavRow
          id="child-history"
          label="View finished agents in Conversation"
          onPress={() => showPage("conversation")}
        />
      )}
    </Page>
  );
}
