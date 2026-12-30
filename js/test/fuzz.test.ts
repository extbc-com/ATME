// Section 12: the decoder must not crash on random and damaged strings, at least 100 000 checks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decode } from '../src/index.ts';
import { compress } from '../src/fragments.ts';
import { pack } from '../src/pairs.ts';
import { a12, a12Symbols, b8, b8Symbols, header, random, seal, vectorsFile } from './util.ts';

const ERRORS = new Set(['too_many_blocks', 'unsupported_alphabet', 'truncated', 'bad_symbol', 'unsupported_version', 'bad_header', 'bad_length',
  'bad_padding', 'bad_crc', 'unsupported_format', 'unsupported_compression', 'too_large', 'bad_compression', 'bad_payload']);
const POOL = [0xE000, 0xE001, 0xE002, 0xE010, 0xE011, 0xE012, 0xE013, 0xE05A, 0xE141, 0xE200, 0xF1FF, 0xF200, 0xF0000, 0xFFFFD, 0x10FFFD,
  0xD83D, 0xDC4D, 0x20, 0x0A, 0x200B, 0x41, 0x42F, 0x1F44D, 0x2841, 0x2854, 0x284D, 0x2845, 0x2800, 0x28FF, 0xB7];

const strings: string[] = vectorsFile.vectors.map((v: any) => v.string).filter((s: string) => s.length < 700);
const payloads: Buffer[] = vectorsFile.vectors.flatMap((v: any) => v.expected.blocks)
  .filter((b: any) => b.payload_format === 1).map((b: any) => Buffer.from(b.payload_hex, 'hex'));

function check(s: string, seen: Map<string, number>) {
  const r = decode(s);
  let position = 0, end = 0;
  for (const b of r.blocks) {
    const code = b.status === 'error' ? b.error : 'ok';
    assert.ok(code === 'ok' || ERRORS.has(code), code);
    assert.ok(b.position >= position && b.source.start >= end && b.source.end > b.source.start);
    ({ position } = b); ({ end } = b.source);
    seen.set(code, (seen.get(code) ?? 0) + 1);
  }
  assert.ok(end <= s.length && position <= r.baseText.length);
}

test('60 000 damaged strings', () => {
  const r = random(1229), seen = new Map<string, number>();
  for (let i = 0; i < 60_000; i++) {
    const c = [...r.pick(strings) + (r.next() < .2 ? r.pick(strings) : '')].map(x => x.codePointAt(0)!);
    for (let k = 1 + r.int(3); k > 0; k--) {
      const p = r.int(c.length);
      switch (r.int(5)) {
        case 0: c[p] = r.pick(POOL); break;
        case 1: c[p] ^= 1 << r.int(12); break;
        case 2: c.splice(p, 0, r.pick(POOL)); break;
        case 3: c.splice(p, 1); break;
        case 4: c.splice(p, 1 + r.int(30)); break;
      }
      if (!c.length) c.push(65);
    }
    check(String.fromCodePoint(...c), seen);
  }
  assert.ok(seen.size > 8, JSON.stringify([...seen]));
});

test('30 000 damaged payloads with a correct CRC', () => {
  const r = random(42), seen = new Map<string, number>();
  for (let i = 0; i < 30_000; i++) {
    const p = [...r.pick(payloads)], at = r.int(p.length);
    if (r.next() < .6) p[at] = r.int(256); else p.splice(at, r.int(2), r.int(256));
    check((r.next() < .5 ? a12 : b8)(Uint8Array.from(p)), seen);
  }
  assert.ok(seen.get('ok')! > 1000 && seen.get('bad_payload')! > 1000, JSON.stringify([...seen]));
});

test('20 000 damaged lists of the fragment table with a correct CRC', () => {
  const r = random(7), seen = new Map<string, number>();
  const lists = payloads.map(compress);
  for (let i = 0; i < 20_000; i++) {
    const e = [...r.pick(lists)], at = r.int(e.length);
    if (r.next() < .6) e[at] = r.int(256); else e.splice(at, r.int(3), r.int(256));
    check((r.next() < .5 ? a12 : b8)(new Uint8Array(), { compression: 3, encoded: Uint8Array.from(e) }), seen);
  }
  assert.ok(seen.get('bad_compression')! > 1000 && seen.get('bad_payload')! > 1000, JSON.stringify([...seen]));
});

test('20 000 damaged character pairs with a correct CRC', () => {
  const r = random(8), seen = new Map<string, number>();
  const packed = payloads.map(pack);
  for (let i = 0; i < 20_000; i++) {
    const e = [...r.pick(packed)], at = r.next() < .3 ? e.length - 1 : r.int(e.length);
    if (r.next() < .6) e[at] = r.int(256); else e.splice(at, r.int(3), r.int(256));
    check((r.next() < .5 ? a12 : b8)(new Uint8Array(), { compression: 2, encoded: Uint8Array.from(e) }), seen);
  }
  assert.ok(seen.get('bad_compression')! > 1000 && seen.get('bad_payload')! > 1000 && seen.get('ok')! > 1000, JSON.stringify([...seen]));
});

test('20 000 damaged headers with a correct CRC', () => {
  const r = random(11), seen = new Map<string, number>();
  for (let i = 0; i < 20_000; i++) {
    const h = [...header(r.pick([2, 127, 128]), { type: r.pick([1, 11, 62, 63, 0x8001]), format: 0, flags: r.int(4), anchor: [r.int(4), r.pick([0, 127, 20000]), r.int(300)],
      ...(r.next() < .5 ? { sequenceNo: r.pick([0, 1, 130]) } : {}) })];
    const at = r.int(h.length);
    if (r.next() < .6) h[at] = r.int(256); else h.splice(at, r.int(3), r.int(256));
    check((r.next() < .5 ? a12Symbols : b8Symbols)(seal(Buffer.concat([Buffer.from(h), Buffer.alloc(r.pick([2, 127, 128]))]))), seen);
  }
  assert.ok(seen.get('bad_header')! > 100 && seen.get('unsupported_version')! > 100, JSON.stringify([...seen]));
});

test('20 000 random strings', () => {
  const r = random(3), seen = new Map<string, number>();
  for (let i = 0; i < 20_000; i++) {
    let s = '';
    for (let k = r.int(200); k > 0; k--) s += String.fromCodePoint(r.next() < .7 ? r.pick(POOL) : r.int(0x110000));
    check(s, seen);
  }
});

test('long hostile strings are read in reasonable time', () => {
  const magic = '\u2841\u2854\u284D\u2845';
  for (const s of [magic.repeat(100_000), '\uE000\uE011'.repeat(200_000), (magic + ' ').repeat(100_000), '\uE000\uE011' + ' '.repeat(400_000), '\uE002'.repeat(400_000)]) {
    const t = performance.now();
    decode(s);
    assert.ok(performance.now() - t < 5000);
  }
});
