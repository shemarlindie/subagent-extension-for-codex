import { Autocomplete } from "@base-ui/react/autocomplete";
import { useRef } from "react";
import { useController, type Control } from "react-hook-form";

import { Chevron } from "../../../shared/components/chevron.tsx";
import { useAutoList } from "../../../shared/components/motion/auto-list.ts";
import {
  matchesLookupOption,
  visibleLookupOptions,
} from "../../../shared/components/select/lookup-matching.ts";
import type { SelectOption } from "../../../shared/components/select/select-field.tsx";
import type { DelegateValues } from "../delegate-values.ts";

/** Suggestions never restrict a path inside an approved parent; the service validates it. */
interface ProjectAutocompleteProps {
  control: Control<DelegateValues>;
  options: SelectOption[];
  disabled?: boolean;
}

export function ProjectAutocomplete({
  control,
  options,
  disabled = false,
}: ProjectAutocompleteProps) {
  const toggling = useRef(false);
  const [listRef] = useAutoList<HTMLDivElement>();

  const { field, fieldState } = useController({
    control,
    name: "repository",
    rules: { required: "Enter an approved repository path." },
  });

  function change(
    value: string,
    details: Autocomplete.Root.ChangeEventDetails,
  ) {
    const disclosure = options.find(
      (option) => option.value === value,
    )?.disclosure;

    if (!disclosure) {
      field.onChange(value);

      return;
    }

    details.cancel();
    toggling.current = true;
    disclosure.toggle();
  }

  // Autocomplete closes after an item press even when the input change is cancelled.
  function openChanged(
    open: boolean,
    details: Autocomplete.Root.OpenChangeEventDetails,
  ) {
    if (!open && toggling.current) details.cancel();
    toggling.current = false;
  }

  return (
    <Autocomplete.Root
      items={visibleLookupOptions(options, !!field.value.trim())}
      itemToStringValue={(option) => option.value}
      filter={matchesLookupOption}
      value={field.value}
      onValueChange={change}
      onOpenChange={openChanged}
      openOnInputClick
    >
      <Autocomplete.Input
        id="repository"
        disabled={disabled}
        name={field.name}
        ref={field.ref}
        onBlur={field.onBlur}
        required
        aria-label="Project"
        aria-invalid={fieldState.invalid || undefined}
        aria-describedby={fieldState.error ? "repository-error" : undefined}
        placeholder="/absolute/path/to/repository"
      />
      <Autocomplete.Portal>
        <Autocomplete.Positioner
          className="autocomplete-positioner"
          sideOffset={6}
          align="start"
        >
          <Autocomplete.Popup className="autocomplete-popup">
            <Autocomplete.Empty className="autocomplete-empty">
              No matching registered root. You can enter a repository inside an
              approved parent.
            </Autocomplete.Empty>
            <Autocomplete.List ref={listRef}>
              {(option: SelectOption) => (
                <Autocomplete.Item
                  key={option.value}
                  value={option}
                  className="autocomplete-item"
                  data-nested={option.nested ? "" : undefined}
                  data-expanded={option.disclosure?.expanded}
                >
                  {option.disclosure && <Chevron size={10} />}
                  <span className="select-item-text">
                    <span>{option.label}</span>
                    {option.description && (
                      <span className="select-item-description">
                        {option.description}
                      </span>
                    )}
                  </span>
                </Autocomplete.Item>
              )}
            </Autocomplete.List>
          </Autocomplete.Popup>
        </Autocomplete.Positioner>
      </Autocomplete.Portal>
      {fieldState.error && (
        <p id="repository-error" className="form-error" role="alert">
          {fieldState.error.message}
        </p>
      )}
    </Autocomplete.Root>
  );
}
