import { Action, type ActionProps } from "./action.tsx";
import { Box } from "./elements.ts";
import { view } from "./view.ts";

export type MenuItem = Omit<ActionProps, "quiet">;

const menuKey = (id: string) => `menu:${id}`;

/** The button that opens a menu. `MenuItems` draws its items. */
export function MenuButton({
  id,
  label = "⋯",
}: {
  id: string;
  label?: string;
}) {
  const { local } = view();

  return (
    <Action
      id={`menu-${id}`}
      label={label}
      quiet
      onPress={() => local.toggle(menuKey(id))}
    />
  );
}

/**
 * An open menu's items, below the row that holds its button, since a pane has
 * no popups. Choosing one closes the menu.
 */
export function MenuItems({ id, items }: { id: string; items: MenuItem[] }) {
  const { local } = view();
  if (!local.get(menuKey(id), false)) return null;

  return (
    <Box columnGap={1} flexWrap="wrap" paddingLeft={2}>
      {items.map((item) => (
        <Action
          {...item}
          id={`${id}-${item.id}`}
          onPress={(surface) => {
            local.set(menuKey(id), false);

            return item.onPress(surface);
          }}
        />
      ))}
    </Box>
  );
}
