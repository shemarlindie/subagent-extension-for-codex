import type { RenderElement } from "claude-code";

import { fieldLabel, scalarText } from "../../../../../core/shared/text.ts";
import { record } from "../../../../../panel/features/tasks/activity/activity-utils.ts";
import { MAX_VALUE_DEPTH } from "../../../../../panel/features/tasks/shared/value-text.ts";
import { Disclosure } from "../../ui/disclosure.tsx";
import { Box, Image, Markdown, Text } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { ValueView } from "../files/value-view.tsx";
import { WorkerMarkdown } from "../files/worker-markdown.tsx";

type ActivityContentProps = {
  /** Identifies the content, so its disclosures stay open across drawings. */
  id: string;
  content: unknown;
  depth?: number;
  /** Draws text and thinking as Markdown. Tool results inside stay plain. */
  markdown?: boolean;
};

/** The worker's own writing is Markdown. Other text keeps only its code fences. */
function Prose({ text, markdown }: { text: string; markdown: boolean }) {
  if (markdown) return <WorkerMarkdown text={text} />;

  return text.includes("```") ? <Markdown text={text} /> : <Text>{text}</Text>;
}

/** An image or document block: a picture, its text, or its other fields. */
function Media({ id, content, depth = 0 }: ActivityContentProps) {
  const block = record(content);
  const source = record(block.source);
  const image = block.type === "image";

  const body = () => {
    if (source.type === "text" || source.type === "content") {
      return (
        <ActivityContent
          id={id}
          content={source.data ?? source.content}
          depth={depth + 1}
        />
      );
    }

    if (
      image &&
      source.media_type === "image/png" &&
      typeof source.data === "string"
    ) {
      return (
        <Image
          source={{ png: source.data }}
          columns={60}
          rows={16}
          alt="Activity attachment"
        />
      );
    }

    return (
      <ValueView
        value={{ source: { ...source, data: undefined } }}
        depth={depth + 1}
      />
    );
  };

  return (
    <Box flexDirection="column">
      <Text>{scalarText(block.title, image ? "Image" : "Document")}</Text>
      {body()}
    </Box>
  );
}

type ToolBlockProps = {
  id: string;
  block: Record<string, unknown>;
  depth: number;
};

/** A tool call's name and input, or its result. */
const ToolBlock = ({ id, block, depth }: ToolBlockProps) =>
  String(block.type).endsWith("_result") ? (
    <Box flexDirection="column">
      {block.is_error === true && <Failure>Tool failed</Failure>}
      <ActivityContent id={id} content={block.content} depth={depth + 1} />
    </Box>
  ) : (
    <Box flexDirection="column">
      <Text weight="medium">{scalarText(block.name, "Tool call")}</Text>
      <ValueView value={block.input} depth={depth + 1} />
    </Box>
  );

type CitationsProps = { id: string; value: unknown; depth: number };

/** The sources a message cites, closed until opened. */
const Citations = ({ id, value, depth }: CitationsProps) =>
  value == null ? null : (
    <Disclosure
      id={`${id}:citations`}
      title="Citations"
      quiet
      content={() => <ValueView value={value} depth={depth} />}
    />
  );

/** One provider content block, by its type. */
function Block({
  id,
  content,
  depth = 0,
  markdown = false,
}: ActivityContentProps) {
  const block = record(content);
  const { type, ...fields } = block;

  switch (type) {
    case "opaque":
      return (
        <ActivityContent
          id={id}
          content={block.data}
          depth={depth + 1}
          markdown={markdown}
        />
      );
    case "text":
    case "text_delta":
      return (
        <Box flexDirection="column">
          <Prose text={scalarText(block.text)} markdown={markdown} />
          <Citations id={id} value={block.citations} depth={depth + 1} />
        </Box>
      );
    case "thinking":
    case "thinking_delta":
      return (
        <Disclosure
          id={`${id}:thinking`}
          title="Thinking"
          quiet
          content={() => (
            <Prose text={scalarText(block.thinking)} markdown={markdown} />
          )}
        />
      );
    case "redacted_thinking":
      return <Help>Thinking is redacted.</Help>;
    case "signature_delta":
      return <Help>Thinking signature received.</Help>;
    case "input_json_delta":
      return (
        <Box flexDirection="column">
          <Help>Tool input fragment</Help>
          <Text>{scalarText(block.partial_json)}</Text>
        </Box>
      );
    case "tool_use":
    case "server_tool_use":
    case "mcp_tool_use":
    case "tool_result":
    case "mcp_tool_result":
      return <ToolBlock id={id} block={block} depth={depth} />;
    case "image":
    case "document":
      return <Media id={id} content={content} depth={depth} />;
  }

  if (!Object.keys(block).length) {
    return <ValueView value={content} depth={depth} />;
  }

  // Includes search and code results, tool references and future blocks.
  return (
    <Box flexDirection="column">
      {typeof type === "string" && <Help>{fieldLabel(type)}</Help>}
      <ValueView value={fields} depth={depth + 1} />
    </Box>
  );
}

/** Message, thinking, tool and media content from a provider. */
export function ActivityContent({
  id,
  content,
  depth = 0,
  markdown = false,
}: ActivityContentProps): RenderElement | null {
  if (
    content !== null &&
    typeof content === "object" &&
    depth > MAX_VALUE_DEPTH
  ) {
    return <Help>Nested content omitted</Help>;
  }

  if (Array.isArray(content)) {
    return (
      <Box flexDirection="column" gap="xs">
        {content.map((block: unknown, index) => (
          <ActivityContent
            id={`${id}:${index}`}
            content={block}
            depth={depth + 1}
            markdown={markdown}
          />
        ))}
      </Box>
    );
  }

  if (typeof content === "string") {
    return <Prose text={content} markdown={markdown} />;
  }

  return <Block id={id} content={content} depth={depth} markdown={markdown} />;
}
