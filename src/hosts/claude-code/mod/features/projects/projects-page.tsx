import type {
  FolderDecision,
  FolderTrust,
  TrustPrompt,
} from "../../../../../core/shared/projects/folder-trust.ts";
import {
  gitInitCommand,
  gitTag,
  projectDisplayName,
} from "../../../../../panel/features/projects/selectors.ts";
import type { Project } from "../../../../../panel/features/projects/types.ts";
import { errorMessage } from "../../../../../panel/shared/utils/error-message.ts";
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { CommandLine } from "../../ui/command-line.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Empty, Failure, Help, Loading } from "../../ui/feedback.tsx";
import { Menu } from "../../ui/menu.tsx";
import { RenameField } from "../../ui/rename-field.tsx";
import { view } from "../../ui/view.ts";
import { FolderTrustPrompt } from "./folder-trust-prompt.tsx";
import { ProjectArchive } from "./project-archive.tsx";

const ARCHIVE = "projects:archive";

const renameKey = (repository: string) => `project-name:${repository}`;
const trustKey = (repository: string) => `project-trust:${repository}`;

/** The folder's Codex trust, with the choice to change it. */
function ProjectTrust({ repository }: { repository: string }) {
  const { controller, local } = view();
  const key = trustKey(repository);
  const prompt = local.get<Partial<TrustPrompt> | undefined>(key, undefined);
  if (!prompt) return null;

  const save = async (decision: FolderDecision) => {
    try {
      const result = await controller.tool<TrustPrompt>(
        "app_write_folder_trust",
        { provider: "codex", ...decision },
      );

      local.set(key, result.error ? result : undefined);
    } catch (error) {
      local.set(key, { ...prompt, error: errorMessage(error) });
    }
  };

  return (
    <FolderTrustPrompt
      repository={repository}
      prompt={prompt}
      onChoose={save}
      onCancel={() => local.set(key, undefined)}
      onRetry={() => readTrust(repository)}
    />
  );
}

async function readTrust(repository: string) {
  const { controller, local } = view();
  const key = trustKey(repository);
  local.set(key, {});

  try {
    const trust = await controller.tool<FolderTrust>("app_read_folder_trust", {
      provider: "codex",
      repository,
    });

    local.set(key, { folder_trust: trust });
  } catch (error) {
    local.set(key, { error: errorMessage(error) });
  }
}

/** The project's name, or a field that changes it. */
function ProjectName({ project }: { project: Project }) {
  const { controller, local } = view();
  const key = renameKey(project.repository);
  const draft = local.get<string | undefined>(key, undefined);
  const name = projectDisplayName(project);

  if (draft === undefined) return <Text weight="medium">{name}</Text>;

  const rename = async (value: string) => {
    controller.projects.clearError();

    if (
      value.trim() === name ||
      (await controller.projects.manage(project.repository, value))
    ) {
      local.set(key, undefined);
    }
  };

  return (
    <RenameField
      id={key}
      placeholder="Project name"
      draft={draft}
      onSave={rename}
    />
  );
}

/** Says why a project's tasks edit its folder directly. */
function GitNote({ project }: { project: Project }) {
  if (project.git === "none") {
    return (
      <Box flexDirection="column">
        <Help>
          No Git repository. Tasks edit this folder directly, with no worktrees
          or Git undo. Edits made by commands may not be recorded.
        </Help>
        <CommandLine
          label="Set up Git"
          command={gitInitCommand(project.repository)}
        />
      </Box>
    );
  }

  return gitTag(project.git) ? (
    <Help>
      No commits yet. Worktrees need a commit, so tasks edit this repository
      directly.
    </Help>
  ) : null;
}

function ProjectRow({ project }: { project: Project }) {
  const { controller, local, state } = view();
  const { repository, kind } = project;
  const codex = state.workers.some(({ provider }) => provider === "codex");
  const disabled = state.busy || !state.connected || !state.scopeKnown;

  return (
    <Box key={repository} flexDirection="column" gap="xs">
      <Box columnGap="xs" alignItems="center">
        <Box flexDirection="column" flexGrow={1} flexShrink={1}>
          <Box columnGap={1} alignItems="center">
            <ProjectName project={project} />
            {kind === "parent" && <Help>Parent approval</Help>}
          </Box>
          <Text dimColor mono size="footnote" wrap="truncate-middle">
            {repository}
          </Text>
        </Box>
        <Menu
          id={`project-${repository}`}
          items={[
            {
              id: "rename",
              label: "Rename",
              disabled,
              onPress: () =>
                local.set(renameKey(repository), projectDisplayName(project)),
            },
            {
              id: "archive",
              label: "View archived tasks",
              disabled,
              onPress: () => local.set(ARCHIVE, repository),
            },
            ...(codex && kind === "repository"
              ? [
                  {
                    id: "trust",
                    label: "Codex folder trust…",
                    disabled,
                    onPress: () => readTrust(repository),
                  },
                ]
              : []),
            {
              id: "remove",
              label: "Remove project",
              disabled,
              onPress: () => controller.projects.remove(project),
            },
          ]}
        />
      </Box>
      <GitNote project={project} />
      <ProjectTrust repository={repository} />
    </Box>
  );
}

/** Adds, renames and removes the folders tasks may use. */
export function ProjectsPage() {
  const { controller, local, state } = view();
  const { projects, projectsLoaded, busy, formError } = state;
  const archive = local.get<string | undefined>(ARCHIVE, undefined);
  const archived = projects.find(({ repository }) => repository === archive);

  if (archived) {
    return (
      <ProjectArchive
        repository={archived.repository}
        name={projectDisplayName(archived)}
        onBack={() => local.set(ARCHIVE, undefined)}
      />
    );
  }

  return (
    <Page
      title="Projects"
      backLabel="Tasks"
      backDisabled={busy}
      onBack={() => controller.backToTasks()}
      actions={
        <Action
          id="project-add"
          label="Add project"
          primary
          disabled={busy || !state.connected || !state.scopeKnown}
          onPress={() => controller.projects.add()}
        />
      }
    >
      {formError && <Failure>{formError}</Failure>}
      {!projectsLoaded && <Loading />}
      {projectsLoaded && !projects.length && (
        <Empty>Add a folder to start tasks in it.</Empty>
      )}
      {projects.length > 0 && (
        <Box flexDirection="column" gap="md">
          {projects.map((project) => (
            <ProjectRow project={project} />
          ))}
        </Box>
      )}
    </Page>
  );
}
