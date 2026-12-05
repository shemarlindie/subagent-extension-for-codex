import { Collapsible } from "@base-ui/react/collapsible";

import { Chevron } from "../../shared/components/chevron.tsx";
import { Icon } from "../../shared/components/icons/icons.tsx";
import { TooltipWrapper } from "../../shared/components/tooltip.tsx";
import type { TreeNode } from "./changed-file-tree-nodes.ts";
import { isViewed } from "./use-viewed-files.ts";

export type ChangedFileTreeItemProps = {
  node: TreeNode;
  viewed: ReadonlyMap<string, string>;
  activePath: string;
  onSelect: (path: string) => void;
};

const STATUS_LETTERS = { added: "A", modified: "M", deleted: "D" };

export function ChangedFileTreeItem({
  node,
  viewed,
  activePath,
  onSelect,
}: ChangedFileTreeItemProps) {
  if (node.kind === "directory") {
    return (
      <Collapsible.Root defaultOpen render={<li />}>
        <TooltipWrapper label={node.path}>
          <Collapsible.Trigger className="changed-file-tree-directory">
            <Chevron size={10} />
            <span className="changed-file-tree-name text-ellipsis">
              {node.name}/
            </span>
          </Collapsible.Trigger>
        </TooltipWrapper>
        <Collapsible.Panel>
          <ul className="changed-file-tree-items">
            {node.children.map((child) => (
              <ChangedFileTreeItem
                key={
                  child.kind === "directory"
                    ? `${child.path}/`
                    : child.file.path
                }
                node={child}
                viewed={viewed}
                activePath={activePath}
                onSelect={onSelect}
              />
            ))}
          </ul>
        </Collapsible.Panel>
      </Collapsible.Root>
    );
  }

  const { path, status } = node.file;
  const read = isViewed(viewed, node.file);

  return (
    <li>
      <TooltipWrapper label={path}>
        <button
          type="button"
          className="changed-file-tree-file"
          aria-label={path}
          aria-description={`${status}${read ? ", viewed" : ""}`}
          aria-current={path === activePath ? "location" : undefined}
          data-viewed={read || undefined}
          onClick={() => onSelect(path)}
        >
          <span
            className="changed-file-tree-status"
            data-status={status}
            aria-hidden
          >
            {STATUS_LETTERS[status]}
          </span>
          <span className="changed-file-tree-name text-ellipsis">
            {node.name}
          </span>
          {read && (
            <span className="changed-file-tree-viewed" aria-hidden>
              <Icon name="check" size={12} />
            </span>
          )}
        </button>
      </TooltipWrapper>
    </li>
  );
}
