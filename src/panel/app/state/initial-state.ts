import { panelSettingsDefaults } from "../../../core/shared/settings/settings-schema.ts";
import { DEFAULT_PAGE } from "../navigation/pages.ts";
import { CONNECTION } from "./connection.ts";
import type { Snapshot } from "./types.ts";

export function initialState(): Snapshot {
  return {
    page: DEFAULT_PAGE,
    browsing: false,
    tasks: [],
    workers: [],
    projectWorkers: {},
    workersLoaded: false,
    projects: [],
    projectsLoaded: false,
    events: [],
    activityCursor: 0,
    taskListLoading: true,
    revision: "HEAD",
    filter: null,
    search: "",
    readCompletedPages: { search: "" },
    tab: "chat",
    connected: false,
    scopeKnown: false,
    busy: false,
    connection: CONNECTION.connecting,
    updating: false,
    panelSettings: panelSettingsDefaults,
    error: "",
    loginRequired: false,
    formError: "",
    scopeVersion: 0,
    undoRevision: 0,
    host: {
      canSend: false,
      canShare: false,
      canExpand: false,
      canOpenFiles: false,
      displayMode: "inline",
    },
  };
}
