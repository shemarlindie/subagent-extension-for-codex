import { Box, Button, Text } from "./elements.ts";
import { isTerminal } from "./view.ts";

type TabItem<Id extends string> = {
  id: Id;
  label: string;
  /** Muted text after the label, such as a count. */
  detail?: string;
};

type TabsProps<Id extends string> = {
  /** Starts each tab's button ID. */
  id: string;
  tabs: TabItem<Id>[];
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
    columnGap={isTerminal() ? 2 : 0.5}
    rowGap={0.4}
    flexWrap="wrap"
    alignItems="center"
  >
    {tabs.map((tab) => {
      const chosen = tab.id === current;

      return (
        <Button
          key={`${id}-${tab.id}`}
          label={tab.label + (chosen ? ", selected" : "")}
          {...(chosen ? {} : { plain: true })}
          onPress={() => onSelect(tab.id)}
        >
          <Text
            size="footnote"
            weight={chosen ? "medium" : "regular"}
            dimColor={!chosen}
            tabular
          >
            {tab.label}
            {tab.detail && <Text dimColor>{` ${tab.detail}`}</Text>}
          </Text>
        </Button>
      );
    })}
  </Box>
);
