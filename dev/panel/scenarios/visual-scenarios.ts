// A task whose worker shows visuals: a chart it replaces with a fixed
// version, a small interactive page with a link in a wrapper with a max
// width, as the show_visual description asks, a PNG image, one whose file
// is missing and an inline visual from an older version.
import type { Task } from "../../../src/core/shared/tasks/model.ts";
import { workerToolNames } from "../../../src/providers/claude/service/runtime/worker-tool-names.ts";
import { at, taskBase, timestamps, worktree } from "./scenario-context.ts";
import { begin, Timeline } from "./timeline.ts";
import { fileVisual, sparklinePng } from "./visual-files.ts";

const TOOL = workerToolNames.find((name) => name.endsWith("show_visual")) ?? "";

const signups = [
  ["Jan", 120],
  ["Feb", 150],
  ["Mar", 90],
  ["Apr", 210],
  ["May", 180],
  ["Jun", 240],
] as const;

/** A bar chart in the panel's theme colors, as workers write them. */
function chart(scale: number) {
  const bars = signups.map(([month, value], i) => {
    const height = value * scale;
    const x = 40 + i * 60;

    return `<rect x="${x}" y="${220 - height}" width="40" height="${height}" rx="4" fill="var(--accent)"/><text x="${x + 20}" y="238" text-anchor="middle" font-size="12" fill="var(--muted)">${month}</text><text x="${x + 20}" y="${214 - height}" text-anchor="middle" font-size="12" fill="var(--text)">${value}</text>`;
  });

  return `<svg viewBox="0 0 420 250" width="420" height="250" role="img" aria-label="Monthly signups, January to June"><text x="20" y="20" font-size="14" font-weight="500" fill="var(--text)">Monthly signups</text><line x1="30" y1="220" x2="400" y2="220" stroke="var(--border)"/>${bars.join("")}</svg>`;
}

const page = `<style>
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; padding: 4px; }
  .card { background: var(--fill); border: 0; border-radius: var(--radius); padding: 10px 12px; cursor: pointer; }
  .card:hover { background: color-mix(in srgb, var(--text) 10%, transparent); }
  .card[aria-pressed="true"] { background: color-mix(in srgb, var(--accent) 15%, transparent); }
  .value { font-size: 20px; font-weight: 500; }
  .up { color: var(--success); font-size: 14px; }
  .tag { display: inline-block; margin-top: 4px; padding: 0 6px; border-radius: 4px; background: var(--fill); font-size: 11px; }
  .label, p { color: var(--muted); font-size: 12px; }
  a { color: var(--accent); }
</style>
<main style="max-width: 480px">
<div class="cards">
  <button class="card" aria-pressed="false"><div class="value">1,014</div><div class="label">Signups this half</div></button>
  <button class="card" aria-pressed="false"><div class="value"><span class="up" role="img" aria-label="Up">▲</span> 100%</div><div class="label">June over January</div></button>
  <button class="card" aria-pressed="false"><div class="value">March</div><div class="label">Lowest month</div><span class="tag">90 signups</span></button>
</div>
<p id="note">Select a card to pin it. Source: <a href="https://example.com/signups">signup dashboard</a>.</p>
</main>
<script>
  for (const card of document.querySelectorAll(".card")) {
    card.addEventListener("click", () => {
      const pressed = card.getAttribute("aria-pressed") === "true";
      card.setAttribute("aria-pressed", String(!pressed));
    });
  }
</script>`;

const visuals = new Timeline("preview-visuals", at(184), 7500);
begin(visuals, ["Read"]);

/**
 * A worker's show_visual call for a file in its staging folder, its result
 * and the event the service records for the published copy. Without content,
 * the published file is missing.
 */
function show(
  visual: number,
  title: string,
  source: string,
  content?: string,
  replaces?: number,
) {
  const input = { title, path: source, ...(replaces ? { replaces } : {}) };

  visuals.toolDone(
    visuals.toolStart(TOOL, input),
    replaces ? `Visual ${visual} replaced.` : `Shown as visual ${visual}.`,
  );

  visuals.add(
    "agent.visual",
    fileVisual(visuals.taskId, visual, title, source, content),
    50,
  );
}

visuals.say("Here's the signup trend as a chart.");
// The first version drew the bars four times too tall, so the worker fixed it.
show(1, "Monthly signups", "monthly-signups.svg", chart(3.2));
show(1, "Monthly signups", "monthly-signups.svg", chart(0.8), 1);
show(2, "Signup highlights", "signup-highlights.html", page);
show(3, "Signup sparkline", "signup-sparkline.png", sparklinePng);
// Its file was removed by hand, so the card shows why it can't load.
show(4, "Signup table", "signup-table.html");

// A visual from an older version, whose code Chat no longer shows.
visuals.add("agent.visual", {
  visual: 5,
  title: "Signup sources",
  code: "<svg><text>Sources</text></svg>",
});

const reply =
  "Signups doubled from January to June, with a dip in March. The chart and highlight cards are above.";

visuals.say(reply);
visuals.finish(reply, 1, { duration_ms: 52000, total_cost_usd: 0.09 });

export const visualTimelines = [visuals];

export const visualTasks: Task[] = [
  {
    ...taskBase,
    ...worktree(visuals.taskId),
    id: visuals.taskId,
    title: "Visuals: signup chart",
    description:
      "Chart monthly signups from this data: Jan 120, Feb 150, Mar 90, Apr 210, May 180, Jun 240.",
    worker_profile: "researcher",
    status: "completed",
    visuals: 5,
    runtime_ms: 52000,
    cost_usd: 0.09,
    completed_at: at(185),
    ...timestamps(184, 1),
  },
];
