import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import './window-shim.ts';

import { QueryRunner } from '../src/query-runner.ts';

/** A promise with its resolve function exposed. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** Waits for timers and promise callbacks that are due. */
function settle(ms = 0): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

describe('QueryRunner', () => {
  it('debounces typing into one search', async () => {
    const searched: string[] = [];
    const runner = new QueryRunner(
      async (q: string) => {
        searched.push(q);
        return q;
      },
      { onQuery: () => {}, onSearching: () => {}, onResult: () => {}, onError: () => {} },
      20,
    );
    runner.update('Bro');
    runner.update('Brot');
    runner.update('Brot b');
    runner.update('Brot backen');
    await settle(60);
    assert.deepEqual(searched, ['Brot backen']);
  });

  it('drops responses that arrive after a newer query', async () => {
    const calls = new Map<string, ReturnType<typeof deferred<string>>>();
    const results: string[] = [];
    const runner = new QueryRunner(
      (q: string) => {
        const d = deferred<string>();
        calls.set(q, d);
        return d.promise;
      },
      { onQuery: () => {}, onSearching: () => {}, onResult: (_q, r) => results.push(r), onError: () => {} },
      1,
    );
    runner.update('erste Anfrage');
    await settle(10);
    runner.update('zweite Anfrage');
    await settle(10);
    calls.get('zweite Anfrage')?.resolve('neu');
    calls.get('erste Anfrage')?.resolve('alt');
    await settle();
    assert.deepEqual(results, ['neu']);
  });

  it('does not search for operators only and reports the cleared query', async () => {
    const queries: (string | null)[] = [];
    let searches = 0;
    const runner = new QueryRunner(
      async () => {
        searches++;
        return null;
      },
      { onQuery: (q) => queries.push(q), onSearching: () => {}, onResult: () => {}, onError: () => {} },
      1,
    );
    runner.update('path:Rezepte');
    runner.update('path:Rezepte tag:#brot');
    runner.update('');
    await settle(10);
    assert.equal(searches, 0);
    assert.deepEqual(queries, []);
    runner.update('Brot backen');
    runner.update('');
    await settle(10);
    assert.deepEqual(queries, ['Brot backen', null]);
    assert.equal(searches, 0);
  });

  it('reruns the current query and forgets everything on cancel', async () => {
    const searched: string[] = [];
    const results: unknown[] = [];
    const runner = new QueryRunner(
      async (q: string) => {
        searched.push(q);
        return q;
      },
      { onQuery: () => {}, onSearching: () => {}, onResult: (_q, r) => results.push(r), onError: () => {} },
      1,
    );
    runner.update('Brot backen');
    await settle(10);
    runner.rerun();
    await settle();
    assert.deepEqual(searched, ['Brot backen', 'Brot backen']);
    runner.update('Kuchen backen');
    runner.cancel();
    await settle(10);
    assert.deepEqual(searched, ['Brot backen', 'Brot backen']);
    assert.equal(results.length, 2);
  });

  it('reports errors of the latest query', async () => {
    const errors: unknown[] = [];
    const runner = new QueryRunner(
      async () => {
        throw new Error('kaputt');
      },
      { onQuery: () => {}, onSearching: () => {}, onResult: () => {}, onError: (_q, e) => errors.push(e) },
      1,
    );
    runner.update('Brot backen');
    await settle(10);
    assert.equal(errors.length, 1);
  });
});
