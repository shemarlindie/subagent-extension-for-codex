import type { ComponentProps, ReactNode } from "react";

import { ClampedText } from "../clamped-text/clamped-text.tsx";
import { Icon, type IconName } from "../icons/icons.tsx";

type NoticeProps = ComponentProps<"div"> & {
  tone: "plain" | "info" | "warning" | "error";
  icon?: IconName;
  heading?: ReactNode;
  message: ReactNode;
  metadata?: ReactNode;
  inlineAction?: ReactNode;
  actions?: ReactNode;
};

/** A message with an optional inline action. Children span the full width above the action row. */
export function Notice({
  tone,
  icon = tone === "warning" || tone === "error" ? "alert-triangle" : "info",
  heading,
  message,
  metadata,
  inlineAction,
  actions,
  children,
  className,
  ...props
}: NoticeProps) {
  return (
    <div
      {...props}
      className={className ? `notice ${className}` : "notice"}
      data-tone={tone}
    >
      <div className="notice-row">
        <div className="notice-summary">
          <Icon
            name={icon}
            size={15}
            strokeWidth={2.25}
            className="notice-icon"
          />
          <div className="notice-copy">
            {heading && <h3>{heading}</h3>}
            {message && <div className="notice-message">{message}</div>}
            {metadata && <div className="notice-meta">{metadata}</div>}
          </div>
        </div>
        {inlineAction}
      </div>
      {children}
      {actions && <div className="notice-actions">{actions}</div>}
    </div>
  );
}

/** Expandable text for long requests in the panel. */
export function NoticeText({ children }: { children: ReactNode }) {
  return <ClampedText className="notice-text">{children}</ClampedText>;
}
