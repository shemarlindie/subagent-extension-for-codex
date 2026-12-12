import { useState } from "react";

import type { Project } from "../../projects/types.ts";
import { checkoutOptions, type CheckoutExpansion } from "./checkout-options.ts";

/** Keep the checkout menu's expanded project across renders. */
export function useCheckoutOptions(projects: Project[], selected: string) {
  const [manual, setManual] = useState<CheckoutExpansion>();

  return checkoutOptions(projects, selected, manual, setManual);
}
