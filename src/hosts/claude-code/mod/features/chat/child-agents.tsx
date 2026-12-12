import type { ChatChild } from "../../../../../core/shared/tasks/conversation/child-chat.ts";
import {
  childPreview,
  childStatus,
  groupStatus,
} from "../../../../../panel/features/tasks/chat/timeline/child-turns.ts";
import { Disclosure } from "../../ui/disclosure.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { RowBody } from "../../ui/row-button.tsx";
import { WorkerMarkdown } from "../files/worker-markdown.tsx";

const ROW_LABELS = { tool: "Tool", result: "Result", message: "Message" };

/** How many of a running child's rows show, so the composer stays in view. */
const LIVE_ROWS = 8;

type ChildRowsProps = { child: ChatChild; limit?: number };

function ChildRows({ child, limit }: ChildRowsProps) {
  if (!child.rows.length) return <Help>No recorded activity.</Help>;
  const rows = limit ? child.rows.slice(-limit) : child.rows;

  return (
    <Box flexDirection="column" gap="xs">
      {rows.length < child.rows.length && (
        <Help>{`${child.rows.length - rows.length} earlier`}</Help>
      )}
      {rows.map((row) => (
        <Box flexDirection="column">
          <Text
            size="footnote"
            {...(row.failed ? { color: "error" } : { dimColor: true })}
          >
            {row.failed ? "Tool failed" : ROW_LABELS[row.kind]}
          </Text>
          {row.kind === "tool" || limit ? (
            <Text wrap={limit ? "truncate-end" : "wrap"}>{row.text}</Text>
          ) : (
            <WorkerMarkdown text={row.text} />
          )}
        </Box>
      ))}
    </Box>
  );
}

type ChildCardProps = {
  child: ChatChild;
  /** Still at work, above the composer. */
  live?: boolean;
};

/** One child agent, with its tools, messages and result. */
export function ChildCard({ child, live = false }: ChildCardProps) {
  const last = child.rows.at(-1);
  const preview = live || last?.kind === "result" ? last?.text : undefined;

  return (
    <Box flexDirection="column">
      <Disclosure
        id={`child:${child.id}`}
        title={child.name}
        detail={childStatus(child, live)}
        {...(child.failed ? { color: "error" } : {})}
        content={() => (
          <ChildRows child={child} {...(live ? { limit: LIVE_ROWS } : {})} />
        )}
      />
      {preview && (
        <RowBody>
          <Text dimColor size="footnote" wrap="truncate-end">
            {preview}
          </Text>
        </RowBody>
      )}
    </Box>
  );
}

/** The child agents still at work, above the composer. */
export function LiveChildren({ agents }: { agents: ChatChild[] }) {
  const [first] = agents;
  if (!first) return null;
  if (agents.length === 1) return <ChildCard child={first} live />;

  return (
    <Box flexDirection="column">
      <Disclosure
        id={`children:${first.turn}`}
        title={`${agents.length} agents`}
        detail={groupStatus(agents)}
        rows
        content={() => agents.map((child) => <ChildCard child={child} live />)}
      />
      <RowBody>
        <Text dimColor size="footnote" wrap="truncate-end">
          {childPreview(agents) ?? ""}
        </Text>
      </RowBody>
    </Box>
  );
}
