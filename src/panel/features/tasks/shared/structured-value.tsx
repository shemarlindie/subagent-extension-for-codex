import type { ReactNode } from "react";

import { scalarText } from "../../../../core/shared/text.ts";
import {
  fieldText,
  isCodeField,
  isEncodedField,
  MAX_VALUE_DEPTH,
  valueLabel,
} from "./value-text.ts";

export function NestedContentOmitted() {
  return (
    <span className="muted">Nested content omitted · inspect raw response</span>
  );
}

interface FieldValueProps {
  name: string;
  value: unknown;
  depth: number;
}

function FieldValue({ name, value, depth }: FieldValueProps): ReactNode {
  if (typeof value === "string" && isCodeField(name)) return <pre>{value}</pre>;
  const text = fieldText(name, value);
  if (text !== undefined) return <span>{text}</span>;

  return <StructuredValue value={value} depth={depth} />;
}

interface StructuredValueProps {
  value: unknown;
  depth?: number;
}

/**
 * Shows provider data such as tool inputs and event fields as labelled values.
 * Activity and permission requests share it, so new SDK fields and nested tool
 * payloads render the same way in both.
 */
export function StructuredValue({
  value,
  depth = 0,
}: StructuredValueProps): ReactNode {
  if (value === undefined) return null;
  if (value === null) return <span className="muted">None</span>;
  if (typeof value === "boolean") return <span>{value ? "Yes" : "No"}</span>;

  if (typeof value !== "object") {
    return <span className="value-text">{scalarText(value)}</span>;
  }

  if (depth > MAX_VALUE_DEPTH) return <NestedContentOmitted />;

  if (Array.isArray(value)) {
    return value.length ? (
      <ul className="value-list">
        {value.map((item, index) => (
          <li key={index}>
            <StructuredValue value={item} depth={depth + 1} />
          </li>
        ))}
      </ul>
    ) : (
      <span className="muted">None</span>
    );
  }

  const fields = Object.entries(value).filter(([, item]) => item !== undefined);
  if (!fields.length) return null;

  return (
    <dl className="value-fields">
      {fields.map(([key, item]) => (
        <div key={key}>
          <dt>{valueLabel(key)}</dt>
          <dd>
            {isEncodedField(value, key) ? (
              <span className="muted">
                Encoded content · inspect raw response
              </span>
            ) : (
              <FieldValue name={key} value={item} depth={depth + 1} />
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
