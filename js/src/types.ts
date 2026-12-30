export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

/** payload_format values of the header. This library reads and writes raw and CBOR. */
export const FORMAT = { raw: 0, cbor: 1, json: 2 } as const;

/** compression values of the header. This library reads and writes all except zlib (8.3). */
export const COMPRESSION = { none: 0, zlib: 1, pairs: 2, table: 3 } as const;

/** Bits of the flags field (4.2). */
export const FLAG_CRITICAL = 1;
export const FLAG_SENSITIVE = 2;

/** anchor_type values (3.5). */
export const ANCHOR = { text: 0, range: 1, paragraphs: 2, external: 3 } as const;

/** start and length count code points for a range and paragraphs for paragraphs. */
export interface Anchor {
  type: number;
  start: number;
  length: number;
}

/** Block errors in the order of the checks (7.3). The names are fixed by the specification. */
export type BlockErrorCode =
  | 'too_many_blocks' | 'unsupported_alphabet' | 'truncated' | 'bad_symbol' | 'unsupported_version' | 'bad_header' | 'bad_length' | 'bad_padding'
  | 'bad_crc' | 'unsupported_format' | 'unsupported_compression' | 'too_large' | 'bad_compression' | 'bad_payload';

/** Warnings of the decoder (7.4). schema_violation is a separate check: validateMetadata(). */
export type WarningCode = 'unknown_type' | 'invalid_anchor' | 'anchor_changed' | 'sequence_gap' | 'mixed_message_id';

/** Reasons why the encoder refuses its input. */
export type EncodeErrorCode = 'invalid_argument' | 'invalid_text' | 'invalid_anchor' | 'schema_violation' | 'bad_payload' | 'too_large';

export class AtmeError extends Error {
  readonly code: BlockErrorCode | EncodeErrorCode;

  constructor(code: BlockErrorCode | EncodeErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'AtmeError';
    this.code = code;
  }
}

interface BlockPlace {
  /** Place of the block in the base text, in code points. */
  position: number;
  /** Place of the block in the decoded string, in UTF-16 units: input.slice(start, end). */
  source: { start: number; end: number };
}

export interface DecodedBlock extends BlockPlace {
  status: 'ok';
  metadataType: number;
  payloadFormat: number;
  compression: number;
  flags: number;
  anchor: Anchor;
  /** Number of the block in its message, from 0. */
  sequenceNo: number;
  /** 8 lower-case hex digits; null if the block is the only one in its message. */
  messageId: string | null;
  /** The data after decompression. */
  payload: Uint8Array;
  /** Present for CBOR and, as a string, for the type text. Untrusted input: the CRC does not protect from forgery. */
  data?: JsonValue;
  warnings: WarningCode[];
}

export interface FailedBlock extends BlockPlace {
  status: 'error';
  error: BlockErrorCode;
  /** Present if the first two bytes could be read. Not protected by the checksum if the block is damaged (4.2). */
  flags?: number;
}

export type Block = DecodedBlock | FailedBlock;

export interface DecodeResult {
  baseText: string;
  blocks: Block[];
  /** Places of service symbols left in the base text, in code points. */
  strayService: number[];
}

export interface DecodeOptions {
  /** Limit for the payload, before and after decompression, bytes. Default 1 MiB; never more than 16 MiB. */
  maxPayloadLength?: number;
  /** Default 64. */
  maxBlocks?: number;
  /** Private metadata types that the application knows: no unknown_type for them. */
  knownTypes?: Iterable<number>;
}

export interface BlockInput {
  metadataType: number;
  /** Metadata, written as CBOR; a string for the type text. Give either data or payload. */
  data?: JsonValue;
  /** Raw bytes. Not allowed for the types of the base registry. */
  payload?: Uint8Array;
  /** Default: the whole text. */
  anchor?: Anchor;
  /** Place in the base text, in code points. Default: the end. */
  position?: number;
  /** FLAG_CRITICAL | FLAG_SENSITIVE */
  flags?: number;
}

export interface EncodeOptions {
  /** 8 hex digits, written only if there are several blocks. Default: random. */
  messageId?: string;
  /**
   * Compress every block that gets shorter: 'table' with the table of English fragments, 'pairs' with character pairs,
   * which need no table and save less. Default: no compression, because a decoder without this optional feature cannot read such blocks.
   */
  compress?: 'pairs' | 'table';
}
