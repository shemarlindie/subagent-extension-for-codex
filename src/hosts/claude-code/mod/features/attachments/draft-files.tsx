import { fileMime } from "../../../../../core/shared/attachments/file-type.ts";
import { ATTACHMENT_LIMITS } from "../../../../../core/shared/attachments/model.ts";
import {
  fileLimit,
  isLoaded,
  type DraftFile,
} from "../../../../../panel/features/attachments/draft-file.ts";
import { fileName } from "../../../../../panel/features/file-preview/file-format.ts";
import { errorMessage } from "../../../../../panel/shared/utils/error-message.ts";
import { formatBytes } from "../../../../../panel/shared/utils/format.ts";
import { Action, IconAction } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { Icon } from "../../ui/icon.tsx";
import { updateSession, view } from "../../ui/view.ts";

/** The forms that take files. */
type DraftScope = "task" | "newTask" | "delegate";

type DraftFilesProps = { scope: DraftScope; id: string };

let nextId = 0;

const pathKey = ({ scope, id }: DraftFilesProps) => `attach:${scope}:${id}`;

const currentFiles = ({ scope, id }: DraftFilesProps) =>
  view().controller.session.get(scope, id).files ?? [];

/**
 * Reads a file by path into the draft, within the upload limits. The draft
 * lists it first, so sending waits for it.
 */
async function attach(draft: DraftFilesProps, input: string) {
  const { scope, id } = draft;
  const { host, local } = view();
  // Dragging a file into a terminal pastes its path, quoted or escaped.
  const typed = input.trim().replace(/^(['"])(.*)\1$/, "$2");
  if (!typed) return;
  const path = typed.replace(/\\(.)/g, "$1");
  const name = fileName(path);
  // The size is known only once the file is read.
  const entry: DraftFile = { id: ++nextId, name, size: 0 };

  updateSession(scope, id, {
    files: [...currentFiles(draft), entry],
    fileErrors: undefined,
  });

  try {
    const data = await host.readFile(
      path.startsWith("/") ? path : `${host.directory}/${path}`,
    );

    const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
    // Read now, since other files can arrive while this one loads.
    const files = currentFiles(draft);
    if (!files.includes(entry)) return;

    const problem = fileLimit(
      { size: bytes.length },
      files.filter((file) => file !== entry),
    );

    if (problem) throw new Error(problem);
    const mime = fileMime(bytes, name);

    const loaded: DraftFile = {
      ...entry,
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
    };

    updateSession(scope, id, {
      files: files.map((file) => (file === entry ? loaded : file)),
    });

    local.set(pathKey(draft), undefined);
  } catch (error) {
    const files = currentFiles(draft);
    if (!files.includes(entry)) return;

    updateSession(scope, id, {
      files: files.filter((file) => file !== entry),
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
      icon="attach"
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

  if (!files.length && !fileErrors.length && path === undefined) return null;

  const cancel = () => {
    local.set(key, undefined);
    updateSession(scope, id, { fileErrors: undefined });
  };

  return (
    <Box flexDirection="column" gap="xs">
      {files.map((file) => (
        <Box columnGap="xs" alignItems="center">
          <Icon name="attach" dim />
          <Text wrap="truncate-end">{file.name}</Text>
          <Box flexGrow={1} flexShrink={0}>
            <Help>{isLoaded(file) ? formatBytes(file.size) : "Loading…"}</Help>
          </Box>
          <IconAction
            id={`${key}-remove-${file.id}`}
            icon="close"
            label={`Remove ${file.name}`}
            onPress={() =>
              updateSession(scope, id, {
                files: currentFiles(draft).filter(({ id }) => id !== file.id),
                fileErrors: undefined,
              })
            }
          />
        </Box>
      ))}
      {path !== undefined && (
        <Box flexDirection="column" gap={0.4}>
          <Field
            id={key}
            placeholder="File path, absolute or relative to this session’s folder"
            value={path}
            rows={2}
            autoFocus
            onInput={(value) => local.hold(key, value)}
            onSubmit={(value) => attach(draft, value)}
          />
          <Actions>
            <Action
              id={`${key}-cancel`}
              label="Cancel"
              quiet
              onPress={cancel}
            />
            <Action
              id={`${key}-add`}
              label="Attach file"
              onPress={() => attach(draft, local.get(key, path))}
            />
          </Actions>
        </Box>
      )}
      {fileErrors.map((error) => (
        <Failure>{error}</Failure>
      ))}
    </Box>
  );
}
