export interface MetadataRow {
  parameter?: string;
  value?: string;
}

export const TOKEN_PARAM = 'breakout_plan_token';
export const URL_PARAM = 'breakout_plan_url';
/** Set by Corpitall for moderators when the main room should be recorded by the plugin. */
export const MAIN_AUTORECORD_PARAM = 'breakout_main_autorecord';

function key(parameter: string): string {
  return String(parameter || '').toLowerCase().replace(/^userdata-/, '');
}

/** Reads the join-time values Corpitall put into `userdata-breakout_plan_*`. */
export function readJoinData(rows: MetadataRow[] | undefined | null): { token: string; url: string; mainAutoRecord: boolean } {
  let token = '';
  let url = '';
  let mainAutoRecord = false;
  for (const row of rows || []) {
    if (!row || typeof row.parameter !== 'string' || typeof row.value !== 'string') continue;
    const name = key(row.parameter);
    if (name === TOKEN_PARAM && !token) token = row.value.trim();
    if (name === URL_PARAM && !url) url = row.value.trim();
    if (name === MAIN_AUTORECORD_PARAM && row.value.trim().toLowerCase() === 'true') mainAutoRecord = true;
  }
  return { token, url, mainAutoRecord };
}

/** Only https endpoints (or localhost for development) are accepted. */
export function safePlanUrl(candidate: string, fallback: string): string {
  for (const value of [candidate, fallback]) {
    try {
      const parsed = new URL(value);
      if (parsed.protocol === 'https:') return parsed.toString();
      if (parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname)) return parsed.toString();
    } catch {
      // try the next one
    }
  }
  return '';
}
