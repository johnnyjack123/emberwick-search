import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { headingSegments, tidySnippet, toHits } from '../src/results.ts';

const VAULT = 'C:\\Users\\me\\Documents\\Tresor';

/** A result as `index.search` sends it. */
function result(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    path: `${VAULT}\\Rezepte\\Brot.md`,
    relative_path: 'Rezepte/Brot.md',
    title: 'Brot',
    heading: 'Sauerteig',
    line: 5,
    snippet: 'Sauerteig über Nacht gehen lassen, dann bei 250 Grad backen.',
    score: 0.61,
    index: '78420129c992db41',
    synced_at: 1798073100000,
    ...overrides,
  };
}

const options = { vaultBase: VAULT, minScore: 0, limit: 10 };

describe('toHits', () => {
  it('maps a result to a hit with a vault path and a 0-based line', () => {
    const hits = toHits({ results: [result({})] }, options);
    assert.deepEqual(hits, [
      {
        path: 'Rezepte/Brot.md',
        title: 'Brot',
        heading: 'Sauerteig',
        line: 4,
        snippet: 'Sauerteig über Nacht gehen lassen, dann bei 250 Grad backen.',
        score: 0.61,
      },
    ]);
  });

  it('sorts by score, applies the minimum score and the limit', () => {
    const response = {
      results: [
        result({ path: `${VAULT}\\a.md`, score: 0.4 }),
        result({ path: `${VAULT}\\b.md`, score: 0.7 }),
        result({ path: `${VAULT}\\c.md`, score: 0.2 }),
        result({ path: `${VAULT}\\d.md`, score: 0.5 }),
      ],
    };
    const hits = toHits(response, { ...options, minScore: 0.3, limit: 2 });
    assert.deepEqual(
      hits.map((h) => h.path),
      ['b.md', 'd.md'],
    );
  });

  it('keeps only notes of this vault that Obsidian knows', () => {
    const known = new Map([['rezepte/brot.md', 'Rezepte/Brot.md']]);
    const response = {
      results: [
        result({ path: `${VAULT}\\rezepte\\brot.md` }),
        result({ path: 'C:\\Users\\me\\Documents\\Andere\\x.md' }),
        result({ path: `${VAULT}\\geloescht.md` }),
        result({ kind: 'photo', path: `${VAULT}\\Bilder\\a.jpg` }),
      ],
    };
    const hits = toHits(response, { ...options, resolve: (p) => known.get(p.toLowerCase()) ?? null });
    assert.deepEqual(
      hits.map((h) => h.path),
      ['Rezepte/Brot.md'],
    );
  });

  it('shows each note once', () => {
    const response = { results: [result({ score: 0.5 }), result({ score: 0.6, heading: null })] };
    assert.equal(toHits(response, options).length, 1);
  });

  it('falls back to the file name and tolerates missing fields', () => {
    const hits = toHits({ results: [result({ title: '', heading: undefined, line: null, snippet: undefined })] }, options);
    assert.equal(hits[0]?.title, 'Brot');
    assert.equal(hits[0]?.heading, null);
    assert.equal(hits[0]?.line, null);
    assert.equal(hits[0]?.snippet, '');
  });

  it('skips malformed entries instead of failing', () => {
    const response = { results: [null, 42, 'x', result({ score: 'hoch' }), result({ path: 7 }), result({})] };
    assert.equal(toHits(response, options).length, 1);
    assert.deepEqual(toHits(null, options), []);
    assert.deepEqual(toHits({ results: 'none' }, options), []);
  });
});

describe('tidySnippet', () => {
  it('removes link and emphasis syntax', () => {
    assert.equal(
      tidySnippet('## Teig\nMit [[Sauerteig|Anstellgut]] und **viel** [Zeit](https://x).'),
      'Teig Mit Anstellgut und viel Zeit.',
    );
  });

  it('shortens long text with an ellipsis', () => {
    const text = tidySnippet('a'.repeat(500));
    assert.ok(text.endsWith('…'));
    assert.ok(Array.from(text).length <= 220);
  });
});

describe('headingSegments', () => {
  it('splits heading paths', () => {
    assert.deepEqual(headingSegments('Reisen › Norwegen'), ['Reisen', 'Norwegen']);
    assert.deepEqual(headingSegments(null), []);
  });
});
