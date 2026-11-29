import { z } from "zod";

export const nativeApprovalPolicy = z.union([
  z.string(),
  z.object({
    granular: z.object({
      sandbox_approval: z.boolean(),
      rules: z.boolean(),
      skill_approval: z.boolean(),
      request_permissions: z.boolean(),
      mcp_elicitations: z.boolean(),
    }),
  }),
]);

/** Allow one-time rule decisions inside the sandbox. An approval cannot lift its restrictions. */
export const restrictedApprovals = {
  granular: {
    sandbox_approval: false,
    rules: true,
    skill_approval: true,
    request_permissions: false,
    mcp_elicitations: false,
  },
};
