// Test-side frame builder. Written with node:zlib and Buffer on purpose: it must not share code with src/.
import { readFileSync } from 'node:fs';
import { crc32 } from 'node:zlib';

export const MESSAGE_ID = '0f1e2d3c';
export const MAGIC = '\u2841\u2854\u284D\u2845';

const json = (name: string) => JSON.parse(readFileSync(new URL(`../../docs/${name}`, import.meta.url), 'utf8'));
export const vectorsFile = json('atme1-test-vectors.json');
export const registryFile = json('atme1-registry.json');
export const fragmentsFile = json('atme1-fragments-en.json');

export interface FrameFields {
  type?: number; format?: number; compression?: number; flags?: number;
  anchor?: [type: number, start: number, length: number];
  /** anchor_hash, 8 hex digits. */
  hash?: string;
  /** Given: the block is one of several in its message. */
  sequenceNo?: number; messageId?: string;
  /** Payload after compression. */
  encoded?: Uint8Array;
}

const number = (n: number): number[] => n < 128 ? [n] : [n % 128 + 128, ...number(Math.floor(n / 128))];

export function header(length: number, f: FrameFields = {}): Buffer {
  const { type = 1, format = 1, compression = 0, flags = 0, anchor: [anchorType, start, count] = [0, 0, 0], hash = '00000000' } = f;
  const several = f.sequenceNo !== undefined || f.messageId !== undefined;
  return Buffer.from([
    flags * 64 + anchorType * 16 + format * 4 + compression, (several ? 128 : 0) + Math.min(type, 63),
    ...(type >= 63 ? [type >> 8, type & 255] : []),
    ...(anchorType === 1 || anchorType === 2 ? [...number(start), ...number(count), ...Buffer.from(hash, 'hex')] : []),
    ...(several ? [...number(f.sequenceNo ?? 0), ...Buffer.from(f.messageId ?? MESSAGE_ID, 'hex')] : []),
    ...number(length),
  ]);
}

/** Adds the checksum. */
export function seal(body: Uint8Array): Buffer {
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([body, crc]);
}

export function frame(payload: Uint8Array, f: FrameFields = {}): Buffer {
  const encoded = f.encoded ?? payload;
  return seal(Buffer.concat([header(encoded.length, f), encoded]));
}

export function a12Symbols(bytes: Uint8Array): string {
  const hex = Buffer.from(bytes).toString('hex');
  let s = '\uE000\uE011';
  for (let i = 0; i < hex.length; i += 3) s += String.fromCharCode(0xE200 + parseInt(hex.slice(i, i + 3).padEnd(3, '0'), 16));
  return s + '\uE001';
}

export function b8Symbols(bytes: Uint8Array): string {
  let s = MAGIC;
  for (const x of bytes) s += x ? String.fromCharCode(0x2800 + x) : '\u00B7';
  return s;
}

export const a12 = (payload: Uint8Array, f?: FrameFields) => a12Symbols(frame(payload, f));
export const b8 = (payload: Uint8Array, f?: FrameFields) => b8Symbols(frame(payload, f));

/** Deterministic generator (mulberry32): a failed fuzz case can be repeated. */
export function random(seed: number) {
  const next = () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  return { next, int, pick: <T>(a: readonly T[]): T => a[int(a.length)] };
}
