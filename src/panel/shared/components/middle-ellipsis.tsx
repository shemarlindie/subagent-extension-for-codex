type MiddleEllipsisProps = {
  text: string;
  /** Maximum number of trailing characters to keep visible. */
  keepEnd?: number;
};

/** Let the browser shorten the leading text only when the label runs out of room. */
export function MiddleEllipsis({ text, keepEnd = 6 }: MiddleEllipsisProps) {
  const characters = Array.from(text);

  if (characters.length <= keepEnd) {
    return <span className="middle-ellipsis text-ellipsis">{text}</span>;
  }

  const end = Math.min(keepEnd, Math.floor(characters.length / 2));

  return (
    <span className="middle-ellipsis">
      <span className="text-ellipsis">
        {characters.slice(0, -end).join("")}
      </span>
      <span>{characters.slice(-end).join("")}</span>
    </span>
  );
}
