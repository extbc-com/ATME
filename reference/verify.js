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
const A = { A8: [8, 0xE100, 0xE010], A12: [12, 0xE200, 0xE011], A15: [15, 0xF0000, 0xE012], B8: [8, 0x2800, null] };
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
function tableUnpack(b, limit) {
  let hex = b.toString('hex'), s = '';
  for (; hex.length >= 3; hex = hex.slice(3)) if ((s += words[parseInt(hex.slice(0, 3), 16)]).length > limit) throw 'too_large';
  if (hex !== '' && hex !== '0') throw 'bad_compression';   // extra byte, or bits after the last number
  return Buffer.from(s, 'latin1');
}
// Character pairs (compression 2). A code is a digit of base64; the digits 8 9 + / are shifts. The row is printable ASCII without capitals and [\]^`{|}~.
const digit = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'], row = [...Array(95).keys()].map(i => String.fromCharCode(32 + i)).filter(c => !/[A-Z[\\\]^`{|}~]/.test(c));
assert.strictEqual(row.length, 60);
function pairsPack(p) {
  const s = [...p.toString('latin1')].map(c => row.includes(c) ? digit[row.indexOf(c)] : digit[60 + Math.floor(c.charCodeAt(0) / 64)] + digit[c.charCodeAt(0) % 64]).join('');
  return Buffer.from(s.padEnd(Math.ceil(s.length / 4) * 4, '/'), 'base64').subarray(0, Math.ceil(s.length * .75));
}
function pairsUnpack(b, limit) {
  const count = Math.floor(b.length / .75), all = Buffer.concat([b, Buffer.alloc((3 - b.length % 3) % 3, 255)]).toString('base64');
  const parts = all.slice(0, count).match(/[89+/].|./g) ?? [], last = parts.at(-1);
  const alone = last !== undefined && last.length === 1 && '89+/'.includes(last), read = alone ? parts.slice(0, -1) : parts;
  if (read.length > limit) throw 'too_large';
  if (!/^\/*$/.test(all.slice(count)) || alone && (last !== '/' || b.length % 3)) throw 'bad_compression';
  const v = read.map(x => x.length === 1 ? row[digit.indexOf(x)] : String.fromCharCode((digit.indexOf(x[0]) - 60) * 64 + digit.indexOf(x[1])));
  if (v.some((c, i) => read[i].length === 2 && row.includes(c))) throw 'bad_compression';
  return Buffer.from(v.join(''), 'latin1');
}
const reserved = b => { const [x, y] = b.subarray(0, 3).toString('base64'); return b.length > 1 && '89+/'.includes(x) && row.includes(String.fromCharCode((digit.indexOf(x) - 60) * 64 + digit.indexOf(y))); };
// Header fields as one string of bits. A number is split into groups of 7 bits, the lowest group first.
const bits = (v, n) => v.toString(2).padStart(n, '0'), hexBits = h => [...h].map(d => bits(parseInt(d, 16), 4)).join('');
const numBits = v => { const g = v.toString(2).padStart(Math.ceil(v.toString(2).length / 7) * 7, '0').match(/.{7}/g).reverse(); return g.map((x, i) => (i < g.length - 1 ? '1' : '0') + x).join(''); };
function encodeBlock(b, name, text) {
  const p = b.payload_hex !== undefined ? Buffer.from(b.payload_hex, 'hex') : b.payload_format === 1 ? cbor(b.data) : Buffer.from(b.payload_format ? canonJson(b.data) : b.data);
  const comp = b.compression ?? 0, t = b.metadata_type, a = b.anchor; assert([0, 2, 3].includes(comp)); const z = comp === 2 ? pairsPack(p) : comp ? tablePack(p) : p;
  let h = bits(b.flags, 2) + bits(a.type, 2) + bits(b.payload_format, 2) + bits(comp, 2) + (b.message_id ? '1' : '0') + '0' + (t < 63 ? bits(t, 6) : '111111' + bits(t, 16));
  if (a.type === 1 || a.type === 2) h += numBits(a.start) + numBits(a.length) + hexBits(sha(fragment(text, a)).slice(0, 8));
  if (b.message_id) h += numBits(b.sequence_no) + hexBits(b.message_id);
  h += numBits(z.length);
  const body = Buffer.concat([Buffer.from(h.match(/.{8}/g).map(x => parseInt(x, 2))), z]), f = Buffer.concat([body, Buffer.from(bits(crc32(body), 32).match(/.{8}/g).map(x => parseInt(x, 2)))]);
  if (name === 'B8') return [MAGIC + str(toSymbols(f, name)), f];
  return [str([0xE000, A[name][2]]) + str(toSymbols(f, name)) + str([0xE001]), f];
}
function encode(inp) {
  const t = [...inp.base_text], esc = a => a.map(c => SVC.has(c.codePointAt(0)) ? '\uE002' + c : c).join('').split(MAGIC).join('\uE002' + MAGIC);
  let s = '', last = 0; const frames = [];
  for (const b of inp.blocks) { const [bs, f] = encodeBlock(b, inp.alphabet, inp.base_text); s += esc(t.slice(last, b.position)) + bs; last = b.position; frames.push(f.toString('hex')); }
  return [s + esc(t.slice(last)), frames];
}
const failed = (error, head) => ({ status: 'error', error, ...(head?.length >= 2 && !(head[1] & 64) ? { flags: head[0] >> 6 } : {}) });
function parse(sel, sym, closed, limit) {
  const name = Object.keys(A).find(k => A[k][2] === sel); if (!name) return failed('unsupported_alphabet');
  const [n, base] = A[name], ours = c => c >= base && c < base + 2 ** n;
  const toBytes = list => { const out = Buffer.alloc(Math.ceil(list.length * n / 8)); let i = 0; for (const c of list) for (let k = n - 1; k >= 0; k--, i++) if ((c - base) >> k & 1) out[i >> 3] |= 128 >> (i & 7); return out; };
  const start = sym.slice(0, Math.ceil(16 / n)), head = start.length * n >= 16 && start.every(ours) ? toBytes(start) : undefined;
  try {
    if (!closed) throw 'truncated';
    if (!sym.every(ours)) throw 'bad_symbol';
    const bytes = toBytes(sym), h = header(bytes.subarray(0, Math.floor(sym.length * n / 8))), need = Math.ceil(h.end * 8 / n);
    if (sym.length < need) throw 'truncated'; if (sym.length > need) throw 'bad_length';
    for (let b = h.end * 8; b < sym.length * n; b++) if (bitAt(bytes, b)) throw 'bad_padding';
    if (!intact(bytes, h)) throw 'bad_crc';
    return content(bytes, h, limit);
  } catch (e) { if (typeof e !== 'string') throw e; return failed(e, head); }
}
const intact = (bytes, h) => crc32(bytes.subarray(0, h.end - 4)) === bytes.readUInt32BE(h.end - 4);
function header(b) {
  let p = 0;
  const byte = () => { if (p === b.length) throw 'truncated'; return b[p++]; }, hex = k => { let s = ''; while (k--) s += byte().toString(16).padStart(2, '0'); return s; };
  const num = () => { const g = []; do { if (g.length === 4) throw 'bad_header'; g.push(byte()); } while (g.at(-1) >= 128); if (g.length > 1 && !g.at(-1)) throw 'bad_header'; return g.reduceRight((v, x) => v * 128 + x % 128, 0); };
  const x = byte(), y = byte(); if (y & 64) throw 'unsupported_version';
  const h = { flags: x >> 6, type: y % 64, format: x >> 2 & 3, compression: x & 3, anchor: { type: x >> 4 & 3, start: 0, length: 0 }, no: 0, id: null };
  if (h.type === 63 && (h.type = parseInt(hex(2), 16)) < 63) throw 'bad_header';
  if (h.anchor.type % 3) { h.anchor.start = num(); h.anchor.length = num(); h.hash = hex(4); }
  if (y & 128) { h.no = num(); h.id = hex(4); }
  const length = num(); return { ...h, at: p, end: p + length + 4 };
}
function content(bytes, h, limit) {
  let p = Buffer.from(bytes.subarray(h.at, h.end - 4));
  if (h.format > 2) throw 'unsupported_format';
  if (h.compression === 2 && reserved(p)) throw 'unsupported_compression';
  if (p.length > limit) throw 'too_large';
  if (h.compression === 3) p = tableUnpack(p, limit);
  if (h.compression === 2) p = pairsUnpack(p, limit);
  if (h.compression === 1) {
    let z; try { z = zlib.inflateSync(p, { maxOutputLength: limit, info: true }); } catch (e) { throw e.code === 'ERR_BUFFER_TOO_LARGE' ? 'too_large' : 'bad_compression'; }
    if (z.engine.bytesWritten !== p.length) throw 'bad_compression';   // bytes after the zlib stream
    p = z.buffer;
  }
  const r = { status: 'ok', metadata_type: h.type, payload_format: h.format, compression: h.compression, flags: h.flags, anchor: h.anchor, sequence_no: h.no, message_id: h.id, payload_hex: p.toString('hex'), warnings: [] };
  if (h.format === 1) r.data = uncbor(p);
  if (h.format === 2 || h.format === 0 && R.types.some(t => t.value === h.type && t.payload_format === 0)) try {
    r.data = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(p); if (h.format) r.data = JSON.parse(r.data);
  } catch { throw 'bad_payload'; }
  hashes.set(r, h.hash); return r;
}
const hashes = new WeakMap();   // anchor_hash of the blocks that were read
// Braille block: s starts at the four signs ATME; returns [result, UTF-16 length of the block]
function braille(s, limit, over) {
  const run = /^[\u00B7\u2801-\u28FF\t\n\r \u00A0\u200B\u2060\uFEFF]*/.exec(s)[0], pos = [];
  for (let i = 0; i < run.length; i++) if (isB(run.charCodeAt(i))) pos.push(i);
  const bytes = Buffer.from(pos.slice(4).map(i => toByte(run.charCodeAt(i)))), endAt = k => pos[k + 3] + 1;
  if (over) return [failed('too_many_blocks'), endAt(bytes.length)];
  const next = bytes.indexOf('ATME', 0, 'latin1'); let len = next < 0 ? bytes.length : next;
  try {
    const h = header(bytes); if (h.end > bytes.length) throw 'truncated';
    if (!intact(bytes, h)) throw 'bad_crc';
    len = h.end; return [content(bytes, h, limit), endAt(len)];
  } catch (e) { if (typeof e !== 'string') throw e; return [failed(e, bytes), endAt(len)]; }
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
      const r = blocks.length === maxBlocks ? failed('too_many_blocks') : parse(c[i + 1], ss, closed, limit);
      r.position = base.length; blocks.push(r); i = end; continue;
    }
    if (SVC.has(c[i])) stray.push(base.length);
    base.push(c[i++]);
  }
  const text = str(base), good = blocks.filter(b => b.status === 'ok'), cnt = {}, alone = good.filter(b => b.message_id === null).length, mixed = alone + new Set(good.map(b => b.message_id).filter(Boolean)).size > 1;
  for (const b of good) {
    const w = b.warnings, f = fragment(text, b.anchor);
    if (!R.types.some(t => t.value === b.metadata_type)) w.push('unknown_type');
    if (f === null) w.push('invalid_anchor');
    else if (hashes.get(b) !== undefined && hashes.get(b) !== sha(f).slice(0, 8)) w.push('anchor_changed');
    if (b.message_id !== null) { const k = cnt[b.message_id] ?? 0; cnt[b.message_id] = k + 1; if (b.sequence_no !== k) w.push('sequence_gap'); }
    if (mixed) w.push('mixed_message_id');
  }
  return { base_text: text, blocks, stray_service: stray };
}

const res = { decode: 0, encode: 0, packing: 0, matrix: 0, schema_ok: 0, schema_reject: 0, fail: [] };
const check = (k, id, f) => { try { f(); res[k]++; } catch (e) { res.fail.push(`${k} ${id}: ${String(e.message).slice(0, 200)}`); } };
for (const v of V.vectors) {
  check('decode', v.id, () => assert.deepStrictEqual(decode(v.string, v.options?.limit_bytes ?? V.decoder_limit_bytes, v.options?.max_blocks ?? V.decoder_max_blocks), v.expected));
  if (v.mode === 'encode_decode') check('encode', v.id, () => { const [s, f] = encode(v.input); assert.deepStrictEqual(f, v.frames_hex); assert.strictEqual(s, v.string); });
}
for (const p of V.packing) check('packing', p.bytes_hex, () => assert.deepStrictEqual(p.values ? p.values.map(x => 'U+' + (A[p.alphabet][1] + x).toString(16).toUpperCase()) : toSymbols(Buffer.from(p.bytes_hex, 'hex'), p.alphabet).map(x => 'U+' + x.toString(16).toUpperCase().padStart(4, '0')), p.code_points));
for (const c of V.crc32) assert.strictEqual(crc32(Buffer.from(c.ascii)).toString(16).toUpperCase().padStart(8, '0'), c.crc32);
for (const m of V.length_matrix.rows) for (const a of ['A8', 'A12', 'A15', 'B8']) check('matrix', m.payload_length + a, () => {
  const p = Buffer.from(Array.from({ length: m.payload_length }, (_, i) => (i * 31 + 7) & 255));
  const [s] = encodeBlock({ payload_hex: p.toString('hex'), metadata_type: 0xFFFF, payload_format: 0, flags: 0, sequence_no: 0, anchor: { type: 0, start: 0, length: 0 }, message_id: null }, a);
  assert.strictEqual(sha(Buffer.from(s, 'utf8')), m[a].string_utf8_sha256); assert.strictEqual([...s].length, m[a].code_points);
});
const ajv = new Ajv({ strict: false }), val = {};
for (const t of R.types) val[t.name] = ajv.compile(t.schema);
for (const t of R.types) check('schema_ok', t.name, () => assert(val[t.name](t.example), JSON.stringify(val[t.name].errors)));
for (const it of R.types.find(t => t.name === 'bundle').example.items) check('schema_ok', 'item ' + it.type, () => assert(val[R.types[it.type - 1].name](it.data)));
const bad = { context: { lang: 'ru' }, entity_reference: { entities: [{ kind: 'customer', id: '1' }] }, structured_facts: { facts: [{ name: 'x', value: 1, unit: 'kg', currency: 'EUR' }] }, classification: { priority: 'asap' }, constraints: { rules: [] },
  provenance: { system: 'crm' }, relations: { relations: [{ from: { span: [1] }, rel: 'a', to: { span: [1, 2] } }] }, task_context: { status: 'open' }, event: { kind: 'meeting', start: '30.12.2026' }, bundle: { items: [{ type: 10, data: {} }] }, text: '' };
for (const [n, d] of Object.entries(bad)) check('schema_reject', n, () => assert(!val[n](d)));
console.log(JSON.stringify(res, null, 1));
process.exitCode = res.fail.length ? 1 : 0;
