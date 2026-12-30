import { metadataTypes } from './registry.data.ts';
import { checkSchema, type Schema } from './schema.ts';
import { FORMAT, type JsonValue } from './types.ts';

/** An entry of docs/atme1-registry.json. */
export interface MetadataType {
  /** "0x0009" */
  code: string;
  value: number;
  name: string;
  status: string;
  schema_id: string;
  description: string;
  /** The format that the encoder writes: CBOR, or raw for a type whose payload is the text itself. */
  payload_format: number;
  schema: Schema;
  example: JsonValue;
}

export { metadataTypes };

const byValue = new Map(metadataTypes.map(t => [t.value, t]));
const BUNDLE = 0x000A;

export const isBaseType = (metadataType: number) => byValue.has(metadataType);

/** The payload of such a type is the text itself, without CBOR (8.2). */
export const isTextType = (metadataType: number) => byValue.get(metadataType)?.payload_format === FORMAT.raw;

export const typeCode = (metadataType: number) => '0x' + metadataType.toString(16).toUpperCase().padStart(4, '0');

/**
 * Checks data against the schema of its type (schema_violation in 7.4). Empty means: the type is known and the data is valid.
 * Items of a bundle are checked by their own schemas.
 */
export function validateMetadata(metadataType: number, data: JsonValue | undefined): string[] {
  const type = byValue.get(metadataType);
  if (!type) return [`type ${typeCode(metadataType)} is not in the registry`];
  const errors = checkSchema(type.schema, data);
  if (metadataType === BUNDLE && errors.length === 0) {
    (data as { items: { type: number; data: JsonValue }[] }).items.forEach((item, i) => {
      if (!isBaseType(item.type)) errors.push(`items[${i}].type: ${typeCode(item.type)} is not in the registry`);
      else errors.push(...validateMetadata(item.type, item.data).map(e => `items[${i}].data${e.startsWith('data: ') ? e.slice(4) : '.' + e}`));
    });
  }
  return errors;
}
