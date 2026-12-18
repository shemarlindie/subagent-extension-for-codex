# Migration guide

## Switch to Subagent Platform for Codex

This extension is now Subagent Platform for Codex, with the plugin ID
`subagent-platform@shemarlindie`. The new plugin uses the same data directory,
so your tasks, settings, attachments and worktrees carry over.

1. In Delegated Work, let running tasks finish, and send or copy any unsent
   messages. Unsent messages don't carry over.
2. If you set environment variables that start with
   `SUBAGENT_EXTENSION_FOR_CODEX_`, rename them to start with
   `SUBAGENT_PLATFORM_`. The new plugin ignores the old names.
3. Update the marketplace and install the new plugin:

   ```sh
   codex plugin marketplace upgrade shemarlindie
   codex plugin add subagent-platform@shemarlindie
   ```

4. Uninstall the old plugin:

   ```sh
   codex plugin remove subagent-extension-for-codex@shemarlindie
   ```

5. Restart Codex, then open Delegated Work and check your tasks.

If the new plugin reports that its port is already in use, the old plugin's
service is still running. It exits about 15 seconds after Codex closes and its
tasks finish. Make sure you uninstalled the old plugin and restarted Codex, then
open Delegated Work again.
