import type { ReactNode } from "react";

import { LoadingSpinner } from "../../../shared/components/loading-spinner/loading-spinner.tsx";
import { usePreviewRead } from "../../file-preview/use-preview-read.ts";
import type { GeneratedImageRead } from "./use-generated-image.ts";

type GeneratedImageContentProps = {
  read: GeneratedImageRead;
  /** Shows the image's base64 PNG once it loads. */
  children: (image: { content: string; mime_type?: string }) => ReactNode;
};

/** Reads a generated image while shown. A failed read shows its reason. */
export function GeneratedImageContent({
  read,
  children,
}: GeneratedImageContentProps) {
  const result = usePreviewRead("app_get_generated_image", read);

  if (!result) {
    return (
      <div
        className="generated-image-loading"
        role="status"
        aria-label="Loading image"
      >
        <LoadingSpinner />
      </div>
    );
  }

  if (result.status === "error") {
    return (
      <p className="form-error" role="alert">
        {result.message}
      </p>
    );
  }

  const { content = "", mime_type } = result.page;

  return children({ content, mime_type });
}
