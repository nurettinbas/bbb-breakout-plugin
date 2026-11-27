import type { BreakoutPlan, PlanPerson, PlanRoom } from './types';

export const MAX_ROOMS = 20;
export const MAX_PEOPLE_PER_ROOM = 100;
export const DEFAULT_DURATION = 15;
export const MAX_DURATION = 999;

function bool(value: unknown): boolean {
  return value === true;
}

function str(value: unknown, max = 200): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
}

function person(raw: unknown): PlanPerson | null {
  if (typeof raw === 'string') {
    const key = str(raw, 300);
    return key ? { key, name: '', extIds: [key] } : null;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  const key = str(source.key, 300);
  if (!key) return null;
  const extIds: string[] = [];
  const list = Array.isArray(source.ext_ids) ? source.ext_ids : [];
  for (const item of [key, ...list]) {
    const id = str(item, 300);
    if (id && !extIds.includes(id)) extIds.push(id);
  }
  return { key, name: str(source.name), extIds };
}

/**
 * Validates the JSON body returned by the LMS plan endpoint.
 * Unknown fields are ignored. Throws when the body is not a plan.
 */
export function parsePlan(body: unknown): BreakoutPlan {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error('invalid_plan');
  }
  const source = body as Record<string, unknown>;
  if (!Array.isArray(source.rooms)) throw new Error('invalid_plan');
  const rooms: PlanRoom[] = [];
  const seen = new Set<string>();
  for (const rawRoom of source.rooms) {
    if (rooms.length >= MAX_ROOMS) break;
    if (!rawRoom || typeof rawRoom !== 'object' || Array.isArray(rawRoom)) continue;
    const roomSource = rawRoom as Record<string, unknown>;
    const name = str(roomSource.name, 80);
    if (!name) continue;
    const people: PlanPerson[] = [];
    for (const rawPerson of Array.isArray(roomSource.people) ? roomSource.people : []) {
      if (people.length >= MAX_PEOPLE_PER_ROOM) break;
      const p = person(rawPerson);
      if (!p || seen.has(p.key)) continue;
      seen.add(p.key);
      people.push(p);
    }
    rooms.push({ name, people });
  }
  const minutes = source.duration_minutes;
  const durationMinutes = typeof minutes === 'number' && Number.isInteger(minutes)
    && minutes >= 1 && minutes <= MAX_DURATION ? minutes : null;
  return {
    rooms,
    durationMinutes,
    freeJoin: bool(source.free_join),
    captureSlides: bool(source.capture_slides),
    captureNotes: bool(source.capture_notes),
    sendInviteToModerators: bool(source.send_invite_to_moderators),
    inheritLockSettings: bool(source.inherit_lock_settings),
    recordBreakouts: bool(source.record_breakouts),
  };
}

export function effectiveDuration(plan: BreakoutPlan): number {
  return plan.durationMinutes ?? DEFAULT_DURATION;
}
