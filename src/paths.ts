/**
 * Windows paths as the runtime reports them, compared with the vault's base path. Pure
 * string work: nothing here touches the file system.
 */

/**
 * Brings a Windows path into one comparable spelling: forward slashes, no `\\?\` prefix,
 * no doubled or trailing slashes, Unicode in NFC. Case is kept.
 *
 * @param path - An absolute Windows path, with either kind of slash.
 * @returns The normalized path; UNC paths keep their leading `//`.
 */
export function normalizeFsPath(path: string): string {
  let p = path.trim().normalize('NFC').replace(/\\/g, '/');
  if (/^\/\/\?\/unc\//i.test(p)) {
    p = `//${p.slice('//?/UNC/'.length)}`;
  } else if (p.startsWith('//?/') || p.startsWith('//./')) {
    p = p.slice(4);
  }
  const unc = p.startsWith('//');
  p = p.replace(/\/{2,}/g, '/');
  if (unc) {
    p = `/${p}`;
  }
  return p.replace(/\/+$/, '');
}

/**
 * Whether two normalized paths name the same place. Windows file names ignore case.
 */
function sameText(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/**
 * Whether normalized `p` lies below normalized `base`. Compares the prefix by its length in
 * `p`, so characters whose lower case is longer cannot shift the cut.
 */
function startsBelow(p: string, base: string): boolean {
  return p.charAt(base.length) === '/' && sameText(p.slice(0, base.length), base);
}

/**
 * Whether `inner` is `outer` itself or lies somewhere below it, ignoring case and the
 * kind of slashes.
 *
 * @param inner - The path that may lie inside.
 * @param outer - The folder that may contain it.
 * @returns True for the same folder or a descendant, false for siblings such as
 *   `C:\Vault2` against `C:\Vault`.
 */
export function isWithin(inner: string, outer: string): boolean {
  const i = normalizeFsPath(inner);
  const o = normalizeFsPath(outer);
  if (o === '') {
    return false;
  }
  return sameText(i, o) || startsBelow(i, o);
}

/**
 * Maps an absolute path from the runtime to a path inside the vault, as Obsidian's
 * `vault.getAbstractFileByPath` expects it.
 *
 * @param absolute - Absolute path of a note, e.g. `C:\Users\me\Vault\Rezepte\Brot.md`.
 * @param vaultBase - Absolute path of the vault folder.
 * @returns The vault-relative path with `/` separators (`Rezepte/Brot.md`), with the
 *   case of the runtime's path, or `null` when the note lies outside the vault or is the
 *   vault folder itself.
 */
export function toVaultPath(absolute: string, vaultBase: string): string | null {
  const p = normalizeFsPath(absolute);
  const base = normalizeFsPath(vaultBase);
  if (base === '' || !startsBelow(p, base)) {
    return null;
  }
  const rest = p.slice(base.length + 1);
  return rest === '' ? null : rest;
}
