import { useId } from "react";

import { FormSwitch } from "../../../shared/forms/form-switch.tsx";

type DeletionOptionProps = {
  label: string;
  help: string;
  checked: boolean;
  disabled: boolean;
  onCheckedChange: (checked: boolean) => void;
};

/** A deletion choice with an explanation named by its switch. */
export function DeletionOption({
  label,
  help,
  ...control
}: DeletionOptionProps) {
  const id = useId();

  return (
    <div className="delete-option">
      <div className="delete-option-text">
        <span id={`${id}-label`}>{label}</span>
        <span id={`${id}-help`} className="form-note">
          {help}
        </span>
      </div>
      <FormSwitch
        {...control}
        labelId={`${id}-label`}
        describedBy={`${id}-help`}
      />
    </div>
  );
}
