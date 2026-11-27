import * as React from 'react';
import * as ReactDOM from 'react-dom/client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActionButtonDropdownOption,
  BbbPluginSdk,
  FloatingWindow,
  IntlLocaleUiDataNames,
  NotificationTypeUiCommand,
  PluginApi,
  pluginLogger,
} from 'bigbluebutton-html-plugin-sdk';

import type { BreakoutPlan, MeetingUser } from '../../lib/types';
import { effectiveDuration, parsePlan } from '../../lib/plan';
import { matchRooms } from '../../lib/matching';
import {
  BREAKOUT_CREATE_MUTATION,
  BREAKOUT_CREATE_MUTATION_LEGACY,
  PAYLOAD_ATTEMPTS,
  buildVariables,
} from '../../lib/payload';
import { MetadataRow, readJoinData, safePlanUrl } from '../../lib/token';
import {
  BreakoutRoomRow, CommonPropertiesRow, breakoutState, formatRemaining,
} from '../../lib/breakouts';
import { MeetingRecordingRow, shouldStartMainRecording } from '../../lib/recording';
import { Panel } from './panel';
import { directionOf, pickMessages, translator, type MessageKey } from '../../i18n';
import type { BreakoutPlannerProps, PlannerStatus } from './types';

/** BBB default for public.app.breakouts.breakoutRoomLimit. */
const ROOM_LIMIT = 16;
/** How long to wait for the rooms to show up in BBB after the mutation was sent. */
const START_TIMEOUT_MS = 15000;
/** Delay before the window closes itself after a confirmed start. */
const AUTO_CLOSE_MS = 1500;

const USER_METADATA_SUBSCRIPTION = `subscription BbbBreakoutPluginUserMetadata {
  user_metadata { parameter value }
}`;

// BBB 3.0 view v_breakoutRoom (graphql name "breakoutRoom"). Its key column is breakoutRoomMeetingId;
// there is no "breakoutRoomId" column, and asking for one makes the whole subscription fail.
const BREAKOUT_ROOMS_SUBSCRIPTION = `subscription BbbBreakoutPluginRooms {
  breakoutRoom { breakoutRoomMeetingId name sequence durationInSeconds startedAt endedAt }
}`;

// Parent meeting breakout policies; "record" is the create parameter breakoutRoomsRecord.
const BREAKOUT_POLICIES_SUBSCRIPTION = `subscription BbbBreakoutPluginPolicies {
  meeting_breakoutPolicies { record }
}`;

// Main-room recording state; see lib/recording.ts.
const MEETING_RECORDING_SUBSCRIPTION = `subscription BbbBreakoutPluginRecording {
  meeting {
    isBreakout
    recordingPolicies { record autoStartRecording allowStartStopRecording }
    recording { isRecording startedAt previousRecordedTimeInSeconds }
  }
}`;

const RECORDING_SET_STATUS_MUTATION = `mutation BbbBreakoutPluginRecordingStart($recording: Boolean!) {
  meetingRecordingSetStatus(recording: $recording)
}`;

// Meeting-level breakout properties; used for the remaining time when room rows lack it.
const BREAKOUT_COMMON_SUBSCRIPTION = `subscription BbbBreakoutPluginCommon {
  breakoutRoom_commonProperties { durationInSeconds startedAt }
}`;

interface MutationResult {
  called?: boolean;
  loading?: boolean;
  data?: object;
  error?: object;
}

/** Fetch failure that carries a translatable message key. */
class PlanError extends Error {
  constructor(public readonly key: MessageKey) {
    super(key);
  }
}

function errorText(error: unknown): string {
  if (!error) return '';
  try {
    const value = error as { message?: string };
    return value.message || JSON.stringify(error);
  } catch {
    return String(error);
  }
}

function BreakoutPlanner({ pluginUuid: uuid }: BreakoutPlannerProps): React.ReactElement | null {
  BbbPluginSdk.initialize(uuid);
  const pluginApi: PluginApi = BbbPluginSdk.getPluginApi(uuid);

  // Follows the language the user picked in BBB; switches live when it changes.
  const localeData = pluginApi.useUiData?.(IntlLocaleUiDataNames.CURRENT_LOCALE, {
    locale: 'tr',
    fallbackLocale: 'en',
  });
  const locale = localeData?.locale;
  const fallbackLocale = localeData?.fallbackLocale;
  const t = useMemo(() => translator(pickMessages(locale, fallbackLocale)), [locale, fallbackLocale]);
  const dir = directionOf(locale);

  const currentUserResponse = pluginApi.useCurrentUser?.();
  const currentUser = currentUserResponse?.data;
  const isModerator = String(currentUser?.role || '').toUpperCase() === 'MODERATOR';

  const usersResponse = pluginApi.useUsersBasicInfo?.();
  const metadataResponse = pluginApi.useCustomSubscription?.<{ user_metadata: MetadataRow[] }>(
    USER_METADATA_SUBSCRIPTION,
  );
  const roomsResponse = pluginApi.useCustomSubscription?.<{ breakoutRoom: BreakoutRoomRow[] }>(
    BREAKOUT_ROOMS_SUBSCRIPTION,
  );
  const commonResponse = pluginApi.useCustomSubscription?.<{ breakoutRoom_commonProperties: CommonPropertiesRow[] }>(
    BREAKOUT_COMMON_SUBSCRIPTION,
  );
  const policiesResponse = pluginApi.useCustomSubscription?.<{ meeting_breakoutPolicies: { record?: boolean }[] }>(
    BREAKOUT_POLICIES_SUBSCRIPTION,
  );
  const recordingResponse = pluginApi.useCustomSubscription?.<{ meeting: MeetingRecordingRow[] }>(
    MEETING_RECORDING_SUBSCRIPTION,
  );
  const [triggerRecording, resultRecording] = pluginApi.useCustomMutation
    ? pluginApi.useCustomMutation(RECORDING_SET_STATUS_MUTATION)
    : [null, null];
  const recordingTriedRef = useRef(false);
  const [triggerFull, resultFull] = pluginApi.useCustomMutation
    ? pluginApi.useCustomMutation(BREAKOUT_CREATE_MUTATION)
    : [null, null];
  const [triggerLegacy, resultLegacy] = pluginApi.useCustomMutation
    ? pluginApi.useCustomMutation(BREAKOUT_CREATE_MUTATION_LEGACY)
    : [null, null];

  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<PlannerStatus>('idle');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [plan, setPlan] = useState<BreakoutPlan | null>(null);
  const attemptRef = useRef(-1);
  const pendingSinceRef = useRef(0);
  const rootRef = useRef<ReactDOM.Root | null>(null);
  const statusRef = useRef<PlannerStatus>('idle');
  const startTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  statusRef.current = status;

  const users: MeetingUser[] = useMemo(
    () => (usersResponse?.data?.user || []).map((user) => ({
      userId: user.userId, extId: user.extId, name: user.name, bot: user.bot,
    })),
    [usersResponse?.data],
  );
  const joinData = useMemo(
    () => readJoinData(metadataResponse?.data?.user_metadata),
    [metadataResponse?.data],
  );
  const roomsError = roomsResponse?.error;
  useEffect(() => {
    if (roomsError) pluginLogger.error('bbb-breakout-plugin: breakoutRoom subscription failed', roomsError);
  }, [roomsError]);
  const breakouts = useMemo(
    () => breakoutState(roomsResponse?.data?.breakoutRoom, commonResponse?.data?.breakoutRoom_commonProperties, now),
    [roomsResponse?.data, commonResponse?.data, now],
  );
  const breakoutsRunning = breakouts.running;

  const clearTimers = useCallback(() => {
    if (startTimerRef.current !== null) window.clearTimeout(startTimerRef.current);
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    startTimerRef.current = null;
    closeTimerRef.current = null;
  }, []);
  const matched = useMemo(() => (plan ? matchRooms(plan.rooms, users) : []), [plan, users]);

  const loadPlan = useCallback(async () => {
    setError('');
    setInfo('');
    if (!joinData.token) {
      setStatus('error');
      setError(t('noToken'));
      return;
    }
    const url = safePlanUrl(joinData.url, __DEFAULT_PLAN_URL__);
    if (!url) {
      setStatus('error');
      setError(t('fetchFailed'));
      return;
    }
    setStatus('loading');
    try {
      const response = await fetch(url, {
        method: 'POST',
        credentials: 'omit',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ token: joinData.token }),
      });
      if (response.status === 401) throw new PlanError('tokenExpired');
      if (response.status === 404) throw new PlanError('notFound');
      if (!response.ok) throw new PlanError('fetchFailed');
      const parsed = parsePlan(await response.json());
      setPlan(parsed);
      setStatus(parsed.rooms.length ? 'ready' : 'error');
      if (!parsed.rooms.length) setError(t('noRooms'));
    } catch (reason) {
      pluginLogger.error('bbb-breakout-plugin: plan fetch failed', reason);
      setPlan(null);
      setStatus('error');
      setError(t(reason instanceof PlanError ? reason.key : 'fetchFailed'));
    }
  }, [joinData.token, joinData.url, t]);

  const runAttempt = useCallback((index: number) => {
    if (!plan) return false;
    const options = PAYLOAD_ATTEMPTS[index];
    if (!options) return false;
    const trigger = options.withInheritLock ? triggerFull : triggerLegacy;
    if (!trigger) return false;
    attemptRef.current = index;
    pendingSinceRef.current = Date.now();
    const variables = buildVariables(plan, matched, options);
    pluginLogger.info('bbb-breakout-plugin: breakoutRoomCreate', { attempt: index, rooms: variables.rooms.length });
    trigger({ variables });
    return true;
  }, [plan, matched, triggerFull, triggerLegacy]);

  const start = useCallback(() => {
    if (!plan || !plan.rooms.length || breakoutsRunning) return;
    setError('');
    setInfo('');
    clearTimers();
    setStatus('starting');
    statusRef.current = 'starting';
    if (!runAttempt(0) && !runAttempt(2)) {
      setStatus('error');
      setError(t('mutationFailed'));
      return;
    }
    // No rooms within the window means BBB did not start them (or we cannot see them).
    startTimerRef.current = window.setTimeout(() => {
      startTimerRef.current = null;
      if (statusRef.current !== 'starting') return;
      attemptRef.current = -1;
      setStatus('error');
      setError(roomsResponse?.error
        ? t('startTimeoutUnverified', { seconds: START_TIMEOUT_MS / 1000 })
        : t('startTimeout', { seconds: START_TIMEOUT_MS / 1000 }));
    }, START_TIMEOUT_MS);
  }, [plan, breakoutsRunning, runAttempt, clearTimers, roomsResponse?.error, t]);

  // Handles the mutation result of the attempt in flight; falls back to the next payload shape on error.
  const handleResult = useCallback((result: MutationResult | null, isFull: boolean) => {
    const index = attemptRef.current;
    if (status !== 'starting' || index < 0 || !result || !result.called || result.loading) return;
    if (PAYLOAD_ATTEMPTS[index].withInheritLock !== isFull) return;
    if (result.error) {
      pluginLogger.warn('bbb-breakout-plugin: attempt rejected', { attempt: index, error: errorText(result.error) });
      let next = index + 1;
      while (next < PAYLOAD_ATTEMPTS.length && !runAttempt(next)) next += 1;
      if (next >= PAYLOAD_ATTEMPTS.length) {
        attemptRef.current = -1;
        clearTimers();
        setStatus('error');
        setError(`${t('mutationFailed')} ${errorText(result.error)}`.trim());
      }
      return;
    }
    if (result.data) {
      // Accepted by GraphQL; the start timer keeps running until the rooms actually appear.
      attemptRef.current = -1;
    }
  }, [status, runAttempt, clearTimers, t]);

  useEffect(() => { handleResult(resultFull as MutationResult | null, true); }, [resultFull]);
  useEffect(() => { handleResult(resultLegacy as MutationResult | null, false); }, [resultLegacy]);

  // Rooms showing up in BBB is the real confirmation.
  useEffect(() => {
    if (status === 'starting' && breakoutsRunning) {
      attemptRef.current = -1;
      clearTimers();
      setStatus('started');
      setError('');
      setInfo(t('started'));
      pluginApi.uiCommands?.notification?.send({
        message: t('started'),
        icon: 'rooms',
        type: NotificationTypeUiCommand.SUCCESS,
      });
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        setOpen(false);
        setStatus('idle');
        setInfo('');
      }, AUTO_CLOSE_MS);
    }
  }, [status, breakoutsRunning, clearTimers]);

  // Live countdown while the window is open and rooms are running.
  useEffect(() => {
    if (!open || !breakoutsRunning) return undefined;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [open, breakoutsRunning]);

  useEffect(() => clearTimers, [clearTimers]);

  // Main room keeps its automatic recording while breakout rooms get a manual record button.
  const meetingRow = recordingResponse?.data?.meeting?.[0];
  useEffect(() => {
    if (!triggerRecording) return;
    if (!shouldStartMainRecording(meetingRow, {
      mainAutoRecord: joinData.mainAutoRecord,
      isModerator,
      alreadyTried: recordingTriedRef.current,
    })) return;
    recordingTriedRef.current = true;
    pluginLogger.info('bbb-breakout-plugin: starting main room recording');
    triggerRecording({ variables: { recording: true } });
  }, [meetingRow, joinData.mainAutoRecord, isModerator, triggerRecording]);

  useEffect(() => {
    const result = resultRecording as MutationResult | null;
    if (result?.error) pluginLogger.error('bbb-breakout-plugin: main room recording start failed', result.error);
  }, [resultRecording]);

  // Moderator-only entry in the "+" actions menu.
  useEffect(() => {
    if (!isModerator) {
      pluginApi.setActionButtonDropdownItems([]);
      return;
    }
    pluginApi.setActionButtonDropdownItems([
      new ActionButtonDropdownOption({
        label: t('button'),
        icon: 'rooms',
        tooltip: t('buttonTooltip'),
        allowed: true,
        dataTest: 'bbbBreakoutPluginOpen',
        onClick: () => setOpen(true),
      }),
    ]);
  }, [isModerator, t]);

  useEffect(() => {
    if (open) loadPlan();
  }, [open]);

  const close = useCallback(() => {
    clearTimers();
    attemptRef.current = -1;
    setOpen(false);
    setStatus('idle');
    setError('');
    setInfo('');
  }, [clearTimers]);

  const canStart = !!plan && plan.rooms.length > 0 && !breakoutsRunning
    && (status === 'ready' || status === 'error') && !!(triggerFull || triggerLegacy);

  const panel = (
    <Panel
      t={t}
      dir={dir}
      status={status}
      error={error}
      info={info}
      plan={plan}
      matched={matched}
      duration={plan ? effectiveDuration(plan) : 15}
      roomLimit={ROOM_LIMIT}
      running={breakoutsRunning}
      recordBlocked={policiesResponse?.data?.meeting_breakoutPolicies?.[0]?.record === false}
      runningRooms={breakouts.rooms.map((room) => room.name)}
      remaining={formatRemaining(breakouts.remainingSeconds)}
      canStart={canStart}
      onStart={start}
      onRefresh={loadPlan}
      onClose={close}
    />
  );

  useEffect(() => {
    if (!open || !isModerator) {
      rootRef.current = null;
      pluginApi.setFloatingWindows([]);
      return;
    }
    pluginApi.setFloatingWindows([
      new FloatingWindow({
        top: 80,
        left: 80,
        movable: true,
        backgroundColor: '#ffffff',
        boxShadow: '0 6px 24px rgba(0,0,0,0.25)',
        dataTest: 'bbbBreakoutPluginWindow',
        contentFunction: (element: HTMLElement) => {
          const root = ReactDOM.createRoot(element);
          rootRef.current = root;
          root.render(panel);
          return root;
        },
      }),
    ]);
  }, [open, isModerator]);

  useEffect(() => {
    if (rootRef.current) rootRef.current.render(panel);
  });

  return null;
}

export default BreakoutPlanner;
