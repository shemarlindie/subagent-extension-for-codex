import type {
  AboutInfo,
  ProviderAbout,
} from "../../../../../core/shared/about/types.ts";
import {
  aboutDiagnostics,
  aboutSections,
} from "../../../../../panel/features/settings/about-details.ts";
import type { SettingsSearch } from "../../../../../panel/features/settings/search/settings-search.ts";
import {
  aboutDiagnosticsMatch,
  aboutRowMatches,
} from "../../../../../panel/features/settings/settings-about-search.ts";
import { Action } from "../../ui/action.tsx";
import { CommandLine } from "../../ui/command-line.tsx";
import { Disclosure } from "../../ui/disclosure.tsx";
import { Box, Link, Text } from "../../ui/elements.ts";
import { FactRow } from "../../ui/facts.tsx";
import { Failure, Help, Loading } from "../../ui/feedback.tsx";
import { Labeled } from "../../ui/labeled.tsx";
import { Section } from "../../ui/section.tsx";
import { view } from "../../ui/view.ts";

const ATTEMPT = "page:about-attempt";
const INFO = "page:about-info";

/** The service's details, kept while they are read again. */
function aboutInfo() {
  const { controller, local } = view();
  const attempt = local.get(ATTEMPT, 0);

  const { value, error, loading } = local.load(`page:about:${attempt}`, () =>
    controller.tool<AboutInfo>("app_get_about", { refresh: attempt > 0 }),
  );

  if (value) local.hold(INFO, value);

  return {
    info: local.get<AboutInfo | undefined>(INFO, undefined),
    error,
    loading,
    read: () => local.set(ATTEMPT, attempt + 1),
  };
}

type CliProps = {
  version: string;
  cli: ProviderAbout;
  pending: boolean;
  error: string | undefined;
  onRecheck: () => void;
};

/** A provider's CLI version, which opens how to upgrade it. */
function Cli({ version, cli, pending, error, onRecheck }: CliProps) {
  const { cliName, readiness, recommended, upgrade, updateUrl } = cli;
  const tooOld = readiness.details.problem === "too_old";

  const status = tooOld
    ? "too old"
    : recommended?.behind && `${recommended.version} or later recommended`;

  return (
    <Disclosure
      id={`cli-${cliName}`}
      title={`${cliName} CLI`}
      quiet
      detail={[version, status].filter(Boolean).join(" · ")}
      content={() => (
        <Box flexDirection="column" gap="xs">
          {readiness.message && <Text>{readiness.message}</Text>}
          {upgrade?.command && (
            <CommandLine label="Upgrade" command={upgrade.command} />
          )}
          {upgrade && <Help>{upgrade.note}</Help>}
          {upgrade && updateUrl && (
            <Link href={updateUrl}>{cliName} update instructions</Link>
          )}
          {error && <Failure>Couldn't recheck the CLI. {error}</Failure>}
          <Box>
            <Action
              id={`recheck-${cliName}`}
              label={pending ? "Checking…" : "Recheck version"}
              disabled={pending}
              onPress={onRecheck}
            />
          </Box>
        </Box>
      )}
    />
  );
}

/** Versions and runtime details, read only while About shows. */
export function About({ search }: { search: SettingsSearch }) {
  const { controller, host, state } = view();
  const { info, error, loading, read } = aboutInfo();

  if (!info) {
    return loading ? (
      <Loading />
    ) : (
      <Box columnGap="sm" alignItems="center">
        <Failure>{error}</Failure>
        <Action id="about-retry" label="Retry" onPress={read} />
      </Box>
    );
  }

  const sections = aboutSections(info, state.host);

  const visible = sections
    .map(({ title, rows }) => ({
      title,
      rows: rows.filter(({ label }) => aboutRowMatches(search, title, label)),
    }))
    .filter(({ rows }) => rows.length);

  return (
    <Box flexDirection="column" gap="lg">
      {visible.map(({ title, rows }) => (
        <Section title={title}>
          <Box flexDirection="column" gap="xs">
            {rows.map(({ label, value, cli, dataDirectory }) =>
              cli ? (
                <Cli
                  version={value}
                  cli={cli}
                  pending={loading}
                  error={error}
                  onRecheck={read}
                />
              ) : (
                <FactRow label={label}>
                  <Text size="footnote">{value}</Text>
                  {dataDirectory && (
                    <Box paddingTop="xs">
                      <Action
                        id="open-data-directory"
                        label="Open"
                        onPress={() =>
                          controller.tool("app_open_data_directory")
                        }
                      />
                    </Box>
                  )}
                </FactRow>
              ),
            )}
          </Box>
        </Section>
      ))}
      {aboutDiagnosticsMatch(search) && (
        <Labeled
          label="Diagnostics"
          help="Version and runtime details for bug reports, including the data directory and CLI path."
        >
          <Action
            id="copy-diagnostics"
            label="Copy diagnostics"
            onPress={(surface) =>
              host.copy(
                aboutDiagnostics("Subagent Platform", info, sections),
                surface,
              )
            }
          />
        </Labeled>
      )}
    </Box>
  );
}
