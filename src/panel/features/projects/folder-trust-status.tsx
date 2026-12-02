import type { FolderTrust } from "../../../core/shared/projects/folder-trust.ts";

export function FolderTrustStatus({ state }: { state: FolderTrust }) {
  return (
    <p>
      Current status: {state.effective ?? "undecided"}
      {state.source && state.source !== state.repository && (
        <>
          {" "}
          (inherited from <code>{state.source}</code>)
        </>
      )}
    </p>
  );
}
