<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-banner-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-banner-light.svg">
    <img src="docs/assets/readme-banner-fallback.svg" width="381" alt="Subagent Platform for Codex">
  </picture>
</p>

<p align="center">Delegate to Claude without leaving Codex.</p>

<p align="center">
  <a href="#install">Install</a> &ensp;·&ensp;
  <a href="#start-a-task">Start a task</a> &ensp;·&ensp;
  <a href="#documentation">Documentation</a> &ensp;·&ensp;
  <a href="https://github.com/user-attachments/assets/a9ea6600-e2ec-4c16-82d8-a0d5c7be26b9">Demo video</a>
</p>

<p align="center">
  <a href="https://github.com/shemarlindie/subagent-platform/actions/workflows/ci.yml"><img src="https://github.com/shemarlindie/subagent-platform/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/status-early%20release-orange" alt="Status: early release">
</p>

> _Prompt: Chat, build something that lets Claude keep you in line._

Delegate tasks to Claude from Codex through a local MCP service, then follow,
steer and review them in the Delegated Work panel. Claude runs through the
[Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview) and the
Claude Code harness. The Codex worker runs through the local Codex CLI.

And yes, some of us still use Codex.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="https://github.com/user-attachments/assets/a6e2ad47-1b51-46f4-a5f7-8d3d1c01efc4">
  <img width="1440" alt="Codex delegates a task to Claude and follows it in the Delegated Work panel" src="https://github.com/user-attachments/assets/4b2f34ec-a922-4446-8c51-9bd5b90575ba">
</picture>

**Can I use my Claude Code subscription?** Yes, for individual use on your own
computer. The worker uses your local Claude Code sign-in. If you set
`ANTHROPIC_API_KEY`, Claude Code uses that key instead. See
[Anthropic’s usage policy](https://code.claude.com/docs/en/legal-and-compliance#usage-policy).

<!-- prettier-ignore -->
> [!NOTE]
> Windows support is in progress and not ready for use yet.
>
> This is an early release. Expect rough edges, and settings or behavior may
> change between versions. Please report problems in
> [Issues](https://github.com/shemarlindie/subagent-platform/issues).

## Install

To host the plugin, use the Codex desktop app with marketplace support or Codex
CLI 0.172.0 or later. Install Git and Node.js 24 or later with npm. Node.js and
npm must be on the `PATH` Codex starts with.

Set up the worker you want to use:

- **Claude (default).** Install
  [Claude Code](https://code.claude.com/docs/en/setup) 2.1.324 or later and run
  `claude` to sign in.
- **Codex.** Follow [Codex worker setup](docs/codex-cli.md).

In a Codex chat, ask _“Install the subagent-platform plugin from the marketplace
at github.com/shemarlindie/subagent-platform.”_ Or run these commands in the
CLI.

```sh
codex plugin marketplace add shemarlindie/subagent-platform
codex plugin add subagent-platform@shemarlindie
```

In the desktop app, you can also install the plugin from **Plugins** after
adding the marketplace.

If you use Subagent Extension for Codex, follow the
[migration guide](MIGRATING.md#switch-to-subagent-platform-for-codex) instead.

### Claude Code

The Claude Code plugin is available as a
[local build](docs/development.md#install-a-local-build). Use Claude Code
2.1.341+ with Node.js 24+ on its `PATH`. Run
`npm run dev:plugin -- install --host claude-code`, restart Claude Code and
enter `/delegated-work` to open the
[pane](docs/host-capabilities.md#claude-code). The default worker is
[Codex](docs/codex-cli.md).

## Start a task

Tasks run in approved projects. By default, starting a task from a chat approves
its Git repository.

1. **Ask Codex.** Describe the work in a chat, for example _"Have Claude review
   my uncommitted changes."_ Codex starts the task and, when the host supports
   it, opens Delegated Work on the task's Chat.
2. **Open the chat's panel.** Ask Codex to open Delegated Work. The panel lists
   the chat's tasks and offers **Allow tasks here** when the chat's folder isn't
   approved yet.
3. **Use the sidebar.** In the Codex desktop app, select **Delegated Work** in
   the sidebar to see tasks from every chat. **New task** starts one there.

## Update

Codex checks the marketplace when it starts and installs new releases on its
own, unless you pinned a version below. To check now:

```sh
codex plugin marketplace upgrade shemarlindie
```

The new version takes over from the running service once its running turns
finish, and queued tasks carry over. See
[Updates and service handoff](docs/task-continuation.md#updates-and-service-handoff).
Startup backs up the database before applying migrations. See
[Restore a backup](docs/database.md#restore-a-backup).

To pin a version, add the marketplace at its release tag. A tag never moves, so
Codex keeps that version. Tags from before the rename list only Subagent
Extension for Codex.

```sh
codex plugin marketplace remove shemarlindie
codex plugin marketplace add shemarlindie/subagent-platform@v<version>
codex plugin add subagent-platform@shemarlindie
```

To follow new releases again, remove the marketplace and add it without a tag.

## Uninstall

```sh
codex plugin remove subagent-platform@shemarlindie
codex plugin marketplace remove shemarlindie
```

Tasks, settings and the worktrees the service creates are stored in its data
directory, `~/.local/share/subagent-platform`. If you switched from Subagent
Extension for Codex, the service keeps using its
[data directory](docs/configuration.md#legacy-names).

The service exits once Codex stops the plugin and its tasks finish. To stop it
sooner, kill the process named in `service.pid` in the data directory, such as
`kill "$(cat ~/.local/share/subagent-platform/service.pid)"`. This interrupts
running turns.

If you delete the data directory, repositories still keep their task branches
and worktree records. To clean up, run `git worktree prune` and delete the
branches.

## Troubleshooting

| Symptom                                                        | Fix                                                                                                                                      |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `needs Node.js 24 or later` in Codex's MCP log                 | Install Node.js 24 or later and make it the first `node` on the `PATH` Codex starts with.                                                |
| Tools report the service is unavailable                        | Read the [service logs](docs/logging.md#diagnose-a-problem), starting with `service.jsonl` and `service.log` in the data directory.      |
| `A different extension service … is running`                   | Another service owns the data directory or port, for example a development checkout. Stop it, or give development its own data and port. |
| `Port … is already in use`                                     | Choose a free port or remove the address override. See [Service address](docs/configuration.md#service-address).                         |
| Worker tasks can't start                                       | Check the worker’s readiness in Settings → About. See [Claude Code CLI](docs/claude-cli.md) or [Codex worker](docs/codex-cli.md).        |
| Panel shows **Updating…** or **Reconnecting…** after an update | See [Updates and service handoff](docs/task-continuation.md#updates-and-service-handoff).                                                |

## Documentation

Before working on the codebase, see [What to read](AGENTS.md#what-to-read).

### Use and operate the extension

| Task                                                   | Guide                                          |
| ------------------------------------------------------ | ---------------------------------------------- |
| Start, recover, back up or continue tasks              | [Task continuation](docs/task-continuation.md) |
| Configure permissions, budgets and repository access   | [Configuration](docs/configuration.md)         |
| Delegate and review work in Codex                      | [Panel guide](docs/panel-guide.md)             |
| Diagnose service errors, authentication or performance | [Logging and diagnostics](docs/logging.md)     |
| Set up the Codex worker                                | [Codex worker](docs/codex-cli.md)              |
| Set up or troubleshoot Claude Code                     | [Claude Code CLI](docs/claude-cli.md)          |

### Develop and verify changes

| Task                                                          | Guide                                                                            |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Report a problem or propose a change                          | [Contributing](CONTRIBUTING.md)                                                  |
| Report a security problem                                     | [Security policy](SECURITY.md)                                                   |
| Follow code, test and writing conventions                     | [Agent instructions](AGENTS.md)                                                  |
| Understand runtime ownership and system boundaries            | [Architecture](docs/architecture.md)                                             |
| Build, test, connect or preview the extension                 | [Local development](docs/development.md)                                         |
| Change shared panel behavior and state                        | [Panel architecture](docs/panel-architecture.md)                                 |
| Change the panel UI                                           | [React panel](docs/react-panel.md) or [Claude Code mod](docs/claude-code-mod.md) |
| Check UI layouts and behavior in the browser                  | [UI verification](docs/ui-verification.md)                                       |
| Exercise fixture worker task behavior without model calls     | [Fixture scenarios](docs/fixture-scenarios.md)                                   |
| Change storage, migrations or transactions                    | [Database and migrations](docs/database.md)                                      |
| Qualify Claude CLI/SDK updates or run authenticated scenarios | [Claude execution verification](docs/claude-verification.md)                     |
| Capture the README's showcase images and video                | [Showcase captures](docs/showcase.md)                                            |
| Publish a release or maintain CI                              | [Releasing and CI](docs/releasing.md)                                            |

### Integrate providers and hosts

| Task                                             | Guide                                          |
| ------------------------------------------------ | ---------------------------------------------- |
| Implement provider execution and task policy     | [Provider contract](docs/provider-contract.md) |
| Change MCP tools, user authority or panel inputs | [MCP reference](docs/mcp-reference.md)         |
| Integrate project/chat context and host delivery | [Host capabilities](docs/host-capabilities.md) |

## License

MIT. See [LICENSE](LICENSE).
