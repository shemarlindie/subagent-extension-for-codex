import { CopyableCode } from "./copyable-code.tsx";

type CommandLineProps = {
  label: string;
  command: string;
};

/** A complete value to copy, with a compact action and whole-value selection. */
export function CommandLine({ label, command }: CommandLineProps) {
  return (
    <div className="command-line">
      <span className="command-label">{label}</span>
      <CopyableCode text={command} copyLabel={`Copy ${label.toLowerCase()}`} />
    </div>
  );
}
