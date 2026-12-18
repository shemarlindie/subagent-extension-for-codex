import type { RenderChildren } from "claude-code";

import { Box, Text } from "./elements.ts";
import { Icon } from "./icon.tsx";
import { Marked } from "./marked.tsx";
import { RowBody, RowButton } from "./row-button.tsx";
import { view } from "./view.ts";

type DisclosureProps = {
  id: string;
  title: string;
  /** Muted text after the title, such as a status or count. */
  detail?: string;
  /** Muted supporting text, smaller than the content around it. */
  quiet?: boolean;
  /** Open until the user closes it. */
  initiallyOpen?: boolean;
  /** Draws the content only while open. */
  content: () => RenderChildren;
};

const openKey = (id: string) => `open:${id}`;

/** Label-only surfaces and assistive tools cannot see the disclosure arrow. */
export const disclosureLabel = (title: string, open: boolean) =>
  title + (open ? ", expanded" : ", collapsed");

/** A row that shows or hides the content below it. */
export function Disclosure({
  id,
  title,
  detail,
  quiet = false,
  initiallyOpen = false,
  content,
}: DisclosureProps) {
  const { local } = view();
  const open = local.get(openKey(id), initiallyOpen);

  return (
    <Box flexDirection="column">
      <RowButton
        id={`disclosure-${id}`}
        label={disclosureLabel(title, open)}
        onPress={() => local.set(openKey(id), !open)}
      >
        <DisclosureRow
          open={open}
          title={title}
          detail={detail}
          quiet={quiet}
        />
      </RowButton>
      {open && (
        <Box flexDirection="column" paddingY="xs">
          <RowBody>{content()}</RowBody>
        </Box>
      )}
    </Box>
  );
}

type DisclosureRowProps = Pick<
  DisclosureProps,
  "title" | "detail" | "quiet"
> & {
  open: boolean;
  /** Cuts a long title short instead of moving the detail below it. */
  oneLine?: boolean;
};

/** What a button that shows or hides content holds. */
export const DisclosureRow = ({
  open,
  title,
  detail,
  quiet = false,
  oneLine,
}: DisclosureRowProps) => (
  <Marked mark={<Icon name={open ? "open" : "closed"} size={9} dim />}>
    <Box
      columnGap={1}
      flexWrap={oneLine ? "nowrap" : "wrap"}
      alignItems="center"
      flexShrink={1}
    >
      <Text
        dimColor={quiet}
        size={quiet ? "footnote" : "body"}
        weight={quiet ? "regular" : "medium"}
        wrap="truncate-end"
      >
        {title}
      </Text>
      {detail && (
        <Box flexShrink={0}>
          <Text dimColor size="footnote" tabular>
            {detail}
          </Text>
        </Box>
      )}
    </Box>
  </Marked>
);
