import type {
  FolderDecision,
  FolderTrust,
  TrustPrompt,
} from "../../../shared/projects/folder-trust.ts";
import type { Task } from "../../../shared/tasks/model.ts";

export interface ProviderFolderTrust {
  read(repository: string): Promise<FolderTrust>;
  write(decision: FolderDecision, check: () => void): Promise<TrustPrompt>;
  /** Verify the task's repository and workspace before enabling later turns. */
  trustTask(task: Task, check: () => void): Promise<TrustPrompt>;
  trustedOptions(
    task: Task,
    providerSettings: unknown,
  ): Task["provider_options"];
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
