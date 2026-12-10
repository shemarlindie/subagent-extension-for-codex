import type { RenderChildren } from "claude-code";

import { Box, Button, Text } from "./elements.ts";
import { view } from "./view.ts";

type DisclosureProps = {
  id: string;
  title: string;
  /** Muted text after the title, such as a status or count. */
  detail?: string;
  color?: string;
  bold?: boolean;
  /** Open until the user closes it. */
  initiallyOpen?: boolean;
  /** Draws the content only while open. */
  content: () => RenderChildren;
};

const openKey = (id: string) => `open:${id}`;

/** A row that shows or hides the content below it. */
export function Disclosure({
  id,
  title,
  detail,
  color,
  bold,
  initiallyOpen = false,
  content,
}: DisclosureProps) {
  const { local } = view();
  const open = local.get(openKey(id), initiallyOpen);

  return (
    <Box flexDirection="column">
      <Button
        key={`disclosure-${id}`}
        label={title}
        plain
        onPress={() => local.set(openKey(id), !open)}
      >
        <Text wrap="truncate-end" {...(color ? { color } : {})} bold={bold}>
          {open ? "▾" : "▸"} {title}
          {detail ? <Text dimColor>{`  ${detail}`}</Text> : null}
        </Text>
      </Button>
      {open && (
        <Box flexDirection="column" paddingLeft={2}>
          {content()}
        </Box>
      )}
    </Box>
  );
}
