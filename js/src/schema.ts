// The part of JSON Schema 2020-12 that the ATME registry uses. An unknown keyword throws: a new registry must not be checked halfway.

export type Schema = { [keyword: string]: any };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const TYPES: Record<string, (v: unknown) => boolean> = {
  object: isObject,
  array: Array.isArray,
  string: v => typeof v === 'string',
  integer: Number.isInteger,
  boolean: v => typeof v === 'boolean',
  null: v => v === null,
};

/** Returns the violations; empty if the value matches the schema. */
export function checkSchema(schema: Schema, value: unknown): string[] {
  const errors: string[] = [];
  visit(schema, value, '', schema, errors);
  return errors;
}

function visit(schema: Schema, v: unknown, path: string, root: Schema, errors: string[]): void {
  const error = (text: string) => errors.push(`${path || 'data'}: ${text}`);
  const matches = (s: Schema) => {
    const inner: string[] = [];
    visit(s, v, path, root, inner);
    return inner.length === 0;
  };

  for (const [keyword, x] of Object.entries(schema)) {
    switch (keyword) {
      case '$schema': case 'title': case '$defs': break;
      case '$ref': visit(root.$defs[x.slice('#/$defs/'.length)], v, path, root, errors); break;
      case 'type': {
        const allowed: string[] = [x].flat();
        if (!allowed.some(t => TYPES[t](v))) error(`must be ${allowed.join(' or ')}`);
        break;
      }
      case 'const': if (v !== x) error(`must be ${JSON.stringify(x)}`); break;
      case 'enum': if (!x.includes(v)) error(`must be one of: ${x.join(', ')}`); break;
      case 'anyOf': if (!x.some(matches)) error(`must match one of: ${x.map(describe).join('; ')}`); break;
      case 'not': if (matches(x)) error(`must not match: ${describe(x)}`); break;
      case 'minimum': if (typeof v === 'number' && v < x) error(`must be at least ${x}`); break;
      case 'maximum': if (typeof v === 'number' && v > x) error(`must be at most ${x}`); break;
      case 'minLength': if (typeof v === 'string' && [...v].length < x) error(`must have at least ${x} characters`); break;
      case 'pattern': if (typeof v === 'string' && !new RegExp(x, 'u').test(v)) error(`must match ${x}`); break;
      case 'minItems': if (Array.isArray(v) && v.length < x) error(`must have at least ${x} items`); break;
      case 'maxItems': if (Array.isArray(v) && v.length > x) error(`must have at most ${x} items`); break;
      case 'items': if (Array.isArray(v)) v.forEach((item, i) => visit(x, item, `${path}[${i}]`, root, errors)); break;
      case 'required':
        if (isObject(v)) for (const name of x) if (!Object.hasOwn(v, name)) error(`"${name}" is required`);
        break;
      case 'properties':
        if (isObject(v)) {
          for (const [name, s] of Object.entries<Schema>(x)) {
            if (Object.hasOwn(v, name)) visit(s, v[name], path ? `${path}.${name}` : name, root, errors);
          }
        }
        break;
      default: throw new Error(`JSON Schema keyword is not supported: ${keyword}`);
    }
  }
}

const describe = (s: Schema): string => s.$ref?.slice('#/$defs/'.length) ?? s.pattern ?? s.required?.join(' + ') ?? JSON.stringify(s);
