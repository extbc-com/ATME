import { HEADER_LENGTH, MAX_PAYLOAD_LENGTH, checkHeader, readHeader, readPayload, type Header } from './frame.ts';
import { isBaseType, validateMetadata } from './registry.ts';
import {
  A12_FIRST, A12_LAST, ALPHABET_A12, ALPHABET_B8, B8_MAGIC, END, ESC, SELECTOR_A12, START,
  brailleByte, isBraille, isData, isInserted, isSelector, isService,
} from './symbols.ts';
import { anchorHash, anchorText } from './text.ts';
import { ANCHOR, AtmeError, FLAG_CRITICAL, FORMAT, type Block, type BlockErrorCode, type DecodeOptions, type DecodeResult, type DecodedBlock, type JsonValue } from './types.ts';

const HEADER_SYMBOLS = HEADER_LENGTH * 8 / 12;
const DEFAULT_MAX_PAYLOAD_LENGTH = 1 << 20;
const DEFAULT_MAX_BLOCKS = 64;

/** What is inside a block, before its place in the text is known. */
type Content = { header: Header; payload: Uint8Array; data?: JsonValue } | { error: BlockErrorCode; flags?: number };
/** end: UTF-16 offset after the block. */
type Found = { content: Content; end: number };

/** Splits a string into the base text and its blocks. Never throws because of the content of the string. */
export function decode(input: string, options: DecodeOptions = {}): DecodeResult {
  const maxPayloadLength = Math.min(options.maxPayloadLength ?? DEFAULT_MAX_PAYLOAD_LENGTH, MAX_PAYLOAD_LENGTH);
  const maxBlocks = options.maxBlocks ?? DEFAULT_MAX_BLOCKS;
  const blocks: Block[] = [], strayService: number[] = [];
  let baseText = '', position = 0;      // position: code points in baseText
  let i = 0, copied = 0;                // UTF-16 offsets in input

  while (i < input.length) {
    const c = input.codePointAt(i)!;

    if (c === ESC) {
      const escaped = isService(input.charCodeAt(i + 1)) ? 1 : input.startsWith(B8_MAGIC, i + 1) ? B8_MAGIC.length : 0;
      if (escaped) {
        baseText += input.slice(copied, i);
        copied = i + 1;
        i += 1 + escaped;
        position += escaped;
        continue;
      }
    }

    const isA12Style = c === START && isSelector(input.charCodeAt(i + 1));
    if (isA12Style || input.startsWith(B8_MAGIC, i)) {
      const limitReached = blocks.length >= maxBlocks;
      const { content, end } = isA12Style ? readPuaBlock(input, i, maxPayloadLength, limitReached) : readBrailleBlock(input, i, maxPayloadLength, limitReached);
      blocks.push(toBlock(content, position, { start: i, end }));
      baseText += input.slice(copied, i);
      copied = i = end;
      continue;
    }

    if (isService(c)) strayService.push(position);
    i += c > 0xFFFF ? 2 : 1;
    position++;
  }
  baseText += input.slice(copied);

  addWarnings(baseText, blocks, new Set(options.knownTypes));
  return { baseText, blocks, strayService };
}

function toBlock(content: Content, position: number, source: { start: number; end: number }): Block {
  if ('error' in content) return { status: 'error', position, source, ...content };
  const { header: h, payload } = content;
  return {
    status: 'ok', position, source,
    metadataType: h.metadataType, payloadFormat: h.payloadFormat, compression: h.compression, flags: h.flags,
    anchor: h.anchor, sequenceNo: h.sequenceNo, messageId: h.messageId, payload,
    ...('data' in content ? { data: content.data } : {}),
    warnings: [],
  };
}

/** Runs the checks of one block and turns the first failure into its error code. */
function attempt(read: (seen: (h: Header) => void) => Content): Content {
  let flags: number | undefined;
  try {
    return read(h => { flags = h.flags; });
  } catch (e) {
    if (!(e instanceof AtmeError)) throw e;
    return { error: e.code as BlockErrorCode, ...(flags === undefined ? {} : { flags }) };
  }
}

/** START, selector, data symbols, END. The borders are found before the header is read (3.4). */
function readPuaBlock(input: string, start: number, maxPayloadLength: number, limitReached: boolean): Found {
  const first = start + 2;
  let i = first, end = first, count = 0, allA12 = true, closed = false;
  for (; i < input.length; ) {
    const c = input.codePointAt(i)!;
    if (isData(c)) {
      count++;
      allA12 &&= c >= A12_FIRST && c <= A12_LAST;
      end = i += c > 0xFFFF ? 2 : 1;
    } else if (isInserted(c)) i++;
    else {
      closed = c === END;
      break;
    }
  }
  if (closed) end = i + 1;

  const content = attempt(headerSeen => {
    if (limitReached) throw new AtmeError('too_many_blocks');
    if (input.charCodeAt(start + 1) !== SELECTOR_A12) throw new AtmeError('unsupported_alphabet');
    if (!closed) throw new AtmeError('truncated');
    if (!allA12) throw new AtmeError('bad_symbol');
    if (count < HEADER_SYMBOLS) throw new AtmeError('truncated');

    const reader = new A12Reader(input, first);
    const header = readHeader(reader.read(HEADER_LENGTH));
    headerSeen(header);
    checkHeader(header, ALPHABET_A12, maxPayloadLength);
    const needed = HEADER_SYMBOLS + Math.ceil(header.encodedPayloadLength * 8 / 12);
    if (count < needed) throw new AtmeError('truncated');
    if (count > needed) throw new AtmeError('bad_length');
    const payload = reader.read(header.encodedPayloadLength);
    if (reader.padding !== 0) throw new AtmeError('bad_padding');
    return { header, payload, ...readPayload(header, payload) };
  });
  return { content, end };
}

/** Reads bytes from A12 symbols; the caller has checked that there are enough of them. */
class A12Reader {
  /** Bits of the last symbol that are not part of a whole byte. */
  padding = 0;
  private bits = 0;
  private readonly input: string;
  private at: number;

  constructor(input: string, at: number) {
    this.input = input;
    this.at = at;
  }

  read(length: number): Uint8Array {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) {
      if (this.bits < 8) {
        while (isInserted(this.input.charCodeAt(this.at))) this.at++;
        this.padding = this.padding << 12 | this.input.charCodeAt(this.at++) - A12_FIRST;
        this.bits += 12;
      }
      this.bits -= 8;
      out[i] = this.padding >> this.bits;
      this.padding &= (1 << this.bits) - 1;
    }
    return out;
  }
}

/** Braille signs without service symbols: the length comes from the header (5.6). */
function readBrailleBlock(input: string, start: number, maxPayloadLength: number, limitReached: boolean): Found {
  const signs: number[] = [], ends: number[] = [];     // bytes and the offset after each sign
  for (let i = start; i < input.length; i++) {
    const c = input.charCodeAt(i);
    if (isBraille(c)) {
      signs.push(brailleByte(c));
      ends.push(i + 1);
    } else if (!isInserted(c)) break;
  }
  if (limitReached) return { content: { error: 'too_many_blocks' }, end: ends[ends.length - 1] };

  let used = signs.length;
  const content = attempt(headerSeen => {
    if (signs.length < HEADER_LENGTH) throw new AtmeError('truncated');
    const header = readHeader(Uint8Array.from(signs.slice(0, HEADER_LENGTH)));
    headerSeen(header);
    const needed = HEADER_LENGTH + header.encodedPayloadLength;
    used = Math.min(used, needed);
    checkHeader(header, ALPHABET_B8, maxPayloadLength);
    if (signs.length < needed) throw new AtmeError('truncated');
    const payload = Uint8Array.from(signs.slice(HEADER_LENGTH, needed));
    return { header, payload, ...readPayload(header, payload) };
  });
  if ('error' in content) {                             // a damaged block must not swallow the next one
    const next = findMagic(signs, used);
    if (next > 0) used = next;
  }
  return { content, end: ends[used - 1] };
}

function findMagic(signs: number[], before: number): number {
  for (let i = 1; i < before; i++) {
    if (signs[i] === 0x41 && signs[i + 1] === 0x54 && signs[i + 2] === 0x4D && signs[i + 3] === 0x45) return i;
  }
  return -1;
}

/** Checks that need the whole string (7.4). Failed blocks take no part in them. */
function addWarnings(baseText: string, blocks: Block[], knownTypes: Set<number>): void {
  const good = blocks.filter((b): b is DecodedBlock => b.status === 'ok');
  const mixed = new Set(good.map(b => b.messageId)).size > 1;
  const counts = new Map<string, number>();
  for (const b of good) {
    if (!isBaseType(b.metadataType) && !knownTypes.has(b.metadataType)) b.warnings.push('unknown_type');

    const fragment = anchorText(baseText, b.anchor), hash = writtenHash(b.data);
    if (fragment === null) b.warnings.push('invalid_anchor');
    else if (b.anchor.type !== ANCHOR.external && hash !== undefined && hash !== anchorHash(fragment)) b.warnings.push('anchor_changed');

    const expected = counts.get(b.messageId) ?? 0;
    counts.set(b.messageId, expected + 1);
    if (b.sequenceNo !== expected) b.warnings.push('sequence_gap');
    if (mixed) b.warnings.push('mixed_message_id');
  }
}

function writtenHash(data: JsonValue | undefined): JsonValue | undefined {
  return typeof data === 'object' && data !== null && !Array.isArray(data) && Object.hasOwn(data, 'anchor_hash') ? data.anchor_hash : undefined;
}

/**
 * Critical blocks that could not be used. If there are any, tell the user and do not process the message automatically (4.2).
 * A block with a damaged header is not here: its flags cannot be read.
 */
export function unusableCriticalBlocks(result: DecodeResult): Block[] {
  return result.blocks.filter(b => (b.flags ?? 0) & FLAG_CRITICAL && !isUsable(b));
}

function isUsable(b: Block): boolean {
  if (b.status === 'error' || b.warnings.includes('unknown_type')) return false;
  return !isBaseType(b.metadataType) || b.payloadFormat === FORMAT.cbor && validateMetadata(b.metadataType, b.data).length === 0;
}
