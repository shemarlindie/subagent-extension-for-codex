import { actionPress, IconAction, type ActionProps } from "./action.tsx";
import { Box, Button, Text } from "./elements.ts";
import { Popover, popoverToggle } from "./popover.tsx";

type MenuItem = Pick<ActionProps, "id" | "label" | "disabled" | "onPress">;

/** A conditional action can be left out with &&. */
export type MenuItems = (MenuItem | false | undefined)[];

const WIDTH = 25;

type MenuItemButtonProps = { id: string; item: MenuItem };

const MenuItemButton = ({ id, item }: MenuItemButtonProps) => (
  <Button
    key={id}
    label={item.label}
    plain
    onPress={actionPress(item.onPress, item.disabled)}
  >
    <Box paddingX="sm" paddingY="xs">
      <Text dimColor={Boolean(item.disabled)} wrap="truncate-end">
        {item.label}
      </Text>
    </Box>
  </Button>
);

/** A button that opens a list of actions. Choosing one closes it. */
export const Menu = ({ id, items }: { id: string; items: MenuItems }) => (
  <Popover
    id={id}
    width={WIDTH}
    trigger={
      <IconAction
        id={`menu-${id}`}
        icon="more"
        iconSize={14}
        label="More actions"
        onPress={popoverToggle(id)}
      />
    }
    content={() =>
      items.map(
        (item) =>
          item && <MenuItemButton id={`${id}-${item.id}`} item={item} />,
      )
    }
  />
);
