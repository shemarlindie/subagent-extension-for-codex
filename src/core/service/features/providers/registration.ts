import type { Store } from "../tasks/storage/store.ts";
import type { Provider } from "./types.ts";

export interface ProviderRegistration {
  id: string;
  create: (store: Store, data: string) => Provider;
}
