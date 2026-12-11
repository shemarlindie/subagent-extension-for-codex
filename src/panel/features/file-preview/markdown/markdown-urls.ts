import { defaultUrlTransform } from "react-markdown";

import { COLON_LINE } from "./link-kind.ts";

/** A root file name with a colon line suffix, such as `Makefile:12`. */
const ROOT_FILE_LINE = new RegExp(String.raw`^[^:/?#]+${COLON_LINE}$`);

/**
 * The default URL sanitizer, except that it keeps a file name with a line
 * suffix, such as `README.md:12` or `Makefile:12`, which it would read as a
 * scheme.
 */
export function markdownUrl(url: string) {
  return defaultUrlTransform(url) || (ROOT_FILE_LINE.test(url) ? url : "");
}
