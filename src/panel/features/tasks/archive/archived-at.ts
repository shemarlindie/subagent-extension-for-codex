import {
  formatUserDateTime,
  type UserDateTimePreferences,
} from "../../../shared/utils/user-date-time.ts";

/** When a task was archived, as archive rows and the archived notice show it. */
export const formatArchivedAt = (
  at: string,
  preferences: UserDateTimePreferences,
) =>
  formatUserDateTime(at, preferences, {
    second: undefined,
    timeZoneName: undefined,
  });
