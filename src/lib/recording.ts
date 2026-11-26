/** Rows of the BBB 3.0 `meeting` view with its recording relations. */
export interface MeetingRecordingRow {
  isBreakout?: boolean;
  recordingPolicies?: { record?: boolean; autoStartRecording?: boolean; allowStartStopRecording?: boolean } | null;
  recording?: { isRecording?: boolean; startedAt?: string | null; previousRecordedTimeInSeconds?: number | null } | null;
}

/**
 * Corpitall turns BBB autoStartRecording off so breakout rooms get a manual record button
 * (breakouts copy the parent's recording policy). The main room used to auto-record, so the
 * plugin starts it once: only in the main room, only for a moderator, only if it was never recorded.
 */
export function shouldStartMainRecording(
  meeting: MeetingRecordingRow | null | undefined,
  opts: { mainAutoRecord: boolean; isModerator: boolean; alreadyTried: boolean },
): boolean {
  if (!opts.mainAutoRecord || !opts.isModerator || opts.alreadyTried || !meeting) return false;
  if (meeting.isBreakout) return false;
  const policies = meeting.recordingPolicies;
  if (!policies || policies.record !== true || policies.allowStartStopRecording !== true) return false;
  if (policies.autoStartRecording === true) return false;
  const rec = meeting.recording;
  if (rec?.isRecording) return false;
  if (rec?.startedAt) return false;
  if ((rec?.previousRecordedTimeInSeconds || 0) > 0) return false;
  return true;
}
