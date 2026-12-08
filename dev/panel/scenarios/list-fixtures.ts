// Prints each fixture task's id and title, for `dw_task=<id>` links:
// npm run panel:fixtures
import { previewTasks } from "./fixtures.ts";

for (const { id, title } of previewTasks) console.log(`${id}\t${title}`);
