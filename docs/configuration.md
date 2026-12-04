# Configuration and permissions

Use this guide to configure the service, approve repositories, set task defaults
and control what each worker can do.

- Environment variables control startup and storage.
- Per-user settings supply defaults for new tasks. Task arguments can override
  ordinary defaults.
- Raising permissions or relaxing session restrictions requires user authority.

[Local development](development.md#connect-codex-from-a-checkout) covers
connecting a checkout, and [Task continuation](task-continuation.md) covers
continuing tasks and preserving state.

## Environment variables

Checkout commands load an optional `.env`, and shell variables take precedence.
The packaged stdio launcher uses its MCP environment. To share one service, give
every client the same absolute data directory.

| Variable                          | Default                                | Meaning                                                                                                                                   |
| --------------------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `SUBAGENT_PLATFORM_DATA`          | `~/.local/share/subagent-platform`     | Database, approved roots, worktrees, logs, service lease and token. A relative path resolves from the command's working directory.        |
| `SUBAGENT_PLATFORM_ALLOWED_ROOTS` | `[]`                                   | JSON array of parent directories to approve at startup. See [Repository access](#repository-access) for revoking them.                    |
| `SUBAGENT_PLATFORM_URL`           | Discovered service or port 17317       | Plain loopback HTTP origin for the stdio proxy, without `/mcp`. An explicit URL requires a running service.                               |
| `SUBAGENT_PLATFORM_CONCURRENCY`   | `3`                                    | Maximum active tasks, 1 to 20.                                                                                                            |
| `SUBAGENT_PLATFORM_TOKEN`         | Generated locally                      | Admin token override, at least 32 characters.                                                                                             |
| `SUBAGENT_PLATFORM_LOG_LEVEL`     | `info`                                 | Minimum service log level: `debug`, `info`, `warn` or `error`. Invalid values prevent startup. See [Logging and diagnostics](logging.md). |
| `SUBAGENT_PLATFORM_CLAUDE_PATH`   | First `claude` on the service's `PATH` | Absolute path to the Claude Code executable. See [Claude Code CLI](claude-cli.md#which-claude-runs).                                      |
| `SUBAGENT_PLATFORM_FULL_EVENTS`   | Unset                                  | Set to `1` when starting the service to retain original responses for diagnostics and fixture recording.                                  |
| `SUBAGENT_PLATFORM_IDLE_GRACE_MS` | `15000`                                | For tests. Milliseconds a plugin service waits unused before it exits.                                                                    |
| `PORT`                            | `17317`                                | Service listener port, on loopback by default.                                                                                            |
| `SUBAGENT_PLATFORM_ORIGIN`        | `http://127.0.0.1:<PORT>`              | Standalone origin and CORS allowlist.                                                                                                     |

The installed plugin uses the same default data directory as every other way of
running the service. It avoids the `PLUGIN_DATA` directory Codex gives plugins
because Codex may delete that directory on uninstall, along with task history
and worktree records.

### Legacy names

Earlier releases used the `SUBAGENT_EXTENSION_FOR_CODEX_` prefix and the
`~/.local/share/subagent-extension-for-codex` data directory. Both still work.

- Each variable in the table also works under its legacy name. When both are
  set, the `SUBAGENT_PLATFORM_` name wins.
- When `~/.local/share/subagent-platform` doesn't exist and the legacy directory
  does, the service keeps using the legacy directory. Nothing moves, so proxies
  from an earlier release still find the service.

### Service address

The plugin uses port 17317 by default. If another program holds it and no
service owns the data directory, the proxy chooses a free port. The service
saves its address as `origin` in `<data-directory>/service.json`, where proxies
and console users can find it.

Setting `PORT`, `SUBAGENT_PLATFORM_ORIGIN` or `SUBAGENT_PLATFORM_URL` fixes the
address and disables port recovery. If it is taken, choose a free port or remove
the override.

## Admin token

Every API request needs the admin token, because loopback clients can start
workers that edit files and run commands.

Without `SUBAGENT_PLATFORM_TOKEN`, the service creates
`<data-directory>/admin-token` when needed and keeps it across restarts. An
environment override replaces the file's token without writing to the file. Give
clients the same override. The service applies owner-only permissions to the
data directory and token file on each start.

- Console login exchanges the token for an HttpOnly session cookie that lasts
  one hour. A service restart ends browser sessions.
- The stdio proxy reads the token and adds it to forwarded requests. When it
  connects, it sends `/health` a random challenge, and the service answers with
  an HMAC of it keyed by the token. The proxy sends the token only after
  checking that answer, so another process holding the port can't collect it.
- The panel dev host adds the token server-side through the Vite proxy without
  that check. Don't run it on a computer shared with other users.

The Codex sandbox and Claude’s file tools block direct reads of the admin token.
A script running outside the sandbox as the service user can still read it.

Do not paste the token into a chat or commit it. Treat any authenticated raw
service client as a trusted administrator.

## Repository access

A task target must be an approved folder, or a Git repository root under an
approved parent. A model-supplied path never grants access. Approve a folder
through global **Manage projects… → Add project**, **Browse…** in Advanced task,
**Allow tasks here** in a chat, or the local CLI:

```sh
node dist/projects-cli.js register /absolute/path/to/folder
node dist/projects-cli.js list
```

The service reads a project's Git state from its folder, so `git init` or a
first commit takes effect without adding it again:

| `git`        | Meaning                   | Worktrees | Bash edits recorded |
| ------------ | ------------------------- | --------- | ------------------- |
| `ready`      | Git root with a commit    | Yes       | Yes                 |
| `no_commits` | Git root without a commit | No        | Yes                 |
| `none`       | Not inside a work tree    | No        | No                  |

Without Git, only the exact approved folder can run tasks. A subfolder of it
can't, and parent approvals permit only Git roots. With the sandbox on, a worker
can't create `.git`, so run `git init` yourself. Registration rejects:

- a folder inside a Git repository, and the error names the root to add
- the filesystem root, the home directory and its ancestors
- any path that contains or sits inside the data directory

A task can reach everything inside its folder, including nested repositories
that aren't separately approved.

macOS privacy controls can block the service from `~/Documents`, `~/Desktop` and
`~/Downloads`. A folder the service can't read isn't added, and a task in one
stops before Claude runs. The error says where to allow access. Granting it may
not be enough, because access in these locations hasn't been verified. Keep
projects elsewhere if the error persists.

To approve every repository under a directory:

```sh
node dist/projects-cli.js approve-parent /absolute/path/to/projects
```

A parent approval permits validated descendant roots. Register a child to list
it in project selectors. Registering a repository does not approve independent
repositories nested inside it. Canonical path and symlink containment checks
apply. Approvals persist in SQLite and take effect without a restart.

The service also saves parent approvals from `SUBAGENT_PLATFORM_ALLOWED_ROOTS`.
To revoke one, remove it from the variable and from **Manage projects…**. While
the variable still lists it, the next service start approves it again. See
[Manage projects](panel-guide.md#manage-projects) for renaming, removal and task
data cleanup.

**Automatically add chat projects** (`projects.auto_register_chat`, default
`true`) is a user-only setting. When a task starts from a chat whose Git root is
unapproved, it registers that root using the host's sandbox metadata. A chat's
folder without Git is only offered through **Allow tasks here**.

- Explicit task paths and `host_directory` hints never grant access.
- Listing projects, discovering context and opening panels never register
  anything.
- Turning the setting off keeps existing approvals.

Delivery of that metadata from a given host is unverified. See
[Host capabilities](host-capabilities.md#project-context-and-registration).

Read-only Git root validation probes time out after five seconds. A timeout
keeps the approval requirement and reports a retryable validation failure.

Existing tasks keep their original repository and workspace. See
[Task tools](mcp-reference.md#task-tools) for how agents choose a repository.

## Task defaults

Open **Settings** in the panel header. Values persist per user and apply to new
tasks. Existing tasks keep their resolved settings.

Settings are grouped by what they control:

| Group            | Contents                                                                                   | Who can change it |
| ---------------- | ------------------------------------------------------------------------------------------ | ----------------- |
| `task`           | Defaults for `start_task`, under its field names, plus `worktree_branch_prefix`            | Agents and you    |
| `models`         | Model and reasoning defaults for each provider and each worker profile                     | Agents and you    |
| `profiles`       | Custom instructions for each worker profile                                                | You only          |
| `approvals`      | The approval decision maker for every provider, and the execution approval mode            | You only          |
| `projects`       | `auto_register_chat`                                                                       | You only          |
| `providers.<id>` | Settings native to one provider, such as Claude's permission mode and session restrictions | You only          |

| Setting                  | Path                                 | Initial value                                        |
| ------------------------ | ------------------------------------ | ---------------------------------------------------- |
| Provider                 | `task.provider`                      | Claude when enabled, otherwise the first enabled one |
| Worker profile           | `task.worker_profile`                | `implementer`                                        |
| Workspace strategy       | `task.workspace_strategy`            | `current_repo`                                       |
| Worktree branch prefix   | `task.worktree_branch_prefix`        | `agent/`                                             |
| Runtime limit            | `task.budget.max_runtime_minutes`    | Off, 20 minutes                                      |
| Cost limit               | `task.budget.max_cost_usd`           | Off, 5 USD                                           |
| Codex permission profile | `providers.codex.permission_profile` | `ask`                                                |
| Claude permission mode   | `providers.claude.permission_mode`   | `auto`                                               |
| Approval decision maker  | `approvals.decider`                  | `user`                                               |

See [Create and rename tasks](panel-guide.md#create-and-rename-tasks) for how
the composer saves profile defaults.

Agents use `get_settings` to discover fields and `update_settings` to change
`task` and `models` defaults. An update is a nested partial of the values:
groups merge and values replace. The other groups are marked `userOnly` in the
schema and need the app-only `app_update_settings` tool or an authenticated
console. See [App and user authority](mcp-reference.md#app-and-user-authority).

Each budget limit has `enabled` and `amount`, so turning a limit off keeps its
amount. Editing the amount leaves the limit off until you turn it on. New tasks
get the amount as their limit when it's on, and no limit when it's off. The app
sets no upper bound on runtime or cost, and a provider rejects limits it cannot
support before the task runs. See
[Raise a task budget](task-continuation.md#raise-a-task-budget) for existing
tasks.

Model defaults for a disabled provider stay saved but hidden. If the saved
provider becomes unavailable, new tasks use the first enabled provider.

### Copy settings between computers

Open **Settings** and choose **Import and export**.

Exports include your saved defaults, including the amounts of budget limits that
are off. Approved projects aren't included. Add them separately on each
computer.

**Export file** saves a JSON file. In a browser, it's a normal download that
follows your browser's preferences. In a host that supports file downloads, the
host saves it. Otherwise, the service creates the file in the home folder of the
computer running it and shows the full path. **Copy JSON** copies the same
export for pasting elsewhere, including when saving a file fails.

To import a saved file, open it and paste its JSON into **Paste copied
settings**.

**Import settings** replaces matching defaults with valid values from the
export. It can also change permissions and other user-only settings. Import
skips unknown settings, invalid values and an unavailable default provider, then
lists what it skipped. Omitted and skipped settings keep their current values.
Update the receiving extension before importing settings from a newer format.
See [Settings transfer](mcp-reference.md#settings-transfer) for supported
formats.

## Model and reasoning defaults

### Provider selection

Use the first applicable provider:

1. The task's explicit `provider`.
2. The provider identified by the task's model.
3. The enabled provider identified by the profile's model, if the task leaves
   its model blank.
4. The configured default provider.

Tag a model to name its provider, as in `codex:gpt-5.5`. An untagged ID
identifies a provider only if exactly one catalog lists it. Untagged `default`
names none.

The service rejects a task model whose tag conflicts with `provider`. It ignores
a saved profile model that belongs to a different provider.

### Model and reasoning inheritance

Resolve each value separately, in this order:

| Scope    | Model                               | Reasoning                                      |
| -------- | ----------------------------------- | ---------------------------------------------- |
| Task     | `model`                             | `reasoning_effort`                             |
| Profile  | `models.profiles.<profile>.model`   | `models.profiles.<profile>.reasoning_effort`   |
| Provider | `models.providers.<provider>.model` | `models.providers.<provider>.reasoning_effort` |

A blank model or `default` reasoning inherits from the next scope. If no scope
sets a value, the provider's runtime default applies. Imports skip removed
global defaults and report them.

A profile's reasoning level applies across providers. When the service knows the
model can't use a level, it rejects an explicit request before queuing. If that
level came from settings, the service uses the runtime default. When support is
unknown, the provider can reject the level at runtime.

Claude model suggestions come from the installed CLI. Discovery submits no user
turn and turns off tools, settings-file hooks and external MCP servers. It uses
the same environment as tasks and follows your settings-file choice. Discovery
runs in the task's approved project folder, so that project's settings apply.
Settings show what applies outside any project. Custom model IDs work when
discovery is unavailable, but reasoning support may then be unknown.

## Custom instructions for worker profiles

In **Settings > Worker profiles**, select a profile's name to edit its custom
instructions, saved at `profiles.<profile>.instructions`. Each holds up to 4,000
characters.

Task Details shows the instructions saved at creation. Claude and Codex receive
them after the extension's rules on every turn. Later edits apply only to new
tasks. Custom instructions cannot expand permissions or sandbox access.

## Worker permissions

| Choice           | Codex permission profile                                                                                                 | Claude permission mode                                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| Ask for approval | **Ask for approval** (`ask`) allows workspace edits. The selected decision maker reviews requests for additional access. | `default` asks before edits and other actions that need permission.                                                  |
| Automatic review | **Approve for me** (`auto`) uses Codex’s automatic reviewer for eligible requests.                                       | `auto` lets Claude Code's classifier decide.                                                                         |
| Limit edits      | **Read only** (`read-only`) lets commands and file tools inspect the workspace and attachments without editing files.    | `plan` allows inspection and asks before edits.                                                                      |
| Skip prompts     | **Full access** (`full-access`) removes the file and network sandbox and runs commands without approval prompts.         | `bypassPermissions` skips ordinary permission checks. Session restrictions still apply.                              |
| Other modes      |                                                                                                                          | `acceptEdits` approves file edits automatically. `dontAsk` denies actions that would prompt and can block questions. |

For a single task, set `provider_options.codex.permission_profile` or
`provider_options.claude.permission_mode`. Omit it or use `inherit` for the
profile or saved setting. Only you can grant more access than the saved setting.
Claude uses the extension's mode regardless of its own `permissions.defaultMode`
or the parent agent's mode.

Reviewers and researchers always run read only in Codex. In Claude they start in
`plan` unless the task specifies another mode. Use an implementer when you want
Claude to request plan approval and then make changes. See
[Codex policy](#codex-policy) for when a saved profile can fall back to read
only.

**Approval decision maker** selects who answers requests the provider sends to
the extension. You answer in the panel. A parent agent answers with
`submit_input`. Both providers accept `approval_decider` under their task
options. An agent can select `parent_agent` only if `approvals.decider` allows
it. Only you can approve Codex commands that require a human.

## Session restrictions

Codex tasks start with the three `providers.codex` settings below. All default
to on. Web search follows your Codex settings.

| Setting          | Effect                                                                |
| ---------------- | --------------------------------------------------------------------- |
| `project_config` | Loads configuration and skills from trusted projects.                 |
| `integrations`   | Loads user skills, MCP servers, apps, plugins and trusted hooks.      |
| `subagents`      | Allows child agents to run with the task’s workspace and permissions. |

With **Load project settings** on, both task forms ask whether to trust an
undecided folder, even under an approved parent. Tasks skip project settings and
skills in untrusted folders. Agent-started tasks also skip them in undecided
folders, including in new worktrees.

For an undecided, individually registered folder, choose **Trust folder** in
Chat to load project settings from the next turn. If child agents are still
running, that turn waits for them to finish so Codex can reload its settings.
**Dismiss** hides the notice for that task. Change saved choices in
[Manage projects](panel-guide.md#manage-projects).

Codex inherits the service environment except for `PORT` and extension-private
variables. Commands follow your `shell_environment_policy`. If you set
`CODEX_HOME`, use an absolute path to share one home across tasks, Settings and
plan usage.

Codex managed policy can override the task’s **Allow subagents** setting.

Codex workers can view image attachments and workspace images when the image
viewer is enabled.

Workers exclude the Delegated Work control plugin, its named server and desktop
turn notifications. Desktop browser and computer-use tools are outside the
worker’s supported tool set. Workers decline MCP sign-in challenges and forms
that request additional information.

### Codex access to the service data directory

On macOS, a sandboxed task can read only its own worktree and attachments in the
service data directory. On Linux, its workspace permissions may also allow it to
read other tasks’ worktrees and attachments.

The Linux sandbox hides backups, staged uploads and worker sockets. For token,
database and log files, it hides matching files when each command starts. A
running command may therefore see a log created during rotation.

### Claude session restrictions

By default, delegated sessions load your user, project and local Claude Code
settings. These include `CLAUDE.md`, rules, skills, hooks, permission allow and
deny rules, MCP servers, connectors, sandbox settings and environment settings.
A native allow or deny rule may decide a call before the extension sees it.

Claude receives the service's environment variables, except `PORT`,
`SUBAGENT_PLATFORM_*`, its [legacy names](#legacy-names) and `OPENAI_*`.
`CLAUDE_CODE_ENTRYPOINT` is always `subagent-platform`, so transcripts and
requests name the extension as the client.

These user-only settings under `providers.claude` apply to delegated sessions.
Each task keeps the values it started with.

| Setting          | Default | Choices                                                                                                                                                       |
| ---------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sandbox`        | `false` | `true` turns on Claude Code’s Bash sandbox. With `false`, Claude Code settings and managed policy determine whether Bash runs in the sandbox.                 |
| `subagents`      | `true`  | `false` blocks the Agent tool and its legacy Task name.                                                                                                       |
| `settings_files` | `true`  | `false` loads no user, project or local settings files, so their instructions, skills, hooks, permission rules, sandbox settings and MCP servers don't apply. |
| `user_mcp`       | `true`  | `false` ignores MCP servers from your Claude Code configuration, including `.mcp.json`, user-scope and plugin servers. `settings_files: false` does the same. |

The parent agent can turn on the Claude sandbox for one task. Only you can turn
it off when the setting is on. See [Task tools](mcp-reference.md#task-tools).

By default, sandboxed Bash follows Claude Code's regular permission checks.
Commands that require confirmation reach the task's approver. Setting
`sandbox.autoAllowBashIfSandboxed: true` in Claude Code can allow sandboxed
commands without a prompt.

To keep Claude commands from connecting to task control sockets, enable Bash
sandboxing, disallow unsandboxed commands and remove Unix socket grants from
user and managed settings.

Claude's file tools have read-only access to
[task attachments](mcp-reference.md#attachments) without approval. If Claude
Code rejects access to a new attachment folder mid-turn, the message still
arrives and reading the attachment may require approval. The sandbox also blocks
commands from changing attachments. Scripts running outside the sandbox can
still change them.

Worktrees separate checkouts but do not restrict commands. With default
settings, a task with a write profile has your full Claude Code capabilities.
The model and API harness run outside the Bash sandbox, and containment of the
whole harness is unverified. The service is meant for local, single-user use and
listens on loopback by default. For trusted LAN development, see
[Access from your local network](development.md#access-from-your-local-network).

### If the Claude Bash sandbox cannot start

When **Bash sandbox** is on, a task stops if Claude Code cannot start its
sandbox. On Linux, the sandbox uses bubblewrap, which needs unprivileged user
namespaces. Ubuntu 24.04 blocks them by default. If sandboxed Bash commands fail
to run, install `bubblewrap` and `socat`, then allow user namespaces, for
example with an AppArmor profile for `bwrap` or by setting
`kernel.apparmor_restrict_unprivileged_userns=0`. The second option applies to
every program on the computer.

## Managed policy

**Settings > Managed policy** shows the defaults and restrictions each provider
reports. Providers without managed policy are hidden. If policy blocks a saved
permission profile or mode, its settings row explains whether tasks fail or use
a fallback.

### Codex policy

An explicit request for a blocked permission profile fails when the service
knows the restriction. A saved **Ask for approval** or **Approve for me** choice
can fall back to **Read only** if policy permits reads but blocks workspace
writes. Check Chat or Activity for the reason and Details for the profile the
turn used.

### Claude policy

Claude Code enforces managed settings from the admin console, device management
or a `managed-settings.json` file, even when `settings_files` is off. The panel
shows the settings an idle Claude session reports and caches them for five
minutes. An API key on a custom `ANTHROPIC_BASE_URL` receives no console policy.

| Policy                                                                                                                     | New tasks                                                                    | Panel                                                                                                                      |
| -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `permissions.disableBypassPermissionsMode`, `disableAutoMode` or `permissions.disableAutoMode`                             | An explicit request fails. A saved mode falls back.                          | The mode stays visible and locked, with the reason.                                                                        |
| `model`, `effortLevel`                                                                                                     | Set the runtime defaults. Saved provider or profile choices take precedence. | **Inherit** and the composer show the applicable defaults.                                                                 |
| `modelSettings.<model>.effortLevel`                                                                                        | Sets the default reasoning for that model when no reasoning is saved.        | **Inherit** shows the level for that model.                                                                                |
| `maxEffortLevel`, `modelSettings.<model>.maxEffortLevel`                                                                   | An explicit level above the cap fails. Claude lowers a saved level.          | Higher levels are locked. A warning marks a saved level above the cap. Chat and run settings show the level used.          |
| `availableModels`                                                                                                          | An explicit model outside the list fails. A saved one runs as Default.       | Menus list allowed models. A typed ID outside the list shows an error.                                                     |
| `deniedModels`                                                                                                             | Claude Code switches models.                                                 | Chat and run settings show the model used.                                                                                 |
| `permissions.denyInsteadOfPrompting`                                                                                       | Claude denies calls that need approval and cannot ask questions.             | The approval decision maker shows a warning.                                                                               |
| Hooks, permission rules, file access, sandbox, MCP servers, `claudeMd`, `alwaysThinkingEnabled: false` and `fallbackModel` | Claude Code enforces these settings.                                         | **Managed policy** summarizes restrictions without exposing rules or instructions. **Also set** lists other relevant keys. |

A blocked choice applies again if the policy lifts. Imported settings can still
contain blocked values. The same checks apply to them.

The model is checked before every turn, because policy can change while a task
runs. A model it now excludes gives way to Default, with a note.

Limits:

- A mode that reads as allowed may still fall back, and Chat then says so.
- The extension's model matching is simpler than Claude Code's, so it can refuse
  an older ID of an allowed family. An alias still works.
- A denied tool call doesn't say who set the rule, so denials aren't attributed
  to managed policy.
