import { toVaultPath } from './paths.ts';

/** One semantic match, ready to show and to open. */
export interface SemanticHit {
  /** Path inside the vault, as Obsidian names the file (`Rezepte/Brot.md`). */
  path: string;
  /** Title from the front matter or the file name. */
  title: string;
  /** Heading path of the matching section (`Reisen › Norwegen`), or null at the top. */
  heading: string | null;
  /** Line of the section in the file, 0-based as Obsidian's editor counts, or null. */
  line: number | null;
  /** A short piece of the section's text, without Markdown syntax noise. */
  snippet: string;
  /** Cosine similarity for semantic searches; only comparable within one response. */
  score: number;
}

/** How {@link toHits} filters and maps the runtime's results. */
export interface HitOptions {
  /** Absolute path of the vault folder. */
  vaultBase: string;
  /** Results below this score are dropped. */
  minScore: number;
  /** At most this many hits. */
  limit: number;
  /**
   * Looks a vault path up in the vault and returns the file's exact path, or null when
   * the vault has no such file (deleted since the last sync, or not a file Obsidian knows).
   * Without it every mapped path is taken as is.
   */
  resolve?: (vaultPath: string) => string | null;
}

/** Longest snippet shown, in characters. */
const SNIPPET_CHARS = 220;

/** Separator of heading paths in the runtime's results. */
const HEADING_SEPARATOR = '›';

/** An object, or null for anything else. */
function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** A trimmed non-empty string, or null. */
function asText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** File name without folders and extension, the title Obsidian shows for a note. */
function baseName(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

/**
 * Removes the Markdown that reads as noise in a one-line preview and shortens the text.
 *
 * @param text - Raw section text from the runtime.
 * @returns At most {@link SNIPPET_CHARS} characters on one line, with `…` when cut.
 */
export function tidySnippet(text: string): string {
  const plain = text
    .replace(/!?\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2')
    .replace(/!?\[\[([^\]]*)\]\]/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|==|~~)/g, '')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = Array.from(plain);
  return chars.length > SNIPPET_CHARS ? `${chars.slice(0, SNIPPET_CHARS - 1).join('').trimEnd()}…` : plain;
}

/**
 * The segments of a heading path such as `Reisen › Norwegen`.
 *
 * @param heading - The heading path from a result.
 * @returns Its non-empty segments, outermost first.
 */
export function headingSegments(heading: string | null): string[] {
  if (heading === null) {
    return [];
  }
  return heading
    .split(HEADING_SEPARATOR)
    .map((s) => s.trim())
    .filter((s) => s !== '');
}

/**
 * Turns an `index.search` response into the hits to show: only notes of this vault that
 * Obsidian knows, one per note, at or above the minimum score, best first.
 *
 * Results of other kinds (photos), outside the vault, without a usable path or score are
 * skipped instead of failing the whole response, since the runtime may add fields and
 * kinds at any time.
 *
 * @param response - The `result` of `index.search`.
 * @param options - Vault, filters and lookup.
 * @returns The hits, sorted by score, at most `options.limit`.
 */
export function toHits(response: unknown, options: HitOptions): SemanticHit[] {
  const results = asRecord(response)?.['results'];
  if (!Array.isArray(results)) {
    return [];
  }
  const seen = new Set<string>();
  const hits: SemanticHit[] = [];
  for (const item of results) {
    const r = asRecord(item);
    if (r === null) {
      continue;
    }
    const kind = asText(r['kind']) ?? 'note';
    const absolute = asText(r['path']);
    const score = r['score'];
    if (kind !== 'note' || absolute === null || typeof score !== 'number' || !Number.isFinite(score)) {
      continue;
    }
    if (score < options.minScore) {
      continue;
    }
    const mapped = toVaultPath(absolute, options.vaultBase);
    const path = mapped === null ? null : options.resolve ? options.resolve(mapped) : mapped;
    if (path === null || seen.has(path.toLowerCase())) {
      continue;
    }
    seen.add(path.toLowerCase());
    const line = r['line'];
    hits.push({
      path,
      title: asText(r['title']) ?? baseName(path),
      heading: asText(r['heading']),
      line: typeof line === 'number' && Number.isInteger(line) && line >= 1 ? line - 1 : null,
      snippet: tidySnippet(typeof r['snippet'] === 'string' ? r['snippet'] : ''),
      score,
    });
  }
  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, Math.max(0, options.limit));
}
