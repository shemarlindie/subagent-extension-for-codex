import type { ElementTable, RenderChildren, SvgProps } from "claude-code";

import { base64Bytes } from "../../../../panel/features/file-preview/file-format.ts";
import {
  openPopover,
  reservePng,
  setPopover,
  surfaceElements,
  takeText,
} from "./view.ts";

/** Text within the engine's rules, however deeply it nests. */
function drawn(children: RenderChildren): RenderChildren {
  if (typeof children === "string") return takeText(children);
  if (Array.isArray(children)) return children.map(drawn);

  return children;
}

// The surface's elements as components, usable in any module while drawing.

/** A container. One that shrinks can get narrower than its longest word. */
export const Box: ElementTable["Box"] = (props) =>
  surfaceElements().Box(props.flexShrink ? { minWidth: 0, ...props } : props);

export const Text: ElementTable["Text"] = (props) =>
  surfaceElements().Text({ ...props, children: drawn(props.children) });

/** A button. Any press also closes the open popover. */
export const Button: ElementTable["Button"] = (props) => {
  return surfaceElements().Button({
    ...props,
    ...(props.label === undefined ? {} : { label: takeText(props.label) }),
    onPress(event) {
      if (openPopover()) setPopover(undefined);

      return props.onPress(event);
    },
  });
};

export const Input: ElementTable["Input"] = (props) =>
  surfaceElements().Input({
    ...props,
    ...(props.value === undefined ? {} : { value: takeText(props.value) }),
  });

export const Select: ElementTable["Select"] = (props) =>
  surfaceElements().Select({
    ...props,
    options: props.options.map(({ value, label }) => ({
      value,
      label: takeText(label ?? value),
    })),
  });

export const Link: ElementTable["Link"] = (props) =>
  surfaceElements().Link(props);

export const Code: ElementTable["Code"] = (props) =>
  surfaceElements().Code({ ...props, source: takeText(props.source) });

export const Markdown: ElementTable["Markdown"] = (props) =>
  surfaceElements().Markdown({ ...props, text: takeText(props.text) });

export const Progress: ElementTable["Progress"] = (props) =>
  surfaceElements().Progress(props);

export const Image: ElementTable["Image"] = (props) => {
  if ("png" in props.source && !reservePng(base64Bytes(props.source.png))) {
    return Text({
      dimColor: true,
      size: "footnote",
      children: "This image exceeds the pane’s preview limit.",
    });
  }

  return surfaceElements().Image(props);
};

export function Svg(props: SvgProps) {
  const table = surfaceElements();

  return "Svg" in table ? table.Svg(props) : null;
}
