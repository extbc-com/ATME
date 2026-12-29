import { encodeCbor, hasLoneSurrogate } from './cbor.ts';
import { compress } from './fragments.ts';
import { MAX_PAYLOAD_LENGTH, KNOWN_FLAGS, writeFrame } from './frame.ts';
import { isBaseType, typeCode, validateMetadata } from './registry.ts';
import { END, SELECTOR_A12, START, packA12 } from './symbols.ts';
import { anchorHash, anchorText, codePointLength, escapeText, sliceCodePoints } from './text.ts';
import { ANCHOR, AtmeError, COMPRESSION, FORMAT, type BlockInput, type EncodeOptions, type JsonValue } from './types.ts';

const OPENING = String.fromCharCode(START, SELECTOR_A12);
const CLOSING = String.fromCharCode(END);

/**
 * Adds A12 blocks to a text. If there are several, they get one message_id and numbers in the order of their places in the string (3.8).
 * Throws AtmeError if the result would break the specification.
 */
export function encode(baseText: string, blocks: readonly BlockInput[], options: EncodeOptions = {}): string {
  if (hasLoneSurrogate(baseText)) throw new AtmeError('invalid_text', 'a lone surrogate');
  const messageId = blocks.length > 1 ? parseMessageId(options.messageId ?? randomMessageId()) : null;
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

function encodeBlock(baseText: string, block: BlockInput, sequenceNo: number, messageId: string | null, options: EncodeOptions): string {
  const { metadataType, flags = 0, anchor = { type: ANCHOR.text, start: 0, length: 0 } } = block;
  checkType(metadataType);
  if (!Number.isInteger(flags) || flags & ~KNOWN_FLAGS) throw invalid(`flags ${flags}`);
  if ((block.data === undefined) === (block.payload === undefined)) throw invalid('a block needs either data or payload');

  const fragment = Number.isInteger(anchor.start) && Number.isInteger(anchor.length) && anchor.start >= 0 ? anchorText(baseText, anchor) : null;
  if (fragment === null) throw new AtmeError('invalid_anchor', JSON.stringify(anchor));

  const payload = block.payload ?? encodeCbor(checkData(metadataType, block.data!));
  if (block.payload && isBaseType(metadataType)) throw invalid(`raw payload is not allowed for ${typeCode(metadataType)}`);
  if (payload.length > MAX_PAYLOAD_LENGTH) throw new AtmeError('too_large', `${payload.length} bytes`);

  const payloadFormat = block.payload ? FORMAT.raw : FORMAT.cbor;
  const short = options.compress ? compress(payload) : payload, useTable = short.length < payload.length;
  const withHash = anchor.type === ANCHOR.range || anchor.type === ANCHOR.paragraphs;
  const fields = {
    flags, metadataType, payloadFormat, compression: useTable ? COMPRESSION.table : COMPRESSION.none,
    anchor, anchorHash: withHash ? anchorHash(fragment) : null, sequenceNo, messageId,
  };
  return OPENING + packA12(writeFrame(fields, useTable ? short : payload)) + CLOSING;
}

function checkData(metadataType: number, data: JsonValue): JsonValue {
  const isMap = typeof data === 'object' && data !== null && !Array.isArray(data);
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

function parseMessageId(id: string): string {
  if (!/^[0-9a-f]{8}$/i.test(id)) throw invalid(`message id ${id}`);
  return id.toLowerCase();
}

const randomMessageId = () => crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, '0');
