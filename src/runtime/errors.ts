/**
 * JSON-RPC error codes of the runtime (`docs/runtime-api.md`, "Fehlercodes"). They stay
 * the same in every language, unlike the messages.
 */
export const RpcCode = {
  /** The module's models are not installed. */
  MODEL_MISSING: -32001,
  /** The module cannot load on this installation. */
  SERVICE_UNAVAILABLE: -32002,
  /** A file is missing or unreadable. */
  INVALID_INPUT: -32003,
  /** `runtime.hello` asked for another protocol version. */
  UNSUPPORTED_PROTOCOL: -32007,
  /** The module is switched off in the runtime's settings. */
  MODULE_DISABLED: -32008,
  /** The folder is not shared with this program. */
  NOT_APPROVED: -32009,
  /** The user declined sharing. */
  CONSENT_DENIED: -32010,
  /** Nobody answered the consent request in time. */
  CONSENT_TIMEOUT: -32011,
  /** No runtime manager is installed that could ask the user. */
  CONSENT_UNAVAILABLE: -32012,
  /** Parameters are missing or not allowed, e.g. a whole drive as folder. */
  INVALID_PARAMS: -32602,
} as const;

/** Why a call to the runtime failed. */
export type RuntimeErrorKind =
  /** The pipe is missing and the client may not start the runtime on its own. */
  | 'not-running'
  /** The start link was opened, but the pipe did not appear in time. */
  | 'start-failed'
  /** `USERDOMAIN` or `USERNAME` is missing, so the pipe's name is unknown. */
  | 'no-account'
  /** The pipe refused the connection. */
  | 'unreachable'
  /** No answer within the call's time limit. */
  | 'timeout'
  /** The connection ended before the answer arrived. */
  | 'closed'
  /** The runtime sent something that is not JSON-RPC. */
  | 'protocol'
  /** The runtime answered with a JSON-RPC error; see `code`. */
  | 'rpc'
  /** The client was disposed (the plugin is unloading). */
  | 'disposed';

/** A failed call to the runtime, with a kind to branch on instead of the message. */
export class RuntimeError extends Error {
  /** What went wrong. */
  readonly kind: RuntimeErrorKind;
  /** The JSON-RPC error code for `rpc` errors. */
  readonly code: number | null;
  /** The JSON-RPC error data for `rpc` errors. */
  readonly data: unknown;

  /**
   * @param kind - What went wrong.
   * @param message - Details for logs; for `rpc` errors the runtime's localized message.
   * @param code - The JSON-RPC error code, for `rpc` errors.
   * @param data - The JSON-RPC error data, for `rpc` errors.
   */
  constructor(kind: RuntimeErrorKind, message: string, code: number | null = null, data: unknown = undefined) {
    super(message);
    this.name = 'RuntimeError';
    this.kind = kind;
    this.code = code;
    this.data = data;
  }
}

/**
 * Whether `error` is a JSON-RPC error of the runtime with the given code.
 *
 * @param error - Anything a call rejected with.
 * @param code - One of {@link RpcCode}.
 * @returns True for a {@link RuntimeError} of kind `rpc` with that code.
 */
export function isRpcError(error: unknown, code: number): boolean {
  return error instanceof RuntimeError && error.kind === 'rpc' && error.code === code;
}
