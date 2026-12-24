import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isWithin, normalizeFsPath, toVaultPath } from '../src/paths.ts';

describe('normalizeFsPath', () => {
  it('uses forward slashes and drops trailing ones', () => {
    assert.equal(normalizeFsPath('C:\\Users\\me\\Vault\\'), 'C:/Users/me/Vault');
    assert.equal(normalizeFsPath('C:\\'), 'C:');
  });

  it('removes extended-length prefixes', () => {
    assert.equal(normalizeFsPath('\\\\?\\C:\\Vault\\a.md'), 'C:/Vault/a.md');
    assert.equal(normalizeFsPath('\\\\?\\UNC\\server\\share\\a.md'), '//server/share/a.md');
  });

  it('keeps UNC paths and collapses doubled separators', () => {
    assert.equal(normalizeFsPath('\\\\server\\share\\\\Vault'), '//server/share/Vault');
  });

  it('brings decomposed umlauts into one form', () => {
    assert.equal(normalizeFsPath('C:\\Mu\u0308ll'), 'C:/M\u00fcll');
  });
});

describe('isWithin', () => {
  it('accepts the folder itself and descendants, ignoring case', () => {
    assert.ok(isWithin('C:\\Vault', 'c:\\vault'));
    assert.ok(isWithin('C:\\Vault\\Rezepte', 'C:/Vault/'));
  });

  it('rejects siblings that share a prefix', () => {
    assert.ok(!isWithin('C:\\Vault2', 'C:\\Vault'));
    assert.ok(!isWithin('C:\\Vault', 'C:\\Vault\\Sub'));
    assert.ok(!isWithin('C:\\Vault', ''));
  });
});

describe('toVaultPath', () => {
  const base = 'C:\\Users\\me\\Documents\\Tresor';

  it('maps a note inside the vault', () => {
    assert.equal(toVaultPath('C:\\Users\\me\\Documents\\Tresor\\Rezepte\\Brot.md', base), 'Rezepte/Brot.md');
  });

  it('ignores the case of the vault part but keeps the case of the note', () => {
    assert.equal(toVaultPath('c:\\users\\ME\\documents\\tresor\\Rezepte\\Brot.md', base), 'Rezepte/Brot.md');
  });

  it('accepts a vault base with forward slashes or a trailing slash', () => {
    assert.equal(toVaultPath('C:\\Users\\me\\Documents\\Tresor\\a.md', 'C:/Users/me/Documents/Tresor/'), 'a.md');
  });

  it('rejects notes outside the vault', () => {
    assert.equal(toVaultPath('C:\\Users\\me\\Documents\\Andere\\a.md', base), null);
    assert.equal(toVaultPath('C:\\Users\\me\\Documents\\Tresor2\\a.md', base), null);
    assert.equal(toVaultPath('C:\\Users\\me\\Documents\\Tresor', base), null);
    assert.equal(toVaultPath('D:\\Tresor\\a.md', base), null);
  });

  it('works for a vault at the root of a drive', () => {
    assert.equal(toVaultPath('D:\\Notizen\\a.md', 'D:\\'), 'Notizen/a.md');
  });
});
