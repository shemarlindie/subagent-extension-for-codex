# Codex worker

Select **Codex** in the task form or pass `provider: "codex"` to `start_task`.
The initial worker default is Claude. The panel and `list_workers` show the
workers the connected service offers.

The worker requires arm64 macOS or Linux. It reports unavailable on other
platforms. The macOS package checks used arm64 macOS 27.0.1, Codex CLI 0.172.0,
ChatGPT sign-in and `gpt-6-luna` at low reasoning effort. Run `codex login` as
the service user. Put the CLI on the service's `PATH`, then check **Settings →
About** for the executable, version and readiness. The marketplace host and the
worker have separate minimum versions. Packaged arm64 Linux qualification is
pending.

Each task uses a private Unix socket to its Codex app-server. The service
enforces the cumulative runtime budget and checks the original deadline when it
reconnects. A disconnected worker can run beyond the deadline until then. Codex
reports token usage. Cost and token limits are unavailable. Native children can
outlive the root reply. Follow-ups use the saved session on its original
machine. See [Task continuation](task-continuation.md) and
[Session restrictions](configuration.md#session-restrictions).

## Qualify a candidate CLI

From the checkout, build the plugin and put the directory containing the
candidate `codex` first on `PATH`. Use an absolute directory outside the
checkout. The runner makes authenticated model calls and creates disposable
projects and service data. It packs the build with npm and launches the
extracted stdio proxy outside the checkout. Successful scenarios remove their
verified native sessions. A failed scenario can leave a native session file
under `~/.codex/sessions` or `~/.codex/archived_sessions`.

```sh
npm run build
PATH="/absolute/path/to/candidate/bin:$PATH" SUBAGENT_PLATFORM_LIVE_VERIFY=1 npm run verify:codex
```

Append `-- children`, for example, to run one scenario. The runner prints the
resolved executable and a result for each scenario it runs, with the plugin
build, CLI version, requested model and effort, and outcome. It stops on the
first failure. A failed assertion or unavailable worker exits nonzero. A missing
native event or a model that skips the requested action leaves that scenario
unqualified.

| Scenario   | What the runner checks                                                                                                                                           |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `command`  | Select Codex in a Git checkout, observe its socket and token usage, compact on the same session, archive, unarchive and delete the disposable session.           |
| `folder`   | Complete a task in a non-Git folder.                                                                                                                             |
| `children` | Keep a worktree while a child finishes after its parent, continue the parent after server retirement, recover the child's exact answer and release the worktree. |
| `crash`    | Kill the disposable task's app-server during a command. Confirm the lost turn and the reviewed dirty worktree before removal.                                    |
