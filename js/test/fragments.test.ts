// The fragment table, compression = 3 (specification, 8.3).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { COMPRESSION, decode, encode, type DecodedBlock } from '../src/index.ts';
import { compress, decompress } from '../src/fragments.ts';
import { fragments } from '../src/fragments.data.ts';
import { a12, fragmentsFile, random } from './util.ts';

const TEXT = 'The customer wants to extend the contract for two years, but asks for a lower price on support.';
const only = (s: string) => {
  const [b] = decode(s).blocks;
  assert.ok(b.status === 'ok');
  return b as DecodedBlock;
};

test('the built-in table is the published one', () => {
  assert.deepEqual(fragments, fragmentsFile.entries);
  const all = [...Array(256).keys()].map(i => String.fromCharCode(i)).concat(fragments);
  assert.equal(all.length, 4096);
  assert.equal(createHash('sha256').update(Buffer.from(all.map(e => String.fromCharCode(e.length) + e).join(''), 'latin1')).digest('hex'), fragmentsFile.sha256);
});

test('blocks are not compressed unless the application asks for it', () => {
  assert.equal(only(encode('', [{ metadataType: 1, data: { topic: TEXT } }])).compression, COMPRESSION.none);
});

test('compress: English text gets shorter and is restored', () => {
  const plain = encode('', [{ metadataType: 1, data: { topic: TEXT } }]), short = encode('', [{ metadataType: 1, data: { topic: TEXT } }], { compress: 'table' });
  assert.ok(short.length < plain.length * .8, `${short.length} and ${plain.length}`);
  const b = only(short);
  assert.equal(b.compression, COMPRESSION.table);
  assert.deepEqual(b.data, { topic: TEXT });
  assert.deepEqual(b.payload, only(plain).payload);
});

test('compress: data that would not get shorter is written as it is', () => {
  const topic = '\u0417\u0430\u0432\u0442\u0440\u0430 \u6771\u4eac';
  for (const o of [{ metadataType: 1, data: { topic } }, { metadataType: 0xFFFF, payload: Uint8Array.of(1, 2, 3) }, { metadataType: 0xFFFF, payload: new Uint8Array() }]) {
    assert.equal(only(encode('', [o], { compress: 'table' })).compression, COMPRESSION.none);
  }
});

test('any bytes are restored', () => {
  const r = random(5);
  for (let i = 0; i < 3000; i++) {
    const text = Array.from({ length: r.int(20) }, () => r.next() < .2 ? String.fromCharCode(r.int(256)) : r.pick(fragments)).join('');
    const bytes = Uint8Array.from(text, c => c.charCodeAt(0)), packed = compress(bytes);
    assert.deepEqual(decompress(packed, bytes.length), bytes);
    if (bytes.length) assert.throws(() => decompress(packed, bytes.length - 1), { code: 'too_large' });
  }
});

test('the limit applies to the decompressed data', () => {
  const longest = fragments.reduce((a, b) => b.length > a.length ? b : a), number = 256 + fragments.indexOf(longest);
  const pair = [number >> 4, (number & 15) << 4 | number >> 8, number & 255], encoded = Uint8Array.from({ length: 90_000 }, (_, i) => pair[i % 3]);
  const s = a12(new Uint8Array(), { type: 0xFFFF, format: 0, compression: 3, encoded });
  assert.ok(encoded.length < 1 << 20 && encoded.length / 1.5 * longest.length > 1 << 20);
  assert.deepEqual(decode(s).blocks.map(b => b.status === 'error' && b.error), ['too_large']);
  assert.deepEqual(decode(s, { maxPayloadLength: 2 << 20 }).blocks.map(b => b.status), ['ok']);
});
