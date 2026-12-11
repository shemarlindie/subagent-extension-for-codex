import { IconAction, type ActionProps } from "./action.tsx";
import { Box, Button, Text } from "./elements.ts";
import { Popover, popoverToggle } from "./popover.tsx";
import { view } from "./view.ts";

export type MenuItem = Pick<
  ActionProps,
  "id" | "label" | "disabled" | "onPress"
>;

const WIDTH = 25;

type MenuItemButtonProps = { id: string; item: MenuItem };

const MenuItemButton = ({ id, item }: MenuItemButtonProps) => (
  <Button
    key={id}
    label={item.label}
    plain
    onPress={({ surface }) => {
      if (item.disabled) return;

      view().controller.run(async () => {
        await item.onPress(surface);
      });
    }}
  >
    <Box paddingX="sm" paddingY="xs">
      <Text dimColor={Boolean(item.disabled)} wrap="truncate-end">
        {item.label}
      </Text>
    </Box>
  </Button>
);

/** A button that opens a list of actions. Choosing one closes it. */
export const Menu = ({ id, items }: { id: string; items: MenuItem[] }) => (
  <Popover
    id={id}
    width={WIDTH}
    trigger={
      <IconAction
        id={`menu-${id}`}
        icon="more"
        label="More actions"
        onPress={popoverToggle(id)}
      />
    }
    content={() =>
      items.map((item) => (
        <MenuItemButton id={`${id}-${item.id}`} item={item} />
      ))
    }
  />
);
