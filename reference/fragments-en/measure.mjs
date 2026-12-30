// Compares the table with character pairs, zlib and Brotli on texts that were not used to build it: node measure.mjs
import z from 'node:zlib'; import { readFileSync } from 'node:fs'; import { randomBytes } from 'node:crypto'; import assert from 'node:assert/strict';
import { compress, decompress } from '../../js/src/fragments.ts'; import { pack, unpack } from '../../js/src/pairs.ts'; import records from './records.mjs';
import { encodeCbor } from '../../js/src/cbor.ts'; import { validateMetadata } from '../../js/src/index.ts';
const read = f => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
const c = read('corpus/texts.json'), R = read('../../docs/atme1-registry.json');
let trips = 0;
const frag = b => { const p = compress(b); assert.deepEqual(Buffer.from(decompress(p, b.length)), Buffer.from(b)); trips++; return p.length; };
const pair = b => { const p = pack(b); assert.deepEqual(Buffer.from(unpack(p, b.length)), Buffer.from(b)); return p.length; };
const zl = b => z.deflateSync(b, { level: 9 }).length, br = b => z.brotliCompressSync(b, { params: { [z.constants.BROTLI_PARAM_QUALITY]: 11, [z.constants.BROTLI_PARAM_MODE]: 1, [z.constants.BROTLI_PARAM_SIZE_HINT]: b.length } }).length;
const sym = n => 3 + Math.ceil((2 + (n < 128 ? 1 : n < 16384 ? 2 : 3) + n + 4) * 8 / 12),   // framing, header, checksum
   med = a => [...a].sort((x, y) => x - y)[a.length >> 1];
const cut = (docs, n) => { const all = docs.join(' '), o = []; for (let i = 0; i + n <= all.length && o.length < 700; i += n) o.push(all.slice(i, i + n)); return o; };
const rows = [];
for (const [name, docs] of [['short phrases', c.test_short], ['mail, reviews', c.test_mail], ['specification', c.test_spec]]) for (const n of [33, 60, 100, 250, 500, 1000, 3000]) {
  if (name === 'short phrases' && n > 60) continue;
  const s = name === 'short phrases' ? docs.filter(x => Math.abs(x.length - n) < 4) : cut(docs, n), B = s.map(x => Buffer.from(x)); if (B.length < 5) continue;
  const m = f => med(B.map(b => sym(f(b)))), p = m(b => b.length), f = m(frag);
  rows.push({ text: name, chars: n, samples: B.length, plain: p, pairs: m(pair), zlib: m(zl), brotli: m(br), fragments: f, saved: `${Math.round(100 * (1 - f / p))}%`, 'chars/symbol': (B.reduce((a, b) => a + b.length, 0) / B.reduce((a, b) => a + Math.floor(compress(b).length / 1.5), 0)).toFixed(2), 'not shorter': B.filter(b => sym(frag(b)) >= sym(b.length)).length });
}
console.table(rows);
for (const [name, list] of [['registry examples', R.types.filter(t => t.payload_format === 1).map(t => [t.value, t.example])], ['new records', records]]) {
  let a = 0, d = 0, e = 0, g = 0, h = 0; const out = [];
  for (const [t, v] of list) { assert.deepEqual(validateMetadata(t, v), [], JSON.stringify(v)); const b = encodeCbor(v), x = [sym(b.length), sym(zl(b)), sym(frag(b))]; a += x[0]; d += x[1]; e += x[2]; g += sym(br(b)); h += sym(pair(b)); out.push(`${x[0]}→${x[2]}`); }
  console.log(name, list.length, { plain: a, pairs: h, zlib: d, brotli: g, fragments: e, saved: `${Math.round(100 * (1 - e / a))}%` }, out.join(' '));
}
for (let i = 0; i < 20000; i++) { const b = randomBytes(1 + i % 90); frag(b); pair(b); }
console.log('restored', trips);
