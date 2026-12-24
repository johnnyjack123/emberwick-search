import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import './window-shim.ts';

import { PROTOCOL_VERSION, RUNTIME_CLIENT_NAME } from '../src/constants.ts';
import { RuntimeClient, type RuntimeClientOptions } from '../src/runtime/client.ts';
import { RpcCode, RuntimeError } from '../src/runtime/errors.ts';
import { type FakeRuntime, FakeRpcError, startFakeRuntime, testPipeName } from './fake-runtime.ts';

/** Things to clean up after each test. */
const cleanup: (() => unknown)[] = [];

afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) {
    await fn();
  }
});

/** A client for `pipe` that must never start anything unless a test says so. */
function clientFor(pipe: string, overrides: Partial<RuntimeClientOptions> = {}): RuntimeClient {
  const client = new RuntimeClient({
    clientName: RUNTIME_CLIENT_NAME,
    clientVersion: '0.1.0-test',
    resolvePipe: () => pipe,
    startRuntime: () => {
      assert.fail('test: nothing may be started');
    },
    autoStart: () => false,
    idleMs: 60_000,
    connectTimeoutMs: 2_000,
    retryMs: 10,
    ...overrides,
  });
  cleanup.push(() => client.dispose());
  return client;
}

/** Starts a fake runtime that is closed after the test. */
async function fake(handlers: Parameters<typeof startFakeRuntime>[0] = {}, pipe?: string): Promise<FakeRuntime> {
  const runtime = await startFakeRuntime(handlers, pipe);
  cleanup.push(() => runtime.close());
  return runtime;
}

/** Rejection of `promise` as a RuntimeError. */
async function rejection(promise: Promise<unknown>): Promise<RuntimeError> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof RuntimeError, `expected a RuntimeError, got ${String(error)}`);
    return error;
  }
  assert.fail('expected the call to fail');
}

describe('RuntimeClient against a fake runtime', () => {
  it('says hello first, then searches', async () => {
    const runtime = await fake({
      'index.search': (params) => ({
        query: params['query'],
        results: [{ path: 'C:\\Tresor\\Brot.md', title: 'Brot', score: 0.6 }],
        indexes: [],
      }),
    });
    const client = clientFor(runtime.pipe);
    const result = await client.call<{ results: unknown[] }>('index.search', { query: 'Brot backen', k: 5 });
    assert.equal(result.results.length, 1);
    assert.deepEqual(
      runtime.received.map((r) => r.method),
      ['runtime.hello', 'index.search'],
    );
    assert.deepEqual(runtime.received[0]?.params, {
      client: RUNTIME_CLIENT_NAME,
      version: '0.1.0-test',
      protocol: PROTOCOL_VERSION,
    });
    assert.deepEqual(runtime.received[1]?.params, { query: 'Brot backen', k: 5 });
    assert.equal((client.hello as { runtime: string }).runtime, 'Fake Runtime');
    assert.ok(client.connected);
  });

  it('runs calls in parallel on one connection and matches answers by id', async () => {
    const runtime = await fake({
      slow: () => new Promise((resolve) => setTimeout(() => resolve('slow'), 50)),
      fast: () => 'fast',
    });
    const client = clientFor(runtime.pipe);
    const [slow, fast] = await Promise.all([client.call('slow'), client.call('fast')]);
    assert.equal(slow, 'slow');
    assert.equal(fast, 'fast');
    assert.equal(runtime.accepted(), 1);
  });

  it('turns JSON-RPC errors into RuntimeErrors with their code', async () => {
    const runtime = await fake({
      'index.search': () => {
        throw new FakeRpcError(RpcCode.NOT_APPROVED, 'Dieser Ordner ist nicht freigegeben.');
      },
    });
    const client = clientFor(runtime.pipe);
    const error = await rejection(client.call('index.search', { query: 'x' }));
    assert.equal(error.kind, 'rpc');
    assert.equal(error.code, RpcCode.NOT_APPROVED);
    // The connection survives an error answer.
    await rejection(client.call('index.search', { query: 'y' }));
    assert.equal(runtime.accepted(), 1);
  });

  it('reports a protocol mismatch from hello', async () => {
    const runtime = await fake({
      'runtime.hello': () => {
        throw new FakeRpcError(RpcCode.UNSUPPORTED_PROTOCOL, 'Version 1 wird nicht unterstützt.', { protocol: 2 });
      },
    });
    const client = clientFor(runtime.pipe);
    const error = await rejection(client.call('index.list'));
    assert.equal(error.kind, 'protocol');
    assert.equal(client.connected, false);
    assert.ok(!runtime.received.some((r) => r.method === 'index.list'));
  });

  it('closes the connection when idle and reconnects with a new hello', async () => {
    const runtime = await fake({ 'index.list': () => ({ indexes: [] }) });
    const client = clientFor(runtime.pipe, { idleMs: 50 });
    await client.call('index.list');
    assert.equal(runtime.open(), 1);
    await runtime.waitUntilIdle();
    assert.equal(runtime.open(), 0);
    assert.equal(client.connected, false);
    await client.call('index.list');
    assert.equal(runtime.accepted(), 2);
    assert.deepEqual(
      runtime.received.map((r) => `${r.connection}:${r.method}`),
      ['1:runtime.hello', '1:index.list', '2:runtime.hello', '2:index.list'],
    );
  });

  it('keeps the connection open while a call is still running', async () => {
    const runtime = await fake({
      'index.add_folder': () => new Promise((resolve) => setTimeout(() => resolve({ approved: 'now' }), 150)),
    });
    const client = clientFor(runtime.pipe, { idleMs: 30 });
    const result = await client.call('index.add_folder', { path: 'C:\\Tresor' }, { timeoutMs: 1_000 });
    assert.deepEqual(result, { approved: 'now' });
    assert.equal(runtime.accepted(), 1);
  });

  it('does not start the runtime on its own unless allowed to', async () => {
    let starts = 0;
    const client = clientFor(testPipeName(), {
      startRuntime: () => {
        starts++;
      },
    });
    const error = await rejection(client.call('index.list'));
    assert.equal(error.kind, 'not-running');
    assert.equal(starts, 0);
  });

  it('starts the runtime once when the pipe is missing and connects once it appears', async () => {
    const pipe = testPipeName();
    let starts = 0;
    let connected = 0;
    const client = clientFor(pipe, {
      autoStart: () => true,
      onConnected: () => connected++,
      startRuntime: () => {
        starts++;
        // The real runtime takes a moment until its pipe exists.
        setTimeout(() => {
          void fake({ 'index.list': () => ({ indexes: [] }) }, pipe);
        }, 30);
      },
    });
    assert.deepEqual(await client.call('index.list'), { indexes: [] });
    assert.equal(starts, 1);
    assert.equal(connected, 1);
  });

  it('starts once on request, and the request is used up', async () => {
    const pipe = testPipeName();
    let starts = 0;
    const started: FakeRuntime[] = [];
    const client = clientFor(pipe, {
      startRuntime: () => {
        starts++;
        setTimeout(() => {
          void fake({ 'index.list': () => ({ indexes: [] }) }, pipe).then((r) => started.push(r));
        }, 20);
      },
    });
    assert.equal((await rejection(client.call('index.list'))).kind, 'not-running');
    client.allowStart();
    assert.deepEqual(await client.call('index.list'), { indexes: [] });
    assert.equal(starts, 1);

    // The runtime exits; without a new request the client does not start it again.
    client.close();
    await started[0]?.close();
    assert.equal((await rejection(client.call('index.list'))).kind, 'not-running');
    assert.equal(starts, 1);
  });

  it('gives up when a started runtime never opens its pipe, opening the link only once', async () => {
    let starts = 0;
    let failures = 0;
    const client = clientFor(testPipeName(), {
      autoStart: () => true,
      startRuntime: () => {
        starts++;
      },
      onStartFailed: () => failures++,
      connectTimeoutMs: 150,
    });
    const error = await rejection(client.call('index.list'));
    assert.equal(error.kind, 'start-failed');
    assert.equal(starts, 1);
    assert.equal(failures, 1);
  });

  it('reports a start request that fails at once', async () => {
    const client = clientFor(testPipeName(), {
      autoStart: () => true,
      startRuntime: () => {
        throw new Error('no handler');
      },
    });
    assert.equal((await rejection(client.call('index.list'))).kind, 'start-failed');
  });

  it('reports a pipe name that cannot be derived', async () => {
    const client = clientFor('', {
      autoStart: () => true,
      resolvePipe: () => {
        throw new RuntimeError('no-account', 'USERDOMAIN or USERNAME is not set');
      },
    });
    assert.equal((await rejection(client.call('index.list'))).kind, 'no-account');
  });

  it('delivers notifications to listeners', async () => {
    const runtime = await fake({ 'index.sync': () => ({ queued: 1 }) });
    const client = clientFor(runtime.pipe);
    const seen: unknown[] = [];
    const off = client.onNotification('index.progress', (params) => seen.push(params));
    await client.call('index.sync');
    runtime.notify('index.progress', { index: 'a', phase: 'embed', done: 1, total: 2 });
    runtime.notify('other.notification', {});
    await new Promise((r) => setTimeout(r, 30));
    off();
    runtime.notify('index.progress', { index: 'a', phase: 'embed', done: 2, total: 2 });
    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual(seen, [{ index: 'a', phase: 'embed', done: 1, total: 2 }]);
  });

  it('ignores garbage lines and answers for unknown ids', async () => {
    const runtime = await fake({
      'index.list': () => {
        runtime.sendRaw('this is not json');
        runtime.sendRaw('{"jsonrpc":"2.0","id":999,"result":1}');
        runtime.sendRaw('');
        return { indexes: [] };
      },
    });
    const client = clientFor(runtime.pipe);
    assert.deepEqual(await client.call('index.list'), { indexes: [] });
  });

  it('fails open calls when the runtime goes away, then reconnects', async () => {
    const runtime = await fake({ hang: () => new Promise(() => {}), 'index.list': () => ({ indexes: [] }) });
    const client = clientFor(runtime.pipe);
    const pending = client.call('hang');
    await new Promise((r) => setTimeout(r, 30));
    runtime.dropConnections();
    assert.equal((await rejection(pending)).kind, 'closed');
    assert.deepEqual(await client.call('index.list'), { indexes: [] });
  });

  it('times out a call without an answer', async () => {
    const runtime = await fake({ hang: () => new Promise(() => {}) });
    const client = clientFor(runtime.pipe);
    assert.equal((await rejection(client.call('hang', {}, { timeoutMs: 50 }))).kind, 'timeout');
  });

  it('refuses calls after dispose', async () => {
    const runtime = await fake();
    const client = clientFor(runtime.pipe);
    await client.call('runtime.hello');
    client.dispose();
    assert.equal((await rejection(client.call('index.list'))).kind, 'disposed');
    await runtime.waitUntilIdle();
  });
});
