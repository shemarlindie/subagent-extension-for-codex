import { mkdir, writeFile } from "node:fs/promises";

const tag = "v2.1.341";
const url = `https://raw.githubusercontent.com/anthropics/claude-code/${tag}/mods/types/claude-code.d.ts`;

const response = await fetch(url, {
  integrity: "sha256-kWuWFUxw4L3RZTlEOIqDRPw9kAg7bylZPiHUnzFac4E=",
});

if (!response.ok) {
  throw new Error(`Failed to fetch Claude Code types: ${response.status}`);
}

await mkdir("node_modules/.cache", { recursive: true });
await writeFile("node_modules/.cache/claude-code.d.ts", await response.bytes());
