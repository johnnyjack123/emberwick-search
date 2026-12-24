import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { LineSplitter, encodeRequest, parseMessage } from '../src/runtime/jsonrpc.ts';
import { parseRegQuery, parseWhoamiSid, pipeForSid, pipePath } from '../src/runtime/locate.ts';

describe('LineSplitter', () => {
  /** Feeds chunks and collects lines and overflow reports. */
  function split(chunks: Buffer[], max = 1024): { lines: string[]; tooLarge: number } {
    const splitter = new LineSplitter(max);
    const lines: string[] = [];
    let tooLarge = 0;
    for (const chunk of chunks) {
      splitter.push(
        chunk,
        (l) => lines.push(l),
        () => tooLarge++,
      );
    }
    return { lines, tooLarge };
  }

  it('splits lines, strips CR and skips empty lines', () => {
    assert.deepEqual(split([Buffer.from('a\r\n\nb\n')]).lines, ['a', 'b']);
  });

  it('joins lines and characters split across chunks', () => {
    const bytes = Buffer.from('{"t":"Grüße"}\n', 'utf8');
    const cut = bytes.indexOf(0xc3) + 1;
    assert.deepEqual(split([bytes.subarray(0, cut), bytes.subarray(cut)]).lines, ['{"t":"Grüße"}']);
  });

  it('drops a line over the limit and goes on with the next', () => {
    const { lines, tooLarge } = split([Buffer.from('x'.repeat(20)), Buffer.from('y'.repeat(20) + '\nok\n')], 16);
    assert.deepEqual(lines, ['ok']);
    assert.equal(tooLarge, 1);
  });
});

describe('parseMessage', () => {
  it('recognizes results, errors and notifications', () => {
    assert.deepEqual(parseMessage('{"jsonrpc":"2.0","id":1,"result":{"a":1}}'), {
      kind: 'response',
      id: 1,
      result: { a: 1 },
    });
    assert.deepEqual(parseMessage('{"jsonrpc":"2.0","id":2,"error":{"code":-32009,"message":"nein"}}'), {
      kind: 'response',
      id: 2,
      error: { code: -32009, message: 'nein', data: undefined },
    });
    assert.deepEqual(parseMessage('{"jsonrpc":"2.0","method":"index.progress","params":{"done":1}}'), {
      kind: 'notification',
      method: 'index.progress',
      params: { done: 1 },
    });
  });

  it('rejects what is not JSON-RPC', () => {
    assert.equal(parseMessage('nope').kind, 'invalid');
    assert.equal(parseMessage('[1]').kind, 'invalid');
    assert.equal(parseMessage('{"id":1}').kind, 'invalid');
  });

  it('encodes one request per line', () => {
    assert.equal(
      encodeRequest(3, 'index.search', { query: 'Brot' }),
      '{"jsonrpc":"2.0","id":3,"method":"index.search","params":{"query":"Brot"}}\n',
    );
  });
});

describe('locating the runtime', () => {
  it('parses reg.exe output', () => {
    const out = [
      '',
      'HKEY_CURRENT_USER\\Software\\Emberwick\\Runtime',
      '    Path    REG_SZ    "C:\\Users\\me\\AppData\\Local\\Programs\\Emberwick\\emberwick.exe"',
      '    Pipe    REG_SZ    \\\\.\\pipe\\Emberwick.Runtime.S-1-5-21-1-2-3-1001',
      '    Count    REG_DWORD    0x1',
      '',
    ].join('\r\n');
    assert.deepEqual(parseRegQuery(out), {
      Path: 'C:\\Users\\me\\AppData\\Local\\Programs\\Emberwick\\emberwick.exe',
      Pipe: '\\\\.\\pipe\\Emberwick.Runtime.S-1-5-21-1-2-3-1001',
    });
  });

  it('parses the SID from whoami and builds the pipe name', () => {
    const sid = parseWhoamiSid('"rechner\\me","S-1-5-21-111-222-333-1001"\r\n');
    assert.equal(sid, 'S-1-5-21-111-222-333-1001');
    assert.equal(pipeForSid(sid), '\\\\.\\pipe\\Emberwick.Runtime.S-1-5-21-111-222-333-1001');
    assert.equal(pipeForSid(null), '\\\\.\\pipe\\Emberwick.Runtime');
    assert.equal(parseWhoamiSid('nothing'), null);
  });

  it('accepts bare and full pipe names', () => {
    assert.equal(pipePath('Emberwick.Runtime.test'), '\\\\.\\pipe\\Emberwick.Runtime.test');
    assert.equal(pipePath('\\\\.\\PIPE\\x'), '\\\\.\\PIPE\\x');
  });
});
