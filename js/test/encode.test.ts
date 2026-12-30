// Encoder rules that the vectors do not cover.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { ANCHOR, AtmeError, anchorText, codePointIndex, decode, encode, type DecodedBlock } from '../src/index.ts';
import { MAGIC, a12, random } from './util.ts';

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

test('a single block has no message_id, so the same input gives the same string', () => {
  assert.equal(good(encode('', [context]))[0].messageId, null);
  assert.equal(encode('abc', [context]), encode('abc', [context]));
  assert.equal(encode('', [context]), encode('', [context], { messageId: '01020304' }));
});

test('several blocks get a new random message_id or the given one', () => {
  const id = (o = {}) => good(encode('', [context, context], o))[0].messageId!;
  assert.match(id(), /^[0-9a-f]{8}$/);
  assert.notEqual(id(), id());
  assert.equal(id({ messageId: 'A1B2C3D4' }), 'a1b2c3d4');
});

test('several blocks: numbered by their place in the string, one message_id', () => {
  const s = encode('abcd', [{ ...context, position: 3 }, { ...context, position: 1 }, { ...context, position: 3, flags: 2 }]);
  const blocks = good(s);
  assert.deepEqual(blocks.map(b => [b.position, b.sequenceNo, b.flags]), [[1, 0, 0], [3, 1, 0], [3, 2, 2]]);
  assert.equal(new Set(blocks.map(b => b.messageId)).size, 1);
  assert.deepEqual(blocks.flatMap(b => b.warnings), []);
});

test('anchor_hash is written for a range and for paragraphs, and only for them', () => {
  const text = '👍 Grüße!\r\n\r\n東京', payload = Buffer.from('a165746f706963626f6b', 'hex');
  const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 8);
  const cases: [number, number, number, string?][] = [[ANCHOR.range, 2, 6, hash('Grüße!')], [ANCHOR.paragraphs, 0, 2, hash('👍 Grüße!\n東京')], [ANCHOR.text, 0, 0], [ANCHOR.external, 0, 0]];
  for (const [type, start, length, expected] of cases) {
    assert.equal(encode(text, [{ ...context, anchor: { type, start, length } }]), text + a12(payload, { anchor: [type, start, length], hash: expected }));
  }
});

test('the data object of the caller is not changed', () => {
  const data = { topic: 'ok' };
  encode('abc', [{ metadataType: 1, data, anchor: { type: 1, start: 0, length: 1 } }]);
  assert.deepEqual(data, { topic: 'ok' });
});

test('key order in data does not change the string', () => {
  assert.equal(encode('', [{ metadataType: 1, data: { topic: 'a', role: 'b' } }]), encode('', [{ metadataType: 1, data: { role: 'b', topic: 'a' } }]));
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
  for (const messageId of ['abc', '0f1e2d3c-4b5a-4678-9abc-def012345678', '0f1e2d3g']) {
    throwsCode('invalid_argument', () => encode('', [context, context], { messageId }), messageId);
  }
  throwsCode('invalid_argument', () => encode('', [{ metadataType: 1 }]), 'no data and no payload');
  throwsCode('invalid_argument', () => encode('', [{ ...context, payload: new Uint8Array() }]), 'both data and payload');
});

test('metadata_type ranges (8.2, 8.4, 8.5)', () => {
  const data = { schema: 'sk.example.note/1' };
  throwsCode('invalid_argument', () => encode('', [{ metadataType: 0, data }]), 'not assigned');
  throwsCode('invalid_argument', () => encode('', [{ metadataType: 0x000C, data }]), 'reserved');
  throwsCode('invalid_argument', () => encode('', [{ metadataType: 0x10000, data }]), 'over 16 bits');
  throwsCode('invalid_argument', () => encode('', [{ metadataType: 9, payload: new Uint8Array(1) }]), 'raw payload in a base type');
  throwsCode('invalid_argument', () => encode('', [{ metadataType: 0x8000, data: { a: 1 } }]), 'private type without schema');
  assert.equal(good(encode('', [{ metadataType: 0x8000, data }])).length, 1);
  assert.equal(good(encode('', [{ metadataType: 0x8000, payload: new Uint8Array(1) }])).length, 1);
});

test('types up to 62 take one byte, the others three', () => {
  const size = (metadataType: number) => encode('', [{ metadataType, payload: new Uint8Array(3) }]).length;
  assert.equal(encode('', [{ metadataType: 0xFF00, payload: new Uint8Array() }]), a12(new Uint8Array(), { type: 0xFF00, format: 0 }));
  assert.equal(size(0x0100), 3 + Math.ceil((2 + 2 + 1 + 3 + 4) * 8 / 12));
  assert.equal(encode('', [context]).length, 3 + Math.ceil((2 + 1 + 10 + 4) * 8 / 12));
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
