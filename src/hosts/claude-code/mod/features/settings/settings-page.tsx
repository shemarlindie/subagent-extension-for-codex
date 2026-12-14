import type { RenderChildren } from "claude-code";

import { providerName } from "../../../../../panel/features/providers/provider-name.ts";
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
  saveButtonText,
  type SettingSection,
} from "../../../../../panel/features/settings/settings-layout.ts";
import {
  TRANSFER_KEYWORDS,
  TRANSFER_TITLE,
} from "../../../../../panel/features/settings/settings-transfer-search.ts";
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Divider } from "../../ui/divider.tsx";
import { Box } from "../../ui/elements.ts";
import { Failure, Help, Loading } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { Notice } from "../../ui/notice.tsx";
import { view } from "../../ui/view.ts";
import { PlanUsagePage } from "../providers/plan-usage-meter.tsx";
import { About } from "./about.tsx";
import {
  DISCARDING,
  settingsForm,
  type SettingsForm,
} from "./settings-form.ts";
import { SettingsSectionView } from "./settings-section.tsx";
import { Transfer } from "./transfer.tsx";

const QUERY = "page:query";
/** The open settings page, or nothing for the list of pages. */
const OPEN = "page:settings:open";
/** Plan usage opens from Appearance. */
const USAGE = "usage";

/** One page of settings, as the list and search show it. */
type Entry = {
  id: string;
  title: string;
  /** The sections the page edits, which Cancel puts back. */
  sections: SettingSection[];
  edits: number;
  matches: number;
  /** Smaller scores put direct matches first. */
  score: number;
  /** The first setting a search found on the page. */
  found?: string | undefined;
  content: () => RenderChildren;
};

/** The setting a search found first in a section, by its name. */
function firstFound(result: ReturnType<SettingsSearch["sectionResult"]>) {
  for (const { row, scopes, match } of result.rows) {
    if (row.kind === "models") {
      const scope = scopes.find((entry) => entry.match);
      if (scope) return scope.scope.label;
    } else if (match) {
      return row.label;
    }
  }

  return result.policy ? "Managed policy" : undefined;
}

/** Settings that lead on to related pages. */
const LINKS: Record<string, (form: SettingsForm) => RenderChildren> = {
  approvals: ProjectsLink,
  appearance: UsageLink,
};

/** Every settings page, with how well it matches the search. */
function settingsEntries(form: SettingsForm, search: SettingsSearch): Entry[] {
  const providers = aboutProviders(form.settings.section_input?.providers);

  // A group, such as each provider's settings, shares one page.
  const pages = Map.groupBy(
    form.shown,
    (section) => section.group ?? section.id,
  );

  return [
    ...[...pages].map(([id, sections]): Entry => {
      const grouped = Boolean(sections[0]?.group);

      const results = sections
        .map((section) => {
          const result = search.sectionResult(section);
          const scores = result.matches.map(({ score }) => score);

          return { result, score: Math.min(...scores) };
        })
        .toSorted((a, b) => a.score - b.score);

      const link = LINKS[id];

      return {
        id,
        title: grouped ? id : (sections[0]?.title ?? id),
        sections,
        edits: sections.reduce((sum, section) => sum + form.edits(section), 0),
        matches: results.reduce(
          (sum, { result }) => sum + result.matches.length,
          0,
        ),
        score: results[0]?.score ?? Infinity,
        found: results[0] && firstFound(results[0].result),
        content: () => (
          <Box flexDirection="column" gap="lg">
            {sections.map((section) => (
              <Box flexDirection="column" gap="sm">
                {grouped && <Divider label={section.title} />}
                <SettingsSectionView
                  section={section}
                  form={form}
                  search={search}
                />
              </Box>
            ))}
            {link?.(form)}
          </Box>
        ),
      };
    }),
    {
      id: "transfer",
      title: TRANSFER_TITLE,
      sections: [],
      edits: 0,
      matches: search.matches(TRANSFER_KEYWORDS) ? 1 : 0,
      score: 3,
      content: () => <Transfer edited={form.total > 0} />,
    },
    {
      id: "about",
      title: "About",
      sections: [],
      edits: 0,
      matches: aboutSearchMatches(search, providers),
      score: 3,
      content: () => <About />,
    },
  ];
}

/** The Projects page, which opens only outside a chat. */
function ProjectsLink(form: SettingsForm) {
  const { controller, state } = view();
  if (state.conversation) return null;
  const unsaved = form.total > 0;

  return (
    <NavRow
      id="settings-projects"
      label="Projects"
      icon="code"
      subtitle={unsaved ? "Save or cancel your changes first" : undefined}
      disabled={unsaved || state.busy}
      onPress={() => controller.manageProjects()}
    />
  );
}

/** Plan usage, once the service has read it. */
function UsageLink() {
  const { local, state } = view();
  const { planUsage, workers } = state;
  if (!planUsage) return null;

  return (
    <NavRow
      id="settings-usage"
      label="Plan usage"
      detail={
        planUsage.provider
          ? providerName(planUsage.provider, workers)
          : undefined
      }
      onPress={() => local.navigate(OPEN, USAGE)}
    />
  );
}

/** Opens Settings on one of its pages, such as About for diagnostics. */
export function openSettingsPage(id: string) {
  const { controller, local } = view();
  void controller.settings();

  // Settings stays closed while a dialog or action is open.
  if (controller.getSnapshot().page === "settings") local.navigate(OPEN, id);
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

/** What every settings page shows above its own content. */
function Status({ total }: { total: number }) {
  const { local, state } = view();
  const discarding = total > 0 && local.get(DISCARDING, false);
  if (!discarding && !state.formError) return null;

  return (
    <Box flexDirection="column" gap="sm">
      {discarding && <DiscardPrompt />}
      {state.formError && <Failure>{state.formError}</Failure>}
    </Box>
  );
}

type HomeProps = {
  entries: Entry[] | undefined;
  search: SettingsSearch;
  total: number;
  save: RenderChildren;
};

/** The list of settings pages, or the pages a search found. */
function Home({ entries, search, total, save }: HomeProps) {
  const { controller, local, state } = view();
  const { dialog, busy } = state;
  const error = dialog?.kind === "settings" ? dialog.error : undefined;
  const query = local.get(QUERY, "");

  const found = (entries ?? [])
    .filter(({ matches }) => !search.active || matches)
    .toSorted((a, b) => (search.active ? a.score - b.score : 0));

  const results = found.reduce((sum, { matches }) => sum + matches, 0);

  return (
    <Page
      title="Settings"
      backLabel="Tasks"
      backDisabled={busy}
      onBack={() => controller.backFromSettings()}
      actions={total > 0 && save}
    >
      <Status total={total} />
      {entries && (
        <Box flexDirection="column" gap="sm">
          <Field
            id="settings-search"
            placeholder="Search settings"
            value={query}
            onInput={(text) => local.set(QUERY, text)}
          />
          {search.active && (
            <Help>
              {searchSummary(query, results, found.length)}
              {results ? "" : `. ${NO_RESULTS_HINT}`}
            </Help>
          )}
          <Box flexDirection="column">
            {found.map(({ id, title, edits, found: setting }) => (
              <NavRow
                id={`settings-${id}`}
                label={title}
                subtitle={search.active ? setting : undefined}
                detail={edits ? `${edits} unsaved` : undefined}
                onPress={() => local.navigate(OPEN, id)}
              />
            ))}
          </Box>
        </Box>
      )}
      {!entries && !error && <Loading label="Loading settings…" />}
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
    </Page>
  );
}

/** Settings, saved together, with a page for each section and search across them. */
export function SettingsPage() {
  const { controller, local, host, state } = view();
  controller.ensureSettingsLoaded();
  const form = settingsForm();
  const search = settingsSearch(local.get(QUERY, ""));
  const entries = form && settingsEntries(form, search);
  const open = local.get<string>(OPEN);
  const home = () => local.navigate(OPEN, undefined);

  const save = async (leave: boolean) => {
    const refused = await form?.save();

    // A setting that can't be saved shows its error on its own page.
    if (refused) {
      const section = form?.sections.find(({ id }) => id === refused);
      local.navigate(OPEN, section?.group ?? refused);
    } else if (controller.getSnapshot().formError) {
      await host.scrollTo("start");
    } else if (leave) {
      home();
    }
  };

  const saveButton = (leave: boolean) => (
    <Action
      id="settings-save"
      label={saveButtonText(state.busy, form?.total ?? 0)}
      primary
      disabled={state.busy || !form?.total}
      onPress={() => save(leave)}
    />
  );

  if (open === USAGE) {
    return <PlanUsagePage onBack={() => local.navigate(OPEN, "appearance")} />;
  }

  const entry = entries?.find(({ id }) => id === open);

  if (!form || !entry) {
    return (
      <Home
        entries={entries}
        search={search}
        total={form?.total ?? 0}
        save={saveButton(false)}
      />
    );
  }

  return (
    <Page
      title={entry.title}
      subtitle="Settings"
      backLabel="Settings"
      backDisabled={state.busy}
      onBack={home}
      footer={
        entry.sections.length > 0 && (
          <Actions>
            <Action
              id="settings-cancel"
              label="Cancel"
              quiet
              disabled={state.busy}
              onPress={() => {
                form.revert(entry.sections);
                home();
              }}
            />
            {saveButton(true)}
          </Actions>
        )
      }
    >
      <Status total={form.total} />
      {entry.content()}
    </Page>
  );
}
