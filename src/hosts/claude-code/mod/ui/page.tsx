import type { RenderChildren } from "claude-code";

import { Action } from "./action.tsx";
import { Box, Text } from "./elements.ts";

type PageProps = {
  title: string;
  /** Muted text under the title. */
  subtitle?: string | undefined;
  backLabel: string;
  backDisabled?: boolean;
  onBack: () => unknown;
  /** Buttons at the end of the title row. */
  actions?: RenderChildren;
  children: RenderChildren;
};

/** A page that takes the pane's place until the user goes back. */
export const Page = ({
  title,
  subtitle,
  backLabel,
  backDisabled = false,
  onBack,
  actions,
  children,
}: PageProps) => (
  <Box flexDirection="column">
    <Box columnGap={2}>
      <Action
        id="page-back"
        label={`‹ ${backLabel}`}
        quiet
        disabled={backDisabled}
        onPress={onBack}
      />
      <Box flexGrow={1} flexShrink={1}>
        <Text bold wrap="truncate-middle">
          {title}
        </Text>
      </Box>
      {actions}
    </Box>
    {subtitle && <Text dimColor>{subtitle}</Text>}
    <Box flexDirection="column" overflowY="scroll">
      {children}
    </Box>
  </Box>
);
