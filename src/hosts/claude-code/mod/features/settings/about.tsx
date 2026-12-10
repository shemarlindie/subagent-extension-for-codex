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
import { Help, Loading } from "../../ui/feedback.tsx";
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
      title={`${cliName} CLI: ${version}`}
      detail={status || undefined}
      content={() => (
        <Box flexDirection="column">
          {readiness.message && <Text>{readiness.message}</Text>}
          {upgrade?.command && (
            <CommandLine label="Upgrade" command={upgrade.command} />
          )}
          {upgrade && <Help>{upgrade.note}</Help>}
          {upgrade && updateUrl && (
            <Link href={updateUrl}>{cliName} update instructions</Link>
          )}
          <Action
            id={`recheck-${cliName}`}
            label={pending ? "Checking…" : "Recheck version"}
            disabled={pending}
            onPress={onRecheck}
          />
          {error && (
            <Text color="error">Couldn't recheck the CLI. {error}</Text>
          )}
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
      <Box columnGap={2}>
        <Text color="error">{error}</Text>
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
    <Box flexDirection="column" gap={1}>
      {visible.map(({ title, rows }) => (
        <Box flexDirection="column">
          <Text bold>{title}</Text>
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
              <Box columnGap={1}>
                <Text dimColor>{label}:</Text>
                <Box flexShrink={1}>
                  <Text>{value}</Text>
                </Box>
                {dataDirectory && (
                  <Action
                    id="open-data-directory"
                    label="Open"
                    quiet
                    onPress={() => controller.tool("app_open_data_directory")}
                  />
                )}
              </Box>
            ),
          )}
        </Box>
      ))}
      {aboutDiagnosticsMatch(search) && (
        <Box flexDirection="column">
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
          <Help>
            Version and runtime details for bug reports. Includes the data
            directory and, when available, the CLI path.
          </Help>
        </Box>
      )}
    </Box>
  );
}
