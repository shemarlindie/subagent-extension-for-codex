import { Collapsible } from "@base-ui/react/collapsible";
import { useCallback, useRef, type ReactNode } from "react";

import { Chevron } from "../../../../shared/components/chevron.tsx";
import {
  Icon,
  type IconName,
} from "../../../../shared/components/icons/icons.tsx";
import { useAnimatedHeight } from "../../../../shared/components/motion/use-animated-height.ts";

type ChildCardProps = {
  watchFocus: (node: HTMLElement | null) => (() => void) | undefined;
  id?: string;
  icon?: IconName;
  title: string;
  status: string;
  preview?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  eventId?: number;
  arriving?: boolean;
  children: ReactNode;
};

/** A disclosure for one child's history or the pinned roster. */
export function ChildCard({
  watchFocus,
  id,
  icon = "child-agent",
  title,
  status,
  preview,
  open,
  onOpenChange,
  eventId,
  arriving,
  children,
}: ChildCardProps) {
  const root = useRef<HTMLDivElement>(null);

  const mount = useCallback(
    (node: HTMLDivElement | null) => {
      root.current = node;

      return watchFocus(node);
    },
    [watchFocus],
  );

  useAnimatedHeight(root, eventId, arriving);

  return (
    <Collapsible.Root
      ref={mount}
      className="chat-child"
      data-chat-item={id}
      data-agent={id}
      open={open}
      onOpenChange={onOpenChange}
    >
      <Collapsible.Trigger className="chat-child-trigger">
        <Icon name={icon} size={16} />
        <span className="chat-child-name text-ellipsis">{title}</span>
        <span className="chat-child-status text-ellipsis" title={status}>
          {status}
        </span>
        <Chevron size={9} />
        {preview && (
          <span className="chat-child-latest text-ellipsis">{preview}</span>
        )}
      </Collapsible.Trigger>
      <Collapsible.Panel className="collapse-panel">
        {children}
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}
