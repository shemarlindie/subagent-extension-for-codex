import { workspaceOptions } from "../../../../../panel/features/delegation/delegate-values.ts";
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Choice } from "../../ui/choice.tsx";
import { Box } from "../../ui/elements.ts";
import { Failure } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { Labeled } from "../../ui/labeled.tsx";
import { Section } from "../../ui/section.tsx";
import { view } from "../../ui/view.ts";
import { applyLimits, BudgetFields } from "./budget-fields.tsx";
import { CheckoutChoice } from "./checkout-choice.tsx";
import { ModelFields } from "./model-fields.tsx";
import type { NewTaskDraft } from "./new-task-draft.ts";
import { PermissionFields } from "./permission-fields.tsx";
import { workspaceSummary } from "./task-summary.ts";
import { WorkspaceNote } from "./workspace-note.tsx";

type NewTaskOptionsProps = { draft: NewTaskDraft; onDone: () => void };

/** Where the task works, and the commit an isolated worktree starts from. */
function WorkspaceFields({ draft }: { draft: NewTaskDraft }) {
  const { values, inPlace, update, statuses } = draft;

  return (
    <Box flexDirection="column" gap="xs">
      <Choice
        label="Location"
        value={values.workspace_strategy}
        loading={statuses.settings === "loading" && !values.workspace_strategy}
        disabled={statuses.settings !== "ready"}
        options={workspaceOptions(inPlace)}
        onSelect={(value) =>
          update({
            workspace_strategy: value === "worktree" ? value : "current_repo",
          })
        }
      />
      {values.workspace_strategy === "worktree" && (
        <Labeled label="Revision" help="The commit the worktree starts from.">
          <Field
            id="delegate-revision"
            placeholder="HEAD"
            value={values.revision}
            onInput={(revision) => update({ revision }, false)}
          />
        </Labeled>
      )}
      <WorkspaceNote draft={draft} />
    </Box>
  );
}

function ProjectChoice({ draft }: { draft: NewTaskDraft }) {
  const { controller, state } = view();
  const { choices, statuses } = draft;

  return (
    <CheckoutChoice
      id="new-task-project"
      projects={choices}
      value={draft.values.repository}
      loading={
        statuses.projects === "loading" || statuses.context === "loading"
      }
      disabled={state.busy || statuses.projects !== "ready"}
      onSelect={(repository) =>
        draft.update({ repository, revision: undefined })
      }
    >
      <Action
        id="new-task-add-project"
        label="Add…"
        disabled={state.busy}
        onPress={() => controller.projects.add(true)}
      />
    </CheckoutChoice>
  );
}

export function NewTaskOptions({ draft, onDone }: NewTaskOptionsProps) {
  const { state } = view();
  const { values, profiles } = draft;

  const finish = () => {
    if (applyLimits(draft)) onDone();
  };

  return (
    <Page
      title="Task options"
      subtitle={[
        values.repository && workspaceSummary(draft).label,
        state.conversation ? "This conversation" : undefined,
      ]
        .filter(Boolean)
        .join(" · ")}
      backLabel="New task"
      backDisabled={state.busy}
      onBack={finish}
      actions={
        <Actions>
          <Action
            id="new-task-options-done"
            label="Done"
            primary
            onPress={finish}
          />
        </Actions>
      }
    >
      <Section title="Workspace">
        <ProjectChoice draft={draft} />
        {draft.allowPath && (
          <Labeled
            label="Path"
            help="A Git repository inside an approved parent."
          >
            <Field
              id="delegate-repository"
              placeholder="/absolute/path/to/repository"
              value={values.repository}
              onInput={(repository) => draft.update({ repository }, false)}
            />
          </Labeled>
        )}
        <WorkspaceFields draft={draft} />
      </Section>
      <Section title="Worker">
        <Choice
          label="Profile"
          value={values.profile}
          loading={profiles.loading && !values.profile}
          disabled={state.busy || !profiles.ready}
          options={profiles.options}
          onSelect={draft.chooseProfile}
        />
        <ModelFields draft={draft} />
        <PermissionFields draft={draft} />
        {draft.feedback.error && <Failure>{draft.feedback.error}</Failure>}
      </Section>
      <Section title="Limits">
        <BudgetFields draft={draft} />
      </Section>
      {draft.issue && <Failure>{draft.issue}</Failure>}
    </Page>
  );
}
