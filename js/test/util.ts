// Test-side frame builder. Written with node:zlib and Buffer on purpose: it must not share code with src/.
import { readFileSync } from 'node:fs';
import { crc32 } from 'node:zlib';

export const MESSAGE_ID = '0f1e2d3c4b5a46789abcdef012345678';
export const MAGIC = '\u2841\u2854\u284D\u2845';

const json = (name: string) => JSON.parse(readFileSync(new URL(`../../docs/${name}`, import.meta.url), 'utf8'));
export const vectorsFile = json('atme1-test-vectors.json');
export const registryFile = json('atme1-registry.json');
export const fragmentsFile = json('atme1-fragments-en.json');

export interface FrameFields {
  alphabet?: number; type?: number; format?: number; compression?: number; flags?: number;
  anchor?: [number, number, number]; sequenceNo?: number; messageId?: string;
  /** Payload after compression. */
  encoded?: Uint8Array;
}

export function frame(payload: Uint8Array, f: FrameFields = {}): Buffer {
  const [anchorType, start, length] = f.anchor ?? [0, 0, 0];
  const h = Buffer.alloc(60), encoded = f.encoded ?? payload;
  h.write('ATME', 0, 'latin1');
  h.set([1, 0, f.alphabet ?? 0x0C, f.flags ?? 0, 0, 60], 4);
  h.writeUInt16BE(f.type ?? 1, 10);
  h.set([f.format ?? 1, f.compression ?? 0, anchorType, 0], 12);
  [payload.length, encoded.length, start, length, f.sequenceNo ?? 0].forEach((x, i) => h.writeUInt32BE(x, 16 + 4 * i));
  h.write(f.messageId ?? MESSAGE_ID, 36, 'hex');
  h.writeUInt32BE(crc32(payload), 52);
  h.writeUInt32BE(crc32(h.subarray(0, 56)), 56);
  return Buffer.concat([h, encoded]);
}

export function a12(payload: Uint8Array, f: FrameFields = {}): string {
  const hex = frame(payload, { ...f, alphabet: f.alphabet ?? 0x0C }).toString('hex');
  let s = '\uE000\uE011';
  for (let i = 0; i < hex.length; i += 3) s += String.fromCharCode(0xE200 + parseInt(hex.slice(i, i + 3).padEnd(3, '0'), 16));
  return s + '\uE001';
}

export function b8(payload: Uint8Array, f: FrameFields = {}): string {
  let s = '';
  for (const x of frame(payload, { ...f, alphabet: f.alphabet ?? 0x28 })) s += x ? String.fromCharCode(0x2800 + x) : '\u00B7';
  return s;
}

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
