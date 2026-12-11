import { useContext } from "react";

import type { AboutInfo } from "../../../core/shared/about/types.ts";
import { parentHost } from "../../app/parent-host.ts";
import { useSnapshot } from "../../app/state/controller-context.tsx";
import { CopyButton } from "../../shared/components/copy-button/copy-button.tsx";
import { aboutDiagnostics, aboutSections } from "./about-details.ts";
import { SettingsSearchContext } from "./search/settings-search-context.ts";
import { SettingsSearchHighlight } from "./search/settings-search-highlight.tsx";
import {
  aboutDiagnosticsMatch,
  aboutRowMatches,
} from "./settings-about-search.ts";
import { SettingsDataDirectory } from "./settings-data-directory.tsx";
import { SettingsProviderVersion } from "./settings-provider-version.tsx";

type SettingsAboutContentProps = {
  info: AboutInfo;
  pending: boolean;
  error?: string;
  onRecheck: () => void;
};

/** The loaded About details, filtered to the rows a settings search matches. */
export function SettingsAboutContent({
  info,
  pending,
  error,
  onRecheck,
}: SettingsAboutContentProps) {
  const host = useSnapshot((state) => state.host);
  const search = useContext(SettingsSearchContext);
  const sections = aboutSections(info, host);

  // Diagnostics always copy every row, whatever search shows.
  const diagnostics = aboutDiagnostics(parentHost.plugin, info, sections);

  const visibleSections = sections
    .map(({ title, rows }) => ({
      title,
      rows: rows.filter(({ label }) => aboutRowMatches(search, title, label)),
    }))
    .filter(({ rows }) => rows.length);

  const showDiagnostics = aboutDiagnosticsMatch(search);

  return (
    <div className="settings-about-body">
      {visibleSections.map(({ title, rows }) => (
        <section
          className="settings-about-group"
          key={title}
          aria-label={title}
        >
          <h3>
            <SettingsSearchHighlight text={title} />
          </h3>
          <dl>
            {rows.map(({ label, value, cli, dataDirectory }) => {
              if (cli) {
                return (
                  <SettingsProviderVersion
                    key={label}
                    version={value}
                    readiness={cli.readiness}
                    cliName={cli.cliName}
                    updateUrl={cli.updateUrl}
                    recommended={cli.recommended}
                    upgrade={cli.upgrade}
                    pending={pending}
                    error={error}
                    onRecheck={onRecheck}
                  />
                );
              }

              return dataDirectory ? (
                <SettingsDataDirectory
                  key={label}
                  path={value}
                  platform={info.runtime.platform}
                />
              ) : (
                <div key={label}>
                  <dt>
                    <SettingsSearchHighlight text={label} />
                  </dt>
                  <dd>{value}</dd>
                </div>
              );
            })}
          </dl>
        </section>
      ))}
      {showDiagnostics && (
        <div className="settings-about-diagnostics">
          <CopyButton text={diagnostics} label="Copy diagnostics" />
          <p className="muted">
            Version and runtime details for bug reports. Includes the data
            directory and, when available, the CLI path.
          </p>
        </div>
      )}
      {!visibleSections.length && !showDiagnostics && (
        <p className="muted">No matching details on this installation.</p>
      )}
    </div>
  );
}
