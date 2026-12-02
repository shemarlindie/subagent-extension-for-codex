# Codex worker

Select **Codex** in the task form or pass `provider: "codex"` to `start_task`.
Claude is the initial default. The form and `list_workers` show the workers
offered by the connected service.

On arm64 macOS or arm64 Linux, put Codex CLI 0.172.0 or later on the service's
`PATH` and run `codex login` as the service user. **Settings → About** shows the
selected executable, version and readiness.

The service enforces the cumulative runtime limit. A disconnected worker can run
past its deadline until the service reconnects. Codex reports token usage but
does not support token or cost limits. See
[Task continuation](task-continuation.md) for follow-ups and
[Session restrictions](configuration.md#session-restrictions) for permissions.

## Qualify a candidate CLI

The packaged worker passed on arm64 macOS 27.0.1 with CLI 0.172.0, ChatGPT
sign-in and `gpt-6-luna` at low effort. Signed-in Linux qualification is
pending.

From the checkout, build the plugin and put the candidate CLI's directory first
on `PATH`. Use an absolute path outside the checkout.

```sh
npm run build
PATH="/absolute/path/to/candidate/bin:$PATH" SUBAGENT_PLATFORM_LIVE_VERIFY=1 npm run verify:codex
```

The runner launches the extracted package outside the checkout and makes
signed-in calls in disposable projects. Check that the printed executable is
your candidate. Each result records the plugin build, CLI version, requested
model and effort, and outcome. The runner exits nonzero on the first failure,
including when the model skips a requested action.

Run all four scenarios or append one by name, such as `-- children`.

- `command` checks the private socket, token usage, compaction, archive, restore
  and deletion in a Git checkout.
- `folder` runs a task in a non-Git folder.
- `children` keeps a worktree while a child finishes after its parent, resumes
  the parent after server retirement, retrieves the child's answer and releases
  the worktree.
- `crash` stops a task's app-server during a command and checks that removing
  the dirty worktree requires confirmation.

Successful scenarios delete their native sessions. A failed run can leave files
under `~/.codex/sessions` or `~/.codex/archived_sessions`.
