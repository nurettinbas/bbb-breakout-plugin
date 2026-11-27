import { LOCALES, Messages, MessageKey, en } from './locales';

export type { Messages, MessageKey };
export type Params = Record<string, string | number>;
export type Translate = (key: MessageKey, params?: Params) => string;

/**
 * Picks the dictionary for a BBB locale such as "tr", "pt_BR" or "de-DE".
 * Exact match first, then the base language, then the BBB fallback locale, then English.
 */
export function pickMessages(locale?: string, fallbackLocale?: string): Messages {
  for (const candidate of [locale, fallbackLocale]) {
    if (!candidate) continue;
    const normalized = candidate.toLowerCase().replace('_', '-');
    if (LOCALES[normalized]) return LOCALES[normalized];
    const base = normalized.split('-')[0];
    if (LOCALES[base]) return LOCALES[base];
  }
  return en;
}

/** Replaces {name} placeholders; unknown placeholders are left as they are. */
export function format(template: string, params?: Params): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => (
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : whole
  ));
}

export function translator(messages: Messages): Translate {
  return (key, params) => format(messages[key] ?? en[key] ?? key, params);
}

/** Text direction for the panel (Arabic is right-to-left). */
export function directionOf(locale?: string): 'rtl' | 'ltr' {
  const base = (locale || '').toLowerCase().split(/[-_]/)[0];
  return ['ar', 'fa', 'he', 'ur'].includes(base) ? 'rtl' : 'ltr';
}
