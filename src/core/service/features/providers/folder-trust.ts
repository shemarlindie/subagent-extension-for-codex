import type {
  FolderDecision,
  FolderTrust,
  TrustPrompt,
} from "../../../shared/projects/folder-trust.ts";
import type { Task } from "../../../shared/tasks/model.ts";

export interface ProviderFolderTrust {
  read(repository: string): Promise<FolderTrust>;
  write(decision: FolderDecision, check: () => void): Promise<TrustPrompt>;
  prepare(
    task: Task,
    interaction: true | FolderDecision | undefined,
    check: () => void,
  ): Promise<TrustPrompt | undefined>;
}

/** Stops task creation before any task or attachment is saved. */
export class FolderTrustRequired extends Error {
  constructor(readonly prompt: TrustPrompt) {
    super("Review the project's folder trust before starting.");
  }
}
