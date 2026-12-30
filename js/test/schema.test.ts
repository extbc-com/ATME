// The built-in registry and the schema check. Ajv is the independent judge.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { metadataTypes, validateMetadata } from '../src/index.ts';
import { checkSchema } from '../src/schema.ts';
import { random, registryFile } from './util.ts';

test('the built-in registry is the same as docs/atme1-registry.json', () => assert.deepEqual(metadataTypes, registryFile.types));

test('all registry examples are valid', () => {
  for (const t of metadataTypes) assert.deepEqual(validateMetadata(t.value, t.example), [], t.name);
});

test('one violation in each type is found', () => {
  const bad: Record<string, unknown> = {
    context: { lang: 'ru' }, entity_reference: { entities: [{ kind: 'customer', id: '1' }] },
    structured_facts: { facts: [{ name: 'x', value: 1, unit: 'kg', currency: 'EUR' }] }, classification: { priority: 'asap' },
    constraints: { rules: [] }, provenance: { system: 'crm' }, relations: { relations: [{ from: { span: [1] }, rel: 'a', to: { span: [1, 2] } }] },
    task_context: { status: 'open' }, event: { kind: 'meeting', start: '30.12.2026' }, bundle: { items: [{ type: 10, data: {} }] }, text: '',
  };
  for (const t of metadataTypes) assert.notDeepEqual(validateMetadata(t.value, bad[t.name] as any), [], t.name);
});

test('the message names the place of the violation', () => {
  const [problem] = validateMetadata(2, { entities: [{ kind: 'customer', ns: 'crm', id: '1' }, { kind: 'Customer', ns: 'crm', id: '1' }] });
  assert.match(problem, /entities\[1\]\.kind/);
});

test('bundle: every item is checked by the schema of its own type', () => {
  const item = (type: number, data: any) => validateMetadata(10, { items: [{ type: 4, data: { priority: 'low' } }, { type, data }] });
  assert.deepEqual(item(6, { source: 'user' }), []);
  assert.match(item(6, { source: 'nobody' })[0], /items\[1\]\.data\.source/);
  assert.match(item(0x0123, {})[0], /items\[1\]\.type/);
});

test('an unknown type is never reported as valid', () => assert.equal(validateMetadata(0x0123, {}).length, 1));

test('a schema keyword that the checker does not know is an error, not a silent pass', () => {
  assert.throws(() => checkSchema({ type: 'string', format: 'uri' }, 'x'), /format/);
});

test('the result matches Ajv on damaged examples', () => {
  const r = random(11);
  const values = [null, true, 0, -1, 1, 101, 2.5, '', 'x', 'X y', 'high', 'EUR', '2026-12-30', '2026-12-30T15:00:00Z', [], {}, [1, 2], ['a'], [{}], { span: [0, 1] }];
  const damage = (v: any): any => {
    if (r.next() < .25 || v === null || typeof v !== 'object') return structuredClone(r.pick(values));
    const copy = structuredClone(v), key: any = r.pick(Object.keys(copy).concat(r.next() < .2 ? ['ext', 'v', 'unit', 'lang'] : []));
    if (key === undefined) return copy;
    if (r.next() < .2 && !Array.isArray(copy)) delete copy[key];
    else if (r.next() < .1 && Array.isArray(copy)) for (let i = copy.length; i < 70; i++) copy.push(copy[0]);
    else copy[key] = damage(copy[key] ?? null);
    return copy;
  };
  const ajv = new Ajv2020({ strict: false });
  const count = { valid: 0, invalid: 0 };
  for (const t of metadataTypes) {
    const validate = ajv.compile(t.schema);
    for (let i = 0; i < 2000; i++) {
      const v = damage(t.example), expected = validate(v);
      assert.equal(checkSchema(t.schema, v).length === 0, expected, `${t.name} ${JSON.stringify(v)}`);
      count[expected ? 'valid' : 'invalid']++;
    }
  }
  assert.ok(count.valid > 1000 && count.invalid > 1000, JSON.stringify(count));
});
