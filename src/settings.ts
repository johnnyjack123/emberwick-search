/** Where the semantic section sits in the search pane. */
export type SectionPosition = 'above' | 'below';

/** The plugin's settings, stored with Obsidian's `saveData`. */
export interface EmberwickSearchSettings {
  /** Show the semantic section in Obsidian's search pane. */
  showInSearchView: boolean;
  /** Above or below the native results. */
  position: SectionPosition;
  /** At most this many matches. */
  maxResults: number;
  /** Hide matches below this cosine similarity. */
  minScore: number;
  /** The section in the search pane is collapsed. */
  sectionCollapsed: boolean;
  /**
   * The runtime answered on this computer before, and its last start did not fail. Only
   * then does the plugin start it without being asked: on a computer without the runtime,
   * opening its start link would make Windows ask which app should open it.
   */
  runtimeConnected: boolean;
}

/** Bounds of {@link EmberwickSearchSettings.maxResults}. */
export const MAX_RESULTS_RANGE = { min: 1, max: 30 } as const;

/** Settings of a fresh installation. */
export const DEFAULT_SETTINGS: Readonly<EmberwickSearchSettings> = Object.freeze({
  showInSearchView: true,
  position: 'above',
  maxResults: 8,
  minScore: 0.3,
  sectionCollapsed: false,
  runtimeConnected: false,
});

/** `value` within `[min, max]`, or `fallback` when it is not a finite number. */
function clamp(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

/**
 * Reads stored settings defensively: unknown keys are dropped, missing or invalid values
 * take their defaults, numbers are kept within their bounds.
 *
 * @param stored - Whatever `loadData` returned (null on the first start).
 * @returns Complete, valid settings.
 */
export function normalizeSettings(stored: unknown): EmberwickSearchSettings {
  const s = typeof stored === 'object' && stored !== null ? (stored as Record<string, unknown>) : {};
  const d = DEFAULT_SETTINGS;
  return {
    showInSearchView: typeof s['showInSearchView'] === 'boolean' ? s['showInSearchView'] : d.showInSearchView,
    position: s['position'] === 'below' || s['position'] === 'above' ? s['position'] : d.position,
    maxResults: Math.round(clamp(s['maxResults'], MAX_RESULTS_RANGE.min, MAX_RESULTS_RANGE.max, d.maxResults)),
    minScore: clamp(s['minScore'], 0, 1, d.minScore),
    sectionCollapsed: typeof s['sectionCollapsed'] === 'boolean' ? s['sectionCollapsed'] : d.sectionCollapsed,
    runtimeConnected: typeof s['runtimeConnected'] === 'boolean' ? s['runtimeConnected'] : d.runtimeConnected,
  };
}
