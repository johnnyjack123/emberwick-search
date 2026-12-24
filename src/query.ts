import { MAX_QUERY_CHARS, MIN_QUERY_CHARS } from './constants.ts';

/**
 * Operators of Obsidian's search that filter by metadata. Their values say where to look,
 * not what a note is about, so they are dropped with their values.
 */
const FILTER_OPERATORS = new Set(['path', 'file', 'tag']);

/**
 * Operators whose values are words of the note's text. The words still describe what the
 * user is looking for, so they are kept without the operator.
 */
const CONTENT_OPERATORS = new Set([
  'content',
  'line',
  'block',
  'section',
  'task',
  'task-todo',
  'task-done',
  'match-case',
  'ignore-case',
]);

/** Characters that end a bare word in Obsidian's query syntax. */
const WORD_END = /[\s()"]/;

/** Reads a query left to right; every method advances `pos` past what it consumed. */
class Scanner {
  readonly text: string;
  pos = 0;

  constructor(text: string) {
    this.text = text;
  }

  eof(): boolean {
    return this.pos >= this.text.length;
  }

  peek(offset = 0): string {
    return this.text.charAt(this.pos + offset);
  }

  skipSpace(): void {
    while (!this.eof() && /\s/.test(this.peek())) {
      this.pos++;
    }
  }

  /** A bare word up to whitespace, a parenthesis or a quote. */
  readWord(): string {
    const start = this.pos;
    while (!this.eof() && !WORD_END.test(this.peek())) {
      this.pos++;
    }
    return this.text.slice(start, this.pos);
  }

  /** A quoted phrase without its quotes; an unclosed quote runs to the end (still typing). */
  readQuoted(): string {
    this.pos++;
    const end = this.text.indexOf('"', this.pos);
    const stop = end === -1 ? this.text.length : end;
    const phrase = this.text.slice(this.pos, stop);
    this.pos = end === -1 ? stop : stop + 1;
    return phrase;
  }

  /** Skips `[property]` or `[property:value]`; an unclosed bracket runs to the end. */
  skipBracket(): void {
    const end = this.text.indexOf(']', this.pos);
    this.pos = end === -1 ? this.text.length : end + 1;
  }

  /** Skips a `/regex/` and returns true, or returns false if no closing slash follows. */
  skipRegex(): boolean {
    const end = this.text.indexOf('/', this.pos + 1);
    if (end === -1) {
      return false;
    }
    this.pos = end + 1;
    return true;
  }
}

/** Collects the content words of terms until `closing` (or the end of the query). */
function parseTerms(s: Scanner, closing: string | null, out: string[]): void {
  for (;;) {
    s.skipSpace();
    if (s.eof()) {
      return;
    }
    const c = s.peek();
    if (c === ')') {
      s.pos++;
      if (closing === ')') {
        return;
      }
      continue;
    }
    // `-` before a term excludes it; a lone `-` is just a dash.
    const negated = c === '-' && s.peek(1) !== '' && !/\s/.test(s.peek(1));
    if (negated) {
      s.pos++;
    }
    const words: string[] = [];
    parseTerm(s, words);
    if (!negated) {
      out.push(...words);
    }
  }
}

/** One term: a phrase, a group, a property filter, a regex, an operator or a word. */
function parseTerm(s: Scanner, out: string[]): void {
  const c = s.peek();
  if (c === '"') {
    out.push(s.readQuoted());
    return;
  }
  if (c === '(') {
    s.pos++;
    parseTerms(s, ')', out);
    return;
  }
  if (c === '[') {
    s.skipBracket();
    return;
  }
  if (c === '/' && s.skipRegex()) {
    return;
  }
  const word = s.readWord();
  if (word === '') {
    // A stray character that ends words, e.g. a lone quote handled above; skip it.
    s.pos++;
    return;
  }
  const colon = word.indexOf(':');
  const operator = colon > 0 ? word.slice(0, colon) : '';
  if (FILTER_OPERATORS.has(operator) || CONTENT_OPERATORS.has(operator)) {
    const values: string[] = [];
    const rest = word.slice(colon + 1);
    if (rest === '') {
      // The value is a phrase or group right after the colon: `path:"a b"`, `line:(a b)`.
      if (s.peek() === '"' || s.peek() === '(') {
        parseTerm(s, values);
      }
    } else if (rest.startsWith('/')) {
      // A regex value may contain spaces: `line:/foo bar/`. Read it from its first slash.
      const restStart = s.pos - rest.length;
      s.pos = restStart;
      if (!s.skipRegex()) {
        s.pos = restStart + rest.length;
        values.push(rest);
      }
    } else {
      values.push(rest);
    }
    if (CONTENT_OPERATORS.has(operator)) {
      out.push(...values);
    }
    return;
  }
  if (word === 'OR') {
    return;
  }
  out.push(word);
}

/** Removes markup that is search syntax rather than words: a leading `#` of a tag-like word. */
function tidyWord(word: string): string {
  return word.replace(/^#+/, '');
}

/** Counts letters and digits, the characters that carry meaning for the embedding model. */
function meaningfulChars(text: string): number {
  return (text.match(/[\p{L}\p{N}]/gu) ?? []).length;
}

/**
 * Turns a query typed into Obsidian's search into plain words for the semantic search.
 *
 * Drops filters (`path:`, `file:`, `tag:`, `[property]`), excluded terms (`-term`,
 * `-"phrase"`, `-(group)`), regular expressions and the `OR` keyword; keeps the words of
 * phrases, groups and content operators (`line:(…)`, `section:…`) without the syntax.
 * Unfinished syntax while the user is still typing (an open quote or parenthesis) is
 * read up to the end of the query.
 *
 * @param raw - The query as typed into the search field.
 * @returns The words to send, at most {@link MAX_QUERY_CHARS} characters, or `null` when
 *   fewer than {@link MIN_QUERY_CHARS} letters or digits remain, so the semantic search
 *   should be skipped.
 */
export function cleanQuery(raw: string): string | null {
  const words: string[] = [];
  parseTerms(new Scanner(raw), null, words);
  const text = words
    .map((w) => tidyWord(w).trim())
    .filter((w) => w !== '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (meaningfulChars(text) < MIN_QUERY_CHARS) {
    return null;
  }
  const chars = Array.from(text);
  return chars.length > MAX_QUERY_CHARS ? chars.slice(0, MAX_QUERY_CHARS).join('').trim() : text;
}
