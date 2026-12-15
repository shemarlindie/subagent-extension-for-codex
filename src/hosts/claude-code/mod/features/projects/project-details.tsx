import {
  checkoutLabel,
  gitInitCommand,
  gitTag,
  projectDisplayName,
  worktreeCount,
} from "../../../../../panel/features/projects/selectors.ts";
import type { Project } from "../../../../../panel/features/projects/types.ts";
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { CommandLine } from "../../ui/command-line.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { Labeled } from "../../ui/labeled.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { Section } from "../../ui/section.tsx";
import { view } from "../../ui/view.ts";

const nameKey = (repository: string) => `page:projects:name:${repository}`;

/** Says why a project's tasks edit its folder directly. */
function gitNote(project: Project) {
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

/** What limits the project's folder, such as a missing folder or no Git. */
function Status({ project }: { project: Project }) {
  const branch = checkoutLabel(project);

  const git = gitNote(project);
  const parent = project.kind === "parent";
  if (!project.missing && !parent && !branch && !git) return null;

  return (
    <Box flexDirection="column" gap="xs">
      {project.missing && (
        <Failure>
          The folder is missing. Restore it or remove the project.
        </Failure>
      )}
      {parent && (
        <Help>Parent approval. Tasks can use any folder inside it.</Help>
      )}
      {branch && <Help>Linked worktree on {branch}</Help>}
      {git}
    </Box>
  );
}

/** The project's other checkouts, which share its approval. */
const Worktrees = ({ links }: { links: Project[] }) => (
  <Section title={worktreeCount(links.length)}>
    {links.map((row) => (
      <Box flexDirection="column">
        <Text>{checkoutLabel(row)}</Text>
        <Text dimColor mono size="footnote" wrap="truncate-middle">
          {row.repository}
        </Text>
      </Box>
    ))}
  </Section>
);

type ProjectDetailsProps = {
  project: Project;
  /** Linked worktrees found from the project's main checkout. */
  links: Project[] | undefined;
  onTrust: () => unknown;
  onArchive: () => unknown;
  onBack: () => unknown;
};

/** One project: its name, folder, trust, archive and removal. */
export function ProjectDetails({
  project,
  links,
  onTrust,
  onArchive,
  onBack,
}: ProjectDetailsProps) {
  const { controller, local, state, host } = view();
  view().form = "standalone";
  const { repository } = project;
  const name = projectDisplayName(project);
  const key = nameKey(repository);
  const draft = local.get(key, name);
  const disabled = state.busy || !state.connected || !state.scopeKnown;
  const codex = state.workers.some(({ provider }) => provider === "codex");

  const changed = (value: string) =>
    Boolean(value.trim()) && value.trim() !== name;

  const leave = () => {
    local.forget(key);

    return onBack();
  };

  const rename = async (value: string) => {
    if (disabled || !changed(value)) return;
    controller.projects.clearError();

    if (
      (await controller.projects.manage(repository, value)) &&
      local.clearDraft(key, value) &&
      value !== value.trim()
    ) {
      host.redraw();
    }
  };

  return (
    <Page
      title={name}
      subtitle={repository}
      backLabel="Projects"
      backDisabled={state.busy}
      onBack={leave}
      footer={
        <Actions>
          <Action
            id="project-cancel"
            label="Cancel"
            quiet
            disabled={state.busy}
            onPress={leave}
          />
          <Action
            id="project-save"
            label={state.busy ? "Saving…" : "Save"}
            primary
            disabled={disabled || !changed(draft)}
            onPress={() => rename(local.get(key, name))}
          />
        </Actions>
      }
    >
      {state.formError && <Failure>{state.formError}</Failure>}
      <Labeled label="Project name">
        <Field
          id="project-name"
          placeholder={name}
          value={draft}
          onInput={(text) => local.hold(key, text)}
          redrawOn={changed}
          onSubmit={rename}
        />
      </Labeled>
      <Status project={project} />
      <Box flexDirection="column">
        {codex && !project.missing && project.kind === "repository" && (
          <NavRow
            id="project-trust"
            label="Folder trust"
            icon="info"
            disabled={disabled}
            onPress={onTrust}
          />
        )}
        <NavRow
          id="project-archive"
          label="Archived tasks"
          icon="archive"
          disabled={!state.connected}
          onPress={onArchive}
        />
        <NavRow
          id="project-remove"
          icon="folder"
          label="Remove project"
          subtitle={project.missing ? undefined : "Its folder stays on disk"}
          disabled={disabled}
          onPress={() => controller.projects.remove(project)}
        />
      </Box>
      {links?.length ? <Worktrees links={links} /> : null}
    </Page>
  );
}
