// Base text: escaping (3.3), anchors (3.5–3.7), positions in code points.
import { sha256Hex } from './checksum.ts';
import { B8_MAGIC, ESC } from './symbols.ts';
import { ANCHOR, type Anchor } from './types.ts';

const ESC_CHAR = String.fromCharCode(ESC);
const NEEDS_ESCAPE = new RegExp(`[\\uE000-\\uE002\\uE010-\\uE012]|${B8_MAGIC}`, 'g');

export const escapeText = (text: string) => text.replace(NEEDS_ESCAPE, ESC_CHAR + '$&');

/** Number of code points before a UTF-16 offset: converts a selection in a text field to an anchor or a position. */
export function codePointIndex(text: string, utf16Offset: number): number {
  let count = 0;
  for (let i = 0; i < utf16Offset && i < text.length; count++) i += unitsAt(text, i);
  return count;
}

export const codePointLength = (text: string) => codePointIndex(text, text.length);

const unitsAt = (text: string, i: number) => text.codePointAt(i)! > 0xFFFF ? 2 : 1;

/** Start and length in code points; the caller checks that they fit. */
export function sliceCodePoints(text: string, start: number, length: number): string {
  let i = 0;
  while (start-- > 0) i += unitsAt(text, i);
  const from = i;
  while (length-- > 0) i += unitsAt(text, i);
  return text.slice(from, i);
}

/** Paragraphs in the sense of 3.6: lines with something besides spaces. */
const paragraphs = (text: string) => text.split(/\r\n|[\n\r\u2028\u2029]/).filter(line => /[^\t \u00A0]/.test(line));

/** The part of the base text an anchor points to ("" for an external object), or null if the anchor is invalid. */
export function anchorText(text: string, { type, start, length }: Anchor): string | null {
  switch (type) {
    case ANCHOR.text: return start === 0 && length === 0 ? text : null;
    case ANCHOR.range: return length >= 1 && start + length <= codePointLength(text) ? sliceCodePoints(text, start, length) : null;
    case ANCHOR.paragraphs: {
      const all = paragraphs(text);
      return length >= 1 && start + length <= all.length ? all.slice(start, start + length).join('\n') : null;
    }
    case ANCHOR.external: return start === 0 && length === 0 ? '' : null;
    default: return null;
  }
}

/** First 4 bytes of the SHA-256, as hex digits (3.7). */
export const anchorHash = (fragment: string) => sha256Hex(new TextEncoder().encode(fragment)).slice(0, 8);
