import {
  viewedImagesLabel,
  type ImageGroup,
} from "../../../../../panel/features/tasks/chat/chat-model.ts";
import { Box, Markdown, Text } from "../../ui/elements.ts";
import { Icon } from "../../ui/icon.tsx";
import { Marked } from "../../ui/marked.tsx";
import { fileLink } from "../files/worker-markdown.tsx";

type ViewedImagesRowProps = { group: ImageGroup };

/** Images the worker viewed one after another, each named by a file link. */
export const ViewedImagesRow = ({ group }: ViewedImagesRowProps) => (
  <Box paddingX="xs" flexDirection="column">
    <Marked mark={<Icon name="image" dim />}>
      <Text size="footnote" dimColor>
        {viewedImagesLabel(group.images.length)}
      </Text>
    </Marked>
    <Marked mark={null}>
      <Markdown
        text={group.images.map(({ path }) => fileLink(path)).join(", ")}
      />
    </Marked>
  </Box>
);
