// Code points of ATME-1.0 (3.2, 5.1, 5.6). All of them are in the BMP: one UTF-16 unit each.
export const START = 0xE000;
export const END = 0xE001;
export const ESC = 0xE002;
export const SELECTOR_A12 = 0xE011;
export const A12_FIRST = 0xE200;
export const A12_LAST = 0xF1FF;
/** Byte 00 in B8. Not U+2800: messengers turn the empty Braille sign into a space. */
export const B8_ZERO = 0xB7;
/** "ATME" in B8: the start of every B8 block, not a part of the frame. */
export const B8_MAGIC = '\u2841\u2854\u284D\u2845';

const SERVICE = new Set([START, END, ESC, 0xE010, SELECTOR_A12, 0xE012]);
const INSERTED = new Set([0x09, 0x0A, 0x0D, 0x20, 0xA0, 0x200B, 0x2060, 0xFEFF]);

/** Symbols that must be escaped in the base text. */
export const isService = (c: number) => SERVICE.has(c);

export const isSelector = (c: number) => c >= 0xE010 && c <= 0xE01F;

/** Spaces and line breaks that a channel may insert inside a block (3.4, item 3). */
export const isInserted = (c: number) => INSERTED.has(c);

/** Data symbols of any alphabet, present or future (3.4, item 2). */
export const isData = (c: number) => c >= 0xE100 && c <= 0xF8FF || c >= 0xF0000 && c <= 0xFFFFD || c >= 0x100000 && c <= 0x10FFFD;

export const isBraille = (c: number) => c > 0x2800 && c <= 0x28FF || c === B8_ZERO;

export const brailleByte = (c: number) => c === B8_ZERO ? 0 : c - 0x2800;

/** Bytes to A12 symbols: 12 bits each, high bit first, zero padding at the end (5.5). */
export function packA12(bytes: Uint8Array): string {
  const units = new Uint16Array(Math.ceil(bytes.length * 2 / 3));
  for (let i = 0, k = 0; i < bytes.length; i += 3) {
    const group = bytes[i] << 16 | (bytes[i + 1] ?? 0) << 8 | (bytes[i + 2] ?? 0);
    units[k++] = A12_FIRST + (group >> 12);
    if (k < units.length) units[k++] = A12_FIRST + (group & 0xFFF);
  }
  let s = '';
  for (let i = 0; i < units.length; i += 8192) s += String.fromCharCode(...units.subarray(i, i + 8192));
  return s;
}

/** 12-bit values to bytes. An odd number of values leaves 4 bits in the last byte. */
export function unpackA12(values: readonly number[]): Uint8Array {
  const bytes = new Uint8Array(Math.ceil(values.length * 1.5));
  for (let i = 0, k = 0; i < values.length; i += 2, k += 3) {
    const a = values[i], b = values[i + 1] ?? 0;
    bytes[k] = a >> 4;
    bytes[k + 1] = (a & 15) << 4 | b >> 8;
    bytes[k + 2] = b & 255;
  }
  return bytes;
}
