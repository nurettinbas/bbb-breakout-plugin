import type { BreakoutCreateVariables, BreakoutPlan, MatchedRoom } from './types';

export const DEFAULT_DURATION = 15;

/** Same shape the BBB 3.0 client uses (`<room_name>_<type>`), safe for file names. */
export function captureFilename(roomName: string, kind: string, used: Set<string>): string {
  const base = `${roomName}_${kind}`
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9_\-()]/g, '')
    .slice(0, 100) || `Room_${kind}`;
  let name = base;
  let n = 2;
  while (used.has(name)) {
    name = `${base}(${n})`;
    n += 1;
  }
  used.add(name);
  return name;
}

export interface PayloadOptions {
  /** Send `inheritLockSettings` (BBB 3.0.x builds from mid-2026 on). */
  withInheritLock: boolean;
  /** Send `allPages` / `presId` per room (what the official 3.0 client sends). */
  withPresentationFields: boolean;
  /** Defaults to true: rooms are always recordable. Auto vs manual start comes from the meeting's
   * autoStartRecording, which Corpitall sets from "Alt odalar kayıt alınsın". */
  record?: boolean;
}

/** Builds the exact variables for the `breakoutRoomCreate` mutation. */
export function buildVariables(
  plan: BreakoutPlan,
  matched: MatchedRoom[],
  options: PayloadOptions,
): BreakoutCreateVariables {
  const notesUsed = new Set<string>();
  const slidesUsed = new Set<string>();
  const rooms = matched.map((room, index) => {
    const entry: BreakoutCreateVariables['rooms'][number] = {
      name: room.name,
      sequence: index + 1,
      shortName: room.name,
      isDefaultName: false,
      freeJoin: plan.freeJoin,
      captureNotesFilename: captureFilename(room.name, 'Notes', notesUsed),
      captureSlidesFilename: captureFilename(room.name, 'Whiteboard', slidesUsed),
      users: [...room.userIds],
    };
    if (options.withPresentationFields) {
      // Empty presId = BBB uses the current presentation, like the default client choice.
      entry.allPages = false;
      entry.presId = '';
    }
    return entry;
  });
  const variables: BreakoutCreateVariables = {
    record: options.record ?? true,
    captureNotes: plan.captureNotes,
    captureSlides: plan.captureSlides,
    durationInMinutes: plan.durationMinutes ?? DEFAULT_DURATION,
    sendInviteToModerators: plan.sendInviteToModerators,
    rooms,
  };
  if (options.withInheritLock) variables.inheritLockSettings = plan.inheritLockSettings;
  return variables;
}

export const BREAKOUT_CREATE_MUTATION = `
  mutation BreakoutRoomCreate(
    $record: Boolean!,
    $captureNotes: Boolean!,
    $captureSlides: Boolean!,
    $durationInMinutes: Int!,
    $sendInviteToModerators: Boolean!,
    $inheritLockSettings: Boolean!,
    $rooms: [BreakoutRoom]!,
  ) {
    breakoutRoomCreate(
      record: $record,
      captureNotes: $captureNotes,
      captureSlides: $captureSlides,
      durationInMinutes: $durationInMinutes,
      sendInviteToModerators: $sendInviteToModerators,
      inheritLockSettings: $inheritLockSettings,
      rooms: $rooms,
    )
  }
`;

/** For older BBB 3.0.x servers whose schema has no `inheritLockSettings`. */
export const BREAKOUT_CREATE_MUTATION_LEGACY = `
  mutation BreakoutRoomCreateLegacy(
    $record: Boolean!,
    $captureNotes: Boolean!,
    $captureSlides: Boolean!,
    $durationInMinutes: Int!,
    $sendInviteToModerators: Boolean!,
    $rooms: [BreakoutRoom]!,
  ) {
    breakoutRoomCreate(
      record: $record,
      captureNotes: $captureNotes,
      captureSlides: $captureSlides,
      durationInMinutes: $durationInMinutes,
      sendInviteToModerators: $sendInviteToModerators,
      rooms: $rooms,
    )
  }
`;

/** Attempt order. The next one is tried only when the server rejects the previous one. */
export const PAYLOAD_ATTEMPTS: PayloadOptions[] = [
  { withInheritLock: true, withPresentationFields: true },
  { withInheritLock: true, withPresentationFields: false },
  { withInheritLock: false, withPresentationFields: true },
  { withInheritLock: false, withPresentationFields: false },
];
