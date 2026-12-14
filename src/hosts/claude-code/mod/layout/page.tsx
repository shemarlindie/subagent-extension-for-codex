import type { RenderChildren } from "claude-code";

import { IconAction } from "../ui/action.tsx";
import { Box, Text } from "../ui/elements.ts";
import { isTerminal } from "../ui/view.ts";
import { Frame } from "./frame.tsx";

/** Puts a title after a back button in line with marked rows below it. */
export const backGap = () => (isTerminal() ? 1 : 0.4);

type PageProps = {
  title: string;
  /** Muted text under the title. */
  subtitle?: string | undefined;
  backLabel: string;
  backDisabled?: boolean;
  onBack: () => unknown;
  /** Buttons at the end of the title row. */
  actions?: RenderChildren;
  footer?: RenderChildren;
  children: RenderChildren;
};

/** A page that takes the pane's place until the user goes back. */
export const Page = ({
  title,
  subtitle,
  backLabel,
  backDisabled,
  onBack,
  actions,
  footer,
  children,
}: PageProps) => (
  <Frame
    footer={footer}
    header={
      <Box columnGap={backGap()} alignItems="center">
        <IconAction
          id="page-back"
          icon="back"
          label={backLabel}
          disabled={backDisabled}
          onPress={onBack}
        />
        <Box flexDirection="column" flexGrow={1} flexShrink={1}>
          <Text size="heading" weight="semibold" wrap="truncate-middle">
            {title}
          </Text>
          {subtitle && (
            <Text dimColor size="footnote" wrap="truncate-end">
              {subtitle}
            </Text>
          )}
        </Box>
        {actions}
      </Box>
    }
  >
    <Box flexDirection="column" gap="lg">
      {children}
    </Box>
  </Frame>
);

/** Footer links at opposite edges, wrapping when the pane is narrow. */
export const PageLinks = ({ children }: { children: RenderChildren }) => (
  <Box
    alignItems="center"
    justifyContent="space-between"
    flexWrap="wrap"
    columnGap="xs"
  >
    {children}
  </Box>
);
