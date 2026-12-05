import { Autocomplete } from "@base-ui/react/autocomplete";
import { useState } from "react";
import { useController, type Control } from "react-hook-form";

import { splitModel } from "../../../../core/shared/providers/model-provider.ts";
import { modelAllowed } from "../../../../core/shared/providers/policy.ts";
import type {
  ModelChoice,
  ProviderPolicy,
} from "../../../../core/shared/providers/types.ts";
import {
  MODEL_ID_TOO_LONG,
  modelIdFits,
} from "../../../../core/shared/tasks/model.ts";
import { FormFieldError } from "../../../shared/forms/form-field-error.tsx";
import { descriptionIds } from "../../../shared/utils/description-ids.ts";
import type { DelegateValues } from "../delegate-values.ts";

function matches(model: ModelChoice, query: string) {
  const text = query.trim().toLowerCase();

  return [model.value, model.displayName, model.description].some((field) =>
    field.toLowerCase().includes(text),
  );
}

/**
 * A suggestion, whose ID shows without the tag its group heading names, and
 * only when it reads differently from the name.
 */
function ModelItem({ model }: { model: ModelChoice }) {
  const id = splitModel(model.value).model;

  return (
    <Autocomplete.Item value={model} className="autocomplete-item">
      <span className="select-item-text">
        <span>
          {model.displayName}
          {model.displayName.toLowerCase() !== id.toLowerCase() && (
            <span className="model-id"> {id}</span>
          )}
        </span>
        {model.description && (
          <span className="select-item-description">{model.description}</span>
        )}
      </span>
    </Autocomplete.Item>
  );
}

/** Suggested models under a heading, such as a provider's name. */
type ModelGroup = { value: string; items: ModelChoice[] };

/** Discovered models are suggestions; custom model IDs and aliases remain valid. */
interface ModelAutocompleteProps {
  control: Control<DelegateValues>;
  /** The suggestions, by provider. */
  groups: ModelGroup[];
  /** The running provider's models and policy, which validate the value. */
  models: ModelChoice[];
  policy?: ProviderPolicy;
  placeholder: string;
  describedBy?: string;
  disabled?: boolean;
}

export function ModelAutocomplete({
  control,
  groups,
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
      validate: (value) => {
        if (!modelIdFits(value)) return MODEL_ID_TOO_LONG;

        return (
          modelAllowed(policy, models, splitModel(value.trim()).model) ||
          "Managed policy doesn't allow this model."
        );
      },
    },
  });

  const [open, setOpen] = useState(false);

  // An unmatched custom ID closes the menu so the rest of the form stays usable.
  const hasMatches = groups.some(({ items }) =>
    items.some((model) => matches(model, field.value)),
  );

  return (
    <>
      <Autocomplete.Root
        items={groups}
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
          placeholder={placeholder}
          disabled={disabled}
          aria-invalid={fieldState.invalid || undefined}
          aria-describedby={descriptionIds(
            describedBy,
            fieldState.error ? "model-error" : undefined,
          )}
        />
        {groups.length > 0 && (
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
                  {(group: ModelGroup) => (
                    <Autocomplete.Group
                      key={group.value}
                      items={group.items}
                      className="select-group"
                    >
                      <Autocomplete.GroupLabel className="select-group-label">
                        {group.value}
                      </Autocomplete.GroupLabel>
                      <Autocomplete.Collection>
                        {(model: ModelChoice) => (
                          <ModelItem key={model.value} model={model} />
                        )}
                      </Autocomplete.Collection>
                    </Autocomplete.Group>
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
