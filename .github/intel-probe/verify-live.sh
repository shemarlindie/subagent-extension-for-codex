#!/usr/bin/env bash
# Run from the commit built for this job, with a fresh HOME and pinned Codex on PATH.
set -eu
umask 077
raw="$HOME/qualification-receipt.log"
export SUBAGENT_PLATFORM_LIVE_VERIFY=1
codex login status >/dev/null 2>&1
status=0
node scripts/verify-live-codex.mjs command folder children crash reads >"$raw" 2>&1 || status=$?
node --input-type=module - "$raw" <<'JS'
import { readFileSync } from "node:fs";
const expected = new Set(["command", "folder", "children", "crash", "reads"]);
for (const line of readFileSync(process.argv[2], "utf8").split("\n")) {
  if (!line.startsWith('{"scenario":')) continue;
  const row = JSON.parse(line);
  if (!expected.delete(row.scenario) || row.platform !== "darwin" || row.arch !== "x64" ||
      row.cli !== "0.172.0" || row.commit !== "637f510858f90de0fc985d1c778d11c4b068236b" ||
      row.dirty !== false || row.requested_model !== "gpt-6-luna" || row.requested_effort !== "low") {
    throw new Error("Unexpected package, model, or scenario metadata.");
  }
  console.log(row.scenario, row.outcome === "passed" ? "passed" : "failed");
  if (row.outcome !== "passed") process.exitCode = 1;
}
if (expected.size) throw new Error("The runner did not finish every scenario.");
JS
exit "$status"
