import {
  checkoutLabel,
  gitTag,
  managedProjects,
  projectDisplayName,
} from "../../../../../panel/features/projects/selectors.ts";
import type { Project } from "../../../../../panel/features/projects/types.ts";
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Box } from "../../ui/elements.ts";
import { Empty, Failure, Help, Loading } from "../../ui/feedback.tsx";
import { SearchField } from "../../ui/field.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { view } from "../../ui/view.ts";
import { FolderTrustPage } from "./folder-trust-page.tsx";
import { ProjectArchive } from "./project-archive.tsx";
import { ProjectDetails } from "./project-details.tsx";
import { matchesWords } from "./word-search.ts";

/** The open project page, or nothing for the list. */
const OPEN = "page:projects:open";
const QUERY = "page:projects:query";

type ProjectView = {
  page: "project" | "trust" | "archive";
  /** The project, or nothing for archived tasks outside saved projects. */
  repository?: string;
};

/** What sets a project apart in the list, such as a missing folder. */
function projectDetail(project: Project, links: Project[] = []) {
  if (project.missing) return "Missing";
  if (project.kind === "parent") return "Parent folder";
  if (links.length) return `${links.length + 1} checkouts`;

  return gitTag(project.git);
}

type ProjectListProps = ReturnType<typeof managedProjects> & {
  onOpen: (next: ProjectView) => unknown;
};

/** The folders tasks may use, found by name, path or branch. */
function ProjectList({
  registered,
  inherited,
  missing,
  onOpen,
}: ProjectListProps) {
  const { controller, local, state } = view();
  const { projectsLoaded, busy, formError } = state;
  const disabled = busy || !state.connected || !state.scopeKnown;
  const query = local.get(QUERY, "");

  // A search finds a project by its name, path or a checkout's branch.
  const shown = registered.filter((project) =>
    matchesWords(
      query,
      [project, ...(inherited.get(project.repository) ?? [])].flatMap((row) => [
        projectDisplayName(row),
        row.repository,
        checkoutLabel(row),
      ]),
    ),
  );

  return (
    <Page
      title="Projects"
      subtitle="All conversations"
      backLabel="Tasks"
      backDisabled={busy}
      onBack={() => {
        const restore = local.get("page:projects-return");
        controller.backToTasks();
        if (restore) view().showSession();
      }}
      actions={
        <Action
          id="project-add"
          label="Add project"
          disabled={disabled}
          onPress={() => controller.projects.add()}
        />
      }
    >
      {missing.count > 0 && (
        <Box columnGap="sm" alignItems="center">
          <Box flexGrow={1} flexShrink={1}>
            <Help>{missing.message}</Help>
          </Box>
          <Action
            id="review-missing"
            label="Review"
            disabled={disabled}
            onPress={() =>
              controller.open({
                kind: "remove-missing",
                repositories: missing.repositories,
              })
            }
          />
        </Box>
      )}
      {formError && <Failure>{formError}</Failure>}
      {!projectsLoaded && <Loading />}
      {projectsLoaded && !registered.length && (
        <Empty>Add a folder to start tasks in it.</Empty>
      )}
      {registered.length > 0 && (
        <Box flexDirection="column" gap="sm">
          <SearchField
            id="project-search"
            placeholder="Find a project or branch"
            value={query}
            onInput={(text) => local.set(QUERY, text)}
          />
          {!shown.length && <Empty>No projects match “{query.trim()}”.</Empty>}
          <Box flexDirection="column">
            {shown.map((project) => (
              <NavRow
                id={`project-${project.repository}`}
                label={projectDisplayName(project)}
                icon="code"
                subtitle={project.repository}
                detail={projectDetail(
                  project,
                  inherited.get(project.repository),
                )}
                onPress={() =>
                  onOpen({ page: "project", repository: project.repository })
                }
              />
            ))}
          </Box>
        </Box>
      )}
      {projectsLoaded && (
        <NavRow
          id="other-archive"
          label="Other archived tasks"
          subtitle="Tasks outside saved projects"
          icon="archive"
          disabled={busy || !state.connected}
          onPress={() => onOpen({ page: "archive" })}
        />
      )}
    </Page>
  );
}

/** Adds, renames and removes the folders tasks may use. */
export function ProjectsPage() {
  const { local, state } = view();
  const open = local.get<ProjectView>(OPEN);
  const go = (next?: ProjectView) => local.navigate(OPEN, next);
  const projects = managedProjects(state.projects);
  const { registered, inherited } = projects;

  const project = registered.find(
    ({ repository }) => repository === open?.repository,
  );

  // A removed project leaves its pages for the list, even if it returns.
  if (state.projectsLoaded && open?.repository && !project) {
    local.hold(OPEN, undefined);
  }

  const details = () =>
    go(project && { page: "project", repository: project.repository });

  if (open?.page === "archive" && (project || !open.repository)) {
    // A linked checkout's tasks belong to its main checkout's archive.
    const root =
      registered.find(({ repository }) => repository === project?.project) ??
      project;

    return (
      <ProjectArchive
        repository={root?.repository}
        name={root ? projectDisplayName(root) : undefined}
        backLabel={project ? "Project" : "Projects"}
        onBack={details}
      />
    );
  }

  if (open?.page === "trust" && project) {
    return <FolderTrustPage project={project} onBack={details} />;
  }

  if (open?.page === "project" && project) {
    return (
      <ProjectDetails
        project={project}
        links={inherited.get(project.repository)}
        onTrust={() => go({ page: "trust", repository: project.repository })}
        onArchive={() =>
          go({ page: "archive", repository: project.repository })
        }
        onBack={() => go(undefined)}
      />
    );
  }

  return <ProjectList {...projects} onOpen={go} />;
}
