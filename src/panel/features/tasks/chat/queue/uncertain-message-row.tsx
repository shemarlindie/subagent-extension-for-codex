import { parentHost } from "../../../../app/parent-host.ts";
import { Button } from "../../../../shared/components/button/button.tsx";
import { QueueMessageText } from "./queue-message-text.tsx";

type UncertainMessageRowProps = {
  text: string;
  busy: boolean;
  resolve?: (resend: boolean) => void;
};

export function UncertainMessageRow({
  text,
  busy,
  resolve,
}: UncertainMessageRowProps) {
  return (
    <div className="chat-queue-delivery">
      <QueueMessageText text={text} />
      <span className="chat-queue-warning">
        {parentHost.name} may already have received this message
      </span>
      {resolve && (
        <div className="chat-queue-controls">
          <Button
            variant="text"
            underline
            disabled={busy}
            onClick={() => resolve(true)}
          >
            Send again
          </Button>
          <Button
            variant="text"
            underline
            disabled={busy}
            onClick={() => resolve(false)}
          >
            Don’t resend
          </Button>
        </div>
      )}
    </div>
  );
}
