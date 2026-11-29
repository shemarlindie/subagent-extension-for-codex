import { Toast } from "@base-ui/react/toast";

import { useSnapshot } from "./state/controller-context.tsx";
import { taskArrivalTarget } from "./state/task-arrivals.ts";
import { TaskArrivalNotification } from "./task-arrival-notification.tsx";

export function TaskArrivalToast() {
  const arrival = useSnapshot(taskArrivalTarget);

  return arrival ? (
    <Toast.Provider timeout={0} limit={1}>
      <TaskArrivalNotification taskId={arrival.id} title={arrival.title} />
    </Toast.Provider>
  ) : null;
}
