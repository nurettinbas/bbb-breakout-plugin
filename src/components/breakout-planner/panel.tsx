import * as React from 'react';
import type { BreakoutPlan, MatchedRoom } from '../../lib/types';
import type { PlannerStatus } from './types';
import type { Translate } from '../../i18n';

export interface PanelProps {
  t: Translate;
  dir: 'ltr' | 'rtl';
  status: PlannerStatus;
  error: string;
  info: string;
  plan: BreakoutPlan | null;
  matched: MatchedRoom[];
  duration: number;
  roomLimit: number;
  running: boolean;
  /** Plan wants recording but the meeting was created without breakoutRoomsRecord. */
  recordBlocked: boolean;
  runningRooms: string[];
  remaining: string;
  canStart: boolean;
  onStart: () => void;
  onRefresh: () => void;
  onClose: () => void;
}

const box: React.CSSProperties = {
  width: 360,
  maxHeight: '70vh',
  overflowY: 'auto',
  padding: 16,
  fontFamily: 'inherit',
  fontSize: 14,
  color: '#1f2937',
  boxSizing: 'border-box',
};

const btn = (primary: boolean, disabled = false): React.CSSProperties => ({
  padding: '8px 14px',
  borderRadius: 6,
  border: primary ? 'none' : '1px solid #cbd5e1',
  background: primary ? (disabled ? '#93c5fd' : '#2563eb') : '#fff',
  color: primary ? '#fff' : '#1f2937',
  cursor: disabled ? 'not-allowed' : 'pointer',
  fontWeight: 600,
});

const banner = (color: string, bg: string): React.CSSProperties => ({
  color, background: bg, borderRadius: 6, padding: '8px 10px', margin: '8px 0',
});

function Flag({ on, label }: { on: boolean; label: string }) {
  return (
    <li style={{ listStyle: 'none', margin: '2px 0' }}>
      <span aria-hidden style={{ display: 'inline-block', width: 18 }}>{on ? '☑' : '☐'}</span>
      {label}
    </li>
  );
}

export function Panel(props: PanelProps) {
  const {
    t, dir, status, error, info, plan, matched, duration, roomLimit, running, recordBlocked, runningRooms, remaining,
    canStart, onStart, onRefresh, onClose,
  } = props;
  const busy = status === 'loading' || status === 'starting';
  return (
    <div style={box} dir={dir} data-test="bbbBreakoutPluginPanel">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <strong style={{ fontSize: 16 }}>{t('title')}</strong>
        <button type="button" onClick={onClose} style={btn(false)} aria-label={t('close')}>✕</button>
      </div>

      {status === 'loading' && <p>{t('loading')}</p>}
      {status === 'starting' && <p style={banner('#1e3a8a', '#dbeafe')}>{t('starting')}</p>}
      {status === 'started' && info && <p role="status" style={banner('#065f46', '#d1fae5')}>{info}</p>}
      {error && <p role="alert" style={banner('#991b1b', '#fee2e2')}>{error}</p>}
      {running && status !== 'started' && status !== 'starting' && (
        <div style={banner('#92400e', '#fef3c7')}>
          <div>{remaining ? t('alreadyRunningWithTime', { remaining }) : t('alreadyRunning')}</div>
          {runningRooms.length > 0 && <div style={{ fontSize: 12, marginTop: 4 }}>{t('runningRooms', { names: runningRooms.join(', ') })}</div>}
        </div>
      )}

      {plan && plan.rooms.length > 0 && status !== 'started' && (
        <>
          <p style={{ margin: '4px 0' }}>{t(plan.durationMinutes !== null ? 'duration' : 'durationDefault', { minutes: duration })}</p>
          {plan.rooms.length > roomLimit && (
            <p style={{ color: '#b45309' }}>{t('tooManyRooms', { count: plan.rooms.length, limit: roomLimit })}</p>
          )}
          <ul style={{ padding: 0, margin: '8px 0' }}>
            <Flag on={plan.freeJoin} label={t('flagFreeJoin')} />
            <Flag on={plan.captureSlides} label={t('flagCaptureSlides')} />
            <Flag on={plan.captureNotes} label={t('flagCaptureNotes')} />
            <Flag on={plan.sendInviteToModerators} label={t('flagSendInviteToModerators')} />
            <Flag on={plan.inheritLockSettings} label={t('flagInheritLockSettings')} />
            <Flag on={plan.recordBreakouts} label={t('flagRecordBreakouts')} />
          </ul>
          {recordBlocked && <p style={banner('#92400e', '#fef3c7')}>{t('recordNotAllowed')}</p>}
          <ol style={{ paddingInlineStart: 18, margin: '8px 0' }}>
            {matched.map((room) => (
              <li key={room.name} style={{ marginBottom: 8 }}>
                <strong>{room.name}</strong>
                {' '}
                <span style={{ color: '#64748b' }}>({t('peopleInRoom', { count: room.userIds.length })})</span>
                {room.matchedByName.length > 0 && (
                  <div style={{ color: '#64748b', fontSize: 12 }}>{t('byName', { names: room.matchedByName.join(', ') })}</div>
                )}
                {room.missing.length > 0 && (
                  <div style={{ color: '#b45309', fontSize: 12 }}>
                    {t('missing', { names: room.missing.map((p) => p.name || p.key).join(', ') })}
                  </div>
                )}
              </li>
            ))}
          </ol>
          <p style={{ color: '#64748b', fontSize: 12 }}>{t('unassignedNote')}</p>
        </>
      )}

      {status !== 'started' && (
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
          <button type="button" onClick={onRefresh} disabled={busy} style={btn(false, busy)}>{t('refresh')}</button>
          <button
            type="button"
            onClick={onStart}
            disabled={!canStart}
            style={btn(true, !canStart)}
            data-test="bbbBreakoutPluginStart"
          >
            {status === 'starting' ? t('starting') : t('start')}
          </button>
        </div>
      )}
    </div>
  );
}
