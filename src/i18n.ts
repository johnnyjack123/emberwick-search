import { PRODUCT_NAME, RUNTIME_DISPLAY_NAME } from './constants.ts';

/** Languages the plugin speaks. Everything a user sees exists in both. */
export type Lang = 'de' | 'en';

/**
 * English texts. Placeholders are `{name}`; `{runtime}` and `{product}` are filled in by
 * {@link t} itself, so no text spells out a product name.
 */
const en = {
  sectionTitle: 'Semantic matches',
  sidebarTitle: 'Semantic search',
  inputPlaceholder: 'Search by meaning…',
  emptyHint: "Describe what you're looking for, even in words the note doesn't use.",
  searching: 'Searching by meaning…',
  noResults: 'No note matches the meaning.',
  collapse: 'Collapse',
  expand: 'Expand',
  scoreLabel: 'Similarity {score}',
  openHint: 'Click to open, Ctrl+click for a new tab',

  notShared: "This vault isn't shared for semantic search yet.",
  partiallyShared: 'Only parts of this vault are shared for semantic search.',
  shareButton: 'Share vault for semantic search',
  shareExplain: '{runtime} asks you before it reads any note. Everything stays on this computer.',
  waitingConsent: 'Please confirm in the {runtime} window. It may also be flashing in the taskbar.',
  shareDenied: 'Sharing was declined.',
  shareTimeout: 'There was no answer to the sharing request. You can try again.',
  shareNoManager: "{runtime} can't ask for your consent because its manager app is missing. Please reinstall {runtime}.",
  shareFailed: 'Sharing failed: {detail}',
  shareDone: 'Vault shared. The index is being built now.',

  indexNew: 'The index will be built shortly.',
  indexQueued: 'The sync is waiting to start…',
  phaseScan: 'Scanning the vault…',
  phaseRead: 'Reading notes: {done} of {total}',
  phaseEmbed: 'Embedding sections: {done} of {total}',
  phaseOther: 'Syncing the index…',
  indexPending: 'Not all notes are read yet. New notes are only read while the computer is plugged in.',
  indexIncomplete: 'Matches are incomplete until the index is built.',

  problemNotInstalled: "Semantic matches need {runtime}, the local AI runtime. It isn't installed on this computer.",
  problemUnreachable: "{runtime} isn't responding right now.",
  problemProtocol: "This version of {runtime} doesn't match this plugin. Please update both.",
  problemUnsupported: 'This version of {runtime} has no semantic search yet. Please update it.',
  problemModelMissing: 'The model for semantic search is missing. You can download it in {runtime} under “Models”.',
  problemModuleDisabled: 'Semantic search is turned off in {runtime}.',
  problemUnavailable: "Semantic search can't load right now: {detail}",
  problemNoVaultPath: "This vault isn't a folder on this computer, so there are no semantic matches here.",
  problemError: 'Semantic search failed: {detail}',
  retry: 'Try again',

  commandOpenModal: 'Open semantic search',
  commandOpenSidebar: 'Open semantic search in the sidebar',
  commandSyncNow: 'Sync the semantic index now',
  syncStarted: 'Sync started.',

  settingsShowInSearch: 'Show semantic matches in search',
  settingsShowInSearchDesc: 'Adds a section with notes that match the meaning while you use the search pane.',
  settingsPosition: 'Position',
  settingsPositionDesc: 'Above or below the regular search results.',
  positionAbove: 'Above the results',
  positionBelow: 'Below the results',
  settingsMaxResults: 'Number of matches',
  settingsMaxResultsDesc: 'Show at most this many notes.',
  settingsMinScore: 'Minimum similarity',
  settingsMinScoreDesc: 'Hide matches below this similarity (0 to 1). How high good matches score depends on the model.',
  settingsStatus: 'Status',
  settingsPrivacy:
    'Everything stays on this computer: the search runs in {runtime}, without network access. You can revoke the sharing in {runtime} under “Access”.',
  statusChecking: 'Checking…',
  statusRuntimeFound: '{runtime} found (version {version}).',
  statusVaultShared: 'Vault shared.',
  statusVaultSharedVia: 'Vault shared through “{path}”.',
  statusVaultPartial: 'Only parts of the vault are shared.',
  statusVaultNotShared: 'Vault not shared.',
  statusIndexReady: 'Index up to date: {files} notes, last synced {time}.',
  statusIndexNeverSynced: 'Index not built yet.',
  statusHookActive: 'Search integration: active.',
  statusHookFallback:
    'Search integration unavailable ({parts}). The sidebar and the command “{command}” still work.',
  statusHookIdle: 'Search integration: ready, waiting for the search pane.',
  statusHookOff: 'Search integration: off.',
  refreshButton: 'Refresh',
  syncButton: 'Sync now',
} as const satisfies Record<string, string>;

/** Key of a user-visible text. */
export type StringKey = keyof typeof en;

/** German texts; the type makes a missing key a compile error. */
const de: Record<StringKey, string> = {
  sectionTitle: 'Semantische Treffer',
  sidebarTitle: 'Semantische Suche',
  inputPlaceholder: 'Nach Bedeutung suchen …',
  emptyHint: 'Beschreibe, wonach du suchst – auch mit Worten, die in der Notiz nicht vorkommen.',
  searching: 'Suche nach Bedeutung …',
  noResults: 'Keine Notiz passt der Bedeutung nach.',
  collapse: 'Einklappen',
  expand: 'Ausklappen',
  scoreLabel: 'Ähnlichkeit {score}',
  openHint: 'Klicken zum Öffnen, Strg+Klick für einen neuen Tab',

  notShared: 'Dieser Tresor ist für die semantische Suche noch nicht freigegeben.',
  partiallyShared: 'Nur Teile dieses Tresors sind für die semantische Suche freigegeben.',
  shareButton: 'Tresor für die semantische Suche freigeben',
  shareExplain: '{runtime} fragt dich, bevor sie eine Notiz liest. Alles bleibt auf diesem Rechner.',
  waitingConsent: 'Bitte bestätige die Freigabe im Fenster von {runtime}. Es kann auch in der Taskleiste blinken.',
  shareDenied: 'Die Freigabe wurde abgelehnt.',
  shareTimeout: 'Auf die Freigabe-Anfrage kam keine Antwort. Du kannst es erneut versuchen.',
  shareNoManager:
    '{runtime} kann nicht nach deiner Zustimmung fragen, weil ihre Verwaltung fehlt. Bitte {runtime} neu installieren.',
  shareFailed: 'Freigeben ging nicht: {detail}',
  shareDone: 'Tresor freigegeben. Der Index wird jetzt aufgebaut.',

  indexNew: 'Der Index wird gleich aufgebaut.',
  indexQueued: 'Der Abgleich wartet auf seinen Start …',
  phaseScan: 'Tresor wird durchsucht …',
  phaseRead: 'Notizen werden gelesen: {done} von {total}',
  phaseEmbed: 'Abschnitte werden eingebettet: {done} von {total}',
  phaseOther: 'Index wird abgeglichen …',
  indexPending: 'Noch sind nicht alle Notizen eingelesen. Neue Notizen liest der Abgleich nur am Netzteil.',
  indexIncomplete: 'Die Treffer sind unvollständig, bis der Index aufgebaut ist.',

  problemNotInstalled:
    'Für semantische Treffer braucht es {runtime}, die lokale KI-Laufzeit. Sie ist auf diesem Rechner nicht installiert.',
  problemUnreachable: '{runtime} antwortet gerade nicht.',
  problemProtocol: 'Diese Version von {runtime} passt nicht zu diesem Plugin. Bitte beide aktualisieren.',
  problemUnsupported: 'Diese Version von {runtime} hat noch keine semantische Suche. Bitte aktualisieren.',
  problemModelMissing:
    'Das Modell für die semantische Suche fehlt. Es lässt sich in {runtime} unter „Modelle“ herunterladen.',
  problemModuleDisabled: 'Die semantische Suche ist in {runtime} abgeschaltet.',
  problemUnavailable: 'Die semantische Suche kann gerade nicht laden: {detail}',
  problemNoVaultPath:
    'Dieser Tresor ist kein Ordner auf diesem Rechner, deshalb gibt es hier keine semantischen Treffer.',
  problemError: 'Die semantische Suche ist fehlgeschlagen: {detail}',
  retry: 'Erneut versuchen',

  commandOpenModal: 'Semantische Suche öffnen',
  commandOpenSidebar: 'Semantische Suche in der Seitenleiste öffnen',
  commandSyncNow: 'Semantischen Index jetzt abgleichen',
  syncStarted: 'Abgleich gestartet.',

  settingsShowInSearch: 'Semantische Treffer in der Suche zeigen',
  settingsShowInSearchDesc:
    'Zeigt in der Suche einen eigenen Bereich mit Notizen, die der Bedeutung nach passen.',
  settingsPosition: 'Position',
  settingsPositionDesc: 'Über oder unter den normalen Suchergebnissen.',
  positionAbove: 'Über den Ergebnissen',
  positionBelow: 'Unter den Ergebnissen',
  settingsMaxResults: 'Anzahl der Treffer',
  settingsMaxResultsDesc: 'Höchstens so viele Notizen zeigen.',
  settingsMinScore: 'Mindestähnlichkeit',
  settingsMinScoreDesc:
    'Treffer mit geringerer Ähnlichkeit ausblenden (0 bis 1). Wie hoch gute Treffer liegen, hängt vom Modell ab.',
  settingsStatus: 'Status',
  settingsPrivacy:
    'Alles bleibt auf diesem Rechner: Die Suche läuft in {runtime}, ohne Netzwerk. Eine Freigabe lässt sich in {runtime} unter „Freigaben“ wieder entziehen.',
  statusChecking: 'Wird geprüft …',
  statusRuntimeFound: '{runtime} gefunden (Version {version}).',
  statusVaultShared: 'Tresor freigegeben.',
  statusVaultSharedVia: 'Tresor über „{path}“ freigegeben.',
  statusVaultPartial: 'Nur Teile des Tresors sind freigegeben.',
  statusVaultNotShared: 'Tresor nicht freigegeben.',
  statusIndexReady: 'Index aktuell: {files} Notizen, zuletzt abgeglichen {time}.',
  statusIndexNeverSynced: 'Index noch nicht aufgebaut.',
  statusHookActive: 'Einbindung in die Suche: aktiv.',
  statusHookFallback:
    'Einbindung in die Suche nicht möglich ({parts}). Die Seitenleiste und der Befehl „{command}“ gehen trotzdem.',
  statusHookIdle: 'Einbindung in die Suche: bereit, wartet auf die Suche.',
  statusHookOff: 'Einbindung in die Suche: aus.',
  refreshButton: 'Aktualisieren',
  syncButton: 'Jetzt abgleichen',
};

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
