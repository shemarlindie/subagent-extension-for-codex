import type { ReactNode } from "react";

import { ClampedText } from "../clamped-text/clamped-text.tsx";

/** Colors the notice's left bar; `warning` is the default and `plain` has no accent. */
type NoticeTone = "warning" | "error" | "info" | "plain";

interface NoticeProps {
  tone?: NoticeTone;
  className?: string;
  children: ReactNode;
}

const noticeClass = (className?: string) =>
  className ? `notice ${className}` : "notice";

export function Notice({ tone = "warning", className, children }: NoticeProps) {
  return (
    <div className={noticeClass(className)} data-tone={tone}>
      {children}
    </div>
  );
}

// The expanded panel clamps notices so the fixed header leaves room for evidence.
export function NoticeText({ children }: { children: ReactNode }) {
  return <ClampedText className="notice-text">{children}</ClampedText>;
}
