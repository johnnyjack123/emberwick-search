/**
 * Wire format of the runtime: JSON-RPC 2.0, one UTF-8 JSON object per line. Pure; the
 * transport lives in `client.ts`.
 */

/** An answer to a request, matched by `id`. */
export interface RpcResponse {
  /** Discriminates the message type. */
  kind: 'response';
  /** The request's id; null when the runtime could not parse the request at all. */
  id: number | string | null;
  /** The result, when there is no error. */
  result?: unknown;
  /** The error, when the call failed. */
  error?: { code: number; message: string; data?: unknown };
}

/** A message the runtime sent without being asked, e.g. `index.progress`. */
export interface RpcNotification {
  /** Discriminates the message type. */
  kind: 'notification';
  /** Notification name. */
  method: string;
  /** Its parameters. */
  params: unknown;
}

/** A line that is neither, e.g. invalid JSON. */
export interface RpcInvalid {
  /** Discriminates the message type. */
  kind: 'invalid';
  /** Why the line was rejected, for logs. */
  reason: string;
}

/** Any incoming line, parsed. */
export type IncomingMessage = RpcResponse | RpcNotification | RpcInvalid;

/**
 * Serializes one request as a line.
 *
 * @param id - Request id, unique on this connection.
 * @param method - Method name, e.g. `index.search`.
 * @param params - Named parameters.
 * @returns The JSON text with a trailing `\n`.
 */
export function encodeRequest(id: number, method: string, params: Record<string, unknown>): string {
  return `${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`;
}

/**
 * Parses one line from the runtime.
 *
 * @param line - One line without its line break.
 * @returns A response, a notification, or `invalid` with the reason.
 */
export function parseMessage(line: string): IncomingMessage {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return { kind: 'invalid', reason: 'not JSON' };
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { kind: 'invalid', reason: 'not an object' };
  }
  const msg = value as Record<string, unknown>;
  if (typeof msg['method'] === 'string' && !('id' in msg)) {
    return { kind: 'notification', method: msg['method'], params: msg['params'] };
  }
  const id = msg['id'];
  if (typeof id !== 'number' && typeof id !== 'string' && id !== null) {
    return { kind: 'invalid', reason: 'no id' };
  }
  const error = msg['error'];
  if (typeof error === 'object' && error !== null) {
    const e = error as Record<string, unknown>;
    return {
      kind: 'response',
      id,
      error: {
        code: typeof e['code'] === 'number' ? e['code'] : 0,
        message: typeof e['message'] === 'string' ? e['message'] : '',
        data: e['data'],
      },
    };
  }
  if (!('result' in msg)) {
    return { kind: 'invalid', reason: 'neither result nor error' };
  }
  return { kind: 'response', id, result: msg['result'] };
}

/**
 * Splits a byte stream into lines. Works on bytes, so a multi-byte UTF-8 character split
 * across two chunks is decoded whole. A line longer than the limit is reported once and
 * dropped up to its line break, so a broken peer cannot grow the buffer without bound.
 */
export class LineSplitter {
  private readonly maxLineBytes: number;
  private parts: Buffer[] = [];
  private size = 0;
  private discarding = false;

  /**
   * @param maxLineBytes - Longest accepted line in bytes.
   */
  constructor(maxLineBytes: number) {
    this.maxLineBytes = maxLineBytes;
  }

  /**
   * Feeds received bytes.
   *
   * @param chunk - Bytes as they arrived.
   * @param onLine - Gets every complete, non-empty line, without `\r\n` or `\n`.
   * @param onTooLarge - Called once for each line that exceeded the limit.
   */
  push(chunk: Buffer, onLine: (line: string) => void, onTooLarge: () => void): void {
    let start = 0;
    for (;;) {
      const nl = chunk.indexOf(0x0a, start);
      const end = nl === -1 ? chunk.length : nl;
      const piece = chunk.subarray(start, end);
      if (!this.discarding) {
        if (this.size + piece.length > this.maxLineBytes) {
          this.discarding = true;
          this.parts = [];
          this.size = 0;
          onTooLarge();
        } else if (piece.length > 0) {
          this.parts.push(piece);
          this.size += piece.length;
        }
      }
      if (nl === -1) {
        return;
      }
      if (!this.discarding) {
        let line = Buffer.concat(this.parts, this.size).toString('utf8');
        if (line.endsWith('\r')) {
          line = line.slice(0, -1);
        }
        if (line.trim() !== '') {
          onLine(line);
        }
      }
      this.parts = [];
      this.size = 0;
      this.discarding = false;
      start = nl + 1;
    }
  }
}
