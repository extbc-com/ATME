// The binary frame: a header of variable length, the payload and a checksum (4). It is the same in all alphabets.
import { crc32 } from './checksum.ts';
import { decodeCbor, decodeUtf8 } from './cbor.ts';
import { decompress } from './fragments.ts';
import { isReserved, unpack } from './pairs.ts';
import { isTextType } from './registry.ts';
import { ANCHOR, AtmeError, COMPRESSION, FLAG_CRITICAL, FLAG_SENSITIVE, FORMAT, type Anchor, type JsonValue } from './types.ts';

/** Limit of the format (4.3). */
export const MAX_PAYLOAD_LENGTH = 16 << 20;
export const KNOWN_FLAGS = FLAG_CRITICAL | FLAG_SENSITIVE;

const SEVERAL_BLOCKS = 0x80, OTHER_VERSION = 0x40;     // bits of the second byte
const LONG_TYPE = 63;                                  // types from 63 up take two more bytes
const HASH_LENGTH = 4, MESSAGE_ID_LENGTH = 4, CRC_LENGTH = 4;
const MAX_NUMBER_LENGTH = 4;

export interface HeaderFields {
  flags: number;
  metadataType: number;
  payloadFormat: number;
  compression: number;
  anchor: Anchor;
  /** 8 hex digits for a range and for paragraphs, otherwise null. */
  anchorHash: string | null;
  sequenceNo: number;
  /** 8 hex digits if the message has several blocks, otherwise null. */
  messageId: string | null;
}

export interface Header extends HeaderFields {
  /** Where the payload starts in the frame. */
  payloadStart: number;
  /** Length of the frame, with the checksum. */
  end: number;
}

const hasFragment = ({ type }: Anchor) => type === ANCHOR.range || type === ANCHOR.paragraphs;
const toHex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const fromHex = (hex: string) => hex.match(/../g)!.map(x => parseInt(x, 16));

/** 7 bits per byte, low bits first; the high bit means that another byte follows. */
function numberBytes(n: number): number[] {
  const out: number[] = [];
  for (; n > 127; n >>>= 7) out.push(n & 127 | 128);
  return [...out, n];
}

/** encoded: the payload after compression; the payload itself if there is none. */
export function writeFrame(h: HeaderFields, encoded: Uint8Array): Uint8Array {
  const header = [
    h.flags << 6 | h.anchor.type << 4 | h.payloadFormat << 2 | h.compression,
    (h.messageId === null ? 0 : SEVERAL_BLOCKS) | Math.min(h.metadataType, LONG_TYPE),
  ];
  if (h.metadataType >= LONG_TYPE) header.push(h.metadataType >> 8, h.metadataType & 255);
  if (hasFragment(h.anchor)) header.push(...numberBytes(h.anchor.start), ...numberBytes(h.anchor.length), ...fromHex(h.anchorHash!));
  if (h.messageId !== null) header.push(...numberBytes(h.sequenceNo), ...fromHex(h.messageId));
  header.push(...numberBytes(encoded.length));

  const end = header.length + encoded.length, frame = new Uint8Array(end + CRC_LENGTH);
  frame.set(header);
  frame.set(encoded, header.length);
  new DataView(frame.buffer).setUint32(end, crc32(frame.subarray(0, end)));
  return frame;
}

/** Checks 5–7 of table 7.3. The fields are read in order, and the first problem stops the reading. */
export function readHeader(bytes: Uint8Array): Header {
  let at = 0;
  const take = (length: number) => {
    if (at + length > bytes.length) throw new AtmeError('truncated');
    return bytes.subarray(at, at += length);
  };
  const readNumber = () => {
    let n = 0;
    for (let k = 0; k < MAX_NUMBER_LENGTH; k++) {
      const [b] = take(1);
      n |= (b & 127) << 7 * k;
      if (b > 127) continue;
      if (k > 0 && b === 0) break;                     // not the shortest form
      return n;
    }
    throw new AtmeError('bad_header');
  };

  const [first, second] = take(2);
  if (second & OTHER_VERSION) throw new AtmeError('unsupported_version');

  let metadataType = second & 63;
  if (metadataType === LONG_TYPE) {
    const [high, low] = take(2);
    metadataType = high << 8 | low;
    if (metadataType < LONG_TYPE) throw new AtmeError('bad_header');
  }

  const anchor: Anchor = { type: first >> 4 & 3, start: 0, length: 0 };
  let anchorHash: string | null = null;
  if (hasFragment(anchor)) {
    anchor.start = readNumber();
    anchor.length = readNumber();
    anchorHash = toHex(take(HASH_LENGTH));
  }

  let sequenceNo = 0, messageId: string | null = null;
  if (second & SEVERAL_BLOCKS) {
    sequenceNo = readNumber();
    messageId = toHex(take(MESSAGE_ID_LENGTH));
  }

  const length = readNumber();
  return {
    flags: first >> 6, metadataType, payloadFormat: first >> 2 & 3, compression: first & 3, anchor, anchorHash, sequenceNo, messageId,
    payloadStart: at, end: at + length + CRC_LENGTH,
  };
}

/** Flags of a block that could not be read. They come from its first two bytes and are not checked by the checksum (4.2). */
export function readFlags(bytes: Uint8Array): number | undefined {
  return bytes.length < 2 || bytes[1] & OTHER_VERSION ? undefined : bytes[0] >> 6;
}

/** Check 11. bytes: at least header.end of them. */
export function checkCrc(bytes: Uint8Array, { end }: Header): void {
  const at = end - CRC_LENGTH;
  if (new DataView(bytes.buffer, bytes.byteOffset).getUint32(at) !== crc32(bytes.subarray(0, at))) throw new AtmeError('bad_crc');
}

/** Checks 12–16. */
export function readPayload(bytes: Uint8Array, h: Header, maxPayloadLength: number): { payload: Uint8Array; data?: JsonValue } {
  const encoded = bytes.slice(h.payloadStart, h.end - CRC_LENGTH);
  if (h.payloadFormat !== FORMAT.raw && h.payloadFormat !== FORMAT.cbor) throw new AtmeError('unsupported_format');
  if (h.compression === COMPRESSION.zlib || h.compression === COMPRESSION.pairs && isReserved(encoded)) throw new AtmeError('unsupported_compression');
  if (encoded.length > maxPayloadLength) throw new AtmeError('too_large');
  const payload = h.compression === COMPRESSION.table ? decompress(encoded, maxPayloadLength)
    : h.compression === COMPRESSION.pairs ? unpack(encoded, maxPayloadLength) : encoded;
  if (h.payloadFormat === FORMAT.cbor) return { payload, data: decodeCbor(payload) };
  return isTextType(h.metadataType) ? { payload, data: decodeUtf8(payload) } : { payload };
}
