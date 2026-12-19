import { PageLinks } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { copyIcon, copyLabel, copyPress } from "../../ui/copied.ts";
import { Link } from "../../ui/elements.ts";
import { isTerminal } from "../../ui/view.ts";
import { fileUrl } from "./worker-markdown.tsx";

type FileActionsProps = {
  path: string;
  /** Only verified artifacts can open. A citation is just a path. */
  openable?: boolean;
};

/** Copies a file's path, and opens a verified artifact in the terminal. */
export function FileActions({ path, openable = false }: FileActionsProps) {
  const id = `file:${path}`;

  return (
    <PageLinks>
      {openable && isTerminal() && <Link href={fileUrl(path)} label="Open" />}
      <Action
        id={openable ? "copy-path" : "copy-reference"}
        icon={copyIcon(id)}
        label={copyLabel(id, "Copy path")}
        quiet
        onPress={copyPress(id, path)}
      />
    </PageLinks>
  );
}
