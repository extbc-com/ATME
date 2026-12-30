// Compares this library with the Python reference codec: the decoder on damaged strings, the encoder on random fragments.
//   python ../reference/fuzz.py 20000 1
//   npm run crosscheck
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { decode, encode, type Block } from '../src/index.ts';

const file = process.argv[2] ?? new URL('../../reference/out/fuzz.json', import.meta.url);
const { vectors } = JSON.parse(readFileSync(file, 'utf8'));
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');

const LATER = ['too_large', 'bad_compression', 'bad_payload'];
const count: Record<string, number> = { same: 0, encoded: 0 };
const failed: string[] = [];

/** compression of the header, read from the symbols of an A12 or B8 block. */
function compressionOf(block: string): number | undefined {
  const inBraille = block[0] !== '\uE000', symbols = block.match(/[\u00B7\u2801-\u28FF\uE200-\uF1FF]/g) ?? [];
  const c = symbols[inBraille ? 4 : 0]?.charCodeAt(0);
  return c === undefined ? undefined : inBraille ? (c === 0xB7 ? 0 : c & 3) : c - 0xE200 >> 4 & 3;
}

/** Why a different answer is right: the reference has optional features that this library does not. */
function reason(ours: Block, theirs: any, block: string): string | undefined {
  const selector = block.charCodeAt(1);
  if (ours.status !== 'error') return undefined;
  if (ours.error === 'unsupported_alphabet' && (selector === 0xE010 || selector === 0xE012)) return 'alphabet A8 or A15';
  if (ours.error === 'unsupported_format' && (theirs.payload_format === 2 || ['unsupported_compression', ...LATER].includes(theirs.error))) return 'JSON';
  if (ours.error === 'unsupported_compression' && compressionOf(block) === 1 && (theirs.compression === 1 || LATER.includes(theirs.error))) return 'zlib';
  return undefined;
}

for (const v of vectors) {
  if (v.mode === 'encode_decode') {
    const [b] = v.input.blocks;
    const got = encode(v.input.base_text, [{ metadataType: b.metadata_type, payload: Buffer.from(b.payload_hex, 'hex') }], { compress: b.compression === 2 ? 'pairs' : 'table' });
    if (got !== v.string) failed.push(`${v.id} encode`); else count.encoded++;
  }
  const ours = decode(v.string), theirs = v.expected;
  let ok = ours.baseText === theirs.base_text && isDeepStrictEqual(ours.strayService, theirs.stray_service) && ours.blocks.length === theirs.blocks.length;
  const reasons = new Set<string>();
  const same = (b: Block, t: any, withWarnings: boolean) => b.position === t.position && b.status === t.status && b.flags === t.flags && (b.status === 'error' ? b.error === t.error
    : b.metadataType === t.metadata_type && b.payloadFormat === t.payload_format && b.compression === t.compression
      && isDeepStrictEqual(b.anchor, t.anchor) && b.sequenceNo === t.sequence_no && b.messageId === t.message_id && hex(b.payload) === t.payload_hex
      && isDeepStrictEqual(b.data, t.data) && (!withWarnings || isDeepStrictEqual(b.warnings, t.warnings)));
  if (ok) {
    ours.blocks.forEach((b, i) => {
      if (same(b, theirs.blocks[i], false)) return;
      const why = reason(b, theirs.blocks[i], v.string.slice(b.source.start, b.source.end));
      if (why) reasons.add(why); else ok = false;
    });
    // A block that only the reference can read changes the numbering warnings of the others.
    if (!reasons.size) ok &&= ours.blocks.every((b, i) => same(b, theirs.blocks[i], true));
  }
  if (!ok) failed.push(v.id);
  else if (!reasons.size) count.same++;
  else for (const why of reasons) count[why] = (count[why] ?? 0) + 1;
}
console.log(vectors.length, 'strings;', count, 'failed:', failed.length, failed.slice(0, 20));
process.exitCode = failed.length ? 1 : 0;
