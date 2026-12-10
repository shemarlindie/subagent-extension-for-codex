import type { SettingsSearch } from "../../../../../panel/features/settings/search/settings-search.ts";
import {
  differs,
  sectionsForm,
  type SettingSection,
} from "../../../../../panel/features/settings/settings-layout.ts";
import { Action } from "../../ui/action.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { ModelScopes } from "./model-scopes.tsx";
import { helpText, SettingRowView } from "./setting-row.tsx";
import type { SettingsForm } from "./settings-form.ts";

type PolicyProps = {
  groups: SettingSection["policyGroups"];
  title: string;
};

/** Each provider's managed policy, which settings can't change. */
const Policy = ({ groups = [], title }: PolicyProps) => (
  <Box flexDirection="column" gap={1}>
    {groups.map(({ title: name, description, facts }) => (
      <Box flexDirection="column">
        {name !== title && <Text bold>{name}</Text>}
        <Help>{description}</Help>
        {facts.map(({ label, detail }) => (
          <Box columnGap={1}>
            <Text>{label}:</Text>
            <Box flexShrink={1}>
              <Text dimColor>{detail}</Text>
            </Box>
          </Box>
        ))}
      </Box>
    ))}
  </Box>
);

type SettingsSectionProps = {
  section: SettingSection;
  result: ReturnType<SettingsSearch["sectionResult"]>;
  form: SettingsForm;
  searching: boolean;
};

/** A section's settings that match the search, and how to reset them. */
export function SettingsSectionView({
  section,
  result,
  form,
  searching,
}: SettingsSectionProps) {
  const resets = sectionsForm([section], form.settings.defaults);

  return (
    <Box flexDirection="column" gap={1}>
      {section.help?.length ? <Help>{helpText(section.help)}</Help> : null}
      {result.rows.map(({ row, scopes, match }) => {
        if (row.kind === "models") {
          return <ModelScopes scopes={scopes} form={form} />;
        }

        return match ? (
          <SettingRowView
            row={row}
            form={form}
            explanation={match.explanation}
          />
        ) : null;
      })}
      {result.policy && (
        <Policy groups={section.policyGroups} title={section.title} />
      )}
      {/* A reset includes settings a search hides, so it waits until then. */}
      {!searching && differs(resets, form.form) && (
        <Action
          id={`reset-${section.id}`}
          label="Reset to defaults"
          quiet
          onPress={() => form.apply(resets)}
        />
      )}
    </Box>
  );
}
