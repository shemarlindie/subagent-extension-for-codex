# Codex worker

On macOS or Linux (arm64 or x64), install Codex CLI 0.172.0 or later on the
service's `PATH` and run `codex login`. Select **Codex** in the task form, or
pass `provider: "codex"` to `start_task`. If the task won't start, check the CLI
path, version and sign-in in **Settings > About**.

See [Session restrictions](configuration.md#session-restrictions) and
[Task continuation](task-continuation.md) for permissions and recovery.

## Upgrade guidance

In **Settings > About**, the icon beside the Codex CLI version is muted once the
CLI reaches the latest qualified release. About offers a copyable command only
for a Homebrew cask run from its prefix's `bin` or a global npm package, since
the command then updates the worker's own installation. Other installations,
including project packages, get the executable path and a link to the official
update instructions. Run the command after delegated turns finish, then choose
**Recheck version**.

## For maintainers

### Qualify a candidate CLI

From the checkout, build the plugin and put the candidate CLI's directory first
on `PATH`. Use an absolute path outside the checkout.

```sh
npm run build
PATH="/absolute/path/to/candidate/bin:$PATH" SUBAGENT_PLATFORM_LIVE_VERIFY=1 \
  node scripts/verify-live-codex.mjs
```

The runner extracts the package and makes model calls in disposable projects
using the candidate CLI and its signed-in Codex home. It disables project
settings and integrations. This check does not cover those settings or desktop
history.

Check the printed CLI path. Results name the build, CLI, model and outcome.
Append scenario names to run a subset. Linux runs `reads` by default. You can
also select it on macOS.

- `command` checks token usage, compaction, archive, restore and deletion in a
  Git checkout.
- `folder` runs a task in a non-Git folder.
- `children` keeps a worktree while a child finishes after its parent, resumes
  the parent after server retirement, retrieves the child's answer and releases
  the worktree.
- `crash` stops a task's app-server during a command and checks that removing
  the dirty worktree requires confirmation.
- `reads` checks that a researcher can read a fresh worktree file and an
  attachment on a follow-up turn.

Successful scenarios delete their native sessions. A failed run can leave files
under `sessions` or `archived_sessions` in the Codex home used for the run.

When a newer candidate passes, set `qualified` in
`src/providers/codex/service/configuration/executable.ts` to its version.

### Check Linux managed policy

When qualifying a new minimum CLI version, run `npm run check:codex-policy` from
the checkout with the image cached in the active Docker context. The CLI reads a
local policy fixture while signed out and offline. It checks the reported
sandbox mode, approval reviewer and guardian setting, and that the service
parser preserves them. It does not check whether that policy is enforced in a
signed-in task.

The binary version and image tag must both match the configured worker minimum.
Update both when raising the minimum. Place the static Linux binary for the
Docker host's architecture in an empty directory as `codex`. Add this
`Dockerfile` and build from that directory.

```dockerfile
FROM scratch
COPY --chmod=0555 codex /bin/codex
WORKDIR /etc/codex
```

```sh
docker buildx build --load --network=none -t codex-policy-probe:0.172.0 .
```
