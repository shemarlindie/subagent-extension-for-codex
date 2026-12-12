import { providerMetadata } from "../../../core/shared/providers/metadata.ts";
import { useSnapshot } from "../../app/state/controller-context.tsx";
import { Notice } from "../../shared/components/notice/notice.tsx";
import { SignInExpiryNotice } from "./sign-in-expiry-notice.tsx";

/**
 * Says which workers can't start tasks and how to fix it, such as a missing
 * Claude Code CLI, and warns when a worker's sign-in ends soon.
 */
export function WorkerReadinessNotice() {
  const workers = useSnapshot((state) => state.workers);

  const unready = workers.flatMap(({ readiness, ...worker }) =>
    readiness?.ready === false ? [{ ...worker, readiness }] : [],
  );

  return (
    <>
      {unready.length > 0 && (
        <div className="worker-readiness" role="alert">
          {unready.map((worker) => (
            <Notice
              key={worker.provider}
              tone="error"
              heading={
                <>
                  {providerMetadata(worker.provider, worker.metadata)
                    ?.displayName ?? worker.provider}{" "}
                  can't start tasks
                </>
              }
              message={worker.readiness.message}
            />
          ))}
        </div>
      )}
      {workers.map((worker) => (
        <SignInExpiryNotice key={worker.provider} worker={worker} />
      ))}
    </>
  );
}
