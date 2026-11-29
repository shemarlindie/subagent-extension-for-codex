import { createContext } from "react";

import { settingsSearch } from "./settings-search.ts";

export const SettingsSearchContext = createContext(settingsSearch(""));
