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

/** How far a filled button reaches past a plain one on each side, in columns. */
const FILL_COLUMNS = 0.715;

/**
 * Views or filters to switch between, with the chosen one filled. The fill
 * reaches into the gaps, so the other tabs stay in place.
 */
export function Tabs<Id extends string>({
  id,
  tabs,
  current,
  onSelect,
}: TabsProps<Id>) {
  const reach = isTerminal() ? 0 : FILL_COLUMNS;

  return (
    <Box
      columnGap={isTerminal() ? 2 : 0.8}
      rowGap={0.4}
      flexWrap="wrap"
      alignItems="center"
      paddingLeft={reach}
    >
      {tabs.map((tab) => {
        const chosen = tab.id === current;

        return (
          <Box marginX={chosen ? -reach : 0} flexShrink={0}>
            <Button
              key={`${id}-${tab.id}`}
              label={tab.label}
              {...(chosen ? {} : { plain: true })}
              onPress={() => onSelect(tab.id)}
            >
              <Text size="footnote" dimColor={!chosen} tabular>
                {tab.label}
                {tab.detail && <Text dimColor>{` ${tab.detail}`}</Text>}
              </Text>
            </Button>
          </Box>
        );
      })}
    </Box>
  );
}
