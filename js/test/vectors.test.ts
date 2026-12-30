// Acceptance criteria of the specification (section 12) against docs/atme1-test-vectors.json.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { decode, encode, type Block, type BlockInput, type DecodeResult, type EncodeOptions } from '../src/index.ts';
import { packA12 } from '../src/symbols.ts';
import { b8, vectorsFile } from './util.ts';

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const sha256 = (s: string | Uint8Array) => createHash('sha256').update(s).digest('hex');

/** Optional features of the format that this library does not have: the code it must return instead. */
const UNSUPPORTED: Record<string, string> = {
  'P-14': 'unsupported_format', 'N-38': 'unsupported_format', 'N-39': 'unsupported_format',
  'D-01': 'unsupported_compression', 'N-23': 'unsupported_compression', 'N-36': 'unsupported_compression',
  'P-15': 'unsupported_alphabet', 'P-16': 'unsupported_alphabet',
};

const METHODS: Record<number, EncodeOptions['compress']> = { 2: 'pairs', 3: 'table' };

/** Result with the field names used in the vectors. */
function toSpec(r: DecodeResult) {
  const block = (b: Block) => b.status === 'error'
    ? { status: b.status, error: b.error, position: b.position, ...('flags' in b ? { flags: b.flags } : {}) }
    : {
      status: b.status, metadata_type: b.metadataType, payload_format: b.payloadFormat, compression: b.compression, flags: b.flags,
      anchor: b.anchor, sequence_no: b.sequenceNo, message_id: b.messageId, payload_hex: hex(b.payload), warnings: b.warnings,
      ...('data' in b ? { data: b.data } : {}), position: b.position,
    };
  return { base_text: r.baseText, blocks: r.blocks.map(block), stray_service: r.strayService };
}

function fromSpec(b: any): BlockInput {
  return {
    metadataType: b.metadata_type, position: b.position, anchor: b.anchor, flags: b.flags,
    ...('payload_hex' in b ? { payload: Buffer.from(b.payload_hex, 'hex') } : { data: b.data }),
  };
}

test('115 vectors are present', () => assert.equal(vectorsFile.vectors.length, 115));

for (const v of vectorsFile.vectors) {
  test(`decode ${v.id}: ${v.title}`, () => {
    const got = decode(v.string, { maxPayloadLength: v.options?.limit_bytes ?? vectorsFile.decoder_limit_bytes, maxBlocks: v.options?.max_blocks ?? vectorsFile.decoder_max_blocks });
    const code = UNSUPPORTED[v.id];
    if (code) {
      assert.deepEqual(got.blocks.map(b => b.status === 'error' ? b.error : b.status), [code]);
      assert.equal(got.baseText, v.expected.base_text);
    } else assert.deepEqual(toSpec(got), v.expected);
  });

  if (v.mode === 'encode_decode' && v.input.alphabet === 'A12' && !UNSUPPORTED[v.id]) {
    test(`encode ${v.id}`, () => {
      const got = encode(v.input.base_text, v.input.blocks.map(fromSpec), {
        messageId: v.input.blocks[0].message_id ?? undefined, compress: METHODS[Math.max(...v.input.blocks.map((b: any) => b.compression))],
      });
      assert.equal(got, v.string);
    });
  }
}

test('A12 packing', () => {
  const rows = vectorsFile.packing.filter((p: any) => p.alphabet === 'A12' && p.bytes_hex !== undefined);
  assert.equal(rows.length, 6);
  for (const p of rows) {
    const got = [...packA12(Buffer.from(p.bytes_hex, 'hex'))].map(c => 'U+' + c.codePointAt(0)!.toString(16).toUpperCase());
    assert.deepEqual(got, p.code_points, p.bytes_hex);
  }
});

for (const row of vectorsFile.length_matrix.rows) {
  test(`length matrix: ${row.payload_length} bytes`, () => {
    const payload = Uint8Array.from({ length: row.payload_length }, (_, i) => (i * 31 + 7) & 255);
    const string = encode('', [{ metadataType: 0xFFFF, payload }]);
    assert.equal(sha256(string), row.A12.string_utf8_sha256);
    assert.equal([...string].length, row.A12.code_points);

    const braille = b8(payload, { type: 0xFFFF, format: 0 });
    assert.equal(sha256(braille), row.B8.string_utf8_sha256);
    for (const s of [string, braille]) {
      const [b] = decode(s).blocks;
      assert.ok(b.status === 'ok');
      assert.equal(sha256(b.payload), row.payload_sha256);
    }
  });
}
