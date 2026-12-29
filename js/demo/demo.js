// Test page for the codec. Everything decoded from a string is untrusted: it is shown only through textContent.
'use strict';

const $ = id => document.getElementById(id);

const ERRORS = {
  too_many_blocks: 'The string has too many blocks.',
  unsupported_alphabet: 'The alphabet of the block is not supported.',
  truncated: 'The block is cut: symbols are missing.',
  bad_symbol: 'The block has a symbol from another alphabet.',
  bad_magic: 'This is not an ATME frame: wrong start.',
  unsupported_version: 'This version of the format is not supported.',
  bad_header: 'Wrong header length.',
  bad_header_crc: 'The header is damaged: its checksum does not match.',
  alphabet_mismatch: 'The alphabet in the header is not the alphabet of the block.',
  reserved_nonzero: 'Reserved header fields are not zero.',
  unsupported_format: 'The data format is not supported (this library reads raw and CBOR).',
  unsupported_compression: 'This kind of compression is not supported (this library reads only the fragment table).',
  too_large: 'The data is larger than allowed.',
  bad_length: 'The block length does not match the header.',
  bad_padding: 'Wrong padding bits.',
  bad_compression: 'The compressed data is damaged.',
  bad_payload_crc: 'The data is damaged: its checksum does not match.',
  bad_payload: 'The data is not valid CBOR.',
};
const WARNINGS = {
  unknown_type: 'The type is not in the registry: the data cannot be interpreted.',
  invalid_anchor: 'The anchor points outside the text.',
  anchor_changed: 'The text changed after the block was created: do not trust the anchor.',
  sequence_gap: 'The numbering is broken: a block was lost or moved.',
  mixed_message_id: 'The string has blocks of different messages, probably a quote.',
};
const ENCODE_ERRORS = {
  invalid_anchor: 'The fragment or the paragraphs go beyond the text.',
  invalid_text: 'The text has a broken Unicode character.',
  schema_violation: 'The data does not fit the type.',
  bad_payload: 'This data cannot be written.',
  too_large: 'The data is larger than 16 MiB.',
};
const ANCHORS = ['the whole text', 'a fragment', 'paragraphs', 'an external object'];

// Vector B-01 of docs/atme1-test-vectors.json: an event in Braille signs.
const BRAILLE_EXAMPLE = 'Tomorrow we meet Acme Ltd at 3 PM⡁⡔⡍⡅⠁·⠨··⠼·⠉⠁······⡲···⡲············⠏⠞⠭⠼⡋⡚⡆⡸⢚⢼⣞⣰⠒⠴⡖⡸⢽⣡⡴⡭⡐⢺⡀⠋⢤⡢⡴⡺⡱⡅⡵⡲⡯⡰⡥⠯⡂⡲⡡⡴⡩⡳⡬⡡⡶⡡⡤⡫⡩⡮⡤⡧⡭⡥⡥⡴⡩⡮⡧⡥⡳⡴⡡⡲⡴⡸⠙⠲⠰⠲⠶⠭⠱⠲⠭⠳⠰⡔⠱⠵⠺⠰⠰⠺⠰⠰⠫⠰⠱⠺⠰⠰⡬⡰⡡⡲⡴⡩⡣⡩⡰⡡⡮⡴⡳⢁⢣⡢⡩⡤⡦⡃⠭⠱⠰⠴⠲⡢⡮⡳⡣⡣⡲⡭⡤⡫⡩⡮⡤⡨⡣⡵⡳⡴⡯⡭⡥⡲';

function element(tag, text, className) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (className) e.className = className;
  return e;
}

const typeOf = value => ATME.metadataTypes.find(t => t.value === value);
const format = data => JSON.stringify(data, null, 2);
const plural = (n, noun) => `${n.toLocaleString('en')} ${noun}${n === 1 ? '' : 's'}`;

// ---------- encoding ----------
let shownExample = '';

function showExample() {
  $('data').value = shownExample = format(typeOf(Number($('type').value)).example);
}

function onTypeChange() {
  $('type-help').textContent = typeOf(Number($('type').value)).description;
  if ($('data').value === shownExample) showExample();      // keep what the user has typed
}

function onAnchorChange() {
  const type = Number($('form').elements.anchor.value);
  $('range').hidden = type !== 1 && type !== 2;
  $('selection').hidden = type !== 1;
  $('start-label').textContent = type === 2 ? 'First paragraph, from zero' : 'Start, from zero';
  $('length-label').textContent = type === 2 ? 'Number of paragraphs' : 'Length';
}

function takeSelection() {
  const { value, selectionStart, selectionEnd } = $('text');
  const start = ATME.codePointIndex(value, selectionStart);
  $('start').value = start;
  $('length').value = ATME.codePointIndex(value, selectionEnd) - start;
}

function encodeForm(event) {
  event?.preventDefault();
  $('encode-error').textContent = '';
  $('data').removeAttribute('aria-invalid');

  let data;
  try {
    data = JSON.parse($('data').value);
  } catch (e) {
    return showEncodeError(`This is not JSON: ${e.message}`, true);
  }
  const type = Number($('form').elements.anchor.value), withRange = type === 1 || type === 2;
  try {
    $('string').value = ATME.encode($('text').value, [{
      metadataType: Number($('type').value),
      data,
      anchor: { type, start: withRange ? Number($('start').value) : 0, length: withRange ? Number($('length').value) : 0 },
      flags: ($('critical').checked ? ATME.FLAG_CRITICAL : 0) | ($('sensitive').checked ? ATME.FLAG_SENSITIVE : 0),
    }], { compress: $('compress').checked });
  } catch (e) {
    if (!(e instanceof ATME.AtmeError)) throw e;
    return showEncodeError(`${ENCODE_ERRORS[e.code] ?? 'Check the form fields.'} ${e.message}`, e.code === 'schema_violation' || e.code === 'bad_payload');
  }
  $('action-status').textContent = '';
  decodeString();
}

function showEncodeError(text, inData) {
  $('encode-error').textContent = text;
  if (inData) {
    $('data').setAttribute('aria-invalid', 'true');
    $('data').focus();
  }
}

// ---------- decoding ----------
function decodeString() {
  const input = $('string').value;
  const result = ATME.decode(input);
  const good = result.blocks.filter(b => b.status === 'ok').length, bad = result.blocks.length - good;

  $('string-size').textContent = `${plural([...input].length, 'code point')}, ${plural(new TextEncoder().encode(input).length, 'byte')} in UTF-8`;
  $('summary').textContent = result.blocks.length === 0 ? 'The string has no metadata blocks.'
    : `${plural(good, 'block')} read.` + (bad ? ` ${plural(bad, 'block')} failed.` : '');
  $('blocked').hidden = ATME.unusableCriticalBlocks(result).length === 0;
  $('base-text').textContent = result.baseText || '(empty)';
  $('damage').disabled = result.blocks.length === 0;
  $('blocks').replaceChildren(...result.blocks.map(b => describeBlock(b, result.baseText)));
  showMessage(input, result);
}

function describeBlock(b, baseText) {
  const entry = element('article', undefined, 'entry');
  if (b.status === 'error') {
    entry.append(element('h3', `Block not read: ${b.error}`, 'bad'), element('p', ERRORS[b.error]),
      facts([['Place in the text', b.position]]));
    return entry;
  }

  const type = typeOf(b.metadataType);
  entry.append(element('h3', type ? `Metadata: ${type.name}` : `Metadata of unknown type ${b.metadataType}`));
  if (type) entry.append(element('p', type.description, 'soft'));

  const problems = b.warnings.map(w => `${WARNINGS[w]} (${w})`);
  if (type) {
    const violations = b.data === undefined ? ['data without structure (raw)'] : ATME.validateMetadata(b.metadataType, b.data);
    problems.push(...violations.map(v => `Does not match the schema of the type: ${v} (schema_violation)`));
  }
  if (problems.length) {
    const list = element('ul', undefined, 'warn');
    list.append(...problems.map(p => element('li', p)));
    entry.append(list);
  }
  if (b.data !== undefined) entry.append(element('pre', format(b.data)));

  const usable = !b.warnings.includes('invalid_anchor') && !b.warnings.includes('anchor_changed');
  const fragment = b.anchor.type === 1 || b.anchor.type === 2 ? ATME.anchorText(baseText, b.anchor) : null;
  const symbols = b.source.end - b.source.start;
  const flags = [b.flags & ATME.FLAG_CRITICAL && 'critical', b.flags & ATME.FLAG_SENSITIVE && 'contains_sensitive_data'].filter(Boolean);
  entry.append(facts([
    ['Applies to', usable ? (ANCHORS[b.anchor.type] + (fragment === null ? '' : `: “${fragment}”`)) : 'nothing: the anchor cannot be trusted'],
    ['Place in the text', b.position],
    ['Block number', b.sequenceNo],
    ['message_id', b.messageId],
    ['Compression', b.compression === ATME.COMPRESSION.table ? 'fragment table' : 'none'],
    ['Block length', plural(symbols, 'symbol')],
    ...(flags.length ? [['Flags', flags.join(', ')]] : []),
  ]));

  const bytes = element('details');
  bytes.append(element('summary', `Data bytes (${b.payload.length})`),
    element('pre', Array.from(b.payload, x => x.toString(16).padStart(2, '0')).join(' ')));
  entry.append(bytes);
  return entry;
}

function facts(rows) {
  const list = element('dl', undefined, 'facts');
  for (const [name, value] of rows) list.append(element('dt', name), element('dd', String(value)));
  return list;
}

/** Base text with the blocks in their places. Screen readers get words instead of the symbols (9.3). */
function showMessage(input, { baseText, blocks }) {
  const text = [...baseText], parts = [];
  let done = 0;
  for (const b of blocks) {
    parts.push(text.slice(done, b.position).join(''));
    done = b.position;
    const symbols = element('span', input.slice(b.source.start, b.source.end), 'block');
    symbols.setAttribute('aria-hidden', 'true');
    const name = b.status === 'error' ? 'not readable' : typeOf(b.metadataType)?.name ?? 'unknown type';
    parts.push(symbols, element('span', ` (metadata: ${name}) `, 'visually-hidden'));
  }
  $('message').replaceChildren(...parts, text.slice(done).join(''));
}

// ---------- actions ----------
async function copyString() {
  const field = $('string');
  let done = true;
  try {
    await navigator.clipboard.writeText(field.value);
  } catch {
    field.select();                                  // no clipboard access, for example on a plain HTTP page
    done = document.execCommand('copy');
  }
  $('action-status').textContent = done ? 'String copied.' : 'Copying failed. The string is selected: press Ctrl+C.';
}

function damageString() {
  const input = $('string').value;
  const block = ATME.decode(input).blocks.at(-1);
  const places = [];
  for (let i = block.source.start + 4; i < block.source.end; i++) {      // the first symbols mark the start of the block
    const c = input.charCodeAt(i);
    if (c >= 0xE200 && c <= 0xF1FF || c >= 0x2802 && c <= 0x28FF) places.push(i);
  }
  if (!places.length) return;
  const at = places[Math.floor(Math.random() * places.length)], old = input.charCodeAt(at);
  // old ^ 1 is another symbol of the same alphabet.
  $('string').value = input.slice(0, at) + String.fromCharCode(old ^ 1) + input.slice(at + 1);
  $('action-status').textContent = `Changed symbol number ${at - block.source.start + 1} of the block.`;
  decodeString();
}

async function start() {
  if (typeof ATME === 'undefined') {
    $('missing').hidden = false;
    return;
  }
  $('type').append(...ATME.metadataTypes.map(t => new Option(`${t.name} (${t.code})`, t.value)));
  $('type').value = '10';
  showExample();
  onTypeChange();
  onAnchorChange();

  $('form').addEventListener('submit', encodeForm);
  $('type').addEventListener('change', onTypeChange);
  $('example').addEventListener('click', showExample);
  $('form').addEventListener('change', e => { if (e.target.name === 'anchor') onAnchorChange(); });
  $('selection').addEventListener('click', takeSelection);
  $('string').addEventListener('input', () => {
    $('action-status').textContent = '';
    decodeString();
  });
  $('copy').addEventListener('click', copyString);
  $('damage').addEventListener('click', damageString);
  $('braille').addEventListener('click', () => {
    $('string').value = BRAILLE_EXAMPLE;
    $('action-status').textContent = '';
    decodeString();
  });

  // The block is not shown until its font is ready: otherwise there would be squares (6.4).
  const fonts = await document.fonts.load('1em "ATME A12"', '\uE200').catch(() => []);
  $('font-problem').hidden = fonts.length > 0;
  encodeForm();
}

start();
