import type { RenderChildren } from "claude-code";

import {
  checkoutOptions,
  type CheckoutExpansion,
} from "../../../../../panel/features/delegation/fields/checkout-options.ts";
import type { Project } from "../../../../../panel/features/projects/types.ts";
import { Action } from "../../ui/action.tsx";
import { disclosureLabel, DisclosureRow } from "../../ui/disclosure.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { SearchField } from "../../ui/field.tsx";
import { MARK_COLUMNS } from "../../ui/marked.tsx";
import { Option } from "../../ui/option.tsx";
import { RowButton } from "../../ui/row-button.tsx";
import { view } from "../../ui/view.ts";

type CheckoutChoiceProps = {
  id: string;
  scope: "new-task" | "dialog";
  projects: Project[];
  value: string;
  loading: boolean;
  disabled: boolean;
  onSelect: (repository: string) => void;
  children?: RenderChildren;
};

/** Both task forms choose an explicit checkout. Search includes folded worktrees. */
export function CheckoutChoice({
  id,
  scope,
  projects,
  value,
  loading,
  disabled,
  onSelect,
  children,
}: CheckoutChoiceProps) {
  const { local } = view();
  const key = `${scope}:checkout`;
  const query = local.get(key + ":query", "");
  const search = query.trim().toLowerCase();

  const options = checkoutOptions(
    projects,
    value,
    local.get<CheckoutExpansion>(key + ":group"),
    (group) => local.set(key + ":group", group),
  );

  const selected = options.find((row) => row.value === value);
  const open = !disabled && local.get(key, false);

  const toggle = () => {
    local.hold(key + ":query", "");
    local.set(key, !open);
  };

  const shown = options.filter((row) =>
    search
      ? !row.disclosure &&
        [row.label, row.searchValue, row.description].some((text) =>
          text?.toLowerCase().includes(search),
        )
      : row.nested !== "collapsed",
  );

  return (
    <Box flexDirection="column" gap="xs">
      <Box columnGap="sm" rowGap="xs" alignItems="center" flexWrap="wrap">
        <Box flexDirection="column" flexGrow={1} flexShrink={1}>
          <Text>
            {loading
              ? "Loading projects…"
              : (selected?.label ?? "Choose a project")}
          </Text>
          {selected && <Help>{selected.description}</Help>}
        </Box>
        <Box columnGap="xs">
          <Action
            id={id}
            label={open ? "Close" : "Choose"}
            disabled={disabled || loading}
            onPress={toggle}
          />
          {children}
        </Box>
      </Box>
      {open && (
        <Box flexDirection="column" gap="xs">
          <SearchField
            id={id + "-search"}
            placeholder="Project, path or branch"
            value={query}
            onInput={(text) => local.set(key + ":query", text)}
          />
          {!shown.length && <Help>No matching checkouts</Help>}
          {shown.map(({ project, label, disclosure, description, nested }) =>
            disclosure ? (
              <RowButton
                id={id + "-group-" + project.repository}
                label={disclosureLabel(label, disclosure.expanded)}
                onPress={disclosure.toggle}
              >
                <DisclosureRow title={label} open={disclosure.expanded} />
              </RowButton>
            ) : (
              <Box
                flexDirection="column"
                paddingLeft={nested && !search ? MARK_COLUMNS : 0}
              >
                <Option
                  id={id + "-" + project.repository}
                  label={label}
                  help={description}
                  checked={value === project.repository}
                  radio
                  onPress={() => {
                    toggle();
                    onSelect(project.repository);
                  }}
                />
              </Box>
            ),
          )}
        </Box>
      )}
    </Box>
  );
}
