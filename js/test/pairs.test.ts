// Character pairs, compression = 2 (specification, 8.3).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMPRESSION, decode, encode, type DecodedBlock } from '../src/index.ts';
import { pack, unpack } from '../src/pairs.ts';
import { a12, random } from './util.ts';

const TEXT = 'The customer wants to extend the contract for two years, but asks for a lower price on support.';
const only = (s: string) => {
  const [b] = decode(s).blocks;
  assert.ok(b.status === 'ok');
  return b as DecodedBlock;
};
const bytes = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0));
/** 6-bit codes as bytes, the free bits are ones. Written with a string of bits on purpose: it must not share code with src/. */
const codes = (...list: number[]) => {
  const bits = list.map(c => c.toString(2).padStart(6, '0')).join('');
  return Uint8Array.from(bits.match(/.{1,8}/g) ?? [], b => parseInt(b.padEnd(8, '1'), 2));
};

test('the row is printable ASCII without capital letters and [ \\ ] ^ ` { | } ~', () => {
  const row = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).filter(c => !'ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^`{|}~'.includes(c));
  assert.equal(row.length, 60);
  row.forEach((c, i) => assert.deepEqual(pack(bytes(c)), codes(i), c));
});

test('any other byte takes a shift and one more code', () => {
  assert.deepEqual(pack(bytes('A')), codes(61, 1));
  assert.deepEqual(pack(Uint8Array.of(0, 0x7F, 0x80, 0xFF)), codes(60, 0, 61, 63, 62, 0, 63, 63));
});

test('compress: pairs and table are chosen by the application', () => {
  const block = { metadataType: 1, data: { topic: TEXT } };
  const plain = encode('', [block]), pairs = encode('', [block], { compress: 'pairs' }), table = encode('', [block], { compress: 'table' });
  assert.ok(table.length < pairs.length && pairs.length < plain.length * .85, `${table.length}, ${pairs.length} and ${plain.length}`);
  assert.deepEqual([plain, pairs, table].map(s => only(s).compression), [COMPRESSION.none, COMPRESSION.pairs, COMPRESSION.table]);
  for (const s of [pairs, table]) assert.deepEqual(only(s).payload, only(plain).payload);
});

test('compress: data that would not get shorter is written as it is', () => {
  for (const o of [{ metadataType: 1, data: { topic: 'CAPITAL LETTERS TAKE TWO CODES EACH' } }, { metadataType: 0xFFFF, payload: Uint8Array.of(1, 2, 3) }, { metadataType: 0xFFFF, payload: new Uint8Array() }]) {
    assert.equal(only(encode('', [o], { compress: 'pairs' })).compression, COMPRESSION.none);
  }
});

test('compress: any other value is refused', () => {
  for (const compress of [true, 'zlib', 2, 'toString'] as any[]) {
    assert.throws(() => encode('', [{ metadataType: 1, data: { topic: TEXT } }], { compress }), { code: 'invalid_argument' }, String(compress));
  }
});

test('any bytes are restored', () => {
  const r = random(9);
  for (let i = 0; i < 5000; i++) {
    const data = Uint8Array.from({ length: r.int(24) }, () => r.next() < .7 ? 97 + r.int(26) : r.int(256)), packed = pack(data);
    assert.deepEqual(unpack(packed, data.length), data);
    if (data.length) assert.throws(() => unpack(packed, data.length - 1), { code: 'too_large' });
  }
});

test('every payload has exactly one written form', () => {
  const r = random(10);
  let good = 0;
  for (let i = 0; i < 60_000; i++) {
    const encoded = Uint8Array.from({ length: r.int(5) }, () => r.next() < .3 ? 255 : r.int(256));
    let data: Uint8Array;
    try { data = unpack(encoded, 100); } catch (e: any) { assert.equal(e.code, 'bad_compression'); continue; }
    assert.deepEqual(pack(data), encoded);
    good++;
  }
  assert.ok(good > 5000, String(good));
});

test('a start that is kept for other methods is not read', () => {
  const answer = (encoded: Uint8Array, options = {}) => decode(a12(new Uint8Array(), { type: 0xFFFF, format: 0, compression: 2, encoded }), options).blocks.map(b => b.status === 'error' ? b.error : b.status);
  assert.deepEqual(answer(codes(60, 32)), ['unsupported_compression']);
  assert.deepEqual(answer(codes(61, 33, 5, 5, 5), { maxPayloadLength: 1 }), ['unsupported_compression']);
  assert.deepEqual(answer(codes(61, 1)), ['ok']);
  assert.deepEqual(answer(codes(40, 60, 32)), ['bad_compression']);
});
