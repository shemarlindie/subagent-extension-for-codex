import type { PathSymlink } from "../filesystem/path-contract.ts";

/** Files selected for removal from a verified provider session. @strict */
export type SessionDeletionResource = {
  path: string;
  kind: "file" | "directory";
  symlinks?: PathSymlink[];
};

/** A native root whose spawned descendants are removed together. @strict */
export type SessionDeletionTree = {
  root: string;
  children: string[];
  absent?: true;
};

/** @strict */
export type SessionDeletionStatus = {
  available: boolean;
  message?: string;
  resources?: SessionDeletionResource[];
  tree?: SessionDeletionTree;
  /** Changes when the verified resources are replaced. */
  version?: string;
};
