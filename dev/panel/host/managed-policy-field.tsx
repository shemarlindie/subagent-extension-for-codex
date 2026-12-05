import { useState } from "react";

import { managedPolicyExample } from "../scenarios/managed-policy-example.ts";
import { parseManagedPolicies } from "./host-helpers.ts";

const EXAMPLE = JSON.stringify(managedPolicyExample, null, 2);

type Props = {
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
};

/**
 * The fixture managed policy as JSON. Edits apply when the field loses focus, as
 * each one starts a new panel session.
 */
export function ManagedPolicyField({ value, disabled, onChange }: Props) {
  const [draft, setDraft] = useState(value);
  const invalid = draft.trim() !== "" && !parseManagedPolicies(draft);

  let hint = "Enter policies by provider. Leave blank for none.";
  if (invalid) hint = "Invalid JSON, so no policy applies.";
  if (disabled) hint = "The live service reads managed policy.";

  const apply = (text: string) => {
    setDraft(text);
    onChange(text);
  };

  return (
    <div className="managed-policy-field">
      <label>
        Managed policy (JSON)
        <textarea
          rows={10}
          value={draft}
          disabled={disabled}
          placeholder='{"codex": {"default_effort": "high"}}'
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => apply(draft)}
        />
        <small>{hint}</small>
      </label>
      <button type="button" disabled={disabled} onClick={() => apply(EXAMPLE)}>
        Insert example
      </button>
    </div>
  );
}
