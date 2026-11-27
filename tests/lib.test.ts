import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePlan, effectiveDuration } from '../src/lib/plan.ts';
import { matchRooms, normalizeName } from '../src/lib/matching.ts';
import { buildVariables, captureFilename, PAYLOAD_ATTEMPTS } from '../src/lib/payload.ts';
import { readJoinData, safePlanUrl } from '../src/lib/token.ts';

const body = {
  rooms: [
    { name: 'Oda 1', people: [{ key: 'u1', name: 'Ayşe Yılmaz', ext_ids: [] }, { key: 'ext:a@b.com', name: 'Dış Kişi' }] },
    { name: 'Oda 2', people: [{ key: 'p9', name: 'Mehmet Öz', ext_ids: ['u9'] }] },
    { name: 'Oda 3', people: [] },
  ],
  duration_minutes: 20,
  free_join: true,
  capture_slides: false,
  capture_notes: true,
  send_invite_to_moderators: true,
  inherit_lock_settings: false,
};

test('parsePlan keeps rooms, duration and flags', () => {
  const plan = parsePlan(body);
  assert.equal(plan.rooms.length, 3);
  assert.equal(plan.durationMinutes, 20);
  assert.equal(effectiveDuration(plan), 20);
  assert.equal(plan.freeJoin, true);
  assert.equal(plan.captureNotes, true);
  assert.equal(plan.captureSlides, false);
  assert.deepEqual(plan.rooms[1].people[0].extIds, ['p9', 'u9']);
});

test('parsePlan defaults duration to 15 and rejects garbage', () => {
  const plan = parsePlan({ rooms: [{ name: 'A', people: ['x'] }], duration_minutes: '20' });
  assert.equal(plan.durationMinutes, null);
  assert.equal(effectiveDuration(plan), 15);
  assert.throws(() => parsePlan(null));
  assert.throws(() => parsePlan({ rooms: 'x' }));
});

test('matchRooms uses extId first, then a unique name', () => {
  const plan = parsePlan(body);
  const users = [
    { userId: 'w_1', extId: 'u1', name: 'Someone' },
    { userId: 'w_2', extId: 'w_2', name: 'dis kisi' },
    { userId: 'w_9', extId: 'u9', name: 'Mehmet' },
    { userId: 'w_bot', extId: 'bot', name: 'Bot', bot: true },
  ];
  const matched = matchRooms(plan.rooms, users);
  assert.deepEqual(matched[0].userIds, ['w_1', 'w_2']);
  assert.deepEqual(matched[0].matchedByName, ['dis kisi']);
  assert.deepEqual(matched[1].userIds, ['w_9']);
  assert.deepEqual(matched[2].userIds, []);
});

test('ambiguous names are not guessed', () => {
  const plan = parsePlan({ rooms: [{ name: 'A', people: [{ key: 'ext:x@y.z', name: 'Ali Can' }] }] });
  const matched = matchRooms(plan.rooms, [
    { userId: 'a', extId: 'a', name: 'Ali Can' },
    { userId: 'b', extId: 'b', name: 'ali can' },
  ]);
  assert.deepEqual(matched[0].userIds, []);
  assert.equal(matched[0].missing.length, 1);
});

test('normalizeName handles Turkish letters', () => {
  assert.equal(normalizeName('  İLKER  Şahin '), normalizeName('ilker sahin'));
  assert.equal(normalizeName('IŞIK'), 'isik');
});

test('buildVariables matches the BBB 3.0 breakoutRoomCreate shape', () => {
  const plan = parsePlan(body);
  const matched = matchRooms(plan.rooms, [{ userId: 'w_1', extId: 'u1', name: 'x' }]);
  const full = buildVariables(plan, matched, PAYLOAD_ATTEMPTS[0]);
  assert.equal(full.durationInMinutes, 20);
  assert.equal(full.captureNotes, true);
  assert.equal(full.sendInviteToModerators, true);
  assert.equal(full.inheritLockSettings, false);
  assert.equal(full.record, true);
  assert.equal(buildVariables({ ...plan, recordBreakouts: true }, matched, PAYLOAD_ATTEMPTS[3]).record, true);
  assert.equal(parsePlan({ ...body, record_breakouts: true }).recordBreakouts, true);
  assert.equal(plan.recordBreakouts, false);
  assert.equal(full.rooms.length, 3);
  assert.deepEqual(Object.keys(full.rooms[0]).sort(), [
    'allPages', 'captureNotesFilename', 'captureSlidesFilename', 'freeJoin', 'isDefaultName',
    'name', 'presId', 'sequence', 'shortName', 'users',
  ]);
  assert.equal(full.rooms[0].freeJoin, true);
  assert.equal(full.rooms[2].sequence, 3);
  assert.deepEqual(full.rooms[0].users, ['w_1']);
  const legacy = buildVariables(plan, matched, PAYLOAD_ATTEMPTS[3]);
  assert.equal('inheritLockSettings' in legacy, false);
  assert.equal('presId' in legacy.rooms[0], false);
});

test('capture filenames are unique and file-safe', () => {
  const used = new Set<string>();
  assert.equal(captureFilename('Oda 1', 'Notes', used), 'Oda_1_Notes');
  assert.equal(captureFilename('Oda 1', 'Notes', used), 'Oda_1_Notes(2)');
  assert.equal(captureFilename('Şube/Ç', 'Notes', new Set()), 'SubeC_Notes');
});

test('readJoinData accepts prefixed and plain parameter names', () => {
  assert.deepEqual(readJoinData([
    { parameter: 'userdata-breakout_plan_token', value: ' t ' },
    { parameter: 'breakout_plan_url', value: 'https://api.example.com/x' },
  ]), { token: 't', url: 'https://api.example.com/x', mainAutoRecord: false });
  assert.deepEqual(readJoinData(null), { token: '', url: '', mainAutoRecord: false });
});

test('safePlanUrl only allows https (or localhost)', () => {
  assert.equal(safePlanUrl('http://evil.example/x', 'https://api.example.com/p'), 'https://api.example.com/p');
  assert.equal(safePlanUrl('http://localhost:8000/p', ''), 'http://localhost:8000/p');
  assert.equal(safePlanUrl('javascript:alert(1)', 'nope'), '');
});

test('parsePlan caps rooms and people per room', () => {
  const rooms = Array.from({ length: 25 }, (_, i) => ({
    name: `R${i + 1}`,
    people: Array.from({ length: 120 }, (_, j) => `u${i}-${j}`),
  }));
  const plan = parsePlan({ rooms });
  assert.equal(plan.rooms.length, 20);
  assert.equal(plan.rooms[0].people.length, 100);
});

import { breakoutState, formatRemaining } from '../src/lib/breakouts.ts';

test('breakoutState sees active rooms and remaining time', () => {
  const now = Date.parse('2026-11-23T14:20:00Z');
  const state = breakoutState([
    { breakoutRoomMeetingId: 'b2', name: 'Oda 2', sequence: 2, durationInSeconds: 1200, startedAt: '2026-11-23T14:19:00Z', endedAt: null },
    { breakoutRoomMeetingId: 'b1', name: 'Oda 1', sequence: 1, durationInSeconds: 1200, startedAt: '2026-11-23T14:19:00Z', endedAt: null },
  ], null, now);
  assert.equal(state.running, true);
  assert.deepEqual(state.rooms.map((r) => r.name), ['Oda 1', 'Oda 2']);
  assert.equal(state.remainingSeconds, 1140);
  assert.equal(formatRemaining(1140), '19:00');
  assert.equal(formatRemaining(3725), '1:02:05');
});

test('ended rooms do not count as running', () => {
  const state = breakoutState([{ breakoutRoomMeetingId: 'b1', name: 'x', endedAt: '2026-11-23T14:00:00Z' }], null);
  assert.equal(state.running, false);
  assert.equal(state.remainingSeconds, null);
  assert.equal(breakoutState(undefined, undefined).running, false);
});

test('bare timestamps are read as UTC', () => {
  const now = Date.parse('2026-11-23T14:20:00Z');
  const state = breakoutState([{ breakoutRoomMeetingId: 'b1', name: 'x', durationInSeconds: 600, startedAt: '2026-11-23 14:15:00.123' }], null, now);
  assert.equal(state.remainingSeconds, 300);
});

import { shouldStartMainRecording } from '../src/lib/recording.ts';
import { readJoinData as readJoin2 } from '../src/lib/token.ts';

test('main room recording is started once, only in the main room by a moderator', () => {
  const meeting = { isBreakout: false, recordingPolicies: { record: true, autoStartRecording: false, allowStartStopRecording: true }, recording: { isRecording: false, startedAt: null, previousRecordedTimeInSeconds: 0 } };
  const ok = { mainAutoRecord: true, isModerator: true, alreadyTried: false };
  assert.equal(shouldStartMainRecording(meeting, ok), true);
  assert.equal(shouldStartMainRecording({ ...meeting, isBreakout: true }, ok), false);
  assert.equal(shouldStartMainRecording(meeting, { ...ok, isModerator: false }), false);
  assert.equal(shouldStartMainRecording(meeting, { ...ok, mainAutoRecord: false }), false);
  assert.equal(shouldStartMainRecording(meeting, { ...ok, alreadyTried: true }), false);
  assert.equal(shouldStartMainRecording({ ...meeting, recording: { isRecording: true } }, ok), false);
  assert.equal(shouldStartMainRecording({ ...meeting, recording: { previousRecordedTimeInSeconds: 30 } }, ok), false);
  assert.equal(shouldStartMainRecording({ ...meeting, recordingPolicies: { record: true, allowStartStopRecording: false } }, ok), false);
  assert.equal(readJoin2([{ parameter: 'userdata-breakout_main_autorecord', value: 'true' }]).mainAutoRecord, true);
  assert.equal(readJoin2([]).mainAutoRecord, false);
});

import { pickMessages, format, translator, directionOf } from '../src/i18n/index.ts';
import { LOCALES, tr } from '../src/i18n/locales.ts';

test('pickMessages follows the BBB locale with sensible fallbacks', () => {
  assert.equal(pickMessages('tr'), LOCALES.tr);
  assert.equal(pickMessages('en-US'), LOCALES.en);
  assert.equal(pickMessages('pt_BR', 'en'), LOCALES.en);
  assert.equal(pickMessages('de_DE', 'en'), LOCALES.de);
  assert.equal(pickMessages(undefined, undefined), LOCALES.en);
});

test('format fills placeholders and keeps unknown ones', () => {
  assert.equal(format('Planda {count} oda var; en fazla {limit}.', { count: 20, limit: 16 }), 'Planda 20 oda var; en fazla 16.');
  assert.equal(format('Kalan {remaining}', {}), 'Kalan {remaining}');
  assert.equal(translator(LOCALES.en)('peopleInRoom', { count: 3 }), '3 people');
});

test('every language has every key and the same placeholders as Turkish', () => {
  const placeholders = (text: string) => (text.match(/\{\w+\}/g) || []).sort().join(',');
  for (const [code, messages] of Object.entries(LOCALES)) {
    for (const key of Object.keys(tr) as (keyof typeof tr)[]) {
      assert.ok(messages[key], `${code}.${key} missing`);
      assert.equal(placeholders(messages[key]), placeholders(tr[key]), `${code}.${key} placeholders`);
    }
  }
});

test('directionOf marks Arabic as right-to-left', () => {
  assert.equal(directionOf('ar'), 'rtl');
  assert.equal(directionOf('tr'), 'ltr');
});
