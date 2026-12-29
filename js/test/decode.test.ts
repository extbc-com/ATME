// Decoder rules that the vectors do not cover.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FLAG_CRITICAL, decode, unusableCriticalBlocks, type Block } from '../src/index.ts';
import { MAGIC, a12, b8 } from './util.ts';

const bytes = (hex: string) => Buffer.from(hex.replaceAll(' ', ''), 'hex');
const TOPIC_OK = bytes('a1 65 746f706963 62 6f6b');            // {"topic": "ok"}
const outcome = (b: Block) => b.status === 'error' ? b.error : b.warnings.join() || 'ok';
const outcomes = (s: string, o = {}) => decode(s, o).blocks.map(outcome);

test('CBOR that is not in the shortest form is accepted (8.1)', () => {
  const cases: [string, unknown][] = [
    ['a1 61 61 18 01', { a: 1 }],
    ['a1 61 61 19 0018', { a: 24 }],
    ['a1 61 61 1a 00000100', { a: 256 }],
    ['a1 61 61 1b 0000000000010000', { a: 65536 }],
    ['a1 61 61 3b 0000000000000000', { a: -1 }],
    ['a1 61 61 78 01 61', { a: 'a' }],
    ['a1 61 61 98 01 01', { a: [1] }],
    ['b9 0001 65 746f706963 62 6f6b', { topic: 'ok' }],        // cbor-x writes maps this way by default
  ];
  for (const [hex, data] of cases) {
    const [b] = decode(a12(bytes(hex))).blocks;
    assert.ok(b.status === 'ok', hex);
    assert.deepEqual(b.data, data, hex);
  }
});

test('CBOR: a repeated key is found even when its length is written differently (8.1)', () => {
  assert.deepEqual(outcomes(a12(bytes('a2 61 61 01 78 01 61 02'))), ['bad_payload']);
});

test('CBOR: a long form does not let a number or a length out of range (8.1)', () => {
  for (const hex of ['1b 0020000000000001', '3b 001fffffffffffff', '7b ffffffffffffffff', 'bb 0000000000000001'])
    assert.deepEqual(outcomes(a12(bytes(hex))), ['bad_payload'], hex);
});

test('CBOR with unsorted keys is accepted (8.1)', () => {
  const [b] = decode(a12(bytes('a2 61 62 01 61 61 02'))).blocks;
  assert.ok(b.status === 'ok');
  assert.deepEqual(b.data, { b: 1, a: 2 });
});

test('CBOR: forbidden items are rejected', () => {
  const cases = {
    'byte string': 'a1 61 61 41 00', tag: 'a1 61 61 c0 61 61', undefined: 'a1 61 61 f7', 'float64': 'a1 61 61 fb 3ff0000000000000',
    'indefinite array': 'a1 61 61 9f ff', 'integer key': 'a1 01 01', 'invalid UTF-8': 'a1 61 61 61 ff', 'extra byte': 'a0 00',
    'huge array length': '9b 000fffffffffffff', 'integer 2^53': '1b 0020000000000000', empty: '',
  };
  for (const [name, hex] of Object.entries(cases)) assert.deepEqual(outcomes(a12(bytes(hex))), ['bad_payload'], name);
});

test('CBOR nesting: 16 levels pass, 17 do not', () => {
  const nested = (levels: number) => bytes('81'.repeat(levels - 1) + '80');
  assert.deepEqual(outcomes(a12(nested(16))), ['ok']);
  assert.deepEqual(outcomes(a12(nested(17))), ['bad_payload']);
});

test('a "__proto__" key is ordinary data and does not change the prototype', () => {
  const [b] = decode(a12(bytes('a1 69 5f5f70726f746f5f5f a1 65 61646d696e f5'))).blocks;
  assert.ok(b.status === 'ok');
  assert.deepEqual(Object.keys(b.data as object), ['__proto__']);
  assert.equal((b.data as any).admin, undefined);
  assert.equal(({} as any).admin, undefined);
});

test('source gives the place of every block in the original string', () => {
  const x = a12(TOPIC_OK), y = b8(TOPIC_OK), cut = x.slice(0, 6);
  const s = `👍${x}middle ${y}\nend${cut} tail`;
  const r = decode(s);
  assert.deepEqual(r.blocks.map(b => s.slice(b.source.start, b.source.end)), [x, y, cut]);
  assert.equal(r.baseText, '👍middle \nend tail');
  assert.deepEqual(r.blocks.map(b => b.position), [1, 8, 12]);
});

test('a block without message_id is a message of its own', () => {
  const alone = a12(TOPIC_OK), first = a12(TOPIC_OK, { sequenceNo: 0 }), second = b8(TOPIC_OK, { sequenceNo: 1 });
  assert.deepEqual(outcomes(alone), ['ok']);
  assert.deepEqual(outcomes(first + second), ['ok', 'ok']);
  assert.deepEqual(outcomes(alone + alone), ['mixed_message_id', 'mixed_message_id']);
  assert.deepEqual(outcomes(first + alone + second), Array(3).fill('mixed_message_id'));
  assert.deepEqual(decode(first + alone).blocks.map(b => b.status === 'ok' && b.messageId), ['0f1e2d3c', null]);
});

test('payload limit: configurable, applies to both alphabets', () => {
  for (const make of [a12, b8]) {
    assert.deepEqual(outcomes(make(TOPIC_OK), { maxPayloadLength: TOPIC_OK.length }), ['ok']);
    assert.deepEqual(outcomes(make(TOPIC_OK), { maxPayloadLength: TOPIC_OK.length - 1 }), ['too_large']);
  }
});

test('default limit is 1 MiB', () => {
  assert.deepEqual(outcomes(a12(Buffer.alloc(1 << 20), { format: 0 })), ['ok']);
  assert.deepEqual(outcomes(a12(Buffer.alloc((1 << 20) + 1), { format: 0 })), ['too_large']);
});

test('private types can be declared as known', () => {
  const s = a12(TOPIC_OK, { type: 0x8001 });
  assert.deepEqual(outcomes(s), ['unknown_type']);
  assert.deepEqual(outcomes(s, { knownTypes: [0x8001] }), ['ok']);
});

test('critical blocks that cannot be used are reported (4.2)', () => {
  const critical = { flags: FLAG_CRITICAL };
  const count = (s: string) => unusableCriticalBlocks(decode(s)).length;
  assert.equal(count(a12(TOPIC_OK, critical)), 0, 'usable');
  assert.equal(count(a12(TOPIC_OK, { ...critical, type: 0x0123 })), 1, 'unknown type');
  assert.equal(count(a12(TOPIC_OK, { ...critical, format: 2 })), 1, 'unsupported format');
  assert.equal(count(a12(bytes('ff'), critical)), 1, 'bad payload');
  assert.equal(count(b8(bytes('ff'), critical)), 1, 'bad payload, B8');
  assert.equal(count(a12(bytes('a0'), critical)), 1, 'schema violation');
  assert.equal(count(a12(bytes('ff'))), 0, 'not critical');
});

test('a damaged critical block is reported if its first two bytes can be read (4.2)', () => {
  const count = (s: string) => unusableCriticalBlocks(decode(s)).length;
  for (const make of [a12, b8]) {
    const s = make(TOPIC_OK, { flags: FLAG_CRITICAL }), lost = s.slice(0, 9) + s.slice(10);
    assert.deepEqual(outcomes(lost).length, 1);
    assert.equal(count(lost), 1, 'a symbol is lost');
    assert.equal(count(s.slice(0, 7)), 1, 'cut by a channel');
    assert.equal(count(s.slice(0, 3)), 0, 'nothing to read');
    const plain = make(TOPIC_OK);
    assert.equal(count(plain.slice(0, 9) + plain.slice(10)), 0, 'not critical');
  }
});

test('ESC before an ordinary character, END and a selector outside a block stay in the text', () => {
  const s = 'a\uE002b\uE001c\uE011';
  const r = decode(s);
  assert.equal(r.baseText, s);
  assert.deepEqual(r.strayService, [1, 3, 5]);
});

test('Braille text without the magic is not a block', () => {
  const s = MAGIC.slice(1) + '\u2801\u00B7';
  assert.deepEqual(decode(s), { baseText: s, blocks: [], strayService: [] });
});

test('strings with lone surrogates do not break the decoder', () => {
  const s = '\uD83D' + a12(TOPIC_OK) + '\uDC4D\uDBFF';
  assert.deepEqual(outcomes(s), ['ok']);
  assert.equal(decode(s).baseText, '\uD83D\uDC4D\uDBFF');
});
