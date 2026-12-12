import { Combobox } from "@base-ui/react/combobox";
import { Select } from "@base-ui/react/select";

import { Chevron } from "../chevron.tsx";
import { Icon } from "../icons/icons.tsx";
import { LoadingSpinner } from "../loading-spinner/loading-spinner.tsx";
import type { SelectFieldProps, SelectOption } from "./select-field.tsx";

/** The selection and its accessible state stay the same when the popup includes a search. */
export function SelectTrigger(props: SelectFieldProps & { value: string }) {
  const { id, triggerRef, label, loading, describedBy, appearance } = props;
  const option = props.options.find((item) => item.value === props.value);
  const Trigger = props.searchable ? Combobox.Trigger : Select.Trigger;
  const Value = props.searchable ? "span" : Select.Value;
  const Indicator = props.searchable ? "span" : Select.Icon;

  return (
    <>
      <Trigger
        id={id}
        ref={triggerRef}
        className={
          appearance === "inline"
            ? "select-trigger select-trigger-inline"
            : "select-trigger"
        }
        aria-label={label}
        aria-required={props.required || undefined}
        aria-invalid={props.invalid || undefined}
        aria-describedby={describedBy}
        aria-busy={loading || undefined}
        onBlur={props.onBlur}
      >
        <Value
          className="select-value text-ellipsis"
          data-placeholder={!option || undefined}
        >
          {selectedValue(option, props.placeholder)}
        </Value>
        <Indicator className="select-icon">
          {loading ? (
            <LoadingSpinner className="select-loading-spinner" />
          ) : (
            <Chevron />
          )}
        </Indicator>
      </Trigger>
      {loading && (
        <span className="visually-hidden" role="status">
          {props.loadingLabel ?? `Loading ${label.toLowerCase()}`}
        </span>
      )}
    </>
  );
}

function selectedValue(option: SelectOption | undefined, placeholder?: string) {
  const description = option?.showDescriptionInValue && option.description;

  return (
    option?.valueContent ?? (
      <span className="select-value-content">
        {option?.icon && (
          <Icon name={option.icon} size={10} className="select-worker-icon" />
        )}
        <span
          className="select-value-text"
          data-has-description={description ? "true" : undefined}
        >
          <span className="select-value-label text-ellipsis">
            {option?.label ?? placeholder}
          </span>
          {description && (
            <span className="select-value-description text-ellipsis">
              {description}
            </span>
          )}
        </span>
      </span>
    )
  );
}
