import type { ProviderCommand } from "../../../../../core/shared/providers/types.ts";
import { matchingCommands } from "../../../../../panel/features/tasks/chat/composer/command-match.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page } from "../../layout/page.tsx";
import { Box } from "../../ui/elements.ts";
import { Failure, Help, Loading } from "../../ui/feedback.tsx";
import { SearchField } from "../../ui/field.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { view } from "../../ui/view.ts";
import { taskHeading } from "../inspector/navigation.ts";
import { openComposer } from "./composer.tsx";

/** Find a command without changing a message in progress. */
export function Commands({ task }: { task: Task }) {
  const { controller, local, host } = view();
  const key = "preview:command-search";
  const query = local.get(key, "");

  const { value, loading, error } = local.load(
    `preview:commands:${task.folder_trust_pending ?? ""}`,
    () =>
      controller.tool<{ commands: ProviderCommand[] }>("app_list_commands", {
        task_id: task.id,
      }),
  );

  const matches = matchingCommands(
    value?.commands ?? [],
    query.replace(/^\//, ""),
  );

  const draft = () => controller.session.get("task", task.id).composerDraft;

  return (
    <Page title="Commands" {...taskHeading(task)}>
      <SearchField
        id="command-search"
        placeholder="Command name"
        autoFocus
        value={query}
        onInput={(text) => local.set(key, text)}
      />
      {loading && <Loading label="Loading commands…" />}
      {error && <Failure>{error}</Failure>}
      {value && !matches.length && <Help>No commands found.</Help>}
      {draft() && (
        <Help>Choose a command to copy it. Your draft stays in place.</Help>
      )}
      <Box flexDirection="column">
        {matches.slice(0, 30).map(({ name, argument_hint, description }) => (
          <NavRow
            id={`command-${name}`}
            label={`/${name}`}
            subtitle={argument_hint || description}
            onPress={(surface) => {
              if (draft()) return host.copy(`/${name}`, surface);

              controller.session.update("task", task.id, {
                composerDraft: `/${name} `,
              });

              return openComposer(task);
            }}
          />
        ))}
      </Box>
      {matches.length > 30 && <Help>Search to narrow the results.</Help>}
    </Page>
  );
}
