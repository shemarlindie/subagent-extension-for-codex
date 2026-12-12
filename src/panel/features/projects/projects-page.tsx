import { useLayoutEffect, useRef, useState } from "react";

import { MAX_MISSING_CHECKOUTS } from "../../../core/shared/projects/project-key.ts";
import { PAGES } from "../../app/navigation/pages.ts";
import {
  useController,
  useSnapshot,
} from "../../app/state/controller-context.tsx";
import { Button } from "../../shared/components/button/button.tsx";
import { Chevron } from "../../shared/components/chevron.tsx";
import { EditableText } from "../../shared/components/editable-text/editable-text.tsx";
import { Icon } from "../../shared/components/icons/icons.tsx";
import { LoadingSwap } from "../../shared/components/loading-skeleton/loading-swap.tsx";
import { BackButton } from "../../shared/components/navigation/back-button.tsx";
import { PageFrame } from "../../shared/components/navigation/page-frame.tsx";
import { Notice } from "../../shared/components/notice/notice.tsx";
import { TooltipWrapper } from "../../shared/components/tooltip.tsx";
import { ProjectArchive } from "../tasks/archive/project-archive.tsx";
import { CheckoutLabel } from "./checkout-label.tsx";
import { ProjectActionsMenu } from "./project-actions-menu.tsx";
import { ProjectGitIcon } from "./project-git-icon.tsx";
import { ProjectListSkeleton } from "./project-list-skeleton.tsx";
import { projectDisplayName } from "./selectors.ts";

const OTHER_ARCHIVE = "Other archived tasks";

/** The list can refresh after the dialog has returned focus to Review. */
function restoreFocusOnRemoval(button: HTMLButtonElement | null) {
  return () => {
    if (button === document.activeElement) {
      document.getElementById("project-add")?.focus();
    }
  };
}

export function ProjectsPage() {
  const controller = useController();

  const { busy, connected, scopeKnown, projects, projectsLoaded, dialogOpen } =
    useSnapshot(
      ["busy", "connected", "scopeKnown", "projects", "projectsLoaded"],
      (state) => ({ dialogOpen: Boolean(state.dialog) }),
    );

  // The project whose archive replaces the list, until the user goes back.
  const [archive, setArchive] = useState<{
    repository?: string;
    name: string;
  }>();

  const closedArchive = useRef<string>(undefined);

  // Back from an archive, focus returns to the button that opened it.
  useLayoutEffect(() => {
    if (archive || !closedArchive.current) return;

    document
      .querySelector<HTMLElement>(
        `.managed-project-archive[data-repository="${CSS.escape(closedArchive.current)}"]`,
      )
      ?.focus();

    closedArchive.current = undefined;
  }, [archive]);

  const hasCodex = useSnapshot((state) =>
    state.workers.some((worker) => worker.provider === "codex"),
  );

  const missing = projects
    .filter((row) => row.missing)
    .map((row) => row.repository);

  const disabled = busy || !connected || !scopeKnown || dialogOpen;

  if (archive) {
    const closeArchive = () => {
      closedArchive.current = archive.repository ?? "other";
      setArchive(undefined);
    };

    return <ProjectArchive {...archive} onBack={closeArchive} />;
  }

  return (
    <PageFrame
      className="projects-page"
      title={PAGES.projects.label}
      headingId="projects-heading"
      back={
        <BackButton
          label={PAGES.tasks.label}
          disabled={busy || dialogOpen}
          onClick={() => controller.backToTasks()}
        />
      }
      actions={
        <Button
          id="project-add"
          variant="primary"
          disabled={disabled}
          onClick={() => controller.projects.add()}
        >
          Add project
        </Button>
      }
    >
      <div className="project-manager">
        {missing.length > 0 && (
          <Notice tone="plain" className="missing-projects">
            <Icon name="folder-x" size={15} className="muted" />
            <span id="missing-project-count">
              {missing.length === 1
                ? "1 project folder is missing"
                : `${missing.length} project folders are missing`}
            </span>
            <Button
              ref={restoreFocusOnRemoval}
              aria-describedby="missing-project-count"
              disabled={disabled}
              onClick={() =>
                controller.open({
                  kind: "remove-missing",
                  repositories: missing.slice(0, MAX_MISSING_CHECKOUTS),
                })
              }
            >
              Review…
            </Button>
          </Notice>
        )}
        {projectsLoaded && !projects.length ? (
          <p className="muted managed-projects-empty">
            <Icon name="folder" size={22} />
            No saved projects.
          </p>
        ) : null}
        <LoadingSwap
          className="managed-projects-loading-swap"
          loading={!projectsLoaded}
          skeleton={<ProjectListSkeleton />}
        >
          <ul className="managed-projects" aria-label="Saved projects">
            {projects.map((project) => {
              const name = projectDisplayName(project);

              const saveName = async (value: string) => {
                controller.projects.clearError();

                const saved = await controller.projects.manage(
                  project.repository,
                  value,
                );

                if (!saved) {
                  throw new Error(
                    controller.getSnapshot().formError ||
                      "The project changed. Reopen its name to retry.",
                  );
                }
              };

              return (
                <li key={project.repository} className="managed-project">
                  <div className="managed-project-summary">
                    <div className="managed-project-info">
                      <div className="managed-project-heading">
                        <strong className="managed-project-title">
                          <EditableText
                            value={name}
                            label="Project name"
                            maxLength={200}
                            disabled={disabled}
                            onSave={saveName}
                          />
                        </strong>
                        {project.kind === "parent" && (
                          <span className="muted">Parent approval</span>
                        )}
                        {project.missing && (
                          <span className="muted">Missing</span>
                        )}
                        {project.checkout_branch && (
                          <CheckoutLabel
                            checkout={project}
                            label={project.checkout_branch}
                            className="managed-branch muted"
                          />
                        )}
                        <ProjectGitIcon
                          git={project.git}
                          folder={project.repository}
                          name={name}
                        />
                      </div>
                      <code className="managed-project-path muted">
                        {project.repository}
                      </code>
                    </div>
                    <div className="toolbar">
                      <TooltipWrapper
                        label="View archived tasks"
                        triggerLabel={`View archived tasks in ${name}`}
                      >
                        <Button
                          variant="ghost"
                          className="toolbar-icon-button managed-project-archive"
                          disabled={disabled}
                          aria-label={`View archived tasks in ${name}`}
                          data-repository={project.repository}
                          onClick={() =>
                            setArchive({ repository: project.repository, name })
                          }
                        >
                          <Icon name="archive-view" size={15} />
                        </Button>
                      </TooltipWrapper>
                      <ProjectActionsMenu
                        project={project}
                        hasCodex={hasCodex && !project.missing}
                        disabled={disabled}
                      />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </LoadingSwap>
        <footer className="other-project-archive">
          <Button
            className="managed-project-archive"
            data-repository="other"
            aria-label={OTHER_ARCHIVE}
            aria-describedby="other-archive-description"
            variant="ghost"
            disabled={disabled}
            onClick={() => setArchive({ name: OTHER_ARCHIVE })}
          >
            <Icon name="archive-view" />
            <span className="other-archive-label">
              {OTHER_ARCHIVE}
              <span id="other-archive-description" className="muted">
                From folders outside this list
              </span>
            </span>
            <Chevron size={10} />
          </Button>
        </footer>
      </div>
    </PageFrame>
  );
}
