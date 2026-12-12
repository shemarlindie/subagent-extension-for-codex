import { runStdioProxy } from "../../../core/service/platform/server/stdio-proxy.ts";

import "../../../providers/register.ts";

import { claudeCodeHost } from "./host.ts";
import { registerPanelCall } from "./panel-call.ts";

await runStdioProxy({
  host: claudeCodeHost,
  name: "subx",
  extend: registerPanelCall,
});
