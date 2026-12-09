import { Tabs } from "@base-ui/react/tabs";
import { Fragment, useEffect, useState, type ReactNode } from "react";

import { TabList } from "../../shared/components/tabs/tab-list.tsx";
import { useActiveTabInView } from "../../shared/components/tabs/use-active-tab-in-view.ts";
import { SettingsSearchHighlight } from "./search/settings-search-highlight.tsx";
import { SettingsGroupRail } from "./settings-group-rail.tsx";

export interface SettingsSectionView {
  id: string;
  title: string;
  group?: string;
  edits?: number;
  hidden?: boolean;
  matches?: number;
  score?: number;
  content: ReactNode;
}

interface SettingsSectionsProps {
  sections: SettingsSectionView[];
  value: string;
  loading: boolean;
  searching?: boolean;
  onValueChange: (section: string) => void;
}

type Orientation = "horizontal" | "vertical";

function useSettingsTabOrientation(): Orientation {
  const [orientation, setOrientation] = useState<Orientation>(() =>
    window.matchMedia("(max-width: 640px)").matches ? "horizontal" : "vertical",
  );

  useEffect(() => {
    const media = window.matchMedia("(max-width: 640px)");

    const update = () =>
      setOrientation(media.matches ? "horizontal" : "vertical");

    media.addEventListener("change", update);

    return () => media.removeEventListener("change", update);
  }, []);

  return orientation;
}

const groupTabId = (group: string) =>
  `settings-tab-group-${group.toLowerCase().replaceAll(/\W+/g, "-")}`;

function sectionTab(
  {
    value,
    id,
    title,
    edits,
  }: Pick<SettingsSectionView, "title" | "edits"> & {
    value: string;
    id: string;
  },
  className = "settings-section-tab",
) {
  return (
    <Tabs.Tab
      key={id}
      value={value}
      id={id}
      className={className}
      aria-label={edits ? `${title}, ${edits} changed` : title}
    >
      <span className="settings-section-tab-label">{title}</span>
      {edits ? (
        <span className="settings-section-tab-badge">{edits} changed</span>
      ) : null}
    </Tabs.Tab>
  );
}

/**
 * Keep one set of controls mounted for browsing and search. Search exposes the
 * same panels as named regions, overriding tab visibility and inertness.
 *
 * Vertical tabs list a group's sections under its name. Horizontal tabs show
 * the group as one tab, and a rail beside its panels picks the section. The
 * group's tab opens the section last shown in it.
 */
export function SettingsSections({
  sections,
  value,
  loading,
  searching = false,
  onValueChange,
}: SettingsSectionsProps) {
  const orientation = useSettingsTabOrientation();
  const collapsed = orientation === "horizontal";

  const groupOf = (id: string) =>
    sections.find((section) => section.id === id)?.group;

  const members = (group: string) =>
    sections.filter((section) => section.group === group);

  // Remembers the last section shown in each group.
  const [lastShown, setLastShown] = useState<Record<string, string>>({});
  const group = groupOf(value);

  if (group && lastShown[group] !== value) {
    setLastShown({ ...lastShown, [group]: value });
  }

  const tabId = (section: string) => {
    const sectionGroup = collapsed && groupOf(section);

    return sectionGroup ? groupTabId(sectionGroup) : `settings-tab-${section}`;
  };

  const listRef = useActiveTabInView(value, {
    getTabId: tabId,
    layoutKey: orientation,
  });

  return (
    <Tabs.Root
      className={`settings-section-tabs${searching ? " settings-search-results" : ""}`}
      orientation={orientation}
      value={value}
      onValueChange={(next) => onValueChange(String(next))}
      aria-busy={loading || undefined}
    >
      <div className="settings-section-navigation" hidden={searching}>
        <TabList
          ref={listRef}
          className="settings-section-tabs-list"
          label="Settings sections"
        >
          {sections.map((section, index) => {
            const sectionGroup = section.group;
            const starts = sectionGroup !== sections[index - 1]?.group;

            if (!sectionGroup) {
              return sectionTab({
                ...section,
                value: section.id,
                id: tabId(section.id),
              });
            }

            if (collapsed) {
              if (!starts) return null;
              const grouped = members(sectionGroup);

              // Before any is shown, the group opens its first section.
              const shown =
                grouped.find(({ id }) => id === lastShown[sectionGroup]) ??
                section;

              return sectionTab({
                value: shown.id,
                id: groupTabId(sectionGroup),
                title: sectionGroup,
                edits: grouped.reduce(
                  (total, { edits = 0 }) => total + edits,
                  0,
                ),
              });
            }

            return (
              <Fragment key={section.id}>
                {starts ? (
                  <div className="settings-section-group">{sectionGroup}</div>
                ) : null}
                {sectionTab(
                  { ...section, value: section.id, id: tabId(section.id) },
                  "settings-section-tab settings-section-tab-grouped",
                )}
              </Fragment>
            );
          })}
        </TabList>
      </div>
      {(searching
        ? sections.toSorted((a, b) => (a.score ?? 0) - (b.score ?? 0))
        : sections
      ).map((section) => {
        // A group with one section, such as a single enabled provider, needs
        // no rail.
        const { group: rail } = section;

        const railed =
          collapsed && !searching && rail && members(rail).length > 1;

        return (
          <Tabs.Panel
            key={section.id}
            value={section.id}
            className="settings-section-tab-panel"
            hidden={searching ? section.hidden : section.id !== value}
            inert={searching ? section.hidden : section.id !== value}
            role={searching ? "region" : "tabpanel"}
            aria-labelledby={
              searching ? `settings-result-${section.id}` : tabId(section.id)
            }
            tabIndex={searching ? -1 : 0}
            keepMounted
          >
            {/* The content keeps its place when the rail comes and goes, so
                fields stay mounted across orientation changes. */}
            <div
              className={`settings-section-tab-content${railed ? " settings-section-railed" : ""}`}
            >
              {railed ? (
                <SettingsGroupRail
                  label={rail}
                  sections={members(rail)}
                  value={section.id}
                  onValueChange={onValueChange}
                />
              ) : null}
              <div className="settings-section-tab-body">
                <h2
                  id={`settings-result-${section.id}`}
                  className="settings-section-tab-heading"
                >
                  <SettingsSearchHighlight text={section.title} />
                </h2>
                {section.content}
              </div>
            </div>
          </Tabs.Panel>
        );
      })}
    </Tabs.Root>
  );
}
