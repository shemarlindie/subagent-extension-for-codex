import type { ClientModule } from "claude-code";

/** The floating site accepts pointer events through a surface module. */
const Launcher: ClientModule<{ title: string }, boolean> = (
  { title },
  surface,
) => {
  const { Box, Text } = surface.elements;
  const hover = surface.state;

  surface.onPointer(({ type, button }) => {
    if (type === "up" && button === "left") surface.post("open");

    if (type === "enter" || type === "leave") {
      surface.setState(type === "enter");
    }
  });

  return Box({
    width: "100%",
    height: "100%",
    flexDirection: "row",
    paddingX: 0,
    gap: 1,
    alignItems: "center",
    justifyContent: "center",
    borderStyle: "round",
    borderColor: hover ? "claude" : "promptBorder",
    borderDimColor: !hover,
    backgroundColor: "inverseText",
    children: [
      Text({ children: "⧉", color: hover ? "claude" : "text" }),
      Text({ children: title, color: "text" }),
    ],
  });
};

export default Launcher;
