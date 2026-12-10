import type { RenderChildren, RenderElement } from "claude-code";

/** The engine's JSX factory. It calls a function tag with its props. */
declare global {
  function h<Props>(
    tag: (props: Props) => RenderElement | null,
    props: Props | null,
    ...children: RenderChildren[]
  ): RenderElement;

  const Fragment: (props: { children?: RenderChildren }) => RenderElement;

  namespace h.JSX {
    type Element = RenderElement | null;

    interface ElementChildrenAttribute {
      children: unknown;
    }

    interface IntrinsicAttributes {
      key?: string;
    }
  }
}
