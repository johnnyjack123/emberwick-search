import { connect, type Socket } from 'node:net';

import {
  CONNECT_RETRY_MS,
  CONNECT_TIMEOUT_MS,
  DEFAULT_CALL_TIMEOUT_MS,
  IDLE_CLOSE_MS,
  PROTOCOL_VERSION,
  RESTART_AFTER_MS,
} from '../constants.ts';
import { RpcCode, RuntimeError } from './errors.ts';
import { LineSplitter, encodeRequest, parseMessage } from './jsonrpc.ts';

/** Longest line accepted from the runtime. Search answers are small; this is a safety net. */
const MAX_LINE_BYTES = 16 * 1024 * 1024;

/** How a {@link RuntimeClient} finds, starts and greets the runtime. */
export interface RuntimeClientOptions {
  /** Name for `runtime.hello`; with Obsidian's program folder the identity approvals bind to. */
  clientName: string;
  /** Version for `runtime.hello`, for the runtime's log. */
  clientVersion: string;
  /** The full pipe path to connect to. */
  resolvePipe: () => Promise<string>;
  /**
   * Starts the runtime because its pipe is missing. Rejects with a `not-installed`
   * {@link RuntimeError} when there is nothing to start.
   */
  startRuntime: () => Promise<void>;
  /** Close the connection after this long without open calls. */
  idleMs?: number;
  /** Give up connecting (and starting) after this long. */
  connectTimeoutMs?: number;
  /** Pause between attempts while the pipe is missing. */
  retryMs?: number;
  /** Start again if the pipe has not appeared after this long. */
  restartAfterMs?: number;
  /** Receives diagnostics without content (no queries, no results). */
  log?: (message: string) => void;
}

/** Options of one call. */
export interface CallOptions {
  /** Reject with a `timeout` error after this long. */
  timeoutMs?: number;
}

/** Receives the `params` of a notification. */
export type NotificationHandler = (params: unknown) => void;

/** An open call waiting for its answer. */
interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: RuntimeError) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** One pipe connection with its own ids and open calls. */
class Connection {
  readonly socket: Socket;
  readonly pending = new Map<number, Pending>();
  private nextId = 1;
  closed = false;

  constructor(socket: Socket) {
    this.socket = socket;
  }

  send(method: string, params: Record<string, unknown>, timeoutMs: number): Promise<unknown> {
    if (this.closed) {
      return Promise.reject(new RuntimeError('closed', 'connection closed'));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) {
          reject(new RuntimeError('timeout', `${method} took longer than ${timeoutMs} ms`));
        }
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.write(encodeRequest(id, method, params));
    });
  }

  /** Rejects every open call; the connection is unusable afterwards. */
  fail(error: RuntimeError): void {
    this.closed = true;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(error);
    }
    this.pending.clear();
  }
}

/** Waits `ms` milliseconds. */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Opens the pipe once; rejects with Node's error (`ENOENT` when it does not exist). */
function openPipe(path: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = connect({ path });
    const onError = (error: Error): void => {
      socket.destroy();
      reject(error);
    };
    socket.once('error', onError);
    socket.once('connect', () => {
      socket.off('error', onError);
      resolve(socket);
    });
  });
}

/**
 * JSON-RPC client of the local runtime over its named pipe.
 *
 * Connects on demand, introduces itself with `runtime.hello` on every new connection
 * (approvals are bound to that name), starts the runtime when its pipe is missing, and
 * closes the connection after a short idle time: the runtime ends itself when no client
 * is connected, and must keep doing so.
 */
export class RuntimeClient {
  private readonly options: RuntimeClientOptions;
  private readonly listeners = new Map<string, Set<NotificationHandler>>();
  private connection: Connection | null = null;
  private connecting: Promise<Connection> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private helloResult: unknown = null;

  /**
   * @param options - How to find, start and greet the runtime.
   */
  constructor(options: RuntimeClientOptions) {
    this.options = options;
  }

  /** Whether a connection is open right now. */
  get connected(): boolean {
    return this.connection !== null && !this.connection.closed;
  }

  /** The result of the latest `runtime.hello`, or null before the first connection. */
  get hello(): unknown {
    return this.helloResult;
  }

  /**
   * Calls a method of the runtime, connecting (and starting it) first if needed.
   *
   * @param method - Method name, e.g. `index.search`.
   * @param params - Named parameters.
   * @param options - Time limit of this call.
   * @returns The call's `result`.
   * @throws {RuntimeError} `rpc` with the runtime's code, or `not-installed`,
   *   `start-failed`, `unreachable`, `timeout`, `closed`, `protocol`, `disposed`.
   */
  async call<T = unknown>(method: string, params: Record<string, unknown> = {}, options: CallOptions = {}): Promise<T> {
    this.clearIdle();
    let connection: Connection;
    try {
      connection = await this.ensureConnection();
    } catch (error) {
      this.scheduleIdle();
      throw error;
    }
    try {
      return (await connection.send(method, params, options.timeoutMs ?? DEFAULT_CALL_TIMEOUT_MS)) as T;
    } finally {
      this.scheduleIdle();
    }
  }

  /**
   * Listens to a notification, e.g. `index.progress`. Notifications only arrive while a
   * connection is open.
   *
   * @param method - Notification name.
   * @param handler - Gets the notification's `params`.
   * @returns A function that removes the listener.
   */
  onNotification(method: string, handler: NotificationHandler): () => void {
    let set = this.listeners.get(method);
    if (set === undefined) {
      set = new Set();
      this.listeners.set(method, set);
    }
    set.add(handler);
    return () => {
      set.delete(handler);
    };
  }

  /** Closes the connection now; the next call opens a new one. */
  close(): void {
    this.clearIdle();
    const connection = this.connection;
    this.connection = null;
    if (connection !== null) {
      connection.fail(new RuntimeError('closed', 'connection closed by the client'));
      connection.socket.destroy();
    }
  }

  /** Closes the connection and refuses every later call. For the plugin's unload. */
  dispose(): void {
    this.disposed = true;
    this.close();
    this.listeners.clear();
  }

  private ensureConnection(): Promise<Connection> {
    if (this.disposed) {
      return Promise.reject(new RuntimeError('disposed', 'client disposed'));
    }
    if (this.connection !== null && !this.connection.closed) {
      return Promise.resolve(this.connection);
    }
    this.connecting ??= this.openConnection().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private async openConnection(): Promise<Connection> {
    const socket = await this.connectOrStart(await this.options.resolvePipe());
    if (this.disposed) {
      socket.destroy();
      throw new RuntimeError('disposed', 'client disposed');
    }
    const connection = new Connection(socket);
    this.wire(connection);
    try {
      this.helloResult = await connection.send(
        'runtime.hello',
        { client: this.options.clientName, version: this.options.clientVersion, protocol: PROTOCOL_VERSION },
        DEFAULT_CALL_TIMEOUT_MS,
      );
    } catch (error) {
      connection.fail(error instanceof RuntimeError ? error : new RuntimeError('protocol', String(error)));
      socket.destroy();
      throw error;
    }
    this.connection = connection;
    return connection;
  }

  /** Opens the pipe; while it is missing, starts the runtime and tries again. */
  private async connectOrStart(path: string): Promise<Socket> {
    const timeout = this.options.connectTimeoutMs ?? CONNECT_TIMEOUT_MS;
    const retry = this.options.retryMs ?? CONNECT_RETRY_MS;
    const restartAfter = this.options.restartAfterMs ?? RESTART_AFTER_MS;
    const deadline = Date.now() + timeout;
    let startedAt: number | null = null;
    for (;;) {
      if (this.disposed) {
        throw new RuntimeError('disposed', 'client disposed');
      }
      try {
        return await openPipe(path);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== 'ENOENT') {
          throw new RuntimeError('unreachable', `${path}: ${code ?? String(error)}`);
        }
      }
      // Not running, or an idle runtime just stopped accepting: start one. A runtime
      // that is still exiting hands over to it.
      if (startedAt === null || Date.now() - startedAt >= restartAfter) {
        this.options.log?.(startedAt === null ? 'starting the runtime' : 'starting the runtime again');
        await this.options.startRuntime();
        startedAt = Date.now();
      }
      if (Date.now() >= deadline) {
        throw new RuntimeError('unreachable', `${path} did not appear within ${timeout} ms`);
      }
      await sleep(retry);
    }
  }

  private wire(connection: Connection): void {
    const splitter = new LineSplitter(MAX_LINE_BYTES);
    connection.socket.on('data', (chunk: Buffer) => {
      splitter.push(
        chunk,
        (line) => this.handleLine(connection, line),
        () => this.options.log?.('dropped a line that exceeded the size limit'),
      );
    });
    const end = (reason: string): void => {
      connection.fail(new RuntimeError('closed', reason));
      if (this.connection === connection) {
        this.connection = null;
        this.clearIdle();
      }
    };
    connection.socket.on('error', (error) => end(`connection error: ${error.message}`));
    connection.socket.on('close', () => end('connection closed by the runtime'));
  }

  private handleLine(connection: Connection, line: string): void {
    const message = parseMessage(line);
    if (message.kind === 'invalid') {
      this.options.log?.(`ignored a message from the runtime: ${message.reason}`);
      return;
    }
    if (message.kind === 'notification') {
      for (const handler of this.listeners.get(message.method) ?? []) {
        try {
          handler(message.params);
        } catch (error) {
          this.options.log?.(`notification handler failed: ${String(error)}`);
        }
      }
      return;
    }
    if (typeof message.id !== 'number') {
      // `null` answers a line the runtime could not parse; with several calls open it is
      // impossible to tell whose, and our own lines are always valid JSON.
      this.options.log?.('the runtime could not parse a request');
      return;
    }
    const pending = connection.pending.get(message.id);
    if (pending === undefined) {
      return;
    }
    connection.pending.delete(message.id);
    clearTimeout(pending.timer);
    if (message.error !== undefined) {
      const { code, message: text, data } = message.error;
      pending.reject(
        new RuntimeError(code === RpcCode.UNSUPPORTED_PROTOCOL ? 'protocol' : 'rpc', text, code, data),
      );
    } else {
      pending.resolve(message.result);
    }
  }

  private scheduleIdle(): void {
    this.clearIdle();
    const connection = this.connection;
    if (connection === null || connection.pending.size > 0 || this.connecting !== null) {
      return;
    }
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.connection === connection && connection.pending.size === 0) {
        this.options.log?.('closing the idle connection');
        this.close();
      }
    }, this.options.idleMs ?? IDLE_CLOSE_MS);
  }

  private clearIdle(): void {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }
}
