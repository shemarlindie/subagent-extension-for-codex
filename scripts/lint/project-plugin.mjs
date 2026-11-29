import { relativeImports } from "./relative-imports.mjs";
import { sourceBoundaries } from "./source-boundaries.mjs";

export default {
  meta: { name: "project" },
  rules: {
    "relative-imports": relativeImports,
    "source-boundaries": sourceBoundaries,
  },
};
