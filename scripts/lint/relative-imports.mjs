import { statSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";

export const relativeImports = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      file: "Use the relative path to the source file, including its extension.",
    },
  },
  create(context) {
    function check({ source }) {
      const specifier =
        source?.type === "TemplateLiteral" && source.expressions.length === 0
          ? source.quasis[0].value.cooked
          : source?.value;

      if (typeof specifier !== "string" || !/^\.\.?(?:\/|$)/.test(specifier)) {
        return;
      }

      // Vite can append a loader query to an asset import.
      const [path] = specifier.split(/[?#]/);
      const target = resolve(dirname(context.filename), path);

      if (
        !extname(path) ||
        !statSync(target, { throwIfNoEntry: false })?.isFile()
      ) {
        context.report({ node: source, messageId: "file" });
      }
    }

    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      ImportExpression: check,
      TSImportType: check,
    };
  },
};
