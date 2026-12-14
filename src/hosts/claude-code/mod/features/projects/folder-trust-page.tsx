import {
  type FolderDecision,
  type FolderTrust,
  type TrustPrompt,
} from "../../../../../core/shared/projects/folder-trust.ts";
import { projectDisplayName } from "../../../../../panel/features/projects/selectors.ts";
import type { Project } from "../../../../../panel/features/projects/types.ts";
import { providerName } from "../../../../../panel/features/providers/provider-name.ts";
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Box } from "../../ui/elements.ts";
import { Failure, Loading } from "../../ui/feedback.tsx";
import { view } from "../../ui/view.ts";
import { FolderTrustDetails, TrustActions } from "./folder-trust-prompt.tsx";

/** View state that lasts while the trust page is open. */
const STATE = "page:projects:trust:";
/** What the last choice returned, which holds the trust it found. */
const SAVED = `${STATE}saved`;
const CHOOSING = `${STATE}choosing`;

type FolderTrustPageProps = { project: Project; onBack: () => unknown };

/** A project folder's Codex trust, with the choice to change it. */
export function FolderTrustPage({ project, onBack }: FolderTrustPageProps) {
  const { controller, local, state } = view();
  const { repository } = project;

  const read = local.load(`${STATE}${repository}`, () =>
    controller.tool<FolderTrust>("app_read_folder_trust", {
      provider: "codex",
      repository,
    }),
  );

  const saved = local.get<TrustPrompt>(SAVED);
  const trust = saved?.folder_trust ?? read.value;
  const choosing = local.get(CHOOSING, false);

  // A later visit reads the trust again.
  const leave = () => {
    local.forget(STATE);

    return onBack();
  };

  const choose = async (decision: FolderDecision) => {
    let result: TrustPrompt;
    local.set(CHOOSING, true);

    try {
      result = await controller.tool<TrustPrompt>("app_write_folder_trust", {
        provider: "codex",
        ...decision,
      });
    } finally {
      local.set(CHOOSING, false);
    }

    // A refused choice shows why, with the trust as it is now.
    if (result.error) local.set(SAVED, result);
    else await leave();
  };

  return (
    <Page
      title="Folder trust"
      subtitle={`${providerName("codex", state.workers)} · ${projectDisplayName(project)}`}
      backLabel="Project"
      backDisabled={state.busy || choosing}
      onBack={leave}
      footer={
        <TrustActions
          trust={trust}
          labels={{ trusted: "Trust folder", untrusted: "Mark untrusted" }}
          saving={choosing}
          onChoose={choose}
          onCancel={leave}
        />
      }
    >
      <FolderTrustDetails
        name={projectDisplayName(project)}
        repository={repository}
        trust={trust}
      />
      {read.loading && <Loading label="Reading folder trust…" />}
      {saved?.error && <Failure>{saved.error}</Failure>}
      {read.error && (
        <Box columnGap="sm" alignItems="center">
          <Failure>{read.error}</Failure>
          <Action
            id="folder-retry"
            label="Retry"
            onPress={() => local.clear(STATE)}
          />
        </Box>
      )}
    </Page>
  );
}
