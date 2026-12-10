import { fileMime } from "../../../../../core/shared/attachments/file-type.ts";
import { ATTACHMENT_LIMITS } from "../../../../../core/shared/attachments/model.ts";
import {
  fileLimit,
  type DraftFile,
} from "../../../../../panel/features/attachments/draft-file.ts";
import { fileName } from "../../../../../panel/features/file-preview/file-format.ts";
import { errorMessage } from "../../../../../panel/shared/utils/error-message.ts";
import { formatBytes } from "../../../../../panel/shared/utils/format.ts";
import { Action } from "../../ui/action.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Field } from "../../ui/field.tsx";
import { updateSession, view } from "../../ui/view.ts";

/** The forms that take files. */
type DraftScope = "task" | "newTask" | "delegate";

type DraftFilesProps = { scope: DraftScope; id: string };

let nextId = 0;

const pathKey = ({ scope, id }: DraftFilesProps) => `attach:${scope}:${id}`;

/** Reads a file by path into the draft, within the upload limits. */
async function attach(draft: DraftFilesProps, input: string) {
  const { scope, id } = draft;
  const { controller, host, local } = view();
  // Dragging a file into a terminal pastes its path, quoted or escaped.
  const typed = input.trim().replace(/^(['"])(.*)\1$/, "$2");
  if (!typed) return;
  const path = typed.replace(/\\(.)/g, "$1");
  const name = fileName(path);

  try {
    const data = await host.readFile(
      path.startsWith("/") ? path : `${host.directory}/${path}`,
    );

    // Read now, since another file can arrive while this one loads.
    const prior = controller.session.get(scope, id).files ?? [];
    const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
    const problem = fileLimit({ size: bytes.length }, prior);
    if (problem) throw new Error(problem);
    const mime = fileMime(bytes, name);

    updateSession(scope, id, {
      files: [
        ...prior,
        {
          id: ++nextId,
          name,
          size: bytes.length,
          ...(mime ? { mime } : {}),
          upload: {
            source: "upload",
            name,
            summary: `User attached ${name}.`.slice(
              0,
              ATTACHMENT_LIMITS.summaryChars,
            ),
            data,
          },
        } satisfies DraftFile,
      ],
      fileErrors: undefined,
    });

    local.set(pathKey(draft), undefined);
  } catch (error) {
    updateSession(scope, id, {
      fileErrors: [`${name}: ${errorMessage(error)}`],
    });
  }
}

/** Opens the field that takes a file's path, since a pane has no file picker. */
export function AttachButton(draft: DraftFilesProps) {
  const { local } = view();

  return (
    <Action
      id={`${pathKey(draft)}-open`}
      label="Attach"
      quiet
      onPress={() => local.set(pathKey(draft), "")}
    />
  );
}

/** A form's attached files, and the field that adds one by path. */
export function DraftFiles(draft: DraftFilesProps) {
  const { scope, id } = draft;
  const { controller, local } = view();
  const { files = [], fileErrors = [] } = controller.session.get(scope, id);
  const key = pathKey(draft);
  const path = local.get<string | undefined>(key, undefined);

  return (
    <Box flexDirection="column">
      {files.map((file) => (
        <Box columnGap={2}>
          <Text wrap="truncate-end">
            {file.name} <Text dimColor>{formatBytes(file.size)}</Text>
          </Text>
          <Action
            id={`${key}-remove-${file.id}`}
            label="Remove"
            quiet
            onPress={() =>
              updateSession(scope, id, {
                files: files.filter((item) => item !== file),
                fileErrors: undefined,
              })
            }
          />
        </Box>
      ))}
      {path !== undefined && (
        <Box flexDirection="column">
          <Field
            id={key}
            label="File path"
            placeholder="Absolute, or relative to this session’s folder"
            value={path}
            submitLabel="attach"
            autoFocus
            onInput={(value) => local.hold(key, value)}
            onSubmit={(value) => attach(draft, value)}
          />
          <Action
            id={`${key}-cancel`}
            label="Cancel"
            quiet
            onPress={() => {
              local.set(key, undefined);
              updateSession(scope, id, { fileErrors: undefined });
            }}
          />
        </Box>
      )}
      {fileErrors.map((error) => (
        <Text color="error">{error}</Text>
      ))}
    </Box>
  );
}
