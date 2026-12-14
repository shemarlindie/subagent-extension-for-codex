import { Box, Button, Text } from "./elements.ts";
import { isTerminal, view } from "./view.ts";

type TabItem<Id extends string> = {
  id: Id;
  label: string;
  /** A fixed-width mark keeps neighboring tabs still as answers change. */
  mark?: { symbol: string; label: string };
};

type TabsProps<Id extends string> = {
  /** Starts each tab's button ID. */
  id: string;
  tabs: readonly TabItem<Id>[];
  current: Id;
  onSelect: (id: Id) => void;
};

/** Views or filters to switch between, with the chosen one filled. */
export const Tabs = <Id extends string>({
  id,
  tabs,
  current,
  onSelect,
}: TabsProps<Id>) => (
  <Box
    columnGap={isTerminal() ? 2 : 0}
    rowGap={0.4}
    flexWrap="wrap"
    alignItems="center"
  >
    {tabs.map((tab) => {
      const chosen = tab.id === current;

      const label = (
        <Text size="footnote" weight="medium" dimColor={!chosen} tabular>
          {tab.label}
          {tab.mark && " "}
          {tab.mark && (
            <Text mono dimColor>
              {tab.mark.symbol}
            </Text>
          )}
        </Text>
      );

      return (
        <Button
          key={`${id}-${tab.id}`}
          label={[tab.label, tab.mark?.label, chosen && "selected"]
            .filter(Boolean)
            .join(", ")}
          {...(chosen ? {} : { plain: true })}
          onPress={() => onSelect(tab.id)}
        >
          {chosen || view().surface !== "desktop" ? (
            label
          ) : (
            <Box paddingX="md" minHeight={1.4} alignItems="center">
              {label}
            </Box>
          )}
        </Button>
      );
    })}
  </Box>
);
