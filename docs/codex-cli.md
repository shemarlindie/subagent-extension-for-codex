# Codex worker

Select **Codex** in the task form or pass `provider: "codex"` to `start_task`.
Claude is the initial default. The form and `list_workers` show the workers
offered by the connected service.

On arm64 macOS or Linux, put Codex CLI 0.172.0 or later on the service's `PATH`
and run `codex login` as the service user. **Settings → About** shows the
executable, version and sign-in status.

Restricted Linux commands use the Codex CLI sandbox. If Ubuntu blocks
bubblewrap, use the system package and AppArmor profile from the
[Codex sandbox setup](https://learn.chatgpt.com/docs/sandboxing#prerequisites).

For Codex tasks, the panel shows token usage and lets you set a runtime budget.
The service enforces that budget while connected and checks the original
deadline on reconnect. See [Task continuation](task-continuation.md) for
follow-ups and [Session restrictions](configuration.md#session-restrictions) for
permissions.

## Qualify a candidate CLI

The packaged worker passed on arm64 macOS 27.0.1 and Ubuntu 24.04.4 with CLI
0.172.0 and `gpt-6-luna` at low effort. Ubuntu used system bubblewrap 0.9.0.

From the checkout, build the plugin and put the candidate CLI's directory first
on `PATH`. Use an absolute path outside the checkout.

```sh
npm run build
PATH="/absolute/path/to/candidate/bin:$PATH" SUBAGENT_PLATFORM_LIVE_VERIFY=1 \
  node scripts/verify-live-codex.mjs
```

The runner extracts the package and runs signed-in tasks in disposable projects.
Check the printed CLI path. Each result identifies the build, CLI, model and
outcome. Append scenario names to run a subset. Linux also runs `reads` by
default.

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

When qualifying a new minimum CLI version, run `npm run check:codex-policy` from
the checkout with the image cached in the active Docker context. The CLI runs
signed out and offline, first with no policy, then with the fixture’s sandbox
mode, approval reviewer and guardian setting.

To prepare the image, place the static Linux CLI 0.172.0 for the Docker host’s
architecture in an empty directory as `codex`. Add this `Dockerfile` and build
from that directory.

```dockerfile
FROM scratch
COPY --chmod=0555 codex /bin/codex
WORKDIR /etc/codex
```

```sh
docker buildx build --load --network=none -t codex-policy-probe:0.172.0 .
```
