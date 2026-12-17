// A Codex task whose worker views images: six in a row, then one after a
// message, and two that can't show: one too large and one missing.
import type { Task } from "../../../src/core/shared/tasks/model.ts";
import { at, taskBase, timestamps, worktree } from "./scenario-context.ts";
import { Timeline } from "./timeline.ts";

const landscape =
  "iVBORw0KGgoAAAANSUhEUgAAA8AAAAIcBAMAAADLc9pIAAAAD1BMVEX09vsfOl/f5vL///9Kf9DDSrm8AAAEUElEQVR42u3aQQ2AMBBE0bWABSxgAf+aEEA4EbZM+/55kib7rq1NU1dOAFiABViABViABRiwAAuwAAuwAAswYAEWYAEWYAEWYAEGLMACLMACLMACDFiABViABViABRiwAAuwAAuwAAuwAAMWYAEWYAEWYAEGLMACLMACLMACDFiABViANQR4b6g0LsCAAQMGDFiABViABRgwYMCAAQMGLMACLMCAAQMGDBgwYAEWYAEWYMCAAQMGLMACLMACDBgwYMCAAQMWYEUCH22t+ipgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwb8HbAaAwwYMGDAgAVYgAVYgAEDBgwYMGDAAizAAgwYMGDAgAEDFmABFmABBgwYMGDAAizAAizAgAEDBgwYMGABFmABBgwYMGDAgAELsAALsAADBgwYMGDAgAVYgAUYMGDAgAEDBizAAizAgAEDBgwYMGAB1q3zIcCAAQMGDBgwYMCABRgwYMCAAQMGDBgwYMACLMCAAQMGDBgwYMCABViAAQMGDDjFDjBgwIABAwYMGDBgAQYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMWIABAwYMON0OMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAgNPtAAMGDBgwYMCAAQMGDBgwYMCAAQMGDBgwYMCAAQMGDBgwYMCAAQMGDBgwYMCAAQMGDDjdDjBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIABAwYMGDBgwIDT7QADBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDBrwC8Nx2gAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDDgdmB9gIMGDAgAEDBgwYMGB2gAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDZgfY6MfAWAAbATYCDBgwYMCAAQPGApgdYCPAgAEDBgwYMGDAgNkBNgIMGDBgwIABAwYMGAtgoyU+vut9gAEDBgwYsAALsAALMGDAgAEDBgxYgAVYgAEDBgwYMGDAAizAAizAgAEDBgxYgAVYgAUYMGDAgAEDBizAAizAgAEDBpzZBZcPRkgdlNlxAAAAAElFTkSuQmCC";

const square =
  "iVBORw0KGgoAAAANSUhEUgAAAeAAAAHgBAMAAACP+qOmAAAABlBMVEX/9+jgej9iKJt4AAABgElEQVR42u3PAQ0AIAzAsOOA+zeLCAg8pzOwNEKSJEmSJEmSJEmSJEmSJEmSJEmSJEmSJEmSJEmSJEmS9sqSAQMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDVwfPc78BDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwM3BF8PWBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBg4IdgSZIkSZIkSZIkSZIkSZIkSZIkSZIkSZIkSZIkSZIkSX+0AJNbwa8a9UWVAAAAAElFTkSuQmCC";

const portrait =
  "iVBORw0KGgoAAAANSUhEUgAAAaQAAANIBAMAAAB6e4bWAAAADFBMVEXu9/Ejckr///+Px6g4MyzLAAACk0lEQVR42u3bsRGAMAwEQbdAC7RA/70RKSOUB8na62DTn/l1HddCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkI6iCRJkiRJkiRJkiRJ+ru7ZUhISEhISEhISEhISEhISEhIO0jPZ0hISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhIU0idQkJCQkJCQkJCQkJCQkJCQkLKI0mSJEmSJEmqn7UVCQkJCQkJCQkJCQkJCQkJCSny2ERCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkKaTeoUEhISEhISEhISEhISEhISElIeSZIkSZIkSVL9rK1ISEhISEhISEhISEhISEhISJHHJhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEtJsUqeQkJCQkJCQkJCQkJCQkJCQkPJIkiRJkiRJkupnbUVCQkJCQkJCQkJCQkJCQkJCijw2kZCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkGaTOoWEhISEhISEhISEhISEhISElEeSJEmSJEmSVD9rKxISEhISEhISEhISEhISEhJS5LGJhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISENJvUKSQkJCQkJCQkJCQkJCQkJCSkPJIkSZIkSZKk+llbkZCQkJCQkJCQkJCQkJCQkJAij00kJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCSk2aROISEhISEhISEhISEhISEhISHlkSRJkiRJkiRJkiRJkiRJkiRJkiRJo3oBgFpGzQ7i3pgAAAAASUVORK5CYII=";

const images = new Timeline("preview-viewed-images", at(190), 9500);

/**
 * The viewed images' files by path, which the fixture service writes: their
 * content in base64, and a size to pad them to.
 */
export const viewedImageFiles = new Map<
  string,
  { content: string; bytes?: number }
>();

/** A worker's view of an image. Without content, its file is missing. */
function view(name: string, content?: string, bytes?: number) {
  const path = `/demo/screens/${name}`;
  const tool = { id: name, name: "View image", input: { path } };
  if (content) viewedImageFiles.set(path, { content, bytes });
  images.add("tool.started", tool);
  images.add("tool.completed", { ...tool, viewed_image: path });
}

function say(text: string) {
  images.add("agent.message", {
    role: "assistant",
    phase: "commentary",
    text,
  });
}

images.add("task.started", { turn: 1 });
say("I’ll compare the new screens with the design notes.");
view("dashboard-wide.png", landscape);
view("app-icon.png", square);
view("settings-mobile.png", portrait);
view("billing-wide.png", landscape);
view("profile-mobile.png", portrait);
view("reports-wide.png", landscape);
say("The mobile settings screen cuts off its last row. I’ll check it again.");
view("settings-mobile.png", portrait);
say("The poster and the old export are next.");
view("poster-print.png", landscape, 64 * 1024 * 1024);
view("settings-old.png");

const reply =
  "The dashboard and icon match the design notes. The mobile settings screen needs 24px more height.";

images.add("agent.reply", { text: reply, turn: 1 });

images.add("task.turn_ended", {
  turn: 1,
  outcome: "completed",
  runtime_ms: 42000,
  cost_usd: null,
});

export const viewedImageTimelines = [images];

export const viewedImageTasks: Task[] = [
  {
    ...taskBase,
    ...worktree(images.taskId),
    ...timestamps(190, 1),
    id: images.taskId,
    title: "Viewed images: check the new screens",
    description: "Check the new screens against the design notes.",
    worker_profile: "researcher",
    provider: "codex",
    model: "gpt-6-luna",
    reasoning_effort: "low",
    status: "completed",
    runtime_ms: 42000,
    completed_at: at(191),
  },
];
