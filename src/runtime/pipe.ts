import { createHash } from 'crypto';

import { ENV_RUNTIME_PIPE, PIPE_BASE_NAME, PIPE_PREFIX } from '../constants.ts';
import { RuntimeError } from './errors.ts';

/**
 * The runtime's pipe name as `docs/runtime-api.md` ("Pipe-Name") defines it: a hash of
 * the account the user is signed in with. Every user of the machine gets their own
 * runtime, and the machine-wide list of pipes shows no user names. Nothing here reads
 * files, the registry or starts programs.
 */

/**
 * Lowercases A–Z only. Full Unicode lowercasing differs between languages and versions
 * (`İ`, `ẞ`), so the runtime and every client lowercase ASCII alone.
 *
 * @param text - Any text.
 * @returns The text with A–Z replaced by a–z and every other character unchanged.
 */
export function asciiLower(text: string): string {
  return text.replace(/[A-Z]/g, (c) => c.toLowerCase());
}

/**
 * The pipe of the runtime that serves an account.
 *
 * @param domain - `USERDOMAIN`: the computer name, `AzureAD` or the NetBIOS domain.
 * @param user - `USERNAME`.
 * @returns `\\.\pipe\Emberwick.Runtime.<h>`, where `<h>` is the first 16 hex digits of
 *   SHA-256 over the UTF-8 bytes of `asciiLower(domain + "\" + user)`.
 */
export function pipeForAccount(domain: string, user: string): string {
  const key = asciiLower(`${domain}\\${user}`);
  const hash = createHash('sha256').update(key, 'utf8').digest('hex').slice(0, 16);
  return `${PIPE_PREFIX}${PIPE_BASE_NAME}.${hash}`;
}

/**
 * A full pipe path from a bare name or a full path.
 *
 * @param name - `Emberwick.Runtime.test` or `\\.\pipe\Emberwick.Runtime.test`.
 * @returns The full pipe path.
 */
export function pipePath(name: string): string {
  return name.toLowerCase().startsWith(PIPE_PREFIX.toLowerCase()) ? name : `${PIPE_PREFIX}${name}`;
}

/**
 * The pipe of this user's runtime: the development override, else the name derived from
 * `USERDOMAIN` and `USERNAME`. Windows sets both at sign-in from the same account the
 * runtime asks its token for, so both sides arrive at the same name.
 *
 * @param env - Environment to read; defaults to the process's.
 * @returns The full pipe path.
 * @throws {RuntimeError} `no-account` when `USERDOMAIN` or `USERNAME` is missing.
 */
export function runtimePipe(env: NodeJS.ProcessEnv = process.env): string {
  const override = env[ENV_RUNTIME_PIPE]?.trim();
  if (override) {
    return pipePath(override);
  }
  const domain = env['USERDOMAIN'];
  const user = env['USERNAME'];
  if (!domain || !user) {
    throw new RuntimeError('no-account', 'USERDOMAIN or USERNAME is not set');
  }
  return pipeForAccount(domain, user);
}
