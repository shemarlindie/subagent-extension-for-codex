import type { ElementTable, RenderInput, RenderSurface } from "claude-code";

import type {
  SessionScope,
  SessionState,
} from "../../../../panel/app/state/session/session-state.ts";
import type { Snapshot } from "../../../../panel/app/state/types.ts";
import type { Panel } from "../runtime/panel.ts";

/** What one drawing shows. */
type View = Panel & {
  state: Snapshot;
  event: RenderInput<"Pane">;
  surface: RenderSurface;
  frame: number;
};

/** The local state key that holds the open popover's ID. */
const OPEN_POPOVER = "popover";

/** Leave room for later controls before Claude Code truncates drawing text. */
const DRAWING_CHARS = 95_000;

/** Control characters other than tabs and newlines, which the engine refuses. */
// oxlint-disable-next-line no-control-regex
const CONTROLS = /[\0-\x08\x0b-\x1f\x7f-\x9f]/g;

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

/** Each surface's drawing count, which tells a field whether it was just added. */
const frames = new Map<RenderSurface, number>();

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
  const frame = (frames.get(event.surface) ?? 0) + 1;
  if (event.component === "Pane") frames.set(event.surface, frame);
  elements = table;
  room = DRAWING_CHARS;
  imageBytes = 2 * 1024 * 1024;

  current = panel && {
    ...panel,
    state: panel.controller.getSnapshot(),
    get event() {
      if (event.component !== "Pane") throw new Error("Not drawing a pane.");

      return event;
    },
    surface: event.surface,
    frame,
  };

  return draw();
}

/** The current drawing's view, for components drawn once the panel is open. */
export function view() {
  if (!current) throw new Error("The panel isn't open.");

  return current;
}

/** The pane width from which a row fits a label beside any control. */
const ROOMY_COLUMNS = 48;

/** Whether the pane has room for more than one thing in a row. */
export const isRoomy = () => contentColumns() >= ROOMY_COLUMNS;

/** Whether the surface draws text alone, in whole character cells. */
export const isTerminal = () => view().surface === "terminal";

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

/** The open popover's ID, or nothing while none is open. */
export const openPopover = () => view().local.get<string>(OPEN_POPOVER);

/** Opens a popover in place of any other, or closes the open one. */
export const setPopover = (id: string | undefined) =>
  view().local.set(OPEN_POPOVER, id);
