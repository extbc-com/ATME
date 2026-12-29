// Shows how docs/atme1-fragments-en.json was made: node build.mjs (after python corpus.py).
// The published table never changes. This script only compares its result with it.
import { readFileSync, writeFileSync } from 'node:fs';
import { encodeCbor } from '../../js/src/cbor.ts';
const read = f => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
const c = read('corpus/texts.json'), R = read('../../docs/atme1-registry.json');
const L1 = b => Buffer.from(b).toString('latin1'), t0 = Date.now();
// ---- fixed entries: names and values from the schemas, digit pairs, hex pairs (UUID), dates, time zones, links
const words = new Set(['anchor_hash']);   // it was a field of the registry when the table was made
const walk = o => { if (!o || typeof o !== 'object') return; if (o.properties) Object.keys(o.properties).forEach(k => words.add(k)); if (Array.isArray(o.enum)) o.enum.forEach(e => typeof e === 'string' && words.add(e)); Object.values(o).forEach(walk); };
R.types.forEach(t => walk(t.schema));
const two = n => String(n).padStart(2, '0'), seq = (a, b, f) => Array.from({ length: b - a + 1 }, (_, i) => f(a + i));
const fixed = new Set([...[...words].map(w => L1(encodeCbor(w))), ...seq(0, 99, two), ...seq(0, 255, n => n.toString(16).padStart(2, '0')), ...seq(2025, 2035, y => y + '-'), ...seq(1, 12, m => two(m) + '-'), ...seq(1, 31, d => two(d) + 'T'),
  ':00', ':30', ':15', ':45', ':00:00', ':30:00', ':15:00', ':45:00', '+00:00', '+01:00', '+02:00', '+03:00', '-04:00', '-05:00', '-06:00', '-07:00', '-08:00', ':00Z', '\x78\x19', '\x78\x18',
  'Europe/', 'America/', 'Asia/', 'https://', 'https://www.', '.com', '.com/', '.org', '.html', '.pdf']);
const room = 4096 - 256 - fixed.size;
// ---- training text
const lines = [...c.train_short.map(s => [s, 1]), ...c.train_mail.map(s => [s, 2])].map(([s, w]) => [s.replace(/\s+/g, ' '), w]);
console.log('lines', lines.length, 'characters', lines.reduce((n, [s]) => n + s.length, 0), 'fixed', fixed.size, 'room', room);
// Names of people, places and companies are left out: they are useful only for the texts they come from.
const split = s => s.match(/ ?[A-Za-z]+| ?\d+|[^A-Za-z\d\s]+|\s/g) ?? [], inc = (m, k, n = 1) => m.set(k, (m.get(k) ?? 0) + n);
const keep = /^(I|OK|AM|PM|TV|PC|PDF|URL|ID|USA|EU|Mr|Mrs|Ms|Dr|English|Hello|Hi|Dear|January|February|March|April|May|June|July|August|September|October|November|December|(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day)$/;
const exact = new Map(); for (const [s] of lines) for (const x of split(s)) inc(exact, x.trim());
const name = x => { const w = x.trim(); return /enron/i.test(w) || (/^[A-Z][A-Za-z]/.test(w) && !keep.test(w) && (exact.get(w.toLowerCase()) ?? 0) < Math.max(3, .05 * exact.get(w))); };
const isName = new Map([...exact.keys()].map(w => [w, name(w) || (/^\d{3,}$/.test(w) && !/^(000|19\d\d|20\d\d)$/.test(w))]));
// A fragment must occur in different texts: one text counts at most twice.
const count = new Map(), texts = new Map();
for (const [s, w] of lines) {
  const t = split(s), here = new Map();
  t.forEach((x, i) => {
    const n = isName.get(x.trim());
    for (let a = 0; a < x.length; a++) for (let b = a + 2; b <= Math.min(x.length, a + (n ? 3 : 16)); b++) inc(here, x.slice(a, b));
    let p = n ? '' : x;
    for (let k = 1; p && k < 5 && i + k < t.length; k++) { const y = t[i + k]; if (isName.get(y.trim()) || /\d.*\D.*\d/.test(p + y)) break; p += y; if (p.length > 24) break; inc(here, p); }
  });
  for (const [k, n] of here) { inc(count, k, w * Math.min(n, 2)); inc(texts, k); }
}
let cand = [...count].filter(([s, n]) => n >= 15 && texts.get(s) >= 10 && (!/\d\d/.test(s) || s === ',000') && !/[^\x20-\x7e]/.test(s) && !fixed.has(s)).sort((a, b) => b[1] * (b[0].length - 1) - a[1] * (a[0].length - 1)).slice(0, 45000).map(x => x[0]);
console.log('candidates', cand.length, Date.now() - t0, 'ms');
// ---- keep the entries whose removal would cost most
const data = lines.map(([s, w]) => [Buffer.from(s), w]);
function trie(list) {
  let nodes = 1; const size = 257 + list.reduce((n, e) => n + e.length, 0), next = new Int32Array(size * 256), id = new Int32Array(size).fill(-1);
  const put = (e, i) => { let n = 0; for (let k = 0; k < e.length; k++) { const q = n * 256 + e.charCodeAt(k); n = next[q] ||= nodes++; } id[n] = i; };
  for (let b = 0; b < 256; b++) put(String.fromCharCode(b), 1e6 + b);
  list.forEach(put); return { next, id };
}
const cost = new Int32Array(1 << 17), step = new Int32Array(1 << 17), len = new Int32Array(1 << 17);
function solve({ next, id }, b, not = -1) {
  const n = b.length; cost[n] = 0;
  for (let i = n - 1; i >= 0; i--) { cost[i] = 1e9; for (let j = i, node = 0; j < n && (node = next[node * 256 + b[j]]); j++) if (id[node] >= 0 && id[node] !== not && cost[j + 1] + 1 < cost[i]) { cost[i] = cost[j + 1] + 1; step[i] = id[node]; len[i] = j + 1 - i; } }
  return cost[0];
}
const F = [...fixed];
for (const target of [22000, 12000, 8000, 6000, 5000, 4500, 4100, 3900, room]) {
  if (target > cand.length || target < room) continue;
  const list = [...F, ...cand], t = trie(list), used = new Float64Array(list.length); let total = 0;
  for (const [b, w] of data) { total += w * solve(t, b); for (let i = 0; i < b.length; i += len[i]) if (step[i] < 1e6) used[step[i]] += w; }
  const score = cand.map((s, i) => used[i + F.length] * (solve(t, Buffer.from(s), i + F.length) - 1));
  const order = cand.map((_, i) => i).sort((a, b) => score[b] - score[a]).slice(0, target); cand = order.map(i => cand[i]);
  console.log('kept', target, 'symbols before', Math.round(total), Date.now() - t0, 'ms');
}
const extra = [...F, ...cand].sort(), old = read('../../docs/atme1-fragments-en.json').entries, both = new Set(extra).intersection(new Set(old)).size;
writeFileSync(new URL('corpus/table-en.json', import.meta.url), JSON.stringify(extra, null, 1));
console.log(`${both} of ${old.length} entries are in the published table`); 
