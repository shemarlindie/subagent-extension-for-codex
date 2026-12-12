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

  const disabled = !connected || !scopeKnown || !projectsLoaded || busy;

  const selectProject = (key: string) => {
    const target = choices.get(key);

    return controller.run(() =>
      controller.changeProject(target?.repository, target?.project),
    );
  };

  return (
    <div className="project-scope">
      <LookupField
        id="project-scope"
        label="Project scope"
        itemsLabel="projects"
        appearance="inline"
        value={value}
        disabled={disabled}
        options={[
          { value: "", label: "All projects" },
          ...[...choices].map(([key, project]) => ({
            value: key,
            label: projectGroupName(key, project),
            description: project.repository,
          })),
        ]}
        onValueChange={selectProject}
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
