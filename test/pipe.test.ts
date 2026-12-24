import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ENV_RUNTIME_PIPE } from '../src/constants.ts';
import { RuntimeError } from '../src/runtime/errors.ts';
import { asciiLower, pipeForAccount, pipePath, runtimePipe } from '../src/runtime/pipe.ts';

const PREFIX = '\\\\.\\pipe\\Emberwick.Runtime.';

describe('the runtime pipe name', () => {
  // The same vectors as docs/runtime-api.md ("Pipe-Name") and the runtime's own tests.
  const vectors: [domain: string, user: string, suffix: string][] = [
    ['DESKTOP-ABC123', 'Jonas', '754cd07360a89ac4'],
    ['desktop-abc123', 'JONAS', '754cd07360a89ac4'],
    ['AzureAD', 'JörgÖlmann', '11130cd084906963'],
    ['CONTOSO', 'j.doe', 'a71cbf2098e9dbb7'],
  ];

  for (const [domain, user, suffix] of vectors) {
    it(`hashes ${domain}\\${user}`, () => {
      assert.equal(pipeForAccount(domain, user), `${PREFIX}${suffix}`);
      assert.equal(runtimePipe({ USERDOMAIN: domain, USERNAME: user }), `${PREFIX}${suffix}`);
    });
  }

  it('lowercases only A to Z', () => {
    assert.equal(asciiLower('AzureAD\\JörgÖlmann'), 'azuread\\jörgÖlmann');
    assert.equal(asciiLower('İSTANBUL\\ẞ'), 'İstanbul\\ẞ');
  });

  it('prefers the development override', () => {
    const env = { [ENV_RUNTIME_PIPE]: 'Emberwick.Runtime.test', USERDOMAIN: 'X', USERNAME: 'Y' };
    assert.equal(runtimePipe(env), `${PREFIX}test`);
    assert.equal(runtimePipe({ [ENV_RUNTIME_PIPE]: ' \\\\.\\PIPE\\x ' }), '\\\\.\\PIPE\\x');
  });

  it('accepts bare and full pipe names', () => {
    assert.equal(pipePath('Emberwick.Runtime.test'), `${PREFIX}test`);
    assert.equal(pipePath('\\\\.\\PIPE\\x'), '\\\\.\\PIPE\\x');
  });

  it('reports a missing account instead of guessing a name', () => {
    for (const env of [{}, { USERDOMAIN: 'DESKTOP-ABC123' }, { USERNAME: 'Jonas' }, { USERDOMAIN: '', USERNAME: 'Jonas' }]) {
      assert.throws(
        () => runtimePipe(env),
        (error: unknown) => error instanceof RuntimeError && error.kind === 'no-account',
      );
    }
  });
});
