import { Action } from "../../ui/action.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { view } from "../../ui/view.ts";

const PASTED = "page:pasted";
const STATUS = "page:transfer";

/** Copies or saves settings as JSON, and imports pasted ones. */
export function Transfer({ edited }: { edited: boolean }) {
  const { controller, host, local, state } = view();
  const pasted = local.get(PASTED, "");
  const disabled = edited || state.busy;

  const importPasted = async () => {
    let ignored: string[] = [];

    await controller.submit(
      async () => {
        ({ ignored } = await controller.tool<{ ignored: string[] }>(
          "app_import_settings",
          { document: local.get(PASTED, "") },
        ));
      },
      false,
      () => {
        local.hold(PASTED, "");

        local.set(
          STATUS,
          `Imported${ignored.length ? `. Skipped: ${ignored.join(", ")}` : ""}`,
        );
      },
    );
  };

  return (
    <Box flexDirection="column" gap={1}>
      <Help>Save or copy your settings as JSON. Save your changes first.</Help>
      <Box columnGap={2}>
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
      </Box>
      <Text dimColor>{local.get(STATUS, "")}</Text>
      <Field
        id="settings-paste"
        label="Paste copied settings"
        rows={4}
        value={pasted}
        onInput={(text) => local.hold(PASTED, text)}
      />
      <Action
        id="settings-import"
        label="Import settings"
        disabled={disabled || !pasted.trim()}
        onPress={importPasted}
      />
    </Box>
  );
}
