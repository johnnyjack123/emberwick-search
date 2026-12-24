import type { SectionPosition } from '../settings.ts';

/**
 * Feature detection for Obsidian's internal search view. Obsidian has no public API for
 * it, so every property is checked by duck typing before use, and nothing here touches
 * DOM globals, which keeps it testable outside Obsidian.
 */

/** A method to wrap so that programmatic query changes (tag clicks, `setQuery`) are seen. */
export interface PatchTarget {
  /** The object that owns the method. */
  owner: Record<string, unknown>;
  /** The method's name. */
  method: string;
}

/** The parts of a search view the integration needs. */
export interface SearchViewParts {
  /** The query input. */
  inputEl: HTMLInputElement;
  /** The container of the native results; the section goes next to it. */
  resultsEl: HTMLElement;
  /** Methods to wrap for programmatic query changes; empty when none was found. */
  patchTargets: PatchTarget[];
}

/** What {@link detectSearchView} found. */
export interface Detection {
  /** The parts, or null when the view cannot be integrated with. */
  parts: SearchViewParts | null;
  /** Internal parts that were missing (fatal or worked around), for the one warning. */
  missing: string[];
}

/** An object's own and inherited properties, or null for anything else. */
function asObject(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

/** Whether `value` looks like a DOM element. */
function isElement(value: unknown): value is HTMLElement {
  const o = asObject(value);
  return o !== null && o['nodeType'] === 1 && typeof o['tagName'] === 'string';
}

/** Whether `value` looks like an `<input>` element. */
function isInput(value: unknown): value is HTMLInputElement {
  return isElement(value) && value.tagName.toUpperCase() === 'INPUT';
}

/** `root.querySelector(selector)` if `root` can do that, else null. */
function query(root: unknown, selector: string): unknown {
  const o = asObject(root);
  const fn = o?.['querySelector'];
  return typeof fn === 'function' ? (fn as (s: string) => unknown).call(o, selector) : null;
}

/**
 * Finds the query input, the native results container and the methods that change the
 * query programmatically in a view of type `search`.
 *
 * Prefers the view's internal properties (`searchComponent.inputEl`, `dom.el`) and falls
 * back to the DOM classes Obsidian uses for them. The view is unusable only when the
 * input or the results container cannot be found at all, or the container has no parent
 * to insert the section into.
 *
 * @param view - `leaf.view` of a search leaf.
 * @returns The parts, or null with the names of the missing parts.
 */
export function detectSearchView(view: unknown): Detection {
  const missing: string[] = [];
  const v = asObject(view);
  if (v === null) {
    return { parts: null, missing: ['view'] };
  }
  const containerEl = v['containerEl'];
  const searchComponent = asObject(v['searchComponent']);

  let inputEl: unknown = searchComponent?.['inputEl'];
  if (!isInput(inputEl)) {
    missing.push('searchComponent.inputEl');
    inputEl = query(containerEl, '.search-input-container input');
  }

  let resultsEl: unknown = asObject(v['dom'])?.['el'];
  if (!isElement(resultsEl)) {
    missing.push('dom.el');
    resultsEl = query(containerEl, '.search-result-container');
  }

  const patchTargets: PatchTarget[] = [];
  if (searchComponent !== null && typeof searchComponent['setValue'] === 'function') {
    patchTargets.push({ owner: searchComponent, method: 'setValue' });
  }
  if (typeof v['setQuery'] === 'function') {
    patchTargets.push({ owner: v, method: 'setQuery' });
  }
  if (patchTargets.length === 0) {
    missing.push('setQuery');
  }

  if (!isInput(inputEl) || !isElement(resultsEl) || !isElement(resultsEl.parentElement)) {
    if (isElement(resultsEl) && !isElement(resultsEl.parentElement)) {
      missing.push('dom.el.parentElement');
    }
    return { parts: null, missing };
  }
  return { parts: { inputEl, resultsEl, patchTargets }, missing };
}

/**
 * Puts the section right above or below the native results, as a sibling, so Obsidian's
 * own result list and its virtual scrolling stay untouched. Does nothing when the
 * section is already in place, to avoid needless layout work.
 *
 * @param section - The section's root element.
 * @param resultsEl - The native results container.
 * @param position - Above or below it.
 * @returns False when the results container has no parent.
 */
export function placeSection(section: HTMLElement, resultsEl: HTMLElement, position: SectionPosition): boolean {
  const parent = resultsEl.parentElement;
  if (parent === null) {
    return false;
  }
  if (position === 'above') {
    if (section.parentElement !== parent || section.nextSibling !== resultsEl) {
      parent.insertBefore(section, resultsEl);
    }
  } else if (section.parentElement !== parent || resultsEl.nextSibling !== section) {
    parent.insertBefore(section, resultsEl.nextSibling);
  }
  return true;
}
