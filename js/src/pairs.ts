// Character pairs (8.3): codes of 6 bits, two in one A12 symbol. The codes follow from a rule, so there is no table.
import { AtmeError } from './types.ts';

const CODE_BITS = 6;
const SHIFT = 60;                      // codes 60–63: the next code gives the other 6 bits of the byte
const FREE_BITS = 63;                  // the bits after the last code are ones

/** Codes 0–59: printable ASCII without capital letters and [ \ ] ^ ` { | } ~ */
const row = [...codesOf(' ', '@'), ...codesOf('_', '_'), ...codesOf('a', 'z')];
const codeOf = new Map(row.map((byte, code) => [byte, code]));

function codesOf(first: string, last: string): number[] {
  const start = first.charCodeAt(0);
  return Array.from({ length: last.charCodeAt(0) - start + 1 }, (_, i) => start + i);
}

export function pack(bytes: Uint8Array): Uint8Array {
  let count = 0;
  for (const b of bytes) count += codeOf.has(b) ? 1 : 2;
  const out = new Uint8Array(Math.ceil(count * CODE_BITS / 8));
  let at = 0, waiting = 0, bits = 0;                       // bits: how many low bits of waiting are not written yet
  const write = (code: number) => {
    waiting = (waiting << CODE_BITS | code) & 0xFFFF;
    bits += CODE_BITS;
    if (bits >= 8) out[at++] = waiting >> (bits -= 8);
  };
  for (const b of bytes) {
    const code = codeOf.get(b);
    if (code !== undefined) write(code);
    else {
      write(SHIFT + (b >> 6));
      write(b & 63);
    }
  }
  if (bits) out[at] = waiting << 8 - bits | (1 << 8 - bits) - 1;
  return out;
}

/** The code number k. Bits after the end of the data are ones. */
function codeAt(encoded: Uint8Array, k: number): number {
  const bit = k * CODE_BITS, at = bit >> 3;
  return ((encoded[at] ?? 255) << 8 | (encoded[at + 1] ?? 255)) >> 10 - (bit & 7) & 63;
}

const shifted = (code: number, next: number) => (code - SHIFT) << 6 | next;

/** The data starts with a character of the row written with a shift. Such starts are kept for other methods. */
export function isReserved(encoded: Uint8Array): boolean {
  const first = codeAt(encoded, 0);
  return encoded.length > 1 && first >= SHIFT && codeOf.has(shifted(first, codeAt(encoded, 1)));
}

/** Accepts only what pack() writes. limit: bytes. */
export function unpack(encoded: Uint8Array, limit: number): Uint8Array {
  const count = Math.floor(encoded.length * 8 / CODE_BITS);
  let length = 0, end = count;                             // end: the number of codes without a free one
  for (let k = 0; k < count; k++, length++) {
    if (codeAt(encoded, k) >= SHIFT && ++k === count) {
      end--;
      break;
    }
  }
  if (length > limit) throw new AtmeError('too_large');    // before the memory is allocated
  // Only 3 bytes can end with a free code; 1 or 2 bytes leave less than one code.
  if (codeAt(encoded, count) !== FREE_BITS || end < count && (encoded.length % 3 || codeAt(encoded, end) !== FREE_BITS)) throw new AtmeError('bad_compression');

  const out = new Uint8Array(length);
  for (let k = 0, at = 0; k < end; k++) {
    const code = codeAt(encoded, k);
    if (code < SHIFT) out[at++] = row[code];
    else {
      const byte = shifted(code, codeAt(encoded, ++k));
      if (codeOf.has(byte)) throw new AtmeError('bad_compression');
      out[at++] = byte;
    }
  }
  return out;
}
