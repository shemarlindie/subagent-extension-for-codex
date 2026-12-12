import { Dialog } from "@base-ui/react/dialog";
import type { ReactNode } from "react";

import { useSnapshot } from "../../app/state/controller-context.tsx";
import { ActionFailureBanner } from "../components/action-failure/action-failure-banner.tsx";
import { buttonClass } from "../components/button/button.tsx";
import { Icon } from "../components/icons/icons.tsx";

type DialogHeadingProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  children?: ReactNode;
};

export function DialogHeading({
  title,
  subtitle,
  children,
}: DialogHeadingProps) {
  const { busy, dialog } = useSnapshot(["busy", "dialog"]);
  if (title == null) return null;

  return (
    <>
      <div className="dialog-heading">
        <Dialog.Title id="dialog-title">{title}</Dialog.Title>
        {children}
        <Dialog.Close
          type="button"
          className={buttonClass("ghost", { className: "dialog-close" })}
          aria-label="Close"
          disabled={busy}
        >
          <Icon name="close" size={10} />
        </Dialog.Close>
      </div>
      {subtitle}
      {dialog && <ActionFailureBanner />}
    </>
  );
}
