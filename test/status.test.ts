import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { NOT_SHARED, applyProgress, deriveVaultStatus, isBusy, moduleProblem } from '../src/status.ts';

const VAULT = 'C:\\Users\\me\\Documents\\Tresor';

/** An entry of `index.list`. */
function entry(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    index: 'aaaa',
    path: VAULT,
    state: 'ready',
    files: 801,
    chunks: 5200,
    embedded: 5200,
    pending_files: 0,
    pending_chunks: 0,
    synced_at: 1798073100000,
    content: ['notes'],
    ...overrides,
  };
}

describe('deriveVaultStatus', () => {
  it('reports a shared, ready vault', () => {
    const s = deriveVaultStatus({ indexes: [entry({})] }, VAULT);
    assert.equal(s.coverage, 'full');
    assert.equal(s.state, 'ready');
    assert.equal(s.files, 801);
    assert.equal(s.syncedAt, 1798073100000);
    assert.deepEqual(s.indexIds, ['aaaa']);
    assert.ok(!isBusy(s));
  });

  it('counts a shared parent folder as full coverage', () => {
    const s = deriveVaultStatus({ indexes: [entry({ path: 'C:\\Users\\me\\Documents' })] }, VAULT);
    assert.equal(s.coverage, 'full');
    assert.deepEqual(s.sharedPaths, ['C:\\Users\\me\\Documents']);
  });

  it('counts a shared subfolder as partial coverage', () => {
    const s = deriveVaultStatus({ indexes: [entry({ path: `${VAULT}\\Rezepte` })] }, VAULT);
    assert.equal(s.coverage, 'partial');
  });

  it('ignores unrelated folders and folders shared only for photos', () => {
    const list = {
      indexes: [
        entry({ path: 'C:\\Users\\me\\Documents\\Tresor2' }),
        entry({ path: VAULT, content: ['photos'] }),
      ],
    };
    assert.deepEqual(deriveVaultStatus(list, VAULT), NOT_SHARED);
    assert.deepEqual(deriveVaultStatus({ indexes: [] }, VAULT), NOT_SHARED);
    assert.deepEqual(deriveVaultStatus(null, VAULT), NOT_SHARED);
  });

  it('takes the busiest state and reports sync progress', () => {
    const list = {
      indexes: [
        entry({ index: 'a', path: VAULT, state: 'ready' }),
        entry({
          index: 'b',
          path: `${VAULT}\\Archiv`,
          state: 'syncing',
          synced_at: null,
          sync: { phase: 'embed', done: 120, total: 310 },
        }),
      ],
    };
    const s = deriveVaultStatus(list, VAULT);
    assert.equal(s.state, 'syncing');
    assert.deepEqual(s.progress, { phase: 'embed', done: 120, total: 310 });
    assert.equal(s.syncedAt, null);
    assert.ok(isBusy(s));
  });

  it('adds up pending notes and sections', () => {
    const s = deriveVaultStatus({ indexes: [entry({ state: 'pending', pending_files: 3, pending_chunks: 40 })] }, VAULT);
    assert.equal(s.state, 'pending');
    assert.equal(s.pending, 43);
    assert.ok(!isBusy(s));
  });
});

describe('applyProgress', () => {
  const shared = deriveVaultStatus({ indexes: [entry({})] }, VAULT);

  it('moves progress for the vault\u2019s index', () => {
    const s = applyProgress(shared, { index: 'aaaa', phase: 'read', done: 4, total: 9 });
    assert.equal(s.state, 'syncing');
    assert.deepEqual(s.progress, { phase: 'read', done: 4, total: 9 });
  });

  it('ignores other folders and the final notification', () => {
    assert.equal(applyProgress(shared, { index: 'other', phase: 'read', done: 1, total: 2 }), shared);
    assert.equal(applyProgress(shared, { index: 'aaaa', phase: 'done', report: {} }), shared);
    assert.equal(applyProgress(shared, null), shared);
  });
});

describe('moduleProblem', () => {
  it('accepts a runtime whose modules are ready', () => {
    assert.equal(moduleProblem({ modules: { index: { state: 'idle' }, embed: { state: 'loaded' } } }), null);
  });

  it('names what blocks the search', () => {
    assert.equal(moduleProblem({ modules: { embed: { state: 'idle' } } }), 'unsupported');
    assert.equal(moduleProblem({ modules: { index: { state: 'idle' }, embed: { state: 'not_installed' } } }), 'model-missing');
    assert.equal(moduleProblem({ modules: { index: { state: 'disabled' }, embed: { state: 'idle' } } }), 'module-disabled');
    assert.equal(moduleProblem({ modules: { index: { state: 'idle' }, embed: { state: 'unavailable' } } }), 'unavailable');
  });

  it('does not guess without a module list', () => {
    assert.equal(moduleProblem({}), null);
    assert.equal(moduleProblem(null), null);
  });
});
