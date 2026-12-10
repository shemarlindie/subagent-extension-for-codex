import type {
  AboutInfo,
  ProviderAbout,
} from "../../../core/shared/about/types.ts";
import {
  formatUserDateTime,
  type UserDateTimePreferences,
} from "../../shared/utils/user-date-time.ts";

function workingTree(dirty?: boolean) {
  if (dirty === undefined) return "Unknown";

  return dirty ? "Uncommitted changes" : "Clean";
}

const SDK_LABELS: Record<string, string> = {
  "@anthropic-ai/claude-agent-sdk": "Claude Agent SDK",
  "@modelcontextprotocol/sdk": "MCP SDK",
  "@modelcontextprotocol/ext-apps": "MCP Apps SDK",
};

/**
 * `copy` replaces the displayed value in copied diagnostics. `cli` and
 * `dataDirectory` mark the rows that offer more than their value.
 */
type AboutRow = {
  label: string;
  value: string;
  copy?: string;
  cli?: ProviderAbout;
  dataDirectory?: true;
};

type AboutSection = { title: string; rows: AboutRow[] };

const installation = (checkout: boolean) =>
  checkout ? "Local checkout" : "Packaged release (GitHub / npm)";

/** A provider's CLI version, status and location. */
function providerSection(cli: ProviderAbout): AboutSection {
  const { displayName, cliName, readiness, upgrade } = cli;
  const { version, minimum_version: minimum, executable } = readiness.details;

  return {
    title: displayName,
    rows: [
      { label: `${cliName} CLI`, value: version ?? "Unavailable", cli },
      {
        label: "CLI status",
        value: readiness.ready ? "Ready" : "Needs attention",
      },
      ...(minimum ? [{ label: "Minimum CLI version", value: minimum }] : []),
      ...(upgrade
        ? [{ label: "Installation", value: upgrade.installation }]
        : []),
      ...(executable ? [{ label: "Executable", value: executable }] : []),
    ],
  };
}

/** What About lists, by group. `hostName` is the app whose plugin runs the service. */
export function aboutSections(
  { build, runtime, installation: installed, providers }: AboutInfo,
  hostName: string,
  preferences?: UserDateTimePreferences,
): AboutSection[] {
  const checkout = installed === "checkout";

  return [
    {
      title: "Extension",
      rows: [
        { label: "Version", value: build.version },
        {
          label: "Built at",
          value: build.built_at
            ? formatUserDateTime(build.built_at, preferences)
            : "Not recorded",
          copy: build.built_at,
        },
        { label: "Installation", value: installation(checkout) },
        ...(checkout
          ? [
              { label: "Commit", value: build.commit ?? "Unavailable" },
              {
                label: "Working tree snapshot",
                value: workingTree(build.dirty),
              },
            ]
          : []),
      ],
    },
    ...Object.values(providers).map(providerSection),
    {
      title: "SDKs",
      rows: build.sdks.map(({ name, version }) => ({
        label: SDK_LABELS[name] ?? name,
        value: version,
      })),
    },
    {
      title: "Service runtime",
      rows: [
        { label: "Node.js", value: runtime.node },
        { label: "Platform", value: `${runtime.platform} · ${runtime.arch}` },
        {
          label: "Started by",
          value:
            runtime.launcher === "stdio"
              ? `${hostName} plugin`
              : "Foreground process",
        },
        {
          label: "Data directory",
          value: runtime.data_directory,
          dataDirectory: true,
        },
      ],
    },
  ];
}

/** Every About row as text for bug reports, with each provider's readiness. */
export function aboutDiagnostics(
  { providers }: AboutInfo,
  sections: AboutSection[],
) {
  return [
    "Subagent Extension for Codex",
    ...sections.map(
      ({ title, rows }) =>
        `\n${title}\n${rows.map(({ label, value, copy }) => `${label}: ${copy ?? value}`).join("\n")}`,
    ),
    ...Object.values(providers).flatMap(({ displayName, readiness }) =>
      readiness.message
        ? [`\n${displayName} readiness: ${readiness.message}`]
        : [],
    ),
  ].join("\n");
}
