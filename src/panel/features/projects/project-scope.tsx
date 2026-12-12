import { canNavigate } from "../../app/navigation/pages.ts";
import {
  useController,
  useSnapshot,
} from "../../app/state/controller-context.tsx";
import { projectChoices } from "../../app/state/selectors.ts";
import { LookupField } from "../../shared/components/select/lookup-field.tsx";
import { projectGroupName } from "./selectors.ts";

export function ProjectScope() {
  const controller = useController();

  const {
    repository,
    project,
    projects,
    projectsLoaded,
    connected,
    scopeKnown,
    busy,
    manageable,
  } = useSnapshot(
    [
      "repository",
      "project",
      "projects",
      "projectsLoaded",
      "connected",
      "scopeKnown",
      "busy",
    ],
    (state) => ({ manageable: canNavigate(state, "projects") }),
  );

  const value = project ?? repository ?? "";
  const choices = projectChoices({ projects, repository, project });

  const selectedOptionKnown = value === "" || choices.has(value);

  const loading = !projectsLoaded && !selectedOptionKnown;

  const disabled = !connected || !scopeKnown || !projectsLoaded || busy;

  return (
    <div className="project-scope">
      <LookupField
        id="project-scope"
        label="Project scope"
        itemsLabel="projects"
        appearance="inline"
        value={value}
        disabled={disabled}
        loading={loading}
        loadingLabel="Loading project options"
        placeholder={loading ? "Loading…" : undefined}
        options={[
          { value: "", label: "All projects" },
          ...[...choices].map(([key, project]) => ({
            value: key,
            label: projectGroupName(key, project),
            description: project.repository,
          })),
        ]}
        onValueChange={(value) =>
          controller.run(() =>
            controller.changeProject(
              choices.get(value)?.repository,
              choices.get(value)?.project,
            ),
          )
        }
        action={
          manageable
            ? {
                label: "Manage projects…",
                onSelect: () => controller.manageProjects(),
              }
            : undefined
        }
      />
    </div>
  );
}
