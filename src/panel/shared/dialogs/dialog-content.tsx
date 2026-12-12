import { memo } from "react";

import type { ModalDialog } from "./dialog-definition.ts";
import { DialogHeading } from "./dialog-heading.tsx";
import { dialogDefinition } from "./dialog-registry.ts";
import { DialogSubtitle } from "./dialog-subtitle.tsx";

type DialogContentProps = { dialog: ModalDialog };

/** Only rebuild the heading and form when the dialog changes. */
export const DialogContent = memo(function DialogContent({
  dialog,
}: DialogContentProps) {
  const definition = dialogDefinition(dialog);
  const title = definition.title(dialog);
  const content = definition.render(dialog);
  if (title == null) return content;
  const subtitle = definition.subtitle && <DialogSubtitle dialog={dialog} />;

  return (
    <>
      <DialogHeading title={title} subtitle={subtitle}>
        {definition.headingActions?.(dialog)}
      </DialogHeading>
      {content}
    </>
  );
});
