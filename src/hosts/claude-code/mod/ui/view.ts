import type { ElementTable, RenderInput, RenderSurface } from "claude-code";

import { connectionTrouble } from "../../../../panel/app/state/connection.ts";
import type {
  SessionScope,
  SessionState,
} from "../../../../panel/app/state/session/session-state.ts";
import type { Snapshot } from "../../../../panel/app/state/types.ts";
import type { LivePage } from "../runtime/local-state.ts";
import type { Panel } from "../runtime/panel.ts";

/** Fields in the last pane drawing, including edits since it appeared. */
type Fields = Map<string, { value: string; typed: string }>;

/** What one drawing shows. */
type View = Panel & {
  state: Snapshot;
  event: RenderInput<"Pane">;
  surface: RenderSurface;
  /** Forms independent of usage and task updates, except their own request. */
  form?: "standalone" | "request";
  live?: LivePage;
  fields: Fields;
  previousFields: Fields | undefined;
  /** Earliest time a visible label changes, in epoch milliseconds. */
  nextChange?: number;
};

/** Leave room for later controls before Claude Code truncates drawing text. */
const DRAWING_CHARS = 95_000;

/** Control characters other than tabs and newlines, which the engine refuses. */
// oxlint-disable-next-line no-control-regex
const CONTROLS = /[\0-\x08\x0b-\x1f\x7f-\x9f]/g;

function snapshot(panel: Panel) {
  const state = panel.controller.getSnapshot();

  return connectionTrouble(state.connection)
    ? { ...state, connected: false }
    : state;
}

let elements: ElementTable;
let current: View | undefined;
let room = DRAWING_CHARS;
let imageBytes = 0;

/** The decoded PNG limit applies to the whole drawing. */
export function reservePng(bytes: number) {
  if (bytes > imageBytes) return false;
  imageBytes -= bytes;

  return true;
}

/**
 * Draws with one surface's elements. Drawing is synchronous, so components
 * read the drawing's view and elements from here without passing them along.
 */
export function drawWith<T>(
  table: ElementTable,
  panel: Panel | undefined,
  event: RenderInput<"Pane" | "ToolUse" | "AbovePrompt">,
  draw: () => T,
) {
  const key = `field:${event.surface}`;
  elements = table;
  room = DRAWING_CHARS;
  imageBytes = 2 * 1024 * 1024;

  current = panel && {
    ...panel,
    state: snapshot(panel),
    get event() {
      if (event.component !== "Pane") throw new Error("Not drawing a pane.");

      return event;
    },
    surface: event.surface,
    fields: new Map(),
    previousFields:
      event.component === "Pane" ? panel.local.get<Fields>(key) : undefined,
  };

  const result = draw();

  if (event.component === "Pane" && current) {
    current.local.hold(key, current.fields);
    current.local.hold("field:form", current.form);
    current.setClock(current.nextChange);
    current.local.finishPage(current.live);
  }

  return result;
}

/** The current drawing's view, for components drawn once the panel is open. */
export function view() {
  if (!current) throw new Error("The panel isn't open.");

  return current;
}

/** Ask for one redraw when a visible value changes. */
export function redrawAt(at: number) {
  const frame = view();
  frame.nextChange = Math.min(frame.nextChange ?? at, at);
}

/** Read the time and update the display on the next minute. */
export function liveTime() {
  const now = Date.now();
  const period = 60_000;
  redrawAt(now + period - (now % period));

  return now;
}

/** The pane width from which a row fits a label beside any control. */
const ROOMY_COLUMNS = 48;

/** Whether the pane has room for more than one thing in a row. */
export const isRoomy = () => contentColumns() >= ROOMY_COLUMNS;

/** Whether the surface draws text alone, in whole character cells. */
export const isTerminal = () => view().surface === "terminal";

/** Prefer one-line previews when the full desk would push the composer offscreen. */
export const isShort = () => view().event.props.scroll.bodyRows < 31;

/** Whether there is room for extra rows between controls in the terminal. */
export const isTallTerminal = () =>
  isTerminal() && view().event.props.scroll.bodyRows >= 32;

/** Separate sections by a full row where smaller gaps round to zero. */
export const sectionGap = () => (isTerminal() ? "md" : "sm");

/** Leave a column on either side of the centered page in the terminal. */
export function contentColumns() {
  const { bodyColumns } = view().event.props;

  return isTerminal() ? Math.max(1, bodyColumns - 2) : bodyColumns;
}

/** The drawing surface's elements. */
export const surfaceElements = () => elements;

/** The text a drawing can hold, cut once the drawing is full. */
export function takeText(text: string) {
  const clean = text.replace(CONTROLS, "");
  const available = Math.max(0, room);
  room -= clean.length;

  return clean.length > available ? `${clean.slice(0, available)}…` : clean;
}

/** Discard a partial form so nobody acts on a truncated request. */
export function completeForm<T>(draw: () => T) {
  const before = room;
  const form = draw();
  if (room >= 0) return form;
  room = before;

  return undefined;
}

/** Changes a task's or form's session state and draws it. */
export function updateSession<S extends SessionScope>(
  scope: S,
  id: string,
  patch: Partial<SessionState<S>>,
) {
  const { controller, host } = view();
  controller.session.update(scope, id, patch);
  host.redraw();
}
