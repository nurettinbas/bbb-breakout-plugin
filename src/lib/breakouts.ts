/** Rows of the BBB 3.0 `breakoutRoom` GraphQL view (v_breakoutRoom) used by the plugin. */
export interface BreakoutRoomRow {
  breakoutRoomMeetingId?: string;
  name?: string;
  sequence?: number;
  durationInSeconds?: number;
  startedAt?: string | number | null;
  endedAt?: string | number | null;
}

export interface CommonPropertiesRow {
  durationInSeconds?: number;
  startedAt?: string | number | null;
}

export interface BreakoutState {
  running: boolean;
  rooms: { id: string; name: string }[];
  /** Seconds left, or null when unknown. */
  remainingSeconds: number | null;
}

function toMillis(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return value > 1e12 ? value : value * 1000;
  // Postgres timestamptz arrives with an offset; treat a bare timestamp as UTC, not browser-local.
  const text = /[zZ]|[+-]\d{2}:?\d{2}$/.test(value) ? value : `${value.replace(' ', 'T')}Z`;
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Active rooms are the ones without `endedAt`. Remaining time = startedAt + duration - now. */
export function breakoutState(
  rows: BreakoutRoomRow[] | null | undefined,
  common: CommonPropertiesRow[] | null | undefined,
  now: number = Date.now(),
): BreakoutState {
  const active = (rows || []).filter((row) => row && !row.endedAt && row.breakoutRoomMeetingId);
  const seen = new Set<string>();
  const rooms: { id: string; name: string }[] = [];
  for (const row of [...active].sort((a, b) => (a.sequence || 0) - (b.sequence || 0))) {
    const id = String(row.breakoutRoomMeetingId);
    if (seen.has(id)) continue;
    seen.add(id);
    rooms.push({ id, name: String(row.name || '') });
  }
  let remainingSeconds: number | null = null;
  const source = active[0] || (common && common[0]) || null;
  if (rooms.length && source) {
    const started = toMillis(source.startedAt);
    const duration = typeof source.durationInSeconds === 'number' ? source.durationInSeconds : null;
    if (started !== null && duration !== null) {
      remainingSeconds = Math.max(0, Math.round((started + duration * 1000 - now) / 1000));
    }
  }
  return { running: rooms.length > 0, rooms, remainingSeconds };
}

export function formatRemaining(seconds: number | null): string {
  if (seconds === null) return '';
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}
