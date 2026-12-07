import { memo, useId, useLayoutEffect, useMemo, useRef } from "react";
import Markdown, { type Components, type Options } from "react-markdown";
import rehypeSlug from "rehype-slug";
import remarkGfm from "remark-gfm";

import { remarkCodexCitations } from "./codex-citations.ts";
import { MarkdownCitation } from "./markdown-citation.tsx";
import { MarkdownCode } from "./markdown-code.tsx";
import { MarkdownImage } from "./markdown-image.tsx";
import { MarkdownLink } from "./markdown-link.tsx";
import { MarkdownPre } from "./markdown-pre.tsx";
import { markdownUrl } from "./markdown-urls.ts";
import { CUT_SELECTOR, rehypeTruncate } from "./truncate.ts";

type MarkdownViewProps = {
  /**
   * Markdown; embedded HTML shows as literal text, so prose like `<Foo>` stays
   * visible. Parts render one by one, so a part that stays the same isn't
   * parsed again. They must render as their joined text would, except that a
   * heading repeated in another part gets the same id.
   */
  content: string | readonly string[];
  /** Shows only this many characters of text, ending in an ellipsis. */
  maxLength?: number;
  /** With `maxLength`, reports after each render whether the text was cut. */
  onCut?: (cut: boolean) => void;
};

type MarkdownPartProps = {
  content: string;
  prefix: string;
  rehypePlugins: Options["rehypePlugins"];
};

const COMPONENTS: Components = {
  a: MarkdownLink,
  cite: MarkdownCitation,
  code: MarkdownCode,
  img: MarkdownImage,
  pre: MarkdownPre,
};

const REMARK_PLUGINS = [remarkGfm, remarkCodexCitations];

type RehypePlugin = NonNullable<Options["rehypePlugins"]>[number];

// Chat and Activity rerender their rows as events arrive; unchanged text is
// not parsed again.
export const MarkdownView = memo(function MarkdownView({
  content,
  maxLength,
  onCut,
}: MarkdownViewProps) {
  // Footnote and heading ids are unique per view, so several messages can
  // each have [^1] or a "Summary" heading. Links resolve through the prefix.
  const prefix = `${useId()}-`;
  const root = useRef<HTMLDivElement>(null);

  const rehypePlugins = useMemo(() => {
    const plugins: RehypePlugin[] = [[rehypeSlug, { prefix }]];
    if (maxLength !== undefined) plugins.push([rehypeTruncate, { maxLength }]);

    return plugins;
  }, [prefix, maxLength]);

  let parts = typeof content === "string" ? [content] : content;

  // A cut spans the whole text, so it renders as one part.
  if (maxLength !== undefined) parts = [parts.join("")];

  // Read before paint, so a control that depends on the cut does not jump in.
  useLayoutEffect(() => {
    if (maxLength !== undefined) {
      onCut?.(!!root.current?.querySelector(CUT_SELECTOR));
    }
  }, [content, maxLength, onCut]);

  return (
    <div ref={root} className="markdown-body" data-id-prefix={prefix}>
      {parts.map((part, index) => (
        <MarkdownPart
          // Parts only grow at the end, so an index names the same part.
          key={index}
          content={part}
          prefix={prefix}
          rehypePlugins={rehypePlugins}
        />
      ))}
    </div>
  );
});

const MarkdownPart = memo(function MarkdownPart({
  content,
  prefix,
  rehypePlugins,
}: MarkdownPartProps) {
  return (
    <Markdown
      remarkPlugins={REMARK_PLUGINS}
      rehypePlugins={rehypePlugins}
      remarkRehypeOptions={{ clobberPrefix: prefix }}
      components={COMPONENTS}
      urlTransform={markdownUrl}
    >
      {content}
    </Markdown>
  );
});
