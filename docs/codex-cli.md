# Codex worker

Select **Codex** in the task form or pass `provider: "codex"` to `start_task`.
Claude is the initial default. The form and `list_workers` show the workers
offered by the connected service.

On arm64 macOS or Linux, put Codex CLI 0.172.0 or later on the service's `PATH`
and run `codex login` as the service user. Linux also needs `/usr/bin/bwrap`
with permission to create user and mount namespaces. On Ubuntu, enable the
bubblewrap AppArmor profile. **Settings → About** shows the selected executable,
version and readiness.

For Codex tasks, the panel shows token usage and lets you set a runtime budget.
The service enforces that budget while connected and checks the original
deadline on reconnect. See [Task continuation](task-continuation.md) for
follow-ups and [Session restrictions](configuration.md#session-restrictions) for
permissions.

## Qualify a candidate CLI

The packaged worker was tested on arm64 macOS 27.0.1 and arm64 Ubuntu 24.04.4
(kernel 6.8.0-117-generic) with CLI 0.172.0, ChatGPT sign-in and `gpt-6-luna` at
low effort. Linux used system bubblewrap 0.9.0 with Ubuntu’s unprivileged user
namespace restrictions enabled. A restricted Linux task sees its own attachments
and worktree at their stored paths. A private mount namespace hides the rest of
the service directory.

From the checkout, build the plugin and put the candidate CLI's directory first
on `PATH`. Use an absolute path outside the checkout.

```sh
npm run build
PATH="/absolute/path/to/candidate/bin:$PATH" SUBAGENT_PLATFORM_LIVE_VERIFY=1 \
  node scripts/verify-live-codex.mjs
```

The runner launches the extracted package outside the checkout and makes
signed-in calls in disposable projects. Check that the printed executable is
your candidate. Each result records the plugin build, CLI version, requested
model and effort, and outcome. The runner exits nonzero on the first failure,
including when the model skips a requested action.

By default the runner checks the four shared scenarios and adds `reads` on
Linux. Append scenario names to select individual checks.

- `command` checks the private socket, token usage, compaction, archive, restore
  and deletion in a Git checkout.
- `folder` runs a task in a non-Git folder.
- `children` keeps a worktree while a child finishes after its parent, resumes
  the parent after server retirement, retrieves the child's answer and releases
  the worktree.
- `crash` stops a task's app-server during a command and checks that removing
  the dirty worktree requires confirmation.
- `reads` checks that a researcher can read a fresh worktree file and an
  attachment on a follow-up turn.

Successful scenarios delete their native sessions. A failed run can leave files
under `~/.codex/sessions` or `~/.codex/archived_sessions`.

## Check Linux managed policy

Use a cached, credential-free image in the active Docker context. To prepare it,
place the static Linux arm64 CLI 0.172.0 executable in an otherwise empty build
directory as `codex`, alongside this `Dockerfile`:

```dockerfile
FROM scratch
COPY --chmod=0555 codex /bin/codex
WORKDIR /etc/codex
```

Build the image in that directory, then run the check from the checkout:

```sh
docker buildx build --load --platform=linux/arm64 --network=none -t codex-policy-probe:0.172.0 .
npm run check:codex-policy
```

The check verifies the CLI version, then starts two disposable signed-out
containers in sequence with networking disabled. It requires null requirements
in the first and checks the system fixture’s sandbox mode, reviewer and guardian
feature in the second. It makes no model calls.
