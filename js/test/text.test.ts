// Type 0x000B text: the payload is the text itself (specification, 8.2).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FLAG_CRITICAL, FORMAT, decode, encode, metadataTypes, unusableCriticalBlocks, validateMetadata, type DecodedBlock } from '../src/index.ts';
import { a12 } from './util.ts';

const TEXT = metadataTypes.find(t => t.name === 'text')!.value;
const only = (s: string) => {
  const [b] = decode(s).blocks;
  assert.ok(b.status === 'ok');
  return b as DecodedBlock;
};

test('the payload is the text in UTF-8, nothing else', () => {
  for (const text of ['Call back on Monday.', '\uFEFF\u010Eal\u0161\u00ED hovor \u{1F44D}\n', '\0']) {
    const b = only(encode('Hi', [{ metadataType: TEXT, data: text }]));
    assert.equal(b.payloadFormat, FORMAT.raw);
    assert.deepEqual(Buffer.from(b.payload), Buffer.from(text));
    assert.equal(b.data, text);
    assert.deepEqual(b.warnings, []);
  }
});

test('text is shorter than the same text in a context', () => {
  const summary = 'Call back on Monday.', length = (metadataType: number, data: any) => encode('', [{ metadataType, data }]).length;
  assert.equal(length(1, { summary }) - length(TEXT, summary), 7);
});

test('text is compressed like any other payload', () => {
  const text = 'The customer wants to extend the contract for two years.';
  for (const compress of ['pairs', 'table'] as const) {
    const s = encode('', [{ metadataType: TEXT, data: text }], { compress });
    assert.ok(s.length < encode('', [{ metadataType: TEXT, data: text }]).length);
    assert.equal(only(s).data, text);
  }
});

test('the encoder refuses what is not a text', () => {
  const refuse = (code: string, block: object) => assert.throws(() => encode('', [{ metadataType: TEXT, ...block }]), { code }, JSON.stringify(block));
  refuse('schema_violation', { data: '' });
  refuse('schema_violation', { data: { summary: 'x' } });
  refuse('schema_violation', { data: 5 });
  refuse('bad_payload', { data: 'a\uD83D' });
  refuse('invalid_argument', { payload: Uint8Array.of(65) });
});

test('a text cannot be an item of a bundle', () => assert.notDeepEqual(validateMetadata(10, { items: [{ type: TEXT, data: 'x' }] }), []));

test('a critical text is usable, a critical empty or damaged one is not', () => {
  const count = (payload: Uint8Array, format: number = FORMAT.raw) => unusableCriticalBlocks(decode(a12(payload, { type: TEXT, format, flags: FLAG_CRITICAL }))).length;
  assert.equal(count(Buffer.from('ok')), 0);
  assert.equal(count(Buffer.from('\x62ok'), FORMAT.cbor), 0);
  assert.equal(count(new Uint8Array()), 1);
  assert.equal(count(Uint8Array.of(0xC3)), 1);
});

test('raw data of the other base types is still not usable', () => {
  assert.equal(unusableCriticalBlocks(decode(a12(Buffer.from('ok'), { type: 1, format: FORMAT.raw, flags: FLAG_CRITICAL }))).length, 1);
});
