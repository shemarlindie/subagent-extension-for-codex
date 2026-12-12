import { Collapsible } from "@base-ui/react/collapsible";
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
import { useAutoList } from "../../shared/components/motion/auto-list.ts";
import { MotionContent } from "../../shared/components/motion/motion-content.tsx";
import { Presence } from "../../shared/components/motion/presence.tsx";
import { BackButton } from "../../shared/components/navigation/back-button.tsx";
import { PageFrame } from "../../shared/components/navigation/page-frame.tsx";
import { Notice } from "../../shared/components/notice/notice.tsx";
import { TooltipWrapper } from "../../shared/components/tooltip.tsx";
import { ProjectArchive } from "../tasks/archive/project-archive.tsx";
import { CheckoutDetails } from "./checkout-details.tsx";
import { CheckoutLabel } from "./checkout-label.tsx";
import { ProjectActionsMenu } from "./project-actions-menu.tsx";
import { ProjectGitIcon } from "./project-git-icon.tsx";
import { ProjectListSkeleton } from "./project-list-skeleton.tsx";
import {
  checkoutLabel,
  projectDisplayName,
  worktreeCount,
} from "./selectors.ts";

const OTHER_ARCHIVE = "Other archived tasks";

export function ProjectsPage() {
  const controller = useController();

  const { busy, connected, scopeKnown, projects, projectsLoaded, dialogOpen } =
    useSnapshot(
      ["busy", "connected", "scopeKnown", "projects", "projectsLoaded"],
      (state) => ({ dialogOpen: Boolean(state.dialog) }),
    );

  // The project whose archive replaces the list, until the user goes back.
  const [archive, setArchive] = useState<{
    trigger?: string;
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

  const [listRef] = useAutoList<HTMLUListElement>();
  const registered = projects.filter((row) => !row.inherited);

  const inherited = Map.groupBy(
    projects.filter((row) => row.inherited),
    (row) => row.project,
  );

  const missing = registered
    .filter((row) => row.missing)
    .map((row) => row.repository);

  // A late refresh can start the notice exit after the dialog restored focus.
  const review = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (!missing.length && review.current === document.activeElement) {
      document.getElementById("project-add")?.focus();
    }
  }, [missing.length]);

  const disabled = busy || !connected || !scopeKnown || dialogOpen;

  if (archive) {
    const closeArchive = () => {
      closedArchive.current = archive.trigger ?? "other";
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
        <Presence show={missing.length > 0}>
          <Notice
            className="missing-projects"
            tone="plain"
            icon="folder-x"
            message={
              <span id="missing-project-count">
                <MotionContent changeKey={missing.length}>
                  {missing.length === 1
                    ? "1 project folder is missing"
                    : `${missing.length} project folders are missing`}
                </MotionContent>
              </span>
            }
            inlineAction={
              <Button
                ref={review}
                aria-describedby="missing-project-count"
                disabled={disabled}
                onClick={() =>
                  controller.open({
                    kind: "remove-missing",
                    repositories: missing.slice(0, MAX_MISSING_CHECKOUTS),
                  })
                }
              >
                Review
              </Button>
            }
          />
        </Presence>
        <Presence show={projectsLoaded && !registered.length}>
          <p className="muted managed-projects-empty">
            <Icon name="folder" size={22} />
            No saved projects.
          </p>
        </Presence>
        <LoadingSwap
          className="managed-projects-loading-swap"
          loading={!projectsLoaded}
          skeleton={<ProjectListSkeleton />}
        >
          <ul
            ref={listRef}
            className="managed-projects"
            aria-label="Saved projects"
          >
            {registered.map((project) => {
              const name = projectDisplayName(project);
              const label = checkoutLabel(project);

              const links = inherited.get(project.repository);

              const main =
                project.project &&
                registered.find((row) => row.repository === project.project);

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
                <Collapsible.Root
                  key={project.repository}
                  render={<li />}
                  className="managed-project"
                >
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
                        <span className="managed-project-meta muted">
                          {project.kind === "parent" && (
                            <span>Parent approval</span>
                          )}
                          {project.missing && <span>Missing</span>}
                          {links && (
                            <Collapsible.Trigger
                              className="text-button managed-worktrees"
                              aria-description={name}
                            >
                              <MotionContent changeKey={links.length}>
                                {worktreeCount(links.length)}
                              </MotionContent>
                              <Chevron size={8} />
                            </Collapsible.Trigger>
                          )}
                          {label && (
                            <CheckoutLabel
                              checkout={project}
                              label={label}
                              className="managed-branch"
                            />
                          )}
                          <ProjectGitIcon
                            git={project.git}
                            folder={project.repository}
                            name={name}
                          />
                        </span>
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
                            setArchive({
                              trigger: project.repository,
                              repository: main
                                ? main.repository
                                : project.repository,
                              name: main ? projectDisplayName(main) : name,
                            })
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
                  {links && (
                    <Collapsible.Panel className="collapse-panel">
                      <ul
                        className="managed-worktree-list"
                        aria-label={"Linked worktrees in " + name}
                      >
                        {links.map((link) => (
                          <li key={link.repository}>
                            <CheckoutDetails
                              checkout={link}
                              label={checkoutLabel(link)}
                            />
                          </li>
                        ))}
                      </ul>
                    </Collapsible.Panel>
                  )}
                </Collapsible.Root>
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
