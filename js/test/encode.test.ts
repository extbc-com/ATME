// Encoder rules that the vectors do not cover.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { ANCHOR, AtmeError, anchorText, codePointIndex, decode, encode, type BlockInput, type DecodedBlock } from '../src/index.ts';
import { MAGIC, random } from './util.ts';

const context = { metadataType: 1, data: { topic: 'ok' } };
const good = (s: string) => decode(s).blocks.map(b => { assert.ok(b.status === 'ok', 'error' in b ? b.error : ''); return b as DecodedBlock; });
const throwsCode = (code: string, f: () => unknown, name?: string) =>
  assert.throws(f, (e: unknown) => e instanceof AtmeError && e.code === code, name);

test('by default the block goes to the end and applies to the whole text', () => {
  const s = encode('Grüße!', [context]);
  const [b] = good(s);
  assert.ok(s.startsWith('Grüße!\uE000\uE011') && s.endsWith('\uE001'));
  assert.deepEqual([b.position, b.anchor, b.flags, b.sequenceNo, b.warnings], [6, { type: 0, start: 0, length: 0 }, 0, 0, []]);
});

test('without message_id every call makes a new UUIDv4', () => {
  const ids = [1, 2].map(() => good(encode('', [context]))[0].messageId);
  for (const id of ids) assert.match(id, /^[0-9a-f]{12}4[0-9a-f]{3}[89ab][0-9a-f]{15}$/);
  assert.notEqual(ids[0], ids[1]);
});

test('several blocks: numbered by their place in the string, one message_id', () => {
  const s = encode('abcd', [{ ...context, position: 3 }, { ...context, position: 1 }, { ...context, position: 3, flags: 2 }]);
  const blocks = good(s);
  assert.deepEqual(blocks.map(b => [b.position, b.sequenceNo, b.flags]), [[1, 0, 0], [3, 1, 0], [3, 2, 2]]);
  assert.equal(new Set(blocks.map(b => b.messageId)).size, 1);
  assert.deepEqual(blocks.flatMap(b => b.warnings), []);
});

test('anchor_hash is written for a range and for paragraphs, and only for them', () => {
  const text = '👍 Grüße!\r\n\r\n東京';
  const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);
  const written = (anchor: BlockInput['anchor'], o = {}) => (good(encode(text, [{ ...context, anchor }], o))[0].data as any).anchor_hash;
  assert.equal(written({ type: ANCHOR.range, start: 2, length: 6 }), hash('Grüße!'));
  assert.equal(written({ type: ANCHOR.paragraphs, start: 0, length: 2 }), hash('👍 Grüße!\n東京'));
  assert.equal(written({ type: ANCHOR.range, start: 2, length: 6 }, { anchorHash: false }), undefined);
  assert.equal(written({ type: ANCHOR.text, start: 0, length: 0 }), undefined);
  assert.equal(written({ type: ANCHOR.external, start: 0, length: 0 }), undefined);
});

test('the data object of the caller is not changed', () => {
  const data = { topic: 'ok' };
  encode('abc', [{ metadataType: 1, data, anchor: { type: 1, start: 0, length: 1 } }]);
  assert.deepEqual(data, { topic: 'ok' });
});

test('key order in data does not change the string', () => {
  const o = { messageId: '0'.repeat(32) };
  assert.equal(encode('', [{ metadataType: 1, data: { topic: 'a', role: 'b' } }], o), encode('', [{ metadataType: 1, data: { role: 'b', topic: 'a' } }], o));
});

test('data that does not match the schema of its type is rejected', () => {
  throwsCode('schema_violation', () => encode('', [{ metadataType: 9, data: { kind: 'meeting', start: 'tomorrow' } }]));
});

test('values outside the data model are rejected', () => {
  const circular: any = {}; circular.x = circular;
  const values: Record<string, unknown> = {
    float: 1.5, NaN: NaN, Infinity: Infinity, '2^53': 2 ** 53, undefined: undefined, Date: new Date(), Map: new Map(), function: () => 1,
    bigint: 1n, 'lone surrogate': '\uD83D', circular,
  };
  for (const [name, x] of Object.entries(values)) {
    throwsCode('bad_payload', () => encode('', [{ metadataType: 0xFF00, data: { x } as any }]), name);
  }
});

test('a large array is written without a stack overflow', () => {
  const items = [Array.from({ length: 300_000 }, (_, i) => i % 24)];
  assert.deepEqual(good(encode('', [{ metadataType: 0xFF00, data: { items } }]))[0].data, { items });
});

test('anchors that do not fit the text are rejected', () => {
  const anchors = [[0, 0, 1], [1, 0, 0], [1, 3, 2], [1, -1, 2], [1, 0.5, 1], [2, 1, 1], [3, 1, 0], [4, 0, 0]];
  for (const [type, start, length] of anchors) {
    throwsCode('invalid_anchor', () => encode('abcd', [{ ...context, anchor: { type, start, length } }]), `${type} ${start} ${length}`);
  }
});

test('wrong arguments are rejected', () => {
  throwsCode('invalid_text', () => encode('a\uD83Db', [context]));
  throwsCode('invalid_argument', () => encode('ab', [{ ...context, position: 3 }]), 'position after the end');
  throwsCode('invalid_argument', () => encode('', [{ ...context, flags: 4 }]), 'reserved flag');
  throwsCode('invalid_argument', () => encode('', [context], { messageId: 'abc' }), 'message id');
  throwsCode('invalid_argument', () => encode('', [{ metadataType: 1 }]), 'no data and no payload');
  throwsCode('invalid_argument', () => encode('', [{ ...context, payload: new Uint8Array() }]), 'both data and payload');
});

test('metadata_type ranges (8.2, 8.4, 8.5)', () => {
  const data = { schema: 'sk.example.note/1' };
  throwsCode('invalid_argument', () => encode('', [{ metadataType: 0, data }]), 'not assigned');
  throwsCode('invalid_argument', () => encode('', [{ metadataType: 0x000B, data }]), 'reserved');
  throwsCode('invalid_argument', () => encode('', [{ metadataType: 0x10000, data }]), 'over 16 bits');
  throwsCode('invalid_argument', () => encode('', [{ metadataType: 9, payload: new Uint8Array(1) }]), 'raw payload in a base type');
  throwsCode('invalid_argument', () => encode('', [{ metadataType: 0x8000, data: { a: 1 } }]), 'private type without schema');
  assert.equal(good(encode('', [{ metadataType: 0x8000, data }])).length, 1);
  assert.equal(good(encode('', [{ metadataType: 0x8000, payload: new Uint8Array(1) }])).length, 1);
});

test('payload over 16 MiB is rejected', () => {
  throwsCode('too_large', () => encode('', [{ metadataType: 0xFF00, payload: new Uint8Array((16 << 20) + 1) }]));
});

test('codePointIndex converts a UTF-16 offset, for example a selection in a text field', () => {
  const text = '👍 client';
  assert.equal(codePointIndex(text, text.indexOf('client')), 2);
  assert.equal(codePointIndex(text, text.length), 8);
});

test('anchorText returns the fragment or null', () => {
  const text = '👍 Zoë1\n \ntwo\u2028three';
  assert.equal(anchorText(text, { type: 1, start: 2, length: 4 }), 'Zoë1');
  assert.equal(anchorText(text, { type: 2, start: 1, length: 2 }), 'two\nthree');
  assert.equal(anchorText(text, { type: 0, start: 0, length: 0 }), text);
  assert.equal(anchorText(text, { type: 3, start: 0, length: 0 }), '');
  assert.equal(anchorText(text, { type: 2, start: 1, length: 3 }), null);
});

test('any text and any block positions survive a round trip', () => {
  const r = random(7);
  const pieces = ['\uE000', '\uE001', '\uE002', '\uE010', '\uE011', '\uE012', '\uE013', '\uE200', '\uF8FF', '\u{F0000}', MAGIC, ...MAGIC,
    '\u00B7', '\u2801', '\u2800', ' ', '\n', '\r\n', '\u200B', '\uFEFF', 'ü', 'a', '👍', '\0'];
  for (let i = 0; i < 5000; i++) {
    const text = Array.from({ length: r.int(12) }, () => r.pick(pieces)).join('');
    const size = [...text].length;
    const blocks = Array.from({ length: r.int(4) }, () => ({ ...context, position: r.int(size + 1) }));
    const s = encode(text, blocks);
    const d = decode(s);
    assert.equal(d.baseText, text, JSON.stringify(s));
    assert.deepEqual(d.strayService, [], JSON.stringify(s));
    assert.deepEqual(d.blocks.map(b => b.status === 'ok' && !b.warnings.length && b.position), blocks.map(b => b.position).sort((x, y) => x - y));
  }
});
