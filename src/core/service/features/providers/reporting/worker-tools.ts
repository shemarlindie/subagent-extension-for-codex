import { z } from "zod";

import { ATTACHMENT_LIMITS } from "../../../../shared/attachments/model.ts";
import {
  applyPlanUpdate,
  MAX_PLAN_STEPS,
  planProgress,
  planResultLine,
} from "../../../../shared/tasks/plan.ts";
import {
  VISUAL_SERIES_COUNT,
  visualTokens,
} from "../../../../shared/tasks/visual.ts";
import {
  MAX_ACTION_LABEL,
  MAX_ASK,
  MAX_RECAP,
} from "../../../../shared/tasks/wrap-up.ts";
import { logEvent } from "../../../platform/logging/logger.ts";
import type { RunContext } from "../types.ts";
import { ReportingInputError } from "./reporting-input-error.ts";
import { visualGuide, visualKinds } from "./visual-guide.ts";

const text = (value: string, isError?: true) => ({
  text: value,
  ...(isError ? { isError } : {}),
});

function report<Shape extends z.ZodRawShape>(
  name: string,
  description: string,
  shape: Shape,
  handle: (input: z.output<z.ZodObject<Shape>>) => ReturnType<typeof text>,
) {
  const schema = z.object(shape);

  return {
    name,
    description,
    schema,
    call(this: void, input: unknown) {
      const parsed = schema.safeParse(input);

      if (!parsed.success) return text(z.prettifyError(parsed.error), true);

      try {
        return handle(parsed.data);
      } catch (error) {
        if (error instanceof ReportingInputError) {
          return text(error.message, true);
        }

        throw error;
      }
    },
  };
}

export function reportingTools(c: RunContext) {
  return [
    report(
      "update_plan",
      [
        "Keep the checklist the user's panel shows while you work. Send it in the same message as another tool call, never alone.",
        '- First call: items with the whole plan in order, the step you\'re starting in_progress and the rest pending. If you must look around first, make "Look at how X works" step one and send a refined list once you know.',
        "- Next step: advance: true with the call that starts it. wrap_up checks off the rest.",
        "- Out of order: done with the 1-based numbers of finished steps and start with the number of the step you're on, in one call, never several advances in a row.",
        "- Plan changed, including right after a message from the user or Codex: items again with the whole new list, so the panel never shows an abandoned plan.",
        "Keep exactly one step in progress while you work, and none once all are done.",
      ].join("\n"),
      {
        items: z
          .array(
            z.object({
              content: z
                .string()
                .describe(
                  "A short imperative phrase of about seven words, without a number.",
                ),
              status: z.enum(["pending", "in_progress", "completed"]),
            }),
          )
          .describe(`The whole plan in order, at most ${MAX_PLAN_STEPS} steps.`)
          .optional(),
        advance: z.boolean().optional(),
        done: z.array(z.number().int()).optional(),
        start: z.number().int().optional(),
      },
      (input) => {
        const update = applyPlanUpdate(c.task.plan?.steps, input);
        if (update.kind === "invalid") return text(update.error, true);
        if (update.kind === "unchanged") return text(update.message);
        c.planUpdated(update.steps, update.changed);
        const { done, total } = planProgress(update.steps);
        logEvent("debug", "provider.plan_updated", { steps: total, done });

        return text(planResultLine(update.steps));
      },
    ),
    report(
      "show_visual",
      `Show a visual in the user's panel, such as a chart, diagram, mockup, small interactive page or image. Before your first visual, call visual_guide with the kinds you're drawing, and again for a new kind. Write the visual as one self-contained HTML, SVG, PNG or JPEG file of at most ${ATTACHMENT_LIMITS.messageBytes / 1024 / 1024} MB in ${c.visuals.staging}, which you can write in every permission mode, including plan mode, then pass its path. The panel shows a copy, so a later edit to the file changes nothing until you show it again. HTML and SVG render in a sandboxed frame without network access, so only inline scripts, inline styles and data URL images work. A link the user clicks shows below the visual, for them to open in their browser. Use the CSS variables ${visualTokens.join(", ")} and --series-1 to --series-${VISUAL_SERIES_COUNT} so it matches the panel's light and dark themes. Give an SVG visual a width and height in pixels equal to its viewBox, at most 720 wide, so its text draws at the size you set. It shrinks to fit a narrow panel. Wrap an HTML visual in one element with a max-width at its ideal width. Use it whenever a visual would show something better than text. To fix or update a visual you showed, pass its number in replaces.`,
      {
        title: z.string(),
        path: z
          .string()
          .describe(
            `The file's path, absolute or relative to ${c.visuals.staging}.`,
          ),
        replaces: z.number().int().optional(),
      },
      ({ title, path, replaces }) => {
        const visual = c.visualShown(title, path, replaces);

        logEvent("debug", "provider.visual_shown", {
          visual,
          replaced: replaces !== undefined,
        });

        return text(
          replaces === undefined
            ? `Shown as visual ${visual}.`
            : `Visual ${visual} replaced.`,
        );
      },
    ),
    report(
      "visual_guide",
      "Get the style rules for show_visual, plus a section for each kind of visual you're drawing.",
      { kinds: z.array(z.enum(visualKinds)) },
      ({ kinds }) => {
        logEvent("debug", "provider.visual_guide_read", {
          kinds: kinds.join(","),
        });

        return text(visualGuide(kinds));
      },
    ),
    report(
      "wrap_up",
      [
        "Fill the box the user's panel shows under your final reply: a recap of where things stand and, when the next move is the user's call, one question with buttons that answer it.",
        "Call it once the turn's work is done, in every turn where you kept a plan, changed files, ran commands or did multi-step work. Skip it for short answers and pure conversation. It checks off your plan, so no closing update_plan is needed. A message from the user or Codex after it means the work goes on, so call it again once that's done.",
        "Then write your final reply, the full answer. The recap never replaces it, and a reply written before the call is lost.",
        "When the work leaves a real next step, make it the ask, with a button to do it. Finish unfinished or unverified parts of this task now or name them in the recap, never offer them as a follow-up. Don't repeat an offer the user passed over unless what it acts on changed.",
      ].join("\n"),
      {
        recap: z
          .string()
          .describe(
            `What is now true or changed, then what isn't done or verified, in two or three short sentences of at most ${MAX_RECAP} characters. Addressed to the user, it stands on its own without pointing elsewhere in the conversation, and makes no recommendation.`,
          ),
        ask: z
          .string()
          .describe(
            `Only when the next move is the user's call, such as a choice or a go-ahead: that one decision in at most ${MAX_ASK} characters, with no reason, recommendation or list of the options. Codex reads every reply and the user sees the panel, so either may answer it.`,
          )
          .optional(),
        actions: z
          .array(
            z.object({
              label: z
                .string()
                .describe(
                  `A reply button of at most ${MAX_ACTION_LABEL} characters: an answer back to you that the user or Codex could send, such as "Yes, fix it". A click sends it as the user's answer.`,
                ),
            }),
          )
          .describe(
            "1 or 2 answers to the ask, your pick first. Another is there only when the user might realistically pick it instead.",
          )
          .optional(),
        blocked: z
          .boolean()
          .describe("True when your work can't go on until the user answers.")
          .optional(),
      },
      ({ blocked, ...wrapUp }) => {
        c.wrappedUp(blocked ? { ...wrapUp, blocked } : wrapUp);

        logEvent("debug", "provider.wrapped_up", {
          ask: wrapUp.ask !== undefined,
          blocked: blocked === true,
        });

        return text("Wrap-up shown. Write your final reply now, in full.");
      },
    ),
  ];
}
