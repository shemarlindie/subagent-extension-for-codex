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
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Divider } from "../../ui/divider.tsx";
import { Box, Select } from "../../ui/elements.ts";
import { Failure, Help, Loading } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { Notice } from "../../ui/notice.tsx";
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

/** The sections a search matches, best first, or the chosen section. */
function Sections({ form }: { form: SettingsForm }) {
  const { controller, host, local } = view();
  const query = local.get(QUERY, "");
  const search = settingsSearch(query);
  const sections = sectionViews(form, search);

  const active = activeSection(
    controller.dialogs.lastSettingsSection(),
    sections,
  );

  const found = sections
    .filter(({ matches }) => matches)
    .toSorted((a, b) => a.score - b.score);

  const results = found.reduce((sum, { matches }) => sum + matches, 0);

  return (
    <Box flexDirection="column" gap="lg">
      <Box columnGap="xs" alignItems="center" justifyContent="space-between">
        {/* The section keeps its whole name and the search takes the rest. */}
        <Box flexShrink={0}>
          {search.active ? (
            <Action
              id="settings-search-clear"
              label="Clear search"
              quiet
              onPress={() => local.set(QUERY, "")}
            />
          ) : (
            <Select
              key="settings-section"
              value={active ?? ""}
              options={sections.map(({ id, title, group, edits }) => ({
                value: id,
                label: `${group ? `${group} · ` : ""}${title}${edits ? ` (${edits} unsaved)` : ""}`,
              }))}
              onSelect={(id) => {
                controller.dialogs.saveSettingsSection(id);
                host.redraw();
              }}
            />
          )}
        </Box>
        <Box flexGrow={1} flexShrink={1} justifyContent="flex-end">
          <Field
            id="settings-search"
            placeholder="Search settings"
            value={query}
            onInput={(text) => local.set(QUERY, text)}
          />
        </Box>
      </Box>
      {search.active && (
        <Help>
          {searchSummary(query, results, found.length)}
          {results ? "" : `. ${NO_RESULTS_HINT}`}
        </Help>
      )}
      {search.active
        ? found.map(({ title, content }) => (
            <Box flexDirection="column" gap="sm">
              <Divider label={title} />
              {content()}
            </Box>
          ))
        : sections.find(({ id }) => id === active)?.content()}
    </Box>
  );
}

/** Asks before unsaved changes are lost. */
function DiscardPrompt() {
  const { controller, local } = view();

  return (
    <Notice tone="warning" heading="Discard unsaved changes?">
      <Actions>
        <Action
          id="settings-discard"
          label="Discard"
          onPress={() => {
            controller.guardDismiss(undefined);
            controller.backFromSettings();
          }}
        />
        <Action
          id="settings-keep"
          label="Keep editing"
          primary
          onPress={() => local.set(DISCARDING, false)}
        />
      </Actions>
    </Notice>
  );
}

/** Settings, saved together, with search across every section. */
export function SettingsPage() {
  const { controller, state, local, host, surface } = view();
  const { dialog, busy, formError } = state;
  controller.ensureSettingsLoaded();
  const form = settingsForm();
  const error = dialog?.kind === "settings" ? dialog.error : undefined;
  const total = form?.total ?? 0;

  const save = async () => {
    const refused = await form?.save();

    if (refused) {
      local.hold(QUERY, "");
      controller.dialogs.saveSettingsSection(refused);
    }

    if (refused || controller.getSnapshot().formError) {
      await host.scrollTo("start");
    }
  };

  const saveButton = (id: string) => (
    <Action
      id={id}
      label={saveButtonText(busy, total)}
      primary
      disabled={busy || !total}
      onPress={save}
    />
  );

  return (
    <Page
      title="Settings"
      backLabel="Tasks"
      backDisabled={busy}
      onBack={() => controller.backFromSettings()}
      actions={saveButton("settings-save")}
    >
      {total > 0 && local.get(DISCARDING, false) && <DiscardPrompt />}
      {formError && <Failure>{formError}</Failure>}
      {form && <Sections form={form} />}
      {!form && !error && <Loading label="Loading settings…" />}
      {error && (
        <Box columnGap="sm" alignItems="center">
          <Failure>{error}</Failure>
          <Action
            id="settings-retry"
            label="Retry"
            onPress={() => controller.panelSettings.open()}
          />
        </Box>
      )}
      {surface === "desktop" && total > 0 && (
        <Actions>{saveButton("settings-save-end")}</Actions>
      )}
    </Page>
  );
}
