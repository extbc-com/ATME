// Compression with the table of English fragments (8.3): the data is a list of entry numbers, 12 bits each, like A12 symbols.
import { fragments } from './fragments.data.ts';
import { AtmeError } from './types.ts';

const SINGLE_BYTES = 256;              // entries 0–255 are the bytes themselves
const LONGEST = Math.max(...fragments.map(f => f.length));

/** Prefix tree of the table. Key of next: node * 256 + byte. Node 0 is the root. */
interface Tree { next: Map<number, number>; entry: Map<number, number> }
let tree: Tree | undefined;

function getTree(): Tree {
  if (tree) return tree;
  const next = new Map<number, number>(), entry = new Map<number, number>();
  let nodes = 1;
  const add = (text: string, number: number) => {
    let node = 0;
    for (let i = 0; i < text.length; i++) {
      const key = node * 256 + text.charCodeAt(i);
      node = next.get(key) ?? nodes++;
      next.set(key, node);
    }
    entry.set(node, number);
  };
  for (let b = 0; b < SINGLE_BYTES; b++) add(String.fromCharCode(b), b);
  fragments.forEach((f, i) => add(f, SINGLE_BYTES + i));
  return tree = { next, entry };
}

/** The shortest list; of several such lists the one with the longest first entry, then the second and so on. */
export function compress(bytes: Uint8Array): Uint8Array {
  const { next, entry } = getTree(), n = bytes.length;
  const left = new Uint32Array(n + 1), length = new Uint8Array(n), number = new Uint16Array(n);
  for (let i = n - 1; i >= 0; i--) {
    left[i] = 0xFFFFFFFF;
    for (let j = i, node: number | undefined = 0; j < n; j++) {
      node = next.get(node * 256 + bytes[j]);
      if (node === undefined) break;
      const e = entry.get(node);
      if (e !== undefined && left[j + 1] + 1 <= left[i]) {        // <=: the longest of equal choices
        left[i] = left[j + 1] + 1;
        length[i] = j + 1 - i;
        number[i] = e;
      }
    }
  }

  const out = new Uint8Array(Math.ceil(left[0] * 1.5));
  for (let i = 0, k = 0; i < n; i += length[i], k++) {
    const at = k * 3 >> 1, e = number[i];
    if (k % 2) {
      out[at] |= e >> 8;
      out[at + 1] = e & 255;
    } else {
      out[at] = e >> 4;
      out[at + 1] = (e & 15) << 4;
    }
  }
  return out;
}

/** length: payload_length from the header. Any list that gives exactly this many bytes is accepted. */
export function decompress(encoded: Uint8Array, length: number): Uint8Array {
  const bad = () => new AtmeError('bad_compression');
  const numbers = Math.floor(encoded.length * 2 / 3);
  if (length > numbers * LONGEST) throw bad();                    // before the memory is allocated
  const out = new Uint8Array(length);
  let at = 0, k = 0;
  while (at < length) {
    if (k === numbers) throw bad();
    const p = k * 3 >> 1, e = k++ % 2 ? (encoded[p] & 15) << 8 | encoded[p + 1] : encoded[p] << 4 | encoded[p + 1] >> 4;
    if (e < SINGLE_BYTES) {
      out[at++] = e;
      continue;
    }
    const text = fragments[e - SINGLE_BYTES];
    if (at + text.length > length) throw bad();
    for (let i = 0; i < text.length; i++) out[at++] = text.charCodeAt(i);
  }
  if (encoded.length !== Math.ceil(k * 1.5) || k % 2 && encoded[encoded.length - 1] & 15) throw bad();
  return out;
}
