import { IconAction } from "./action.tsx";
import { copyIcon, copyPress } from "./copied.ts";

type CopyButtonProps = {
  /** Keys the copied check, so it shows on this button alone. */
  id: string;
  text: string;
  /** What a screen reader announces. */
  label?: string;
};

/**
 * An icon button that copies, showing a check for a moment after. The copy
 * shape fills its square, so it draws smaller than other icons to look the
 * same size beside them.
 */
export const CopyButton = ({ id, text, label = "Copy" }: CopyButtonProps) => (
  <IconAction
    id={id}
    icon={copyIcon(id)}
    iconSize={12}
    label={label}
    quiet
    onPress={copyPress(id, text)}
  />
);
