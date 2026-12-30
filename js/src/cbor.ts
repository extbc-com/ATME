// The CBOR subset of ATME-1.0 (8.1): integers, strings, arrays, maps with string keys, booleans, null.
import { AtmeError, type JsonValue } from './types.ts';

const MAX_DEPTH = 16;
const LONE_SURROGATE = /\p{Surrogate}/u;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export const hasLoneSurrogate = (s: string) => LONE_SURROGATE.test(s);

export function encodeUtf8(s: string, path = 'data'): Uint8Array {
  if (hasLoneSurrogate(s)) fail(path, 'a lone surrogate in the string');
  return new TextEncoder().encode(s);
}

/** Throws bad_payload if the bytes are not valid UTF-8. */
export function decodeUtf8(bytes: Uint8Array): string {
  try {
    return utf8.decode(bytes);
  } catch {
    throw new AtmeError('bad_payload');
  }
}

/** Deterministic encoding (RFC 8949, 4.2.1). */
export function encodeCbor(value: JsonValue): Uint8Array {
  return encodeItem(value, 1, 'data');
}

const fail = (path: string, reason: string): never => { throw new AtmeError('bad_payload', `${path}: ${reason}`); };

function encodeItem(v: unknown, depth: number, path: string): Uint8Array {
  if (depth > MAX_DEPTH) fail(path, `more than ${MAX_DEPTH} levels`);
  if (v === null) return Uint8Array.of(0xF6);
  if (typeof v === 'boolean') return Uint8Array.of(v ? 0xF5 : 0xF4);
  if (typeof v === 'number') {
    if (!Number.isSafeInteger(v)) fail(path, `${v} is not an integer within ±(2^53−1); write fractions as strings`);
    return v >= 0 ? head(0, v) : head(1, -1 - v);
  }
  if (typeof v === 'string') {
    const bytes = encodeUtf8(v, path);
    return concat([head(3, bytes.length), bytes]);
  }
  if (Array.isArray(v)) {
    const chunks = [head(4, v.length)];
    for (let i = 0; i < v.length; i++) chunks.push(encodeItem(v[i], depth + 1, `${path}[${i}]`));
    return concat(chunks);
  }
  if (Object.prototype.toString.call(v) === '[object Object]') {
    const entries = Object.entries(v as object).map(([key, x]) => ({
      key: encodeItem(key, depth + 1, `${path} key`),
      value: encodeItem(x, depth + 1, `${path}.${key}`),
    }));
    entries.sort((a, b) => compare(a.key, b.key));
    return concat([head(5, entries.length), ...entries.flatMap(e => [e.key, e.value])]);
  }
  return fail(path, `${typeof v} is not allowed`);
}

function head(major: number, n: number): Uint8Array {
  const type = major << 5;
  if (n < 24) return Uint8Array.of(type | n);
  const size = n < 0x100 ? 1 : n < 0x10000 ? 2 : n < 0x100000000 ? 4 : 8;
  const out = new Uint8Array(1 + size);
  out[0] = type | (24 + Math.log2(size));
  for (let i = size; i > 0; i--) {
    out[i] = n % 256;
    n = Math.floor(n / 256);
  }
  return out;
}

function compare(a: Uint8Array, b: Uint8Array): number {
  for (let i = 0; i < a.length && i < b.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** Throws bad_payload for everything outside the subset. Accepts any order of keys and numbers that are not in the shortest form. */
export function decodeCbor(bytes: Uint8Array): JsonValue {
  let at = 0;
  const bad = (): never => { throw new AtmeError('bad_payload'); };

  function argument(info: number): number {
    if (info < 24) return info;
    if (info > 27) bad();
    const size = 1 << (info - 24);
    if (at + size > bytes.length) bad();
    let n = 0;
    for (let i = 0; i < size; i++) n = n * 256 + bytes[at++];
    return n;
  }

  function item(depth: number): JsonValue {
    if (depth > MAX_DEPTH || at >= bytes.length) bad();
    const first = bytes[at++], major = first >> 5, info = first & 31;
    if (major === 7) return info === 20 ? false : info === 21 ? true : info === 22 ? null : bad();
    const n = argument(info);
    if (major === 0 || major === 1) {
      const v = major === 0 ? n : -1 - n;
      return Number.isSafeInteger(v) ? v : bad();
    }
    if (n > bytes.length - at) bad();         // every element takes at least one byte
    if (major === 3) {
      return decodeUtf8(bytes.subarray(at, at += n));
    }
    if (major === 4) return Array.from({ length: n }, () => item(depth + 1));
    if (major === 5) {
      const map: { [key: string]: JsonValue } = {};
      for (let i = 0; i < n; i++) {
        const key = item(depth + 1);
        if (typeof key !== 'string' || Object.hasOwn(map, key)) return bad();
        // Not map[key] = …: that would let a "__proto__" key replace the prototype.
        Object.defineProperty(map, key, { value: item(depth + 1), enumerable: true, configurable: true, writable: true });
      }
      return map;
    }
    return bad();
  }

  const value = item(1);
  return at === bytes.length ? value : bad();
}
