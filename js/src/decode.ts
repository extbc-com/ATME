import { MAX_PAYLOAD_LENGTH, checkCrc, readFlags, readHeader, readPayload, type Header } from './frame.ts';
import { isBaseType, validateMetadata } from './registry.ts';
import {
  A12_FIRST, A12_LAST, B8_MAGIC, END, ESC, SELECTOR_A12, START,
  brailleByte, isBraille, isData, isInserted, isSelector, isService, unpackA12,
} from './symbols.ts';
import { anchorHash, anchorText } from './text.ts';
import { AtmeError, FLAG_CRITICAL, FORMAT, type Block, type BlockErrorCode, type DecodeOptions, type DecodeResult, type DecodedBlock, type JsonValue } from './types.ts';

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
  const hashes = new Map<Block, string>();                        // anchor_hash of the blocks that have it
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
      const block = toBlock(content, position, { start: i, end });
      blocks.push(block);
      if ('header' in content && content.header.anchorHash !== null) hashes.set(block, content.header.anchorHash);
      baseText += input.slice(copied, i);
      copied = i = end;
      continue;
    }

    if (isService(c)) strayService.push(position);
    i += c > 0xFFFF ? 2 : 1;
    position++;
  }
  baseText += input.slice(copied);

  addWarnings(baseText, blocks, hashes, new Set(options.knownTypes));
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

/** Runs the checks of one block and turns the first failure into its error code. bytes: what can be read of the block. */
function attempt(bytes: Uint8Array, read: () => Content): Content {
  try {
    return read();
  } catch (e) {
    if (!(e instanceof AtmeError)) throw e;
    const flags = readFlags(bytes);
    return { error: e.code as BlockErrorCode, ...(flags === undefined ? {} : { flags }) };
  }
}

/** START, selector, data symbols, END. The borders are found before the header is read (3.4). */
function readPuaBlock(input: string, start: number, maxPayloadLength: number, limitReached: boolean): Found {
  const first = start + 2;
  let i = first, end = first, count = 0, allA12 = true, closed = false;
  const values: number[] = [];                          // A12 symbols up to the first foreign one
  for (; i < input.length; ) {
    const c = input.codePointAt(i)!;
    if (isData(c)) {
      count++;
      allA12 &&= c >= A12_FIRST && c <= A12_LAST;
      if (allA12) values.push(c - A12_FIRST);
      end = i += c > 0xFFFF ? 2 : 1;
    } else if (isInserted(c)) i++;
    else {
      closed = c === END;
      break;
    }
  }
  if (closed) end = i + 1;
  if (limitReached) return { content: { error: 'too_many_blocks' }, end };
  if (input.charCodeAt(start + 1) !== SELECTOR_A12) return { content: { error: 'unsupported_alphabet' }, end };

  const bytes = unpackA12(values), whole = bytes.subarray(0, Math.floor(values.length * 1.5));
  const content = attempt(whole, () => {
    if (!closed) throw new AtmeError('truncated');
    if (!allA12) throw new AtmeError('bad_symbol');
    const header = readHeader(whole), needed = Math.ceil(header.end * 8 / 12);
    if (count < needed) throw new AtmeError('truncated');
    if (count > needed) throw new AtmeError('bad_length');
    if (bytes.subarray(header.end).some(b => b !== 0)) throw new AtmeError('bad_padding');
    checkCrc(whole, header);
    return { header, ...readPayload(whole, header, maxPayloadLength) };
  });
  return { content, end };
}

/** Braille signs without service symbols: the length comes from the header (5.6). */
function readBrailleBlock(input: string, start: number, maxPayloadLength: number, limitReached: boolean): Found {
  const first = start + B8_MAGIC.length, values: number[] = [], ends: number[] = [];     // bytes and the offset after each sign
  for (let i = first; i < input.length; i++) {
    const c = input.charCodeAt(i);
    if (isBraille(c)) {
      values.push(brailleByte(c));
      ends.push(i + 1);
    } else if (!isInserted(c)) break;
  }
  const endAfter = (signs: number) => signs === 0 ? first : ends[signs - 1];
  if (limitReached) return { content: { error: 'too_many_blocks' }, end: endAfter(values.length) };

  const bytes = Uint8Array.from(values);
  let used: number | undefined;                         // known only if the checksum matches
  const content = attempt(bytes, () => {
    const header = readHeader(bytes);
    if (bytes.length < header.end) throw new AtmeError('truncated');
    checkCrc(bytes, header);
    used = header.end;
    return { header, ...readPayload(bytes, header, maxPayloadLength) };
  });
  return { content, end: endAfter(used ?? nextBlock(values)) };
}

/** A damaged block takes the whole row of signs, but it must not swallow the next block. */
function nextBlock(values: number[]): number {
  const at = values.findIndex((x, i) => x === 0x41 && values[i + 1] === 0x54 && values[i + 2] === 0x4D && values[i + 3] === 0x45);
  return at < 0 ? values.length : at;
}

/** Checks that need the whole string (7.4). Failed blocks take no part in them. */
function addWarnings(baseText: string, blocks: Block[], hashes: Map<Block, string>, knownTypes: Set<number>): void {
  const good = blocks.filter((b): b is DecodedBlock => b.status === 'ok');
  const mixed = new Set(good.map(b => b.messageId ?? b)).size > 1;          // a block without message_id is a message of its own
  const counts = new Map<string, number>();
  for (const b of good) {
    if (!isBaseType(b.metadataType) && !knownTypes.has(b.metadataType)) b.warnings.push('unknown_type');

    const fragment = anchorText(baseText, b.anchor), hash = hashes.get(b);
    if (fragment === null) b.warnings.push('invalid_anchor');
    else if (hash !== undefined && hash !== anchorHash(fragment)) b.warnings.push('anchor_changed');

    if (b.messageId !== null) {
      const expected = counts.get(b.messageId) ?? 0;
      counts.set(b.messageId, expected + 1);
      if (b.sequenceNo !== expected) b.warnings.push('sequence_gap');
    }
    if (mixed) b.warnings.push('mixed_message_id');
  }
}

/**
 * Critical blocks that could not be used. If there are any, tell the user and do not process the message automatically (4.2).
 * A damaged block is here if its flags can be read. They are not protected by the checksum, so an ordinary block may rarely look critical.
 */
export function unusableCriticalBlocks(result: DecodeResult): Block[] {
  return result.blocks.filter(b => (b.flags ?? 0) & FLAG_CRITICAL && !isUsable(b));
}

function isUsable(b: Block): boolean {
  if (b.status === 'error' || b.warnings.includes('unknown_type')) return false;
  return !isBaseType(b.metadataType) || b.payloadFormat === FORMAT.cbor && validateMetadata(b.metadataType, b.data).length === 0;
}
