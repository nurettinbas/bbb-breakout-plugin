import type { MatchedRoom, MeetingUser, PlanRoom } from './types';

/** Lowercase, Turkish-aware, accents and extra spaces removed. */
export function normalizeName(value: string): string {
  return String(value || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9@.\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Maps planned Corpitall people to BBB internal user ids.
 * 1) exact extId match (the `userID` Corpitall sends on join),
 * 2) otherwise a unique, exact display-name match among users not matched yet.
 * Each BBB user ends up in at most one room.
 */
export function matchRooms(rooms: PlanRoom[], users: MeetingUser[]): MatchedRoom[] {
  const humans = users.filter((user) => user && user.userId && !user.bot);
  const byExtId = new Map<string, MeetingUser>();
  for (const user of humans) {
    const ext = String(user.extId || '').trim();
    if (ext && !byExtId.has(ext)) byExtId.set(ext, user);
    const lower = ext.toLowerCase();
    if (lower && !byExtId.has(lower)) byExtId.set(lower, user);
  }
  const used = new Set<string>();
  const result: MatchedRoom[] = rooms.map((room) => ({
    name: room.name, userIds: [], missing: [], matchedByName: [],
  }));
  const pending: { roomIndex: number; person: PlanRoom['people'][number] }[] = [];

  rooms.forEach((room, roomIndex) => {
    for (const person of room.people) {
      let found: MeetingUser | undefined;
      for (const ext of person.extIds) {
        const candidate = byExtId.get(ext) || byExtId.get(ext.toLowerCase());
        if (candidate && !used.has(candidate.userId)) { found = candidate; break; }
      }
      if (found) {
        used.add(found.userId);
        result[roomIndex].userIds.push(found.userId);
      } else {
        pending.push({ roomIndex, person });
      }
    }
  });

  for (const { roomIndex, person } of pending) {
    const wanted = normalizeName(person.name);
    const candidates = wanted
      ? humans.filter((user) => !used.has(user.userId) && normalizeName(user.name) === wanted)
      : [];
    if (candidates.length === 1) {
      used.add(candidates[0].userId);
      result[roomIndex].userIds.push(candidates[0].userId);
      result[roomIndex].matchedByName.push(candidates[0].name);
    } else {
      result[roomIndex].missing.push(person);
    }
  }
  return result;
}
