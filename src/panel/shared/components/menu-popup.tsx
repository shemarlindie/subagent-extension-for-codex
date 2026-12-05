import { Menu } from "@base-ui/react/menu";

/** Share the action menu surface for trigger and context menus. */
export function MenuPopup({
  children,
  contextMenu,
  finalFocus,
  sideOffset = 4,
}: Pick<Menu.Popup.Props, "children" | "finalFocus"> & {
  contextMenu?: boolean;
  sideOffset?: number;
}) {
  return (
    <Menu.Portal>
      <Menu.Positioner
        className="menu-positioner"
        align={contextMenu ? undefined : "end"}
        sideOffset={contextMenu ? undefined : sideOffset}
      >
        <Menu.Popup className="menu-popup" finalFocus={finalFocus}>
          {children}
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  );
}
