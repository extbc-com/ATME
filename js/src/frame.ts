// The binary frame: a 60-byte header and the payload (4).
import { crc32 } from './checksum.ts';
import { decodeCbor } from './cbor.ts';
import { AtmeError, FLAG_CRITICAL, FLAG_SENSITIVE, FORMAT, type Anchor, type JsonValue } from './types.ts';

export const HEADER_LENGTH = 60;
/** Limit of the format (4.3). */
export const MAX_PAYLOAD_LENGTH = 16 << 20;
export const KNOWN_FLAGS = FLAG_CRITICAL | FLAG_SENSITIVE;

const MAGIC = 0x41544D45;
const MAJOR_VERSION = 1;

export interface FrameInfo {
  alphabetId: number;
  flags: number;
  metadataType: number;
  payloadFormat: number;
  anchor: Anchor;
  sequenceNo: number;
  /** 32 hex digits. */
  messageId: string;
}

export interface Header extends FrameInfo {
  compression: number;
  reserved: number;
  payloadLength: number;
  encodedPayloadLength: number;
  payloadCrc: number;
}

const viewOf = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

export function writeFrame(info: FrameInfo, payload: Uint8Array): Uint8Array {
  const frame = new Uint8Array(HEADER_LENGTH + payload.length);
  const view = viewOf(frame);
  view.setUint32(0, MAGIC);
  frame[4] = MAJOR_VERSION;
  frame[6] = info.alphabetId;
  frame[7] = info.flags;
  view.setUint16(8, HEADER_LENGTH);
  view.setUint16(10, info.metadataType);
  frame[12] = info.payloadFormat;
  frame[14] = info.anchor.type;
  view.setUint32(16, payload.length);
  view.setUint32(20, payload.length);
  view.setUint32(24, info.anchor.start);
  view.setUint32(28, info.anchor.length);
  view.setUint32(32, info.sequenceNo);
  for (let i = 0; i < 16; i++) frame[36 + i] = parseInt(info.messageId.slice(2 * i, 2 * i + 2), 16);
  view.setUint32(52, crc32(payload));
  view.setUint32(56, crc32(frame.subarray(0, 56)));
  frame.set(payload, HEADER_LENGTH);
  return frame;
}

/** Checks 6–9 of table 7.3. After them the fields can be trusted not to be damaged. */
export function readHeader(bytes: Uint8Array): Header {
  const view = viewOf(bytes);
  if (view.getUint32(0) !== MAGIC) throw new AtmeError('bad_magic');
  if (bytes[4] !== MAJOR_VERSION) throw new AtmeError('unsupported_version');
  if (view.getUint16(8) !== HEADER_LENGTH) throw new AtmeError('bad_header');
  if (view.getUint32(56) !== crc32(bytes.subarray(0, 56))) throw new AtmeError('bad_header_crc');
  return {
    alphabetId: bytes[6],
    flags: bytes[7],
    metadataType: view.getUint16(10),
    payloadFormat: bytes[12],
    compression: bytes[13],
    anchor: { type: bytes[14], start: view.getUint32(24), length: view.getUint32(28) },
    reserved: bytes[15],
    payloadLength: view.getUint32(16),
    encodedPayloadLength: view.getUint32(20),
    sequenceNo: view.getUint32(32),
    messageId: Array.from(bytes.subarray(36, 52), b => b.toString(16).padStart(2, '0')).join(''),
    payloadCrc: view.getUint32(52),
  };
}

/** Checks 10–15. Nothing is allocated for the payload before they pass. */
export function checkHeader(h: Header, alphabetId: number, maxPayloadLength: number): void {
  if (h.alphabetId !== alphabetId) throw new AtmeError('alphabet_mismatch');
  if (h.reserved !== 0 || h.flags & ~KNOWN_FLAGS) throw new AtmeError('reserved_nonzero');
  if (h.payloadFormat !== FORMAT.raw && h.payloadFormat !== FORMAT.cbor) throw new AtmeError('unsupported_format');
  if (h.compression !== 0) throw new AtmeError('unsupported_compression');
  if (Math.max(h.payloadLength, h.encodedPayloadLength) > maxPayloadLength) throw new AtmeError('too_large');
  if (h.payloadLength !== h.encodedPayloadLength) throw new AtmeError('bad_length');
}

/** Checks 20–21. */
export function readPayload(h: Header, payload: Uint8Array): { data?: JsonValue } {
  if (crc32(payload) !== h.payloadCrc) throw new AtmeError('bad_payload_crc');
  return h.payloadFormat === FORMAT.cbor ? { data: decodeCbor(payload) } : {};
}
