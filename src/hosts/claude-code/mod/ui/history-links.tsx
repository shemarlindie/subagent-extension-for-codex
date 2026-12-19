import { Action } from "./action.tsx";
import { Box } from "./elements.ts";
import { view } from "./view.ts";

type Links = {
  earlier?: () => unknown;
  later?: () => unknown;
  latest?: () => unknown;
};

/** Follow the newest rows until the reader scrolls up or pages into history. */
export function rowPage<T>(
  name: string,
  rows: T[],
  id: (row: T) => string,
  { size = 30, live = false } = {},
) {
  const frame = view();
  const { local } = frame;
  const key = `preview:${name}`;
  const anchor = local.get<string>(key);
  const index = anchor ? rows.findIndex((row) => id(row) === anchor) : -1;
  const end = index < 0 ? rows.length : index + 1;
  const start = Math.max(0, end - size);
  const last = rows[end - 1];
  const following = live && !anchor;
  frame.newest = live && end === rows.length;

  if (following && last) frame.live = { key, last: id(last) };
  else if (last && index < 0) local.hold(key, id(last));

  const go = (at: number) => () =>
    local.navigate(key, rows[at] ? id(rows[at]) : undefined);

  return {
    rows: rows.slice(start, end),
    earlier: start ? go(start - 1) : undefined,
    later: end + size < rows.length ? go(end + size - 1) : undefined,
    atEnd: end === rows.length,
    latest:
      end < rows.length || (live && anchor)
        ? () => local.navigate(key, undefined)
        : undefined,
  };
}

export function HistoryLinks({ page }: { page: Links }) {
  if (!page.earlier && !page.latest && !page.later) return null;

  return (
    <Box flexWrap="wrap" gap="xs">
      {page.earlier && (
        <Action id="history-earlier" label="Earlier" onPress={page.earlier} />
      )}
      {page.later && (
        <Action id="history-later" label="Later" onPress={page.later} />
      )}
      {page.latest && (
        <Action id="show-latest" label="Latest" onPress={page.latest} />
      )}
    </Box>
  );
}
