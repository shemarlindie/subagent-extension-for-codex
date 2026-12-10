import { Collapsible } from "@base-ui/react/collapsible";
import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { FieldErrors } from "react-hook-form";

import { PAGES } from "../../app/navigation/pages.ts";
import {
  useController,
  useSnapshot,
} from "../../app/state/controller-context.tsx";
import { Button } from "../../shared/components/button/button.tsx";
import { LoadingSpinner } from "../../shared/components/loading-spinner/loading-spinner.tsx";
import { Presence } from "../../shared/components/motion/presence.tsx";
import { BackButton } from "../../shared/components/navigation/back-button.tsx";
import { PageFrame } from "../../shared/components/navigation/page-frame.tsx";
import { Notice } from "../../shared/components/notice/notice.tsx";
import { SearchField } from "../../shared/components/search/search-field.tsx";
import { SettingsSearchContext } from "./search/settings-search-context.ts";
import { SettingsSearchSummary } from "./search/settings-search-summary.tsx";
import { settingsSearch } from "./search/settings-search.ts";
import { useSettingsSearchView } from "./search/use-settings-search-view.ts";
import { aboutSection } from "./settings-about.tsx";
import { SettingsContext } from "./settings-fields.tsx";
import {
  activeSection,
  changes,
  differs,
  fieldName,
  sectionPaths,
  sectionsForm,
  type Values,
} from "./settings-layout.ts";
import { SettingsSectionRows } from "./settings-section-rows.tsx";
import {
  SettingsSections,
  type SettingsSectionView,
} from "./settings-sections.tsx";
import { transferSection } from "./settings-transfer.tsx";
import { useEditableSettings } from "./use-editable-settings.ts";
import { useSettingsDiscardPrompt } from "./use-settings-discard-prompt.ts";
import { useSettingsStickyLayout } from "./use-settings-sticky-layout.ts";

function saveButtonText(busy: boolean, total: number) {
  if (busy) return "Working…";
  if (!total) return "Save";

  return `Save ${total} ${total === 1 ? "change" : "changes"}`;
}

/** The settings page keeps its draft and section selection across reads. */
export function SettingsPage() {
  const controller = useController();

  const { connected, dialog, page, busy, formError } = useSnapshot([
    "connected",
    "dialog",
    "page",
    "busy",
    "formError",
  ]);

  useEffect(() => {
    controller.ensureSettingsLoaded();
  }, [controller, connected, dialog, page]);

  const {
    settings,
    status = "loading",
    error: loadError,
  } = dialog?.kind === "settings" ? dialog : {};

  const loading = !settings;

  const {
    sections,
    fields: { control, register, handleSubmit, setValue, reset },
    baseline,
    saved,
    form,
    shownSections,
    edits,
    total,
  } = useEditableSettings(settings);

  const [selectedSection, setSelectedSection] = useState(
    controller.dialogs.lastSettingsSection(),
  );

  const [discarding, setDiscarding] = useState(false);
  const [importing, setImporting] = useState(false);
  const element = useRef<HTMLFormElement>(null);
  const discardPrompt = useRef<HTMLDivElement>(null);

  const { query, setQuery } = useSettingsSearchView(element);

  const search = useMemo(
    () => settingsSearch(loading ? "" : query),
    [loading, query],
  );

  const isLoading = status === "loading";
  const isError = status === "error";
  const showDiscard = !loading && discarding && total > 0;

  const saveButtonDisabled = busy || !settings || !total;
  const saveButtonLabel = saveButtonText(busy, total);

  useSettingsDiscardPrompt(showDiscard, discardPrompt);
  useSettingsStickyLayout(element);

  // Leaving with unsaved edits asks first; saving keeps the page open.
  const dirty = useRef(false);
  dirty.current = total > 0;

  useEffect(() => {
    controller.guardDismiss(() => {
      if (!dirty.current) return true;
      setDiscarding(true);

      return false;
    });

    return () => controller.guardDismiss(undefined);
  }, [controller]);

  // Opening settings focuses search once it is enabled, unless focus has moved
  // on from the arrival heading.
  const searchFocused = useRef(false);

  useEffect(() => {
    if (loading || searchFocused.current) return;
    searchFocused.current = true;

    const active = document.activeElement;
    if (active !== document.body && active?.id !== "settings-heading") return;

    element.current
      ?.querySelector<HTMLInputElement>('[type="search"]')
      ?.focus({ preventScroll: true });
  }, [loading]);

  const sectionOf = (path: string) =>
    sections.find((section) => sectionPaths(section).includes(path));

  const selectSection = (section: string) => {
    setSelectedSection(section);
    controller.dialogs.saveSettingsSection(section);
  };

  // Opens the section holding a setting and focuses its field.
  const reveal = (path: string) => {
    const section = sectionOf(path);
    if (!section) return;

    flushSync(() => {
      setQuery("");
      selectSection(section.id);
    });

    const field = element.current?.querySelector<HTMLInputElement>(
      `#setting-${fieldName(path)}`,
    );

    // Disabled amounts cannot take focus; their switch restores editing.
    if (field?.disabled) {
      field
        .closest(".setting-row")
        ?.querySelector<HTMLElement>('[role="switch"]')
        ?.focus();
    } else {
      field?.focus();
    }

    return field;
  };

  // An invalid field may sit in an inactive tab: reveal it and show why.
  const showInvalid = (errors: FieldErrors<Values>) => {
    const path = sections
      .flatMap(sectionPaths)
      .find((setting) => fieldName(setting) in errors);

    if (path) reveal(path)?.reportValidity();
  };

  const apply = (entries: Values) => {
    for (const [key, value] of Object.entries(entries)) {
      setValue(key, value, { shouldDirty: true });
    }
  };

  const sectionViews: SettingsSectionView[] = shownSections.map(
    (section, index) => {
      const { rows, matches, policy } = search.sectionResult(section);
      const paths = sectionPaths(section);

      const resets = settings && sectionsForm([section], settings.defaults);

      return {
        id: section.id,
        title: section.title,
        group: section.group,
        hidden: !loading && matches.length === 0,
        matches: matches.length,
        score: Math.min(...matches.map((match) => match.score)),
        edits: edits[index],
        content: (
          <SettingsContext.Provider
            value={{
              show: reveal,
              sectionOf: (path) => sectionOf(path)?.title,
              current: paths,
              form,
            }}
          >
            <SettingsSectionRows
              section={section}
              rows={rows}
              policy={policy}
              control={control}
              register={register}
              loading={loading}
            />
            {/* Section resets include hidden rows, so keep them out of search. */}
            <Presence
              show={Boolean(resets && !search.active && differs(resets, form))}
            >
              <div className="settings-section-footer">
                <Button
                  variant="text"
                  underline
                  className="setting-reset"
                  onClick={() => resets && apply(resets)}
                >
                  Reset to defaults
                </Button>
              </div>
            </Presence>
          </SettingsContext.Provider>
        ),
      };
    },
  );

  sectionViews.push(
    transferSection(search, {
      ready: !loading,
      edited: total > 0,
      onImportingChange: setImporting,
    }),
    aboutSection(
      search,
      selectedSection,
      settings?.section_input?.providers,
      settings?.values.task.provider,
    ),
  );

  const activeSectionId = activeSection(selectedSection, sectionViews);
  const matchingSections = sectionViews.filter((section) => !section.hidden);

  const resultCount = matchingSections.reduce(
    (sum, section) => sum + (section.matches ?? 0),
    0,
  );

  const clearSearch = () => {
    setQuery("");

    element.current
      ?.querySelector<HTMLInputElement>('[type="search"]')
      ?.focus({ preventScroll: true });
  };

  const submit = handleSubmit((submitted) => {
    if (!settings) return;
    const set = changes(sections, submitted, baseline);

    return controller.submit(
      async () => {
        if (Object.keys(set).length) {
          await controller.tool("update_settings", { set });
        }
      },
      false,
      () => {
        saved(submitted);
        reset(submitted, { keepValues: true });
        setDiscarding(false);
      },
      false,
    );
  }, showInvalid);

  const discard = () => {
    controller.guardDismiss(undefined);
    controller.backFromSettings();
  };

  return (
    <PageFrame
      className="settings-page"
      title={PAGES.settings.label}
      headingId="settings-heading"
      titleStatus={
        isLoading ? (
          <span
            className="settings-title-status"
            role="status"
            aria-label="Loading settings"
          >
            <LoadingSpinner />
          </span>
        ) : undefined
      }
      back={
        <BackButton
          label={PAGES.tasks.label}
          disabled={busy}
          onClick={() => controller.backFromSettings()}
        />
      }
      actions={
        <Button
          id="submit"
          type="submit"
          form="settings-form"
          variant="primary"
          disabled={saveButtonDisabled}
        >
          {saveButtonLabel}
        </Button>
      }
    >
      <form
        ref={element}
        id="settings-form"
        className="settings-form"
        noValidate
        aria-busy={isLoading || busy || undefined}
        onSubmit={loading ? (event) => event.preventDefault() : submit}
      >
        <Collapsible.Root open={showDiscard}>
          <Collapsible.Panel
            ref={discardPrompt}
            className="settings-discard-anchor collapse-panel"
            keepMounted
            role={showDiscard ? "alert" : undefined}
          >
            <Notice className="settings-discard">
              <strong>Discard unsaved changes?</strong>
              <Button variant="primary" onClick={() => setDiscarding(false)}>
                Keep editing
              </Button>
              <Button onClick={discard}>Discard</Button>
            </Notice>
          </Collapsible.Panel>
        </Collapsible.Root>
        <fieldset
          className="settings-form-body"
          disabled={importing}
          aria-label="Settings values"
        >
          <SettingsSearchContext.Provider value={search}>
            <div className="settings-search-toolbar">
              <SearchField
                className="settings-search"
                label="Search settings"
                clearLabel="Clear settings search"
                value={query}
                onValueChange={setQuery}
                disabled={loading}
                focusShortcut
              />
            </div>
            {search.active && !loading && (
              <SettingsSearchSummary
                query={query}
                results={resultCount}
                sections={matchingSections.length}
                onClear={clearSearch}
              />
            )}
            <Presence show={!isError}>
              <div
                className={
                  isLoading
                    ? "loading-skeleton settings-loading-skeleton"
                    : "settings-sections-layer"
                }
              >
                <SettingsSections
                  sections={sectionViews}
                  value={activeSectionId ?? ""}
                  loading={isLoading}
                  searching={search.active}
                  onValueChange={selectSection}
                />
              </div>
            </Presence>
            <Presence show={isError}>
              <div className="settings-loading-error">
                <p className="form-error form-field-error" role="alert">
                  {loadError}
                </p>
                <Button
                  variant="primary"
                  onClick={() => void controller.panelSettings.open()}
                >
                  Retry
                </Button>
              </div>
            </Presence>
          </SettingsSearchContext.Provider>
        </fieldset>
        <Presence show={Boolean(formError)}>
          <div id="form-error" className="form-error error" role="alert">
            {formError}
          </div>
        </Presence>
      </form>
    </PageFrame>
  );
}
