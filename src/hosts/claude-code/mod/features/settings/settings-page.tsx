import type { RenderChildren } from "claude-code";

import {
  NO_RESULTS_HINT,
  searchSummary,
  settingsSearch,
  type SettingsSearch,
} from "../../../../../panel/features/settings/search/settings-search.ts";
import {
  aboutProviders,
  aboutSearchMatches,
} from "../../../../../panel/features/settings/settings-about-search.ts";
import {
  activeSection,
  saveButtonText,
} from "../../../../../panel/features/settings/settings-layout.ts";
import {
  TRANSFER_KEYWORDS,
  TRANSFER_TITLE,
} from "../../../../../panel/features/settings/settings-transfer-search.ts";
import { Action } from "../../ui/action.tsx";
import { Box, Button, Text } from "../../ui/elements.ts";
import { Help, Loading, Notice } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { Page } from "../../ui/page.tsx";
import { view } from "../../ui/view.ts";
import { About } from "./about.tsx";
import {
  DISCARDING,
  settingsForm,
  type SettingsForm,
} from "./settings-form.ts";
import { SettingsSectionView } from "./settings-section.tsx";
import { Transfer } from "./transfer.tsx";

const QUERY = "page:query";

type SectionView = {
  id: string;
  title: string;
  group?: string | undefined;
  edits?: number | undefined;
  matches: number;
  score: number;
  content: () => RenderChildren;
};

/** Every section, with how well it matches the search. */
function sectionViews(
  form: SettingsForm,
  search: SettingsSearch,
): SectionView[] {
  const providers = aboutProviders(form.settings.section_input?.providers);

  return [
    ...form.shown.map((section, index) => {
      const result = search.sectionResult(section);

      return {
        id: section.id,
        title: section.title,
        group: section.group,
        edits: form.edits[index],
        matches: result.matches.length,
        score: Math.min(...result.matches.map(({ score }) => score)),
        content: () => (
          <SettingsSectionView
            section={section}
            result={result}
            form={form}
            searching={search.active}
          />
        ),
      };
    }),
    {
      id: "transfer",
      title: TRANSFER_TITLE,
      matches: search.matches(TRANSFER_KEYWORDS) ? 1 : 0,
      score: 3,
      content: () => <Transfer edited={form.total > 0} />,
    },
    {
      id: "about",
      title: "About",
      matches: aboutSearchMatches(search, providers),
      score: 3,
      content: () => <About search={search} />,
    },
  ];
}

type SectionTabsProps = {
  sections: SectionView[];
  active: string | undefined;
};

/** Switches between sections, with each one's unsaved changes. */
function SectionTabs({ sections, active }: SectionTabsProps) {
  const { controller, host } = view();

  return (
    <Box columnGap={3} flexWrap="wrap">
      {sections.map(({ id, title, group, edits }) => (
        <Button
          key={`section-${id}`}
          label={title}
          plain
          onPress={() => {
            controller.dialogs.saveSettingsSection(id);
            host.redraw();
          }}
        >
          <Text
            bold={id === active}
            underline={id === active}
            dimColor={id !== active}
          >
            {group ? `${group}: ` : ""}
            {title}
            {edits ? ` (${edits})` : ""}
          </Text>
        </Button>
      ))}
    </Box>
  );
}

/** The sections a search matches, best first, or the chosen section. */
function Sections({ form }: { form: SettingsForm }) {
  const { controller, local } = view();
  const query = local.get(QUERY, "");
  const search = settingsSearch(query);
  const sections = sectionViews(form, search);

  if (!search.active) {
    const active = activeSection(
      controller.dialogs.lastSettingsSection(),
      sections,
    );

    return (
      <Box flexDirection="column" gap={1}>
        <SectionTabs sections={sections} active={active} />
        {sections.find(({ id }) => id === active)?.content()}
      </Box>
    );
  }

  const found = sections
    .filter(({ matches }) => matches)
    .toSorted((a, b) => a.score - b.score);

  const results = found.reduce((sum, { matches }) => sum + matches, 0);

  return (
    <Box flexDirection="column" gap={1}>
      <Box columnGap={2}>
        <Text dimColor>{searchSummary(query, results, found.length)}</Text>
        <Action
          id="settings-search-clear"
          label="Clear search"
          quiet
          onPress={() => local.set(QUERY, "")}
        />
      </Box>
      {!results && <Help>{NO_RESULTS_HINT}</Help>}
      {found.map(({ title, content }) => (
        <Box flexDirection="column">
          <Text bold underline>
            {title}
          </Text>
          {content()}
        </Box>
      ))}
    </Box>
  );
}

/** Asks before unsaved changes are lost. */
function DiscardPrompt() {
  const { controller, local } = view();

  return (
    <Notice tone="warning">
      <Text bold>Discard unsaved changes?</Text>
      <Box columnGap={2}>
        <Action
          id="settings-keep"
          label="Keep editing"
          primary
          onPress={() => local.set(DISCARDING, false)}
        />
        <Action
          id="settings-discard"
          label="Discard"
          onPress={() => {
            controller.guardDismiss(undefined);
            controller.backFromSettings();
          }}
        />
      </Box>
    </Notice>
  );
}

/** Settings, saved together, with search across every section. */
export function SettingsPage() {
  const { controller, state, local } = view();
  const { dialog, busy, formError } = state;
  controller.ensureSettingsLoaded();
  const form = settingsForm();
  const error = dialog?.kind === "settings" ? dialog.error : undefined;
  const total = form?.total ?? 0;

  const save = async () => {
    const refused = await form?.save();
    if (!refused) return;
    local.hold(QUERY, "");
    controller.dialogs.saveSettingsSection(refused);
  };

  return (
    <Page
      title="Settings"
      backLabel="Tasks"
      backDisabled={busy}
      onBack={() => controller.backFromSettings()}
      actions={
        <Action
          id="settings-save"
          label={saveButtonText(busy, total)}
          primary
          disabled={busy || !total}
          onPress={save}
        />
      }
    >
      <Box flexDirection="column" gap={1}>
        {total > 0 && local.get(DISCARDING, false) && <DiscardPrompt />}
        {formError && <Text color="error">{formError}</Text>}
        {form && (
          <Field
            id="settings-search"
            label="Search settings"
            value={local.get(QUERY, "")}
            onInput={(text) => local.hold(QUERY, text)}
          />
        )}
        {form && <Sections form={form} />}
        {!form && !error && <Loading label="Loading settings…" />}
        {error && (
          <Box columnGap={2}>
            <Text color="error">{error}</Text>
            <Action
              id="settings-retry"
              label="Retry"
              onPress={() => controller.panelSettings.open()}
            />
          </Box>
        )}
      </Box>
    </Page>
  );
}
