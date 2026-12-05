import { CopyButton } from "../copy-button/copy-button.tsx";

type CopyableCodeProps = {
  text: string;
  copyLabel: string;
};

export function CopyableCode({ text, copyLabel }: CopyableCodeProps) {
  return (
    <div className="command-value">
      <code className="command">{text}</code>
      <CopyButton text={text} label={copyLabel} iconOnly />
    </div>
  );
}
