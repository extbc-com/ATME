import { encodeCbor, hasLoneSurrogate } from './cbor.ts';
import { compress } from './fragments.ts';
import { MAX_PAYLOAD_LENGTH, KNOWN_FLAGS, writeFrame } from './frame.ts';
import { isBaseType, typeCode, validateMetadata } from './registry.ts';
import { ALPHABET_A12, END, SELECTOR_A12, START, packA12 } from './symbols.ts';
import { anchorHash, anchorText, codePointLength, escapeText, sliceCodePoints } from './text.ts';
import { ANCHOR, AtmeError, COMPRESSION, FORMAT, type Anchor, type BlockInput, type EncodeOptions, type JsonValue } from './types.ts';

const OPENING = String.fromCharCode(START, SELECTOR_A12);
const CLOSING = String.fromCharCode(END);

/**
 * Adds A12 blocks to a text. All blocks get one message_id and numbers in the order of their places in the string (3.8).
 * Throws AtmeError if the result would break the specification.
 */
export function encode(baseText: string, blocks: readonly BlockInput[], options: EncodeOptions = {}): string {
  if (hasLoneSurrogate(baseText)) throw new AtmeError('invalid_text', 'a lone surrogate');
  const messageId = options.messageId === undefined ? randomUuid() : parseUuid(options.messageId);
  const textLength = codePointLength(baseText);

  const placed = blocks.map(block => ({ block, position: block.position ?? textLength }));
  for (const { position } of placed) {
    if (!Number.isInteger(position) || position < 0 || position > textLength) throw invalid(`position ${position}, the text has ${textLength} code points`);
  }
  placed.sort((a, b) => a.position - b.position);

  let out = '', done = 0;
  placed.forEach(({ block, position }, sequenceNo) => {
    out += escapeText(sliceCodePoints(baseText, done, position - done));
    out += encodeBlock(baseText, block, sequenceNo, messageId, options);
    done = position;
  });
  return out + escapeText(sliceCodePoints(baseText, done, textLength - done));
}

function encodeBlock(baseText: string, block: BlockInput, sequenceNo: number, messageId: string, options: EncodeOptions): string {
  const { metadataType, flags = 0, anchor = { type: ANCHOR.text, start: 0, length: 0 } } = block;
  checkType(metadataType);
  if (!Number.isInteger(flags) || flags & ~KNOWN_FLAGS) throw invalid(`flags ${flags}`);
  if ((block.data === undefined) === (block.payload === undefined)) throw invalid('a block needs either data or payload');

  const fragment = Number.isInteger(anchor.start) && Number.isInteger(anchor.length) && anchor.start >= 0 ? anchorText(baseText, anchor) : null;
  if (fragment === null) throw new AtmeError('invalid_anchor', JSON.stringify(anchor));

  const payload = block.payload ?? encodeCbor(prepareData(metadataType, block.data!, anchor, (options.anchorHash ?? true) ? fragment : null));
  if (block.payload && isBaseType(metadataType)) throw invalid(`raw payload is not allowed for ${typeCode(metadataType)}`);
  if (payload.length > MAX_PAYLOAD_LENGTH) throw new AtmeError('too_large', `${payload.length} bytes`);

  const payloadFormat = block.payload ? FORMAT.raw : FORMAT.cbor;
  const short = options.compress ? compress(payload) : payload, useTable = short.length < payload.length;
  const info = { alphabetId: ALPHABET_A12, flags, metadataType, payloadFormat, compression: useTable ? COMPRESSION.table : COMPRESSION.none, anchor, sequenceNo, messageId };
  return OPENING + packA12(writeFrame(info, payload, useTable ? short : payload)) + CLOSING;
}

function prepareData(metadataType: number, data: JsonValue, anchor: Anchor, fragment: string | null): JsonValue {
  const isMap = typeof data === 'object' && data !== null && !Array.isArray(data);
  if (fragment !== null && isMap && (anchor.type === ANCHOR.range || anchor.type === ANCHOR.paragraphs)) {
    data = { ...(data as { [key: string]: JsonValue }), anchor_hash: anchorHash(fragment) };
  }
  if (isBaseType(metadataType)) {
    const errors = validateMetadata(metadataType, data);
    if (errors.length) throw new AtmeError('schema_violation', errors.join('; '));
  } else if (metadataType >= 0x8000 && metadataType <= 0xFEFF && !(isMap && typeof (data as { schema?: unknown }).schema === 'string')) {
    throw invalid(`the private type ${typeCode(metadataType)} needs a "schema" field with its identifier and version`);
  }
  return data;
}

/** Ranges of table 8.5. */
function checkType(metadataType: number): void {
  if (!Number.isInteger(metadataType) || metadataType < 1 || metadataType > 0xFFFF) throw invalid(`metadata type ${metadataType}`);
  if (metadataType < 0x0100 && !isBaseType(metadataType)) throw invalid(`metadata type ${typeCode(metadataType)} is reserved`);
}

const invalid = (detail: string) => new AtmeError('invalid_argument', detail);

function parseUuid(id: string): string {
  if (!/^([0-9a-f]{32}|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.test(id)) throw invalid(`message id ${id}`);
  return id.replaceAll('-', '').toLowerCase();
}

/** Not crypto.randomUUID(): browsers offer it only on HTTPS pages. */
function randomUuid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = b[6] & 0x0F | 0x40;
  b[8] = b[8] & 0x3F | 0x80;
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
}
