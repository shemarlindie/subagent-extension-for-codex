import { useMemo, type CSSProperties } from "react";

import { highlightLines } from "../highlight.ts";
import { PreviewRows } from "../preview-rows.tsx";

type CodeViewProps = {
  code: string;
  language?: string;
  /** The first line's number, for an excerpt of a file. */
  startLine?: number;
};

/**
 * Highlighted source text with line numbers. Every line is kept; lines mount
 * in blocks near the visible area, so long files stay light in the DOM.
 */
export function CodeView({ code, language, startLine = 1 }: CodeViewProps) {
  const highlighted = useMemo(
    () => highlightLines(code.replace(/\n$/, ""), language),
    [code, language],
  );

  // The gutter fits the last number, with room for four digits at least.
  const digits = Math.max(4, String(startLine + highlighted.length - 1).length);

  return (
    <div
      className="code-view hljs"
      style={{ "--line-number-width": `${digits}ch` } as CSSProperties}
    >
      <PreviewRows rows={highlighted}>
        {(html, index) => (
          <div className="code-line" key={index}>
            <span className="line-number" aria-hidden>
              {startLine + index}
            </span>
            <code dangerouslySetInnerHTML={{ __html: html || " " }} />
          </div>
        )}
      </PreviewRows>
    </div>
  );
}
