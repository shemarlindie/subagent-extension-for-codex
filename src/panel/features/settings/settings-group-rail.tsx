import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";

interface SettingsGroupRailProps {
  label: string;
  sections: { id: string; title: string }[];
  value: string;
  onValueChange: (section: string) => void;
}

/** Picks a section within a group when narrow tabs show the group as one tab. */
export function SettingsGroupRail({
  label,
  sections,
  value,
  onValueChange,
}: SettingsGroupRailProps) {
  return (
    <ToggleGroup
      className="settings-group-rail"
      orientation="vertical"
      aria-label={label}
      value={[value]}
      onValueChange={(next) => next[0] && onValueChange(next[0])}
    >
      {sections.map((section) => (
        <Toggle
          key={section.id}
          value={section.id}
          className="settings-group-rail-option"
        >
          {section.title}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}
