import { PRODUCT_NAME, RUNTIME_DISPLAY_NAME } from './constants.ts';
import de from './locales/de.ts';
import en from './locales/en.ts';

/** Languages the plugin speaks. Everything a user sees exists in both. */
export type Lang = 'de' | 'en';

/** Key of a user-visible text. */
export type StringKey = keyof typeof en;

/** All texts by language, for the completeness test. */
export const STRINGS: Readonly<Record<Lang, Readonly<Record<StringKey, string>>>> = { de, en };

/** Values every text may use without the caller passing them. */
const BUILT_IN_VARS: Readonly<Record<string, string>> = {
  runtime: RUNTIME_DISPLAY_NAME,
  product: PRODUCT_NAME,
};

let current: Lang = 'en';

/**
 * Picks the language from Obsidian's own setting, which it keeps in `localStorage` under
 * `language` (absent for English).
 *
 * @param read - Reads the stored value; defaults to `localStorage`. Errors count as absent.
 * @returns `de` for any German variant, otherwise `en`.
 */
export function detectLanguage(read: () => string | null = readObsidianLanguage): Lang {
  let value: string | null = null;
  try {
    value = read();
  } catch {
    value = null;
  }
  return value !== null && value.toLowerCase().startsWith('de') ? 'de' : 'en';
}

/** Obsidian's language setting, or null outside a browser context. */
function readObsidianLanguage(): string | null {
  const storage = (globalThis as { localStorage?: Storage }).localStorage;
  return storage ? storage.getItem('language') : null;
}

/**
 * Sets the language every later {@link t} call uses.
 *
 * @param lang - The language to use.
 */
export function setLanguage(lang: Lang): void {
  current = lang;
}

/**
 * The language {@link t} currently uses.
 *
 * @returns The active language.
 */
export function getLanguage(): Lang {
  return current;
}

/**
 * Replaces `{name}` placeholders. Unknown placeholders stay as they are, so a missing
 * value is visible instead of silently empty.
 *
 * @param template - Text with `{name}` placeholders.
 * @param vars - Values by placeholder name.
 * @returns The filled-in text.
 */
export function format(template: string, vars: Readonly<Record<string, string | number>> = {}): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = vars[name] ?? BUILT_IN_VARS[name];
    return value === undefined ? whole : String(value);
  });
}

/**
 * The text for `key` in the current language, with placeholders filled in.
 *
 * @param key - Which text.
 * @param vars - Values for its placeholders; `{runtime}` and `{product}` are built in.
 * @returns The text to show.
 */
export function t(key: StringKey, vars?: Readonly<Record<string, string | number>>): string {
  return format(STRINGS[current][key], vars);
}

/**
 * Formats a number for the current language, e.g. `0,61` in German.
 *
 * @param value - The number.
 * @param digits - Digits after the decimal separator.
 * @returns The formatted number.
 */
export function formatNumber(value: number, digits: number): string {
  return value.toLocaleString(current === 'de' ? 'de-DE' : 'en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/**
 * Formats a point in time for status lines, in the current language.
 *
 * @param ms - Milliseconds since 1970 (UTC).
 * @returns Date and time, short style.
 */
export function formatTime(ms: number): string {
  return new Date(ms).toLocaleString(current === 'de' ? 'de-DE' : 'en-US', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}
