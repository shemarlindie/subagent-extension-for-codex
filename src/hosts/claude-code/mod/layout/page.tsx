import type { RenderChildren } from "claude-code";

import {
  CONNECTION,
  connectionTrouble,
} from "../../../../panel/app/state/connection.ts";
import { IconAction, type PressProps } from "../ui/action.tsx";
import { Box, Text } from "../ui/elements.ts";
import { isTerminal, view } from "../ui/view.ts";
import { Frame } from "./frame.tsx";

type HeadingProps = {
  title: RenderChildren;
  subtitle?: string | undefined;
  back?: PressProps;
  actions?: RenderChildren;
};

/** Give the title the remaining width so long text never squeezes a button. */
export const Heading = ({ title, subtitle, back, actions }: HeadingProps) => {
  const { connection } = view().state;

  const warning = connectionTrouble(connection);

  if (warning) {
    subtitle = connection === CONNECTION.failed ? "Offline" : "Reconnecting…";
  }

  return (
    <Box columnGap={isTerminal() ? 1 : 0.4} alignItems="center">
      {back && <IconAction {...back} icon="back" />}
      <Box
        flexDirection="column"
        width={0}
        flexGrow={1}
        paddingRight={actions ? "xs" : 0}
      >
        {typeof title === "string" ? (
          <Text size="heading" weight="semibold" wrap="truncate-end">
            {title}
          </Text>
        ) : (
          title
        )}
        {subtitle && (
          <Text
            size="footnote"
            wrap="truncate-end"
            {...(warning ? { color: "warning" } : { dimColor: true })}
          >
            {subtitle}
          </Text>
        )}
      </Box>
      {actions}
    </Box>
  );
};

type PageProps = Pick<HeadingProps, "subtitle" | "actions"> & {
  title: string;
  backLabel: string;
  backDisabled?: boolean;
  onBack: () => unknown;
  footer?: RenderChildren;
  children: RenderChildren;
};

/** A page that takes the pane's place until the user goes back. */
export const Page = ({
  backLabel,
  backDisabled,
  onBack,
  footer,
  children,
  ...heading
}: PageProps) => (
  <Frame
    footer={footer}
    header={
      <Heading
        {...heading}
        back={{
          id: "page-back",
          label: backLabel,
          disabled: backDisabled,
          onPress: onBack,
        }}
      />
    }
  >
    <Box flexDirection="column" gap="md">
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
    gap="xs"
  >
    {children}
  </Box>
);
