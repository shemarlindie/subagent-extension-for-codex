import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Box } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { Field, hasText } from "../../ui/field.tsx";
import { Labeled, Stacked } from "../../ui/labeled.tsx";
import { view } from "../../ui/view.ts";

const PASTED = "page:pasted";
const STATUS = "page:transfer";

/** Copies or saves settings as JSON, and imports pasted ones. */
export function Transfer({ edited }: { edited: boolean }) {
  const { controller, host, local, state } = view();
  const pasted = local.get(PASTED, "");
  const disabled = edited || state.busy;

  const importPasted = async () => {
    const document = local.get(PASTED, "");
    let ignored: string[] = [];

    await controller.submit(
      async () => {
        ({ ignored } = await controller.tool<{ ignored: string[] }>(
          "app_import_settings",
          { document },
        ));
      },
      false,
      () => {
        local.clearDraft(PASTED, document);

        local.set(
          STATUS,
          `Imported${ignored.length ? `. Skipped: ${ignored.join(", ")}` : ""}`,
        );
      },
    );
  };

  const status = local.get<string>(STATUS, "");

  return (
    <Box flexDirection="column" gap="lg">
      <Box flexDirection="column" gap="xs">
        <Labeled
          label="Export settings"
          help={
            edited ? "Save your changes first." : "Your saved settings as JSON."
          }
        >
          <Action
            id="settings-copy"
            label="Copy JSON"
            disabled={disabled}
            onPress={async (surface) => {
              const { document } = await controller.tool<{ document: string }>(
                "app_export_settings",
              );

              await host.copy(document, surface);
              local.set(STATUS, "Copied");
            }}
          />
          <Action
            id="settings-export"
            label="Export file"
            disabled={disabled}
            onPress={async () => {
              const { path } = await controller.tool<{ path: string }>(
                "app_save_settings_file",
              );

              local.set(STATUS, `Saved to ${path}`);
            }}
          />
        </Labeled>
        {status && <Help>{status}</Help>}
      </Box>
      <Stacked label="Import settings">
        <Field
          id="settings-paste"
          placeholder="Paste copied settings"
          rows={6}
          value={pasted}
          onInput={(text) => local.hold(PASTED, text)}
          redrawOn={hasText}
        />
        <Actions>
          <Action
            id="settings-import"
            label="Import"
            disabled={disabled || !hasText(pasted)}
            onPress={importPasted}
          />
        </Actions>
      </Stacked>
    </Box>
  );
}
