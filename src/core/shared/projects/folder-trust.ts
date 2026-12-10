import * as z from "zod";

export const folderTrustHelp =
  "Trusted folder settings can run code automatically. Your choice also applies to other sessions using the same Codex home.";

export const folderChoice = z.enum(["trusted", "untrusted"]);

type FolderChoice = z.infer<typeof folderChoice>;

export interface FolderTrust {
  repository: string;
  effective: FolderChoice | null;
  source?: string;
  version: string;
}

export const folderDecision = z.strictObject({
  repository: z.string().min(1),
  version: z.string().min(1),
  choice: folderChoice,
});

export type FolderDecision = z.infer<typeof folderDecision>;

export interface TrustPrompt {
  folder_trust: FolderTrust;
  error?: string;
}
