// Independent ATME-1.0 implementation in JavaScript. Checks the vectors and the registry in ../docs.
// node verify.js [other vectors file]
const fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto'), assert = require('assert');
const Ajv = require('ajv/dist/2020').default;
const docs = path.join(__dirname, '..', 'docs');
const V = JSON.parse(fs.readFileSync(process.argv[2] ?? path.join(docs, 'atme1-test-vectors.json'), 'utf8'));
const R = JSON.parse(fs.readFileSync(path.join(docs, 'atme1-registry.json'), 'utf8'));
const F = JSON.parse(fs.readFileSync(path.join(docs, 'atme1-fragments-en.json'), 'utf8'));
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

const TAB = new Uint32Array(256).map((_, i) => { for (let k = 0; k < 8; k++) i = i & 1 ? (i >>> 1) ^ 0xEDB88320 : i >>> 1; return i >>> 0; });
const crc32 = b => { let c = 0xFFFFFFFF; for (const x of b) c = TAB[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const A = { A8: [8, 0xE100, 0xE010, 8], A12: [12, 0xE200, 0xE011, 12], A15: [15, 0xF0000, 0xE012, 15], B8: [8, 0x2800, null, 0x28] };
const MAGIC = '\u2841\u2854\u284D\u2845', isB = x => x === 0xB7 || x > 0x2800 && x <= 0x28FF, toByte = x => x === 0xB7 ? 0 : x & 255;
const SVC = new Set([0xE000, 0xE001, 0xE002, 0xE010, 0xE011, 0xE012]);
const IGN = new Set([9, 10, 13, 32, 0xA0, 0x200B, 0x2060, 0xFEFF]);
const bitAt = (b, i) => (b[i >> 3] >> (7 - (i & 7))) & 1;

function toSymbols(bytes, name) {               // bit by bit, deliberately different from the reference
  const [n, base] = A[name], out = [], total = bytes.length * 8;
  for (let i = 0; i < total; i += n) { let v = 0; for (let k = 0; k < n; k++) v = v * 2 + (i + k < total ? bitAt(bytes, i + k) : 0); out.push(name === 'B8' && v === 0 ? 0xB7 : base + v); }
  return out;
}
const str = cps => { let s = ''; for (let i = 0; i < cps.length; i += 8192) s += String.fromCodePoint(...cps.slice(i, i + 8192)); return s; };

function cbor(v) {
  const head = (m, n) => n < 24 ? Buffer.from([m << 5 | n]) : n < 256 ? Buffer.from([m << 5 | 24, n]) : n < 65536 ? Buffer.from([m << 5 | 25, n >> 8, n & 255])
    : (() => { const b = Buffer.alloc(5); b[0] = m << 5 | 26; b.writeUInt32BE(n, 1); return b; })();
  if (v === null) return Buffer.from([0xF6]);
  if (typeof v === 'boolean') return Buffer.from([v ? 0xF5 : 0xF4]);
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === 'string') { const b = Buffer.from(v, 'utf8'); return Buffer.concat([head(3, b.length), b]); }
  if (Array.isArray(v)) return Buffer.concat([head(4, v.length), ...v.map(cbor)]);
  const e = Object.entries(v).map(([k, x]) => [cbor(k), cbor(x)]).sort((a, b) => Buffer.compare(a[0], b[0]));
  return Buffer.concat([head(5, e.length), ...e.flat()]);
}
function uncbor(b) {
  let p = 0; const bad = () => { throw 'bad_payload'; };
  const rd = d => {
    if (d > 16 || p >= b.length) bad();
    const m = b[p] >> 5, a = b[p++] & 31;
    if (m === 7) return a === 20 ? false : a === 21 ? true : a === 22 ? null : bad();
    let n = a; if (a > 27) bad();
    if (a >= 24) { const l = 1 << (a - 24); if (p + l > b.length) bad(); n = 0; for (let i = 0; i < l; i++) n = n * 256 + b[p++]; }
    if (!Number.isSafeInteger(n)) bad();
    if (m === 0) return n; if (m === 1) return Number.isSafeInteger(-1 - n) ? -1 - n : bad();
    if (n > b.length - p) bad();
    if (m === 3) { p += n; try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b.subarray(p - n, p)); } catch { bad(); } }
    if (m === 4) return Array.from({ length: n }, () => rd(d + 1));
    if (m === 5) { const o = {}; for (let i = 0; i < n; i++) { const k = rd(d + 1); if (typeof k !== 'string' || Object.hasOwn(o, k)) bad(); o[k] = rd(d + 1); } return o; }
    bad();
  };
  const v = rd(1); if (p !== b.length) bad(); return v;
}
const canonJson = v => Array.isArray(v) ? '[' + v.map(canonJson) + ']' : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonJson(v[k])) + '}' : JSON.stringify(v);

// Fragment table (compression 3). Text is handled as latin1 strings and numbers as three hex digits: 12 bits each.
const words = [...Array(256).keys()].map(i => String.fromCharCode(i)).concat(F.entries), wordNo = new Map(words.map((w, i) => [w, i]));
assert.strictEqual(words.length, 4096); assert.strictEqual(sha(Buffer.from(words.map(w => String.fromCharCode(w.length) + w).join(''), 'latin1')), F.sha256);
function tablePack(p) {
  const s = p.toString('latin1'), n = s.length, dist = Array(n + 1).fill(Infinity); dist[n] = 0;
  for (let end = n; end > 0; end--) for (let w = 1; w <= 32 && w <= end; w++) if (wordNo.has(s.slice(end - w, end))) dist[end - w] = Math.min(dist[end - w], dist[end] + 1);
  let hex = '';
  for (let i = 0, w; i < n; i += w) { for (w = Math.min(32, n - i); !(dist[i + w] === dist[i] - 1 && wordNo.has(s.slice(i, i + w))); w--); hex += wordNo.get(s.slice(i, i + w)).toString(16).padStart(3, '0'); }
  return Buffer.from(hex.length % 2 ? hex + '0' : hex, 'hex');
}
function tableUnpack(b, length) {
  let hex = b.toString('hex'), s = '';
  while (s.length < length) { if (hex.length < 3) throw 'bad_compression'; s += words[parseInt(hex.slice(0, 3), 16)]; hex = hex.slice(3); }
  if (s.length !== length || hex !== '' && hex !== '0') throw 'bad_compression';   // too long, extra bytes, bits after the last number
  return Buffer.from(s, 'latin1');
}
function encodeBlock(b, name) {
  const p = b.payload_hex !== undefined ? Buffer.from(b.payload_hex, 'hex') : b.payload_format === 1 ? cbor(b.data) : Buffer.from(canonJson(b.data));
  const h = Buffer.alloc(60); h.write('ATME', 0, 'ascii'); h[4] = 1; h[6] = A[name][3]; h[7] = b.flags;
  h.writeUInt16BE(60, 8); h.writeUInt16BE(b.metadata_type, 10); h[12] = b.payload_format; h[13] = b.compression ?? 0; h[14] = b.anchor.type;
  assert([0, 3].includes(h[13])); const z = h[13] ? tablePack(p) : p;
  [p.length, z.length, b.anchor.start, b.anchor.length, b.sequence_no].forEach((x, i) => h.writeUInt32BE(x, 16 + 4 * i));
  Buffer.from(b.message_id, 'hex').copy(h, 36); h.writeUInt32BE(crc32(p), 52); h.writeUInt32BE(crc32(h.subarray(0, 56)), 56);
  const f = Buffer.concat([h, z]);
  if (name === 'B8') return [str(toSymbols(f, name)), f];
  return [str([0xE000, A[name][2]]) + str(toSymbols(f, name)) + str([0xE001]), f];
}
function encode(inp) {
  const t = [...inp.base_text], esc = a => a.map(c => SVC.has(c.codePointAt(0)) ? '\uE002' + c : c).join('').split(MAGIC).join('\uE002' + MAGIC);
  let s = '', last = 0; const frames = [];
  for (const b of inp.blocks) { const [bs, f] = encodeBlock(b, inp.alphabet); s += esc(t.slice(last, b.position)) + bs; last = b.position; frames.push(f.toString('hex')); }
  return [s + esc(t.slice(last)), frames];
}
function parse(sel, sym, closed, limit) {
  const name = Object.keys(A).find(k => A[k][2] === sel); if (!name) throw 'unsupported_alphabet';
  if (!closed) throw 'truncated';
  const [n, base, , id] = A[name], hs = 480 / n;
  if (sym.some(c => c < base || c >= base + 2 ** n)) throw 'bad_symbol';
  if (sym.length < hs) throw 'truncated';
  const bytes = Buffer.alloc(Math.ceil(sym.length * n / 8));
  let i = 0; for (const c of sym) for (let k = n - 1; k >= 0; k--, i++) if ((c - base) >> k & 1) bytes[i >> 3] |= 128 >> (i & 7);
  return frame(bytes, id, limit, el => {
    const need = hs + Math.ceil(el * 8 / n);
    if (sym.length < need) throw 'truncated'; if (sym.length > need) throw 'bad_length';
    for (let b = (60 + el) * 8; b < sym.length * n; b++) if (bitAt(bytes, b)) throw 'bad_padding';
  });
}
function frame(bytes, id, limit, fit) {
  const h = bytes.subarray(0, 60), u = o => h.readUInt32BE(o);
  if (h.toString('latin1', 0, 4) !== 'ATME') throw 'bad_magic';
  if (h[4] !== 1) throw 'unsupported_version';
  if (h.readUInt16BE(8) !== 60) throw 'bad_header';
  if (crc32(h.subarray(0, 56)) !== u(56)) throw 'bad_header_crc';
  if (h[6] !== id) throw 'alphabet_mismatch';
  if (h[15] || h[7] > 3) throw 'reserved_nonzero';
  if (h[12] > 2) throw 'unsupported_format';
  if (![0, 1, 3].includes(h[13])) throw 'unsupported_compression';
  const pl = u(16), el = u(20);
  if (pl > limit || el > limit) throw 'too_large';
  if (!h[13] && pl !== el) throw 'bad_length';
  fit(el);
  let p = Buffer.from(bytes.subarray(60, 60 + el));
  if (h[13] === 3) p = tableUnpack(p, pl);
  if (h[13] === 1) {
    let z; try { z = zlib.inflateSync(p, { maxOutputLength: Math.max(pl, 1), info: true }); } catch { throw 'bad_compression'; }
    if (z.buffer.length !== pl || z.engine.bytesWritten !== el) throw 'bad_compression';   // size, bytes after the zlib stream
    p = z.buffer;
  }
  if (crc32(p) !== u(52)) throw 'bad_payload_crc';
  const r = { status: 'ok', metadata_type: h.readUInt16BE(10), payload_format: h[12], compression: h[13], flags: h[7],
    anchor: { type: h[14], start: u(24), length: u(28) }, sequence_no: u(32), message_id: h.toString('hex', 36, 52), payload_hex: p.toString('hex'), warnings: [] };
  if (h[12] === 1) r.data = uncbor(p);
  if (h[12] === 2) try { r.data = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(p)); } catch { throw 'bad_payload'; }
  return r;
}
// Braille block: s starts at the magic; returns [result, UTF-16 length of the block]
function braille(s, limit, over) {
  const run = /^[\u00B7\u2801-\u28FF\t\n\r \u00A0\u200B\u2060\uFEFF]*/.exec(s)[0], pos = [];
  for (let i = 0; i < run.length; i++) if (isB(run.charCodeAt(i))) pos.push(i);
  const bytes = Buffer.from(pos.map(i => toByte(run.charCodeAt(i)))), endAt = k => pos[k - 1] + 1;
  if (over) return [{ status: 'error', error: 'too_many_blocks' }, endAt(pos.length)];
  const headerOk = bytes.length >= 60 && bytes[4] === 1 && bytes.readUInt16BE(8) === 60 && crc32(bytes.subarray(0, 56)) === bytes.readUInt32BE(56);
  let len = headerOk ? Math.min(bytes.length, 60 + bytes.readUInt32BE(20)) : bytes.length;
  try {
    if (bytes.length < 60) throw 'truncated';
    return [frame(bytes, 0x28, limit, el => { if (bytes.length < 60 + el) throw 'truncated'; }), endAt(len)];
  } catch (e) {
    if (typeof e !== 'string') throw e;
    const next = bytes.indexOf('ATME', 1, 'latin1'); if (next > 0) len = Math.min(len, next);
    return [{ status: 'error', error: e }, endAt(len)];
  }
}
function fragment(text, { type, start, length }) {
  if (type === 0) return start || length ? null : text;
  if (type === 3) return start || length ? null : '';
  const u = type === 1 ? [...text] : type === 2 ? text.split(/\r\n|[\n\r\u2028\u2029]/).filter(l => /[^\t \u00a0]/.test(l)) : null;
  return !u || !length || start + length > u.length ? null : u.slice(start, start + length).join(type === 1 ? '' : '\n');
}
function decode(s, limit, maxBlocks) {
  const c = [...s].map(x => x.codePointAt(0)), base = [], blocks = [], stray = [];
  const sym = x => x >= 0xE100 && x <= 0xF8FF || x >= 0xF0000 && x <= 0xFFFFD || x >= 0x100000 && x <= 0x10FFFD;
  const M = [...MAGIC].map(x => x.charCodeAt(0)), at = i => M.every((m, k) => c[i + k] === m);
  for (let i = 0; i < c.length;) {
    if (c[i] === 0xE002 && at(i + 1)) { base.push(...M); i += 5; continue; }
    if (at(i)) {
      const [r, len] = braille(str(c.slice(i)), limit, blocks.length >= maxBlocks);   // all code points of a run are BMP
      r.position = base.length; blocks.push(r); i += len; continue;
    }
    if (c[i] === 0xE002 && SVC.has(c[i + 1])) { base.push(c[i + 1]); i += 2; continue; }
    if (c[i] === 0xE000 && c[i + 1] >= 0xE010 && c[i + 1] <= 0xE01F) {
      let j = i + 2, end = j; const ss = [];
      for (; j < c.length && (sym(c[j]) || IGN.has(c[j])); j++) if (sym(c[j])) { ss.push(c[j]); end = j + 1; }
      const closed = c[j] === 0xE001; if (closed) end = j + 1;
      let r; try { if (blocks.length === maxBlocks) throw 'too_many_blocks'; r = parse(c[i + 1], ss, closed, limit); } catch (e) { if (typeof e !== 'string') throw e; r = { status: 'error', error: e }; }
      r.position = base.length; blocks.push(r); i = end; continue;
    }
    if (SVC.has(c[i])) stray.push(base.length);
    base.push(c[i++]);
  }
  const text = str(base), good = blocks.filter(b => b.status === 'ok'), cnt = {}, mixed = new Set(good.map(b => b.message_id)).size > 1;
  for (const b of good) {
    const w = b.warnings, f = fragment(text, b.anchor);
    if (!R.types.some(t => t.value === b.metadata_type)) w.push('unknown_type');
    if (f === null) w.push('invalid_anchor');
    else if (b.anchor.type !== 3 && b.data?.anchor_hash !== undefined && b.data.anchor_hash !== sha(f).slice(0, 16)) w.push('anchor_changed');
    const k = cnt[b.message_id] ?? 0; cnt[b.message_id] = k + 1;
    if (b.sequence_no !== k) w.push('sequence_gap');
    if (mixed) w.push('mixed_message_id');
  }
  return { base_text: text, blocks, stray_service: stray };
}

const res = { decode: 0, encode: 0, packing: 0, matrix: 0, schema_ok: 0, schema_reject: 0, fail: [] };
const check = (k, id, f) => { try { f(); res[k]++; } catch (e) { res.fail.push(`${k} ${id}: ${String(e.message).slice(0, 200)}`); } };
for (const v of V.vectors) {
  check('decode', v.id, () => assert.deepStrictEqual(decode(v.string, V.decoder_limit_bytes, v.options?.max_blocks ?? V.decoder_max_blocks), v.expected));
  if (v.mode === 'encode_decode') check('encode', v.id, () => { const [s, f] = encode(v.input); assert.deepStrictEqual(f, v.frames_hex); assert.strictEqual(s, v.string); });
}
for (const p of V.packing) check('packing', p.bytes_hex, () => assert.deepStrictEqual(p.values ? p.values.map(x => 'U+' + (A[p.alphabet][1] + x).toString(16).toUpperCase()) : toSymbols(Buffer.from(p.bytes_hex, 'hex'), p.alphabet).map(x => 'U+' + x.toString(16).toUpperCase().padStart(4, '0')), p.code_points));
for (const c of V.crc32) assert.strictEqual(crc32(Buffer.from(c.ascii)).toString(16).toUpperCase().padStart(8, '0'), c.crc32);
for (const m of V.length_matrix.rows) for (const a of ['A8', 'A12', 'A15', 'B8']) check('matrix', m.payload_length + a, () => {
  const p = Buffer.from(Array.from({ length: m.payload_length }, (_, i) => (i * 31 + 7) & 255));
  const [s] = encodeBlock({ payload_hex: p.toString('hex'), metadata_type: 0xFFFF, payload_format: 0, flags: 0, sequence_no: 0, anchor: { type: 0, start: 0, length: 0 }, message_id: '0f1e2d3c4b5a46789abcdef012345678' }, a);
  assert.strictEqual(sha(Buffer.from(s, 'utf8')), m[a].string_utf8_sha256); assert.strictEqual([...s].length, m[a].code_points);
});
const ajv = new Ajv({ strict: false }), val = {};
for (const t of R.types) val[t.name] = ajv.compile(t.schema);
for (const t of R.types) check('schema_ok', t.name, () => assert(val[t.name](t.example), JSON.stringify(val[t.name].errors)));
for (const it of R.types.at(-1).example.items) check('schema_ok', 'item ' + it.type, () => assert(val[R.types[it.type - 1].name](it.data)));
const bad = { context: { lang: 'ru' }, entity_reference: { entities: [{ kind: 'customer', id: '1' }] }, structured_facts: { facts: [{ name: 'x', value: 1, unit: 'kg', currency: 'EUR' }] }, classification: { priority: 'asap' }, constraints: { rules: [] },
  provenance: { system: 'crm' }, relations: { relations: [{ from: { span: [1] }, rel: 'a', to: { span: [1, 2] } }] }, task_context: { status: 'open' }, event: { kind: 'meeting', start: '30.12.2026' }, bundle: { items: [{ type: 10, data: {} }] } };
for (const [n, d] of Object.entries(bad)) check('schema_reject', n, () => assert(!val[n](d)));
console.log(JSON.stringify(res, null, 1));
process.exitCode = res.fail.length ? 1 : 0;
