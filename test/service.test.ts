import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import './window-shim.ts';

import { RUNTIME_CLIENT_NAME, SYNC_POLL_MS } from '../src/constants.ts';
import { RuntimeClient } from '../src/runtime/client.ts';
import { RpcCode, RuntimeError } from '../src/runtime/errors.ts';
import { type RuntimeLike, SemanticService, type VaultAccess, problemFromError } from '../src/service.ts';
import { DEFAULT_SETTINGS } from '../src/settings.ts';
import { FakeRpcError, startFakeRuntime } from './fake-runtime.ts';

const VAULT = 'C:\\Users\\me\\Documents\\Tresor';

/** Answers one method of the scripted runtime. */
type Handler = (params: Record<string, unknown>) => unknown;

/** A scripted stand-in for the runtime client. */
class ScriptedRuntime implements RuntimeLike {
  hello: unknown = { version: '0.2.0', modules: { index: { state: 'idle' }, embed: { state: 'idle' } } };
  readonly calls: { method: string; params: Record<string, unknown> }[] = [];
  readonly handlers: Record<string, Handler>;
  /** Whether `allowStart` was called. */
  startAllowed = false;
  private readonly listeners = new Map<string, Set<(params: unknown) => void>>();

  constructor(handlers: Record<string, Handler>) {
    this.handlers = handlers;
  }

  async call<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    this.calls.push({ method, params });
    const handler = this.handlers[method];
    if (handler === undefined) {
      throw new RuntimeError('rpc', 'Method not found', -32601);
    }
    return (await handler(params)) as T;
  }

  onNotification(method: string, handler: (params: unknown) => void): () => void {
    const set = this.listeners.get(method) ?? new Set();
    this.listeners.set(method, set);
    set.add(handler);
    return () => set.delete(handler);
  }

  emit(method: string, params: unknown): void {
    for (const handler of this.listeners.get(method) ?? []) {
      handler(params);
    }
  }

  methods(): string[] {
    return this.calls.map((c) => c.method);
  }

  allowStart(): void {
    this.startAllowed = true;
  }
}

/** A vault where every mapped path exists. */
const vault: VaultAccess = { basePath: () => VAULT, resolve: (p) => p };

/** `index.list` with the vault shared and ready. */
function sharedList(overrides: Record<string, unknown> = {}): unknown {
  return {
    indexes: [
      { index: 'aaaa', path: VAULT, state: 'ready', files: 3, synced_at: 1, content: ['notes'], ...overrides },
    ],
  };
}

/** One search result inside the vault. */
const brot = { path: `${VAULT}\\Brot.md`, title: 'Brot', heading: 'Teig', line: 3, snippet: 'Mehl', score: 0.6 };

const disposers: (() => unknown)[] = [];
afterEach(async () => {
  for (const d of disposers.splice(0).reverse()) {
    await d();
  }
});

/** A service over `runtime` that is disposed after the test. */
function serviceFor(runtime: RuntimeLike, access: VaultAccess = vault): SemanticService {
  const service = new SemanticService(runtime, access, () => DEFAULT_SETTINGS);
  disposers.push(() => service.dispose());
  return service;
}

describe('SemanticService', () => {
  it('searches only inside the vault and maps the hits', async () => {
    const runtime = new ScriptedRuntime({
      'index.list': () => sharedList(),
      'index.search': () => ({ results: [brot, { ...brot, path: 'C:\\Anderswo\\x.md' }] }),
    });
    const service = serviceFor(runtime);
    const outcome = await service.search('Brot backen');
    assert.equal(outcome.kind, 'hits');
    assert.deepEqual(outcome.kind === 'hits' ? outcome.hits.map((h) => h.path) : [], ['Brot.md']);
    const search = runtime.calls.find((c) => c.method === 'index.search');
    assert.deepEqual(search?.params, {
      query: 'Brot backen',
      mode: 'semantic',
      kind: 'note',
      folder: VAULT,
      k: DEFAULT_SETTINGS.maxResults + 4,
      min_score: DEFAULT_SETTINGS.minScore,
      per_note: true,
    });
  });

  it('reports an unshared vault without searching, and caches that answer', async () => {
    const runtime = new ScriptedRuntime({ 'index.list': () => ({ indexes: [] }) });
    const service = serviceFor(runtime);
    assert.deepEqual(await service.search('Brot backen'), { kind: 'not-shared' });
    assert.deepEqual(await service.search('Kuchen backen'), { kind: 'not-shared' });
    assert.deepEqual(runtime.methods(), ['index.list']);
  });

  it('notices a sharing that was revoked since the last check', async () => {
    const runtime = new ScriptedRuntime({
      'index.list': () => sharedList(),
      'index.search': () => {
        throw new RuntimeError('rpc', 'nicht freigegeben', RpcCode.NOT_APPROVED);
      },
    });
    const service = serviceFor(runtime);
    assert.deepEqual(await service.search('Brot backen'), { kind: 'not-shared' });
    const state = service.snapshot.state;
    assert.equal(state.kind === 'ready' ? state.vault.coverage : null, 'none');
  });

  it('explains a missing runtime and a missing model', async () => {
    const missing = new ScriptedRuntime({
      'index.list': () => {
        throw new RuntimeError('not-running', 'pipe missing');
      },
    });
    assert.deepEqual(await serviceFor(missing).search('Brot backen'), {
      kind: 'problem',
      problem: 'not-running',
      detail: null,
    });

    const noModel = new ScriptedRuntime({ 'index.list': () => sharedList() });
    noModel.hello = { modules: { index: { state: 'idle' }, embed: { state: 'not_installed' } } };
    const outcome = await serviceFor(noModel).search('Brot backen');
    assert.equal(outcome.kind === 'problem' ? outcome.problem : null, 'model-missing');
    assert.ok(!noModel.methods().includes('index.search'));
  });

  it('starts the runtime on request and shows that it is starting', async () => {
    const runtime = new ScriptedRuntime({});
    runtime.handlers['index.list'] = () => {
      if (!runtime.startAllowed) {
        throw new RuntimeError('not-running', 'pipe missing');
      }
      return sharedList();
    };
    const service = serviceFor(runtime);
    assert.equal((await service.refreshStatus()).kind, 'problem');
    const seen: string[] = [];
    service.subscribe((snapshot) => seen.push(snapshot.state.kind));
    const state = await service.startRuntime();
    assert.equal(state.kind, 'ready');
    assert.deepEqual(seen, ['starting', 'ready']);
  });

  it('explains a failed start and a missing account', () => {
    assert.deepEqual(problemFromError(new RuntimeError('start-failed', 'no pipe')), {
      problem: 'start-failed',
      detail: null,
    });
    assert.deepEqual(problemFromError(new RuntimeError('no-account', 'no USERNAME')), {
      problem: 'no-account',
      detail: null,
    });
  });

  it('explains a vault that is not a local folder', async () => {
    const runtime = new ScriptedRuntime({});
    const outcome = await serviceFor(runtime, { basePath: () => null, resolve: () => null }).search('Brot backen');
    assert.equal(outcome.kind === 'problem' ? outcome.problem : null, 'no-vault-path');
    assert.deepEqual(runtime.calls, []);
  });

  it('shares the vault through the consent flow and reloads the status', async () => {
    let shared = false;
    const runtime = new ScriptedRuntime({
      'index.list': () => (shared ? sharedList({ state: 'queued', synced_at: null }) : { indexes: [] }),
      'index.add_folder': (params) => {
        assert.deepEqual(params, { path: VAULT, kind: 'notes' });
        shared = true;
        return { index: 'aaaa', approved: 'now' };
      },
    });
    const service = serviceFor(runtime);
    await service.refreshStatus();
    const seen: string[] = [];
    service.subscribe((s) => seen.push(s.share.state));
    assert.equal(await service.shareVault(), true);
    assert.deepEqual(seen.slice(0, 2), ['waiting', 'idle']);
    const state = service.snapshot.state;
    assert.equal(state.kind === 'ready' ? state.vault.state : null, 'queued');
  });

  it('remembers a declined or unanswered request', async () => {
    const runtime = new ScriptedRuntime({
      'index.list': () => ({ indexes: [] }),
      'index.add_folder': () => {
        throw new RuntimeError('rpc', 'abgelehnt', RpcCode.CONSENT_DENIED);
      },
    });
    const service = serviceFor(runtime);
    assert.equal(await service.shareVault(), false);
    assert.equal(service.snapshot.share.state, 'denied');

    runtime.handlers['index.add_folder'] = () => {
      throw new RuntimeError('rpc', 'keine Verwaltung', RpcCode.CONSENT_UNAVAILABLE);
    };
    assert.equal(await service.shareVault(), false);
    assert.equal(service.snapshot.share.state, 'no-manager');
  });

  it('moves the progress with notifications and reloads when a sync is done', async () => {
    const runtime = new ScriptedRuntime({ 'index.list': () => sharedList({ state: 'syncing' }) });
    const service = serviceFor(runtime);
    await service.refreshStatus();
    runtime.emit('index.progress', { index: 'aaaa', phase: 'embed', done: 7, total: 20 });
    const state = service.snapshot.state;
    assert.deepEqual(state.kind === 'ready' ? state.vault.progress : null, { phase: 'embed', done: 7, total: 20 });
    runtime.emit('index.progress', { index: 'aaaa', phase: 'done', report: {} });
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(runtime.methods(), ['index.list', 'index.list']);
  });

  it('polls only while a panel watches a sync', async (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const runtime = new ScriptedRuntime({ 'index.list': () => sharedList({ state: 'syncing' }) });
    const service = serviceFor(runtime);
    await service.refreshStatus();
    t.mock.timers.tick(SYNC_POLL_MS * 3);
    assert.equal(runtime.calls.length, 1);
    const release = service.watch();
    t.mock.timers.tick(SYNC_POLL_MS);
    await new Promise((r) => setImmediate(r));
    assert.equal(runtime.calls.length, 2);
    release();
    t.mock.timers.tick(SYNC_POLL_MS * 3);
    assert.equal(runtime.calls.length, 2);
  });

  it('runs end to end over a pipe with the real client', async () => {
    const fake = await startFakeRuntime({
      'index.list': () => sharedList(),
      'index.search': (params) => {
        if (params['folder'] !== VAULT) {
          throw new FakeRpcError(RpcCode.NOT_APPROVED, 'nicht freigegeben');
        }
        return { results: [brot], indexes: [] };
      },
    });
    disposers.push(() => fake.close());
    const client = new RuntimeClient({
      clientName: RUNTIME_CLIENT_NAME,
      clientVersion: 'test',
      resolvePipe: () => fake.pipe,
      startRuntime: () => {
        assert.fail('test: nothing may be started');
      },
      idleMs: 30,
    });
    disposers.push(() => client.dispose());
    const service = serviceFor(client);
    const outcome = await service.search('Brot backen');
    assert.equal(outcome.kind === 'hits' ? outcome.hits[0]?.path : null, 'Brot.md');
    const state = service.snapshot.state;
    assert.equal(state.kind === 'ready' ? state.runtimeVersion : null, '0.0.0-test');
    await fake.waitUntilIdle();
    assert.equal(client.connected, false);
  });
});
