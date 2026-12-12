/**
 * The parts of Claude Code's mods API this mod uses. The engine lays the full
 * types beside a loaded plugin, and they aren't published as a package.
 */
declare module "claude-code" {
  export type Surface = "terminal" | "desktop" | "vscode" | "mobile";

  /** An element the engine draws. Views only pass it on. */
  export type RenderElement = { readonly type: string };

  export type RenderChildren =
    | RenderElement
    | string
    | number
    | boolean
    | null
    | undefined
    | readonly RenderChildren[];

  type WithChildren = { children?: RenderChildren };

  type Size = number | string;

  /**
   * Cells, or a step that graphical surfaces map to their own spacing. The
   * terminal draws the steps as 1, 1, 2, 3 and 4 columns and 0, 0, 1, 1 and 2
   * rows.
   */
  export type Space = number | "xs" | "sm" | "md" | "lg" | "xl";

  export type BoxProps = WithChildren & {
    key?: string;
    position?: "relative" | "absolute";
    top?: number;
    right?: number;
    bottom?: number;
    left?: number;
    flexDirection?: "row" | "column";
    flexGrow?: number;
    flexShrink?: number;
    flexWrap?: "nowrap" | "wrap";
    alignItems?: "flex-start" | "center" | "flex-end" | "stretch";
    justifyContent?: "flex-start" | "center" | "flex-end" | "space-between";
    gap?: Space;
    columnGap?: Space;
    rowGap?: Space;
    width?: Size;
    height?: Size;
    minWidth?: Size;
    minHeight?: Size;
    paddingX?: Space;
    paddingY?: Space;
    paddingTop?: Space;
    paddingBottom?: Space;
    paddingLeft?: Space;
    paddingRight?: Space;
    borderStyle?: string;
    borderColor?: string;
    borderDimColor?: boolean;
    backgroundColor?: string;
    overflowX?: "visible" | "scroll";
    overflowY?: "scroll";
  };

  export type TextProps = WithChildren & {
    color?: string;
    backgroundColor?: string;
    dimColor?: boolean;
    /** The terminal has one size and ignores it. */
    size?: "caption" | "footnote" | "body" | "heading" | "title";
    weight?: "regular" | "medium" | "semibold" | "bold";
    mono?: boolean;
    /** Digits of one width, for numbers that change or line up. */
    tabular?: boolean;
    italic?: boolean;
    underline?: boolean;
    strikethrough?: boolean;
    inverse?: boolean;
    wrap?: "wrap" | "truncate-end" | "truncate-middle" | "truncate-start";
    maxLines?: number;
  };

  export type ButtonProps = WithChildren & {
    key?: string;
    /** VS Code and the mobile apps draw only this when the button holds a Box. */
    label?: string;
    hotkey?: string;
    plain?: true;
    dimColor?: boolean;
    variant?: "primary" | "secondary";
    autoFocus?: true;
    onPress: (event: { surface: Surface }) => void | Promise<unknown>;
  };

  export type InputProps = {
    key: string;
    label?: string;
    placeholder?: string;
    value?: string;
    submitLabel?: string;
    rows?: number;
    autoFocus?: true;
    onInput?: (value: string) => void;
    onSubmit: (value: string) => void;
  };

  export type SelectProps = {
    key: string;
    label?: string;
    options: readonly { value: string; label: string }[];
    value?: string;
    onSelect: (value: string) => void;
  };

  export type LinkProps = WithChildren & { href: string; label?: string };

  export type CodeProps = {
    source: string;
    language?: string;
    path?: string;
    startLine?: number;
    format?: "source" | "diff";
    wrap?: "wrap" | "truncate-end";
  };

  export type MarkdownProps = {
    key?: string;
    text: string;
    dimColor?: boolean;
    onLinkPress?: (link: { href: string }) => void | Promise<unknown>;
    pressableLinks?: readonly string[];
  };

  export type ProgressProps = {
    label: string;
    value?: number;
    max?: number;
    valueText?: string;
    color?: string;
  };

  export type ImageProps = {
    key?: string;
    source: { png: string };
    columns: number;
    rows: number;
    alt: string;
  };

  export type SvgProps = {
    key?: string;
    source: string;
    alt: string;
    /** CSS pixels. */
    width?: number;
    height?: number;
    isInteractive?: boolean;
  };

  type ElementOf<Props> = (props: Props) => RenderElement;

  export type ElementTable = {
    Box: ElementOf<BoxProps>;
    Text: ElementOf<TextProps>;
    Button: ElementOf<ButtonProps>;
    Input: ElementOf<InputProps>;
    Select: ElementOf<SelectProps>;
    Link: ElementOf<LinkProps>;
    Code: ElementOf<CodeProps>;
    Markdown: ElementOf<MarkdownProps>;
    Progress: ElementOf<ProgressProps>;
    Image: ElementOf<ImageProps>;
    /** The terminal draws only its `alt`. */
    Svg: ElementOf<SvgProps>;
  };

  type PaneKey = { plugin: "subagent-platform"; key: "paneKey" };

  export type Engine = {
    state: {
      get(ref: PaneKey): Promise<{ value?: string }>;
      set(ref: PaneKey, value: string): Promise<unknown>;
    };
    env: {
      set(
        name: "SUBX_PANE_VERIFIER",
        value: string,
      ): Promise<{ deny?: string }>;
    };
    ui: {
      resolve(event: PaneEvent): ElementTable;
      invalidate(event: "ui.render"): void;
      open(pane: {
        id: string;
        title?: string;
        focus?: true;
        placement?: "widget" | "full";
      }): Promise<{ isPlaced: boolean; reason?: string }>;
      close(pane: { id: string }): Promise<void>;
      toast(text: string, options?: { timeoutMs?: number }): void;
      log(text: string, options?: { to: "debug" }): void;
      copy(args: {
        text: string;
        surface?: Surface;
      }): Promise<{ isCopied: boolean; reason?: string }>;
      scroll(args: {
        to: "start" | "end" | { key: string };
        in?: string;
        block?: "start" | "center" | "end" | "nearest";
      }): Promise<unknown>;
      /** Moves focus within a pane that holds the keys, once the element draws. */
      focus(args: { requestId: string; key: string }): Promise<unknown>;
    };
    session: {
      id(): Promise<string>;
    };
    command: {
      register(command: {
        name: string;
        description: string;
        argumentHint?: string;
        immediate?: true;
      }): Promise<unknown>;
    };
    tool: {
      /** Offers Claude a tool named `mcp__<plugin>__<name>`. */
      register(tool: {
        name: string;
        title?: string;
        description: string;
        inputSchema?: Record<string, unknown>;
      }): Promise<unknown>;
    };
    mcp: {
      /** Calls a tool on a connected MCP server, named as `/mcp` lists it. */
      call(
        server: string,
        tool: string,
        args?: Record<string, unknown>,
      ): Promise<{
        content: { type: string; text?: string }[];
        isError: boolean;
      }>;
    };
    prompt: {
      submit(prompt: { text: string; asUser?: true }): Promise<unknown>;
    };
    store: {
      get(key: string): Promise<unknown>;
      set(key: string, value: unknown): Promise<unknown>;
      delete(key: string): Promise<unknown>;
      keys(): Promise<string[]>;
    };
    clock: {
      every(ms: number, run: () => void): { cancel(): void };
    };
    fs: {
      read(path: string, options: { as: "bytes" }): Promise<{ base64: string }>;
    };
  };

  export type PaneEvent = {
    surface: Surface;
    viewport?: { columns: number; rows: number; isFullscreen?: boolean };
    props: {
      isFocused: boolean;
      bodyColumns: number;
      placement: "dock" | "inline" | "widget" | "full";
      scroll: { offset: number; bodyRows: number };
    };
  };

  /** A pane's window about to move over its tree, in rows. */
  type PaneScroll = {
    /** The rows to move, negative toward the top. */
    by: number;
    offset: number;
    bodyRows: number;
    contentRows: number;
  };

  type ServersChanged = {
    value?: { name: string; state: string }[];
  };

  type SessionStart = {
    cwd: string;
    surface: Surface | null;
    isInteractive: boolean;
  };

  /** A tool call, with the tool's arguments beside its name. */
  type ToolCall = {
    readonly tool: string;
    readonly [argument: string]: unknown;
  };

  /** The session a switch opened, or why a plugin or the engine refused it. */
  type SessionLoad =
    { id: string; skip?: undefined } | { id?: undefined; skip: string };

  type Next<Event, Result> = (event: Event) => Promise<Result>;

  /** Adds a hook. One overload for each event the mod hears. */
  export type On = {
    (
      event: "state.set",
      matcher: { plugin: "engine"; key: "servers" },
      hook: (
        $: Engine,
        event: ServersChanged,
        next: Next<ServersChanged, unknown>,
      ) => Promise<unknown>,
    ): void;
    (
      event: "mcp.connect",
      hook: (
        $: Engine,
        event: { server: string },
        next: Next<{ server: string }, unknown>,
      ) => Promise<unknown>,
    ): void;
    (
      event: "ui.close",
      hook: (
        $: Engine,
        event: { id: string },
        next: Next<{ id: string }, void>,
      ) => Promise<void>,
    ): void;
    (
      event: "ui.scroll",
      matcher: { component: "Pane"; requestId: string },
      hook: (
        $: Engine,
        event: PaneScroll,
        next: Next<PaneScroll, { deny?: string }>,
      ) => Promise<{ deny?: string }>,
    ): void;
    (
      event: "session.start",
      hook: (
        $: Engine,
        event: SessionStart,
        next: Next<SessionStart, unknown>,
      ) => Promise<unknown>,
    ): void;
    (
      event: "session.load",
      hook: (
        $: Engine,
        event: unknown,
        next: Next<unknown, SessionLoad>,
      ) => Promise<SessionLoad>,
    ): void;
    (
      event: "command.run",
      matcher: { command: string },
      hook: (
        $: Engine,
        event: { args?: string },
      ) => Promise<{ text: string } | undefined>,
    ): void;
    (
      event: "tool.call",
      matcher: { tool: string },
      /** Answers the call with a result, or with `deny` as an error. */
      hook: (
        $: Engine,
        event: ToolCall,
      ) => Promise<{ result: string } | { deny: string }>,
    ): void;
    (
      event: "tool.offer",
      matcher: { tool: string },
      hook: () => { isOffered: boolean },
    ): void;
    (
      event: "ui.render",
      matcher: { component: "Pane"; requestId: string },
      hook: ($: Engine, event: PaneEvent) => Promise<RenderElement | null>,
    ): void;
  };
}
