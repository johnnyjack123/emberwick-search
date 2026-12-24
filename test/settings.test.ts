import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DEFAULT_SETTINGS, normalizeSettings } from '../src/settings.ts';

describe('normalizeSettings', () => {
  it('uses the defaults on the first start', () => {
    assert.deepEqual(normalizeSettings(null), DEFAULT_SETTINGS);
  });

  it('keeps valid values and repairs invalid ones', () => {
    const s = normalizeSettings({
      showInSearchView: false,
      position: 'sideways',
      maxResults: 500,
      minScore: -1,
      sectionCollapsed: 'yes',
      runtimeConnected: 'yes',
      unknown: 1,
    });
    assert.deepEqual(s, {
      showInSearchView: false,
      position: 'above',
      maxResults: 30,
      minScore: 0,
      sectionCollapsed: false,
      runtimeConnected: false,
    });
  });

  it('keeps whether the runtime answered before, and starts without it after an update', () => {
    assert.equal(normalizeSettings({ runtimeConnected: true }).runtimeConnected, true);
    // Data of version 0.1 has no such key: wait for the user before opening the start link.
    assert.equal(normalizeSettings({ showInSearchView: true }).runtimeConnected, false);
  });
});
