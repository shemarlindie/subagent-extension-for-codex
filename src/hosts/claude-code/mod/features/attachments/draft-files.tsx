import { fileMime } from "../../../../../core/shared/attachments/file-type.ts";
import {
  draftPreview,
  draftUpload,
  fileLimit,
  isLoaded,
  type DraftFile,
} from "../../../../../panel/features/attachments/draft-file.ts";
import { base64Bytes } from "../../../../../panel/features/file-preview/file-format.ts";
import { errorMessage } from "../../../../../panel/shared/utils/error-message.ts";
import { formatBytes } from "../../../../../panel/shared/utils/format.ts";
import { Page } from "../../layout/page.tsx";
import { Action, IconAction } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { Field, hasText } from "../../ui/field.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { updateSession, view } from "../../ui/view.ts";
import { canDrawImage, FileView } from "../files/file-view.tsx";

/** The forms that take files. */
type DraftScope = "task" | "newTask" | "delegate";

export type DraftFilesProps = { scope: DraftScope; id: string };

let nextId = 0;

const pathKey = ({ scope, id }: DraftFilesProps) => `attach:${scope}:${id}`;

const currentFiles = ({ scope, id }: DraftFilesProps) =>
  view().controller.session.get(scope, id).files ?? [];

/** A terminal pastes file paths with quotes or escaped characters. */
function attachmentPath(text: string) {
  const quoted = /^(['"])(.*)\1$/.exec(text);
  if (!quoted) return text.replace(/\\(.)/g, "$1");
  if (quoted[1] === "'") return quoted[2];

  return quoted[2]?.replace(/\\(["\\$`])/g, "$1");
}

/**
 * Reads a file by path into the draft, within the upload limits. The draft
 * lists it first, so sending waits for it.
 */
async function attach(draft: DraftFilesProps, input: string) {
  const { scope, id } = draft;
  const { host, local } = view();
  const path = attachmentPath(input.trim());
  if (!path) return;

  // The upload name cannot contain either path separator.
  const name = path.slice(path.lastIndexOf("/") + 1).replaceAll("\\", "_");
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

    const size = base64Bytes(data);
    // Read now, since other files can arrive while this one loads.
    const files = currentFiles(draft);
    if (!files.includes(entry)) return;

    const problem = fileLimit(
      { size },
      files.filter((file) => file !== entry),
    );

    if (problem) throw new Error(problem);

    const loaded: DraftFile = {
      ...entry,
      size,
      upload: draftUpload(name, data),
    };

    const key = pathKey(draft);
    if (local.get(key) === input) local.hold(key, undefined);

    updateSession(scope, id, {
      files: files.map((file) => (file === entry ? loaded : file)),
    });
  } catch (error) {
    const files = currentFiles(draft);
    if (!files.includes(entry)) return;

    updateSession(scope, id, {
      files: files.filter((file) => file !== entry),
      fileErrors: [`${name}: ${errorMessage(error)}`],
    });
  }
}

const DRAFT = "preview:draft";

/** Open the same attachment manager for every composer. */
export function AttachButton(draft: DraftFilesProps) {
  const { local } = view();

  return (
    <IconAction
      id={`${pathKey(draft)}-open`}
      label="Attach"
      quiet
      icon="attach"
      onPress={() => local.navigate(DRAFT, draft)}
    />
  );
}

export function DraftFiles(draft: DraftFilesProps) {
  const { files = [], fileErrors = [] } = view().controller.session.get(
    draft.scope,
    draft.id,
  );

  if (!files.length && !fileErrors.length) return null;

  return (
    <NavRow
      id={`${pathKey(draft)}-files`}
      label={
        files.length === 1 && files[0]
          ? files[0].name
          : `${files.length} attachments`
      }
      subtitle={fileErrors[0]}
      icon="attach"
      onPress={() => view().local.navigate(DRAFT, draft)}
    />
  );
}

/** Decode the selected file only on request. */
function previewFile(file: DraftFile) {
  if (!isLoaded(file)) return;

  const bytes = Uint8Array.from(atob(file.upload.data), (ch) =>
    ch.charCodeAt(0),
  );

  const mime = fileMime(bytes, file.name);
  if (mime && !canDrawImage(mime)) return;

  return draftPreview(file.upload, mime);
}

export function AttachPage({ draft }: { draft: DraftFilesProps }) {
  const { local, controller } = view();
  const { scope, id } = draft;
  const key = pathKey(draft);
  const { files = [], fileErrors = [] } = controller.session.get(scope, id);
  const input = local.get<string>(key) ?? "";

  const selected = local.get<{
    id: number;
    file: ReturnType<typeof previewFile>;
  }>("preview:draft-file");

  const source = files.find((file) => file.id === selected?.id);

  const back = () => local.navigate("preview:draft-file", undefined);
  const done = () => local.navigate(DRAFT, undefined);

  if (selected && source) {
    const { file } = selected;

    return (
      <Page
        title={source.name}
        subtitle={formatBytes(source.size)}
        backLabel="Attachments"
        onBack={back}
      >
        {file ? (
          <FileView file={file} />
        ) : (
          <Help>No preview available for this file.</Help>
        )}
      </Page>
    );
  }

  return (
    <Page
      title="Attach files"
      backLabel="Back"
      onBack={done}
      footer={
        <Box flexDirection="column" gap="sm">
          <Text weight="medium">Add a file by path</Text>
          <Help>
            Use an absolute path or one relative to the session folder.
          </Help>
          <Field
            id={key}
            placeholder="File path"
            value={input}
            rows={2}
            autoFocus
            onInput={(value) => local.hold(key, value)}
            redrawOn={hasText}
            onSubmit={(value) => attach(draft, value)}
          />
          {fileErrors.map((error) => (
            <Failure>{error}</Failure>
          ))}
          <Actions>
            <Action id={`${key}-cancel`} label="Done" quiet onPress={done} />
            <Action
              id={`${key}-add`}
              primary
              disabled={!hasText(input)}
              label="Attach file"
              onPress={() => attach(draft, local.get<string>(key) ?? "")}
            />
          </Actions>
        </Box>
      }
    >
      {files.map((file) => (
        <Box alignItems="center" columnGap="xs">
          <Box flexGrow={1} flexShrink={1}>
            <NavRow
              id={`${key}-preview-${file.id}`}
              icon="attach"
              label={file.name}
              disabled={!isLoaded(file)}
              subtitle={isLoaded(file) ? formatBytes(file.size) : "Loading…"}
              onPress={() =>
                local.navigate("preview:draft-file", {
                  id: file.id,
                  file: previewFile(file),
                })
              }
            />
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
    </Page>
  );
}
