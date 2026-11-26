/** One person in a Corpitall room plan, as returned by the Corpitall plugin endpoint. */
export interface PlanPerson {
  /** Corpitall key: user id, speed-network participant id, or `ext:<email>`. */
  key: string;
  /** Display name, used as a fallback when no BBB extId matches. May be empty. */
  name: string;
  /** Every BBB extId (join `userID`) this person may have joined with. */
  extIds: string[];
}

export interface PlanRoom {
  name: string;
  people: PlanPerson[];
}

export interface BreakoutPlan {
  rooms: PlanRoom[];
  /** Whole minutes, or null when Corpitall has no saved duration. */
  durationMinutes: number | null;
  freeJoin: boolean;
  captureSlides: boolean;
  captureNotes: boolean;
  sendInviteToModerators: boolean;
  inheritLockSettings: boolean;
  /** Corpitall "Alt odalar kayıt alınsın". */
  recordBreakouts: boolean;
}

/** Minimal view of a BBB user (from pluginApi.useUsersBasicInfo). */
export interface MeetingUser {
  userId: string;
  extId: string;
  name: string;
  bot?: boolean;
}

export interface MatchedRoom {
  name: string;
  userIds: string[];
  /** Planned people that are not in the meeting right now. */
  missing: PlanPerson[];
  /** Matched by display name rather than by extId. */
  matchedByName: string[];
}

/** Variables of the BBB 3.0 `breakoutRoomCreate` GraphQL mutation. */
export interface BreakoutRoomInput {
  name: string;
  sequence: number;
  shortName: string;
  isDefaultName: boolean;
  freeJoin: boolean;
  captureNotesFilename: string;
  captureSlidesFilename: string;
  users: string[];
  allPages?: boolean;
  presId?: string;
}

export interface BreakoutCreateVariables {
  record: boolean;
  captureNotes: boolean;
  captureSlides: boolean;
  durationInMinutes: number;
  sendInviteToModerators: boolean;
  inheritLockSettings?: boolean;
  rooms: BreakoutRoomInput[];
}
