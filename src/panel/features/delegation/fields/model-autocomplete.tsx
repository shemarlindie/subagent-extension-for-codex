import { Autocomplete } from "@base-ui/react/autocomplete";
import { useState } from "react";
import { useController, type Control } from "react-hook-form";

import { modelAllowed } from "../../../../core/shared/providers/policy.ts";
import type {
  ModelChoice,
  ProviderPolicy,
} from "../../../../core/shared/providers/types.ts";
import { FormFieldError } from "../../../shared/forms/form-field-error.tsx";
import { descriptionIds } from "../../../shared/utils/description-ids.ts";
import type { DelegateValues } from "../delegate-values.ts";

function matches(model: ModelChoice, query: string) {
  const text = query.trim().toLowerCase();

  return [model.value, model.displayName, model.description].some((field) =>
    field.toLowerCase().includes(text),
  );
}

/** Discovered models are suggestions; custom model IDs and aliases remain valid. */
interface ModelAutocompleteProps {
  control: Control<DelegateValues>;
  models: ModelChoice[];
  policy?: ProviderPolicy;
  placeholder: string;
  describedBy?: string;
  disabled?: boolean;
}

export function ModelAutocomplete({
  control,
  models,
  policy,
  placeholder,
  describedBy,
  disabled = false,
}: ModelAutocompleteProps) {
  const { field, fieldState } = useController({
    control,
    name: "model",
    rules: {
      validate: (value) =>
        modelAllowed(policy, models, value.trim()) ||
        "Your organization doesn't allow this model.",
    },
  });

  const [open, setOpen] = useState(false);
  // An unmatched custom ID closes the menu so the rest of the form stays usable.
  const hasMatches = models.some((model) => matches(model, field.value));

  return (
    <>
      <Autocomplete.Root
        items={models}
        value={field.value}
        onValueChange={field.onChange}
        itemToStringValue={(model: ModelChoice) => model.value}
        filter={matches}
        open={open && hasMatches}
        onOpenChange={setOpen}
        openOnInputClick
      >
        <Autocomplete.Input
          id="model"
          name={field.name}
          ref={field.ref}
          onBlur={field.onBlur}
          maxLength={200}
          placeholder={placeholder}
          disabled={disabled}
          aria-invalid={fieldState.invalid || undefined}
          aria-describedby={descriptionIds(
            describedBy,
            fieldState.error ? "model-error" : undefined,
          )}
        />
        {models.length > 0 && (
          <Autocomplete.Portal>
            <Autocomplete.Positioner
              className="autocomplete-positioner"
              sideOffset={6}
              align="start"
            >
              <Autocomplete.Popup
                id="available-models"
                className="autocomplete-popup"
              >
                <Autocomplete.List>
                  {(model: ModelChoice) => (
                    <Autocomplete.Item
                      key={model.value}
                      value={model}
                      className="autocomplete-item"
                    >
                      <span className="select-item-text">
                        <span>
                          {model.displayName}
                          {model.displayName !== model.value && (
                            <span className="model-id"> {model.value}</span>
                          )}
                        </span>
                        {model.description && (
                          <span className="select-item-description">
                            {model.description}
                          </span>
                        )}
                      </span>
                    </Autocomplete.Item>
                  )}
                </Autocomplete.List>
              </Autocomplete.Popup>
            </Autocomplete.Positioner>
          </Autocomplete.Portal>
        )}
      </Autocomplete.Root>
      {fieldState.error && (
        <FormFieldError id="model-error" message={fieldState.error.message} />
      )}
    </>
  );
}
