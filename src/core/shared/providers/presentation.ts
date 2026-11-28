import { approvalLabels, type TaskView } from "../tasks/model.ts";
import { providerDefinitions } from "./registry.ts";

export const providerTaskFacts = (task: TaskView) =>
  providerDefinitions()
    .find((definition) => definition.id === task.provider)
    ?.taskFacts?.(task) ?? {
    "Approval mode": approvalLabels[task.approval_mode ?? "ask_user"],
  };
