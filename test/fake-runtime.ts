import { randomUUID } from 'node:crypto';
import { type Server, type Socket, createServer } from 'node:net';

/** A JSON-RPC error a fake handler throws to answer with `error`. */
export class FakeRpcError extends Error {
  /** JSON-RPC error code. */
  readonly code: number;
  /** JSON-RPC error data. */
  readonly data: unknown;

  /**
   * @param code - JSON-RPC error code.
   * @param message - Error message.
   * @param data - Optional error data.
   */
  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

/** Answers one method; returns the result, throws {@link FakeRpcError}, or never settles. */
export type FakeHandler = (params: Record<string, unknown>, socket: Socket) => unknown;

/** A request the fake runtime received. */
export interface ReceivedRequest {
  /** Method name. */
  method: string;
  /** Named parameters. */
  params: Record<string, unknown>;
  /** Which connection it came on, counted from 1. */
  connection: number;
}

/** A stand-in for the runtime on a test pipe: line-framed JSON-RPC, scripted answers. */
export interface FakeRuntime {
  /** The full pipe path it listens on. */
  readonly pipe: string;
  /** Every request received, in order. */
  readonly received: ReceivedRequest[];
  /** Connections accepted so far. */
  accepted(): number;
  /** Connections open right now. */
  open(): number;
  /** Resolves once no connection is open (immediately if none is). */
  waitUntilIdle(): Promise<void>;
  /** Sends a notification to every open connection. */
  notify(method: string, params: unknown): void;
  /** Writes a raw line to every open connection. */
  sendRaw(line: string): void;
  /** Drops every open connection without a goodbye. */
  dropConnections(): void;
  /** Stops listening and drops every connection. */
  close(): Promise<void>;
}

/**
 * A pipe name nobody else uses, never the real runtime's.
 *
 * @returns A full pipe path.
 */
export function testPipeName(): string {
  return `\\\\.\\pipe\\emberwick-search-test-${process.pid}-${randomUUID()}`;
}

/**
 * Starts a fake runtime. `runtime.hello` answers like the real one unless a handler
 * overrides it.
 *
 * @param handlers - Answers by method name; unknown methods get -32601.
 * @param pipe - The pipe to listen on; a fresh test pipe by default.
 * @returns The running fake.
 */
export async function startFakeRuntime(
  handlers: Record<string, FakeHandler> = {},
  pipe: string = testPipeName(),
): Promise<FakeRuntime> {
  const sockets = new Set<Socket>();
  const received: ReceivedRequest[] = [];
  const idleWaiters: (() => void)[] = [];
  let accepted = 0;

  const all: Record<string, FakeHandler> = {
    'runtime.hello': () => ({
      runtime: 'Fake Runtime',
      version: '0.0.0-test',
      protocol: 1,
      modules: { index: { state: 'idle' }, embed: { state: 'idle' } },
    }),
    ...handlers,
  };

  const server: Server = createServer((socket) => {
    accepted += 1;
    const connection = accepted;
    sockets.add(socket);
    let buffer = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      let nl = buffer.indexOf('\n');
      while (nl !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        nl = buffer.indexOf('\n');
        const msg = JSON.parse(line) as { id: number; method: string; params: Record<string, unknown> };
        received.push({ method: msg.method, params: msg.params, connection });
        void answer(socket, msg);
      }
    });
    socket.on('error', () => {});
    socket.on('close', () => {
      sockets.delete(socket);
      if (sockets.size === 0) {
        idleWaiters.splice(0).forEach((resolve) => resolve());
      }
    });
  });

  async function answer(socket: Socket, msg: { id: number; method: string; params: Record<string, unknown> }) {
    const handler = all[msg.method];
    let reply: Record<string, unknown>;
    if (handler === undefined) {
      reply = { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } };
    } else {
      try {
        const result = await handler(msg.params ?? {}, socket);
        reply = { jsonrpc: '2.0', id: msg.id, result };
      } catch (error) {
        const e = error instanceof FakeRpcError ? error : new FakeRpcError(-32603, String(error));
        reply = { jsonrpc: '2.0', id: msg.id, error: { code: e.code, message: e.message, data: e.data } };
      }
    }
    if (!socket.destroyed) {
      socket.write(`${JSON.stringify(reply)}\n`);
    }
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(pipe, () => {
      server.off('error', reject);
      resolve();
    });
  });

  return {
    pipe,
    received,
    accepted: () => accepted,
    open: () => sockets.size,
    waitUntilIdle: () =>
      sockets.size === 0 ? Promise.resolve() : new Promise<void>((resolve) => idleWaiters.push(resolve)),
    notify: (method, params) => {
      for (const s of sockets) {
        s.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
      }
    },
    sendRaw: (line) => {
      for (const s of sockets) {
        s.write(`${line}\n`);
      }
    },
    dropConnections: () => {
      for (const s of sockets) {
        s.destroy();
      }
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const s of sockets) {
          s.destroy();
        }
        server.close(() => resolve());
      }),
  };
}
