import { mkdir, writeFile } from "node:fs/promises";

// Matches the declarations written by Claude Code 2.1.341.
const commit = "336c0d37e88fcd77e846340cb8bd67ab2c50405f";
const url = `https://raw.githubusercontent.com/anthropics/claude-code/${commit}/mods/types/claude-code.d.ts`;

const response = await fetch(url, {
  integrity: "sha256-Nx0NH9JSKvQ/xRHMm5oHU5JNvBEIE3MgfGfmGrwuK1M=",
});

if (!response.ok) {
  throw new Error(`Failed to fetch Claude Code types: ${response.status}`);
}

await mkdir("node_modules/.cache", { recursive: true });
await writeFile("node_modules/.cache/claude-code.d.ts", await response.bytes());
