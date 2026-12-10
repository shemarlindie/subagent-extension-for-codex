import { useEffect, useState } from "react";

import { Button } from "../../../shared/components/button/button.tsx";
import { NO_RESULTS_HINT, searchSummary } from "./settings-search.ts";

interface SettingsSearchSummaryProps {
  query: string;
  results: number;
  sections: number;
  onClear: () => void;
}

export function SettingsSearchSummary({
  query,
  results,
  sections,
  onClear,
}: SettingsSearchSummaryProps) {
  const text = searchSummary(query, results, sections);
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    const timeout = window.setTimeout(() => setAnnouncement(text), 200);

    return () => window.clearTimeout(timeout);
  }, [text]);

  return (
    <div className="settings-search-summary">
      <p>{text}</p>
      <span
        className="visually-hidden"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {announcement}
      </span>
      {!results && (
        <>
          <p>{NO_RESULTS_HINT}</p>
          <Button variant="text" underline onClick={onClear}>
            Clear search
          </Button>
        </>
      )}
    </div>
  );
}
