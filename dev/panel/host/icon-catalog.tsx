import {
  Icon,
  ICONS,
  type IconName,
} from "../../../src/panel/shared/components/icons/icons.tsx";

const iconNames = Object.keys(ICONS) as IconName[];

/** Every panel icon with its name, for the inspector. */
export function IconCatalog() {
  return (
    <>
      <div className="inspector-section-header">
        <strong>Panel icons</strong>
        <span>{iconNames.length}</span>
      </div>
      <ul className="icon-catalog" aria-label="Panel icon catalog">
        {iconNames.map((name) => (
          <li key={name} className="icon-catalog-item">
            <Icon name={name} size={18} />
            <code>{name}</code>
          </li>
        ))}
      </ul>
    </>
  );
}
