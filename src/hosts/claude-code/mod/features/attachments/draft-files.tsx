import { fileMime } from "../../../../../core/shared/attachments/file-type.ts";
import {
  draftPreview,
  uploadBytes,
  type DraftFile,
} from "../../../../../panel/features/attachments/draft-file.ts";
import { formatBytes } from "../../../../../panel/shared/utils/format.ts";
import { Page } from "../../layout/page.tsx";
import { IconAction } from "../../ui/action.tsx";
import { Box } from "../../ui/elements.ts";
import { Failure, Help, Loading } from "../../ui/feedback.tsx";
import { focusField } from "../../ui/field.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { updateSession, view } from "../../ui/view.ts";
import { canDrawImage, FileView } from "../files/file-view.tsx";
import { browse, paths, pickingFiles, type DraftTarget } from "./pick-files.ts";

const PAGE = "preview:draft";

export type DraftPage = DraftTarget & {
  errors?: string[];
  selected?: { source: DraftFile; file: ReturnType<typeof previewFile> };
};

export function AttachButton({
  scope,
  id,
  field,
}: DraftTarget & { field: string }) {
  const { local, canBrowseFiles, state, controller } = view();
  if (!canBrowseFiles) return null;

  const sending =
    scope === "task" && controller.session.get("task", id).composerSending;

  return (
    <IconAction
      id="browse-files"
      label="Attach files"
      quiet
      icon="attach"
      disabled={state.busy || pickingFiles(local) || sending}
      onPress={() => browse({ scope, id }, () => focusField(field))}
    />
  );
}

/** Decode the selected file only on request. */
function previewFile(file: DraftFile) {
  if (!file.upload) return;
  const bytes = uploadBytes(file.upload);
  const mime = fileMime(bytes, file.name);
  if (mime && !canDrawImage(mime)) return;

  return draftPreview(file.upload, mime, bytes);
}

function fileRow(draft: DraftTarget, file: DraftFile, files: DraftFile[]) {
  const { local } = view();
  const { scope, id } = draft;

  const duplicate = files.some(
    (other) => other !== file && other.name === file.name,
  );

  return (
    <Box alignItems="center" columnGap="xs">
      <Box width={0} flexGrow={1} flexDirection="column">
        <NavRow
          id={`preview-${file.id}`}
          label={file.name}
          detail={formatBytes(file.size)}
          subtitle={duplicate ? paths.get(file)?.split("/").at(-2) : undefined}
          onPress={() =>
            local.navigate(PAGE, {
              scope,
              id,
              selected: { source: file, file: previewFile(file) },
            })
          }
        />
      </Box>
      <IconAction
        id={`remove-${file.id}`}
        icon="close"
        label={`Remove ${file.name}`}
        onPress={() => {
          const remaining = (
            view().controller.session.get(scope, id).files ?? []
          ).filter((item) => item !== file);

          if (!remaining.length) local.forget(PAGE);
          updateSession(scope, id, { files: remaining });
        }}
      />
    </Box>
  );
}

/** Keep the composer to one file row even after a large selection. */
export function DraftFiles(draft: DraftTarget) {
  const { controller, local } = view();

  const { files = [], fileErrors = [] } = controller.session.get(
    draft.scope,
    draft.id,
  );

  if (pickingFiles(local)) return <Loading label="Attaching files…" />;
  if (!files.length && !fileErrors.length) return null;

  return (
    <Box flexDirection="column">
      {fileErrors.length > 0 && (
        <Box alignItems="center" columnGap="xs">
          <Box width={0} flexGrow={1} flexDirection="column">
            {fileErrors.length === 1 ? (
              <Failure>{fileErrors[0]}</Failure>
            ) : (
              <NavRow
                id="file-errors"
                label={`${fileErrors.length} attachment errors`}
                onPress={() =>
                  local.navigate(PAGE, { ...draft, errors: fileErrors })
                }
              />
            )}
          </Box>
          <IconAction
            id="dismiss-file-errors"
            icon="close"
            label="Dismiss attachment errors"
            onPress={() =>
              updateSession(draft.scope, draft.id, { fileErrors: undefined })
            }
          />
        </Box>
      )}
      {files.length === 1 && files[0] && fileRow(draft, files[0], files)}
      {files.length > 1 && (
        <NavRow
          id="draft-files"
          label={`${files.length} attachments`}
          onPress={() => local.navigate(PAGE, draft)}
        />
      )}
    </Box>
  );
}

export function AttachPage({ scope, id, selected, errors }: DraftPage) {
  const { local, controller } = view();
  const { files = [] } = controller.session.get(scope, id);
  const draft = { scope, id };
  const back = () => local.navigate(PAGE, undefined);

  if (errors) {
    return (
      <Page title="Attachment errors" backLabel="Back" onBack={back}>
        {errors.map((error) => (
          <Failure>{error}</Failure>
        ))}
      </Page>
    );
  }

  if (selected) {
    const { source, file } = selected;

    return (
      <Page
        title={source.name}
        subtitle={formatBytes(source.size)}
        backLabel={files.length > 1 ? "Attachments" : "Back"}
        onBack={files.length > 1 ? () => local.navigate(PAGE, draft) : back}
      >
        <Help>{paths.get(source) ?? source.name}</Help>
        {file ? (
          <FileView file={file} />
        ) : (
          <Help>No preview available for this file.</Help>
        )}
      </Page>
    );
  }

  return (
    <Page title="Attachments" backLabel="Back" onBack={back}>
      {files.map((file) => fileRow(draft, file, files))}
    </Page>
  );
}
