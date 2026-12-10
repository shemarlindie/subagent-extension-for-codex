import type { PendingWork as Work } from "../../../../../core/shared/tasks/deletion-contract.ts";
import { pendingWorkLines } from "../../../../../panel/features/tasks/controls/pending-work-lines.ts";
import { Box, Text } from "../../ui/elements.ts";

type PendingWorkProps = { lead: string; work: (Work | undefined)[] };

/** Introduces and lists the work that stops before the tasks change. */
export function PendingWork({ lead, work }: PendingWorkProps) {
  const lines = pendingWorkLines(work);
  if (!lines.length) return null;

  return (
    <Box flexDirection="column">
      <Text>{lead}</Text>
      {lines.map(({ text, details = [] }) => (
        <Box flexDirection="column">
          <Text>• {text}</Text>
          {details.map((detail) => (
            <Text dimColor wrap="truncate-end">
              {"    "}
              {detail}
            </Text>
          ))}
        </Box>
      ))}
    </Box>
  );
}
