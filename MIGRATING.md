# Migration guide

## Switch to Subagent Platform for Codex

Subagent Extension for Codex is now Subagent Platform for Codex, with the plugin
ID `subagent-platform@shemarlindie`. The new plugin uses the same data
directory, so your tasks, settings, attachments and worktrees carry over.

1. Send or copy any unsent messages in Delegated Work. They don't carry over.
2. Update the marketplace and install the new plugin:

   ```sh
   codex plugin marketplace upgrade shemarlindie
   codex plugin add subagent-platform@shemarlindie
   ```

3. Open Delegated Work and check your tasks.
4. Uninstall the old plugin:

   ```sh
   codex plugin remove subagent-extension-for-codex@shemarlindie
   ```
