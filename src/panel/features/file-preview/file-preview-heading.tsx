import { useLayoutEffect, useRef, type ReactNode } from "react";

type Props = { children: ReactNode };

/** The file toolbar reserves room for the navigation and options beside its title. */
export function FilePreviewHeading({ children }: Props) {
  const actions = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const heading = actions.current;
    const dialog = heading?.closest<HTMLElement>(".dialog");
    if (!heading || !dialog || typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver(() =>
      dialog.style.setProperty(
        "--heading-actions-width",
        `${heading.offsetWidth}px`,
      ),
    );

    observer.observe(heading);

    return () => {
      observer.disconnect();
      dialog.style.removeProperty("--heading-actions-width");
    };
  }, []);

  return (
    <div className="file-preview-heading-actions" ref={actions}>
      {children}
    </div>
  );
}
