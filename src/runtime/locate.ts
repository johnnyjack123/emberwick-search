import { execFile, spawn } from 'child_process';
import { dirname, join } from 'path';

import {
  ENV_RUNTIME_EXE,
  ENV_RUNTIME_PIPE,
  PIPE_BASE_NAME,
  PIPE_PREFIX,
  RUNTIME_ARG,
  RUNTIME_REG_KEY,
  RUNTIME_REG_KEY_PS,
  RUNTIME_REG_PATH,
  RUNTIME_REG_PIPE,
} from '../constants.ts';
import { RuntimeError } from './errors.ts';

/**
 * Finds the runtime the way `docs/runtime-api.md` ("Starten") describes it: the pipe name
 * ends with the user's SID, the installer records the executable in the registry. Only
 * child processes are used (`reg.exe`, `whoami.exe`, PowerShell as a fallback); nothing
 * here reads or writes files.
 */

/** Values the installer wrote under the runtime's registry key. */
export type RegistryValues = Readonly<Record<string, string>>;

/** Programs from System32 by full path, so no program in the current folder can stand in. */
function systemProgram(...parts: string[]): string {
  const root = process.env['SystemRoot'] ?? process.env['windir'] ?? 'C:\\Windows';
  return join(root, 'System32', ...parts);
}

/** Runs a program and returns its standard output as bytes; rejects on a non-zero exit. */
function run(file: string, args: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { encoding: 'buffer', windowsHide: true, timeout: 10_000, maxBuffer: 1024 * 1024 },
      (error, stdout) => {
        if (error) {
          reject(error instanceof Error ? error : new Error(error.message));
        } else {
          resolve(stdout);
        }
      },
    );
  });
}

/**
 * Parses the output of `reg query <key>`: lines of name, type and data.
 *
 * @param output - What `reg.exe` printed.
 * @returns The `REG_SZ` and `REG_EXPAND_SZ` values by name, without surrounding quotes.
 */
export function parseRegQuery(output: string): RegistryValues {
  const values: Record<string, string> = {};
  for (const line of output.split(/\r?\n/)) {
    const m = /^\s+(.+?)\s+(REG_SZ|REG_EXPAND_SZ)\s+(.*)$/.exec(line);
    if (m?.[1] !== undefined && m[3] !== undefined) {
      const data = m[3].trim().replace(/^"(.*)"$/, '$1');
      if (data !== '') {
        values[m[1]] = data;
      }
    }
  }
  return values;
}

/**
 * Parses the output of `whoami /user /fo csv /nh`: `"domain\name","S-1-5-…"`.
 *
 * @param output - What `whoami.exe` printed.
 * @returns The SID, or null when the output has none.
 */
export function parseWhoamiSid(output: string): string | null {
  const m = /"(S-1-[0-9-]+)"/.exec(output) ?? /\b(S-1-[0-9-]+)\b/.exec(output);
  return m?.[1] ?? null;
}

/**
 * The runtime's pipe for a user. Pipe names are machine-wide; the SID keeps users apart.
 *
 * @param sid - The user's SID, or null when it is unknown.
 * @returns The full pipe path, e.g. `\\.\pipe\Emberwick.Runtime.S-1-5-21-…`.
 */
export function pipeForSid(sid: string | null): string {
  return sid ? `${PIPE_PREFIX}${PIPE_BASE_NAME}.${sid}` : `${PIPE_PREFIX}${PIPE_BASE_NAME}`;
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
 * Reads the runtime's registry values. `reg.exe` prints in the console's code page, which
 * would garble a path with umlauts; such output is read again through PowerShell in UTF-8.
 */
async function readRegistry(): Promise<RegistryValues> {
  let out: Buffer;
  try {
    out = await run(systemProgram('reg.exe'), ['query', RUNTIME_REG_KEY]);
  } catch {
    // Exit code 1: the key does not exist, so nothing is installed.
    return {};
  }
  if (!out.some((b) => b >= 0x80)) {
    return parseRegQuery(out.toString('latin1'));
  }
  const script =
    '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);' +
    `$p=Get-ItemProperty -LiteralPath '${RUNTIME_REG_KEY_PS}' -ErrorAction Stop;` +
    `@{${RUNTIME_REG_PATH}=$p.${RUNTIME_REG_PATH};${RUNTIME_REG_PIPE}=$p.${RUNTIME_REG_PIPE}} | ConvertTo-Json -Compress`;
  try {
    const json = await run(systemProgram('WindowsPowerShell', 'v1.0', 'powershell.exe'), [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      script,
    ]);
    const parsed: unknown = JSON.parse(json.toString('utf8'));
    const values: Record<string, string> = {};
    if (typeof parsed === 'object' && parsed !== null) {
      for (const [key, value] of Object.entries(parsed)) {
        if (typeof value === 'string' && value.trim() !== '') {
          values[key] = value.trim().replace(/^"(.*)"$/, '$1');
        }
      }
    }
    return values;
  } catch {
    return {};
  }
}

/** Looks the runtime up once per session; the answers do not change while Obsidian runs. */
export class RuntimeLocator {
  private registry: Promise<RegistryValues> | null = null;
  private pipe: Promise<string> | null = null;
  private readonly env: NodeJS.ProcessEnv;

  /**
   * @param env - Environment with the development overrides; defaults to the process's.
   */
  constructor(env: NodeJS.ProcessEnv = process.env) {
    this.env = env;
  }

  /**
   * The pipe of this user's runtime: the development override, the installer's registry
   * value, or the name derived from the user's SID.
   *
   * @returns The full pipe path.
   */
  resolvePipe(): Promise<string> {
    this.pipe ??= this.findPipe();
    return this.pipe;
  }

  /**
   * The runtime executable: the development override or the installer's registry value.
   *
   * @returns Its full path, or null when no runtime is installed.
   */
  async resolveExe(): Promise<string | null> {
    const override = this.env[ENV_RUNTIME_EXE]?.trim();
    if (override) {
      return override;
    }
    return (await this.values())[RUNTIME_REG_PATH] ?? null;
  }

  /**
   * Starts the runtime detached (`"<exe>" --runtime`), without a window and without
   * waiting for it to exit, so it keeps serving other clients after Obsidian closes.
   *
   * @throws {RuntimeError} `not-installed` when no executable is registered or it does not
   *   exist; `start-failed` when Windows refuses to start it.
   */
  async startRuntime(): Promise<void> {
    const exe = await this.resolveExe();
    if (exe === null) {
      throw new RuntimeError('not-installed', 'no runtime executable is registered');
    }
    await spawnDetached(exe, [RUNTIME_ARG]);
  }

  /** Forgets cached answers, e.g. after the user installed the runtime. */
  reset(): void {
    this.registry = null;
    this.pipe = null;
  }

  private values(): Promise<RegistryValues> {
    this.registry ??= readRegistry();
    return this.registry;
  }

  private async findPipe(): Promise<string> {
    const override = this.env[ENV_RUNTIME_PIPE]?.trim();
    if (override) {
      return pipePath(override);
    }
    const registered = (await this.values())[RUNTIME_REG_PIPE];
    if (registered) {
      return pipePath(registered);
    }
    try {
      const out = await run(systemProgram('whoami.exe'), ['/user', '/fo', 'csv', '/nh']);
      return pipeForSid(parseWhoamiSid(out.toString('latin1')));
    } catch {
      return pipeForSid(null);
    }
  }
}

/**
 * Starts a program detached, in its own folder, and resolves once Windows created the
 * process.
 *
 * @param exe - Full path of the program.
 * @param args - Its arguments.
 * @throws {RuntimeError} `not-installed` when the program or its folder does not exist
 *   (`ENOENT`), `start-failed` for any other error.
 */
export function spawnDetached(exe: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(exe, args, {
        cwd: dirname(exe),
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
    } catch (error) {
      reject(toStartError(exe, error));
      return;
    }
    child.once('error', (error) => reject(toStartError(exe, error)));
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

/** The error to report for a failed start. */
function toStartError(exe: string, error: unknown): RuntimeError {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return code === 'ENOENT'
    ? new RuntimeError('not-installed', `${exe} does not exist`)
    : new RuntimeError('start-failed', `${exe}: ${String(error)}`);
}
