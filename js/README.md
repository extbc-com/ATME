# ATME-1.0 for JavaScript and TypeScript

A12 encoder, A12 and B8 decoder (stage 2 of the specification). Works in browsers and in Node.js, without dependencies. Tested in Node.js 26, Chrome and Firefox.

## Test page

```
cd js
npm ci
npm run build
```

Then open `js/demo/index.html`. If you see squares instead of dots, the browser did not load the font from a file. In that case run `python -m http.server` in the project root and open `http://localhost:8000/js/demo/`.

## Usage

```js
import { encode, decode, validateMetadata, unusableCriticalBlocks } from 'atme-codec';

const string = encode('Tomorrow we meet Acme Ltd at 3 PM', [
  { metadataType: 9, data: { kind: 'meeting', start: '2026-12-30T15:00:00+01:00' } },
  { metadataType: 2, data: { entities: [{ kind: 'customer', ns: 'crm', id: 'C-1042' }] },
    anchor: { type: 1, start: 17, length: 8 } },
]);

const { baseText, blocks, strayService } = decode(string);
for (const b of blocks) {
  if (b.status === 'error') console.log(b.error);                  // 'truncated', 'bad_crc', …
  else console.log(b.metadataType, b.data, b.warnings);
}
```

Without a bundler, load `dist/atme.global.js` with an ordinary `<script>` tag: the functions are in the `ATME` object.

| Function | What it does |
|---|---|
| `encode(text, blocks, options?)` | Adds A12 blocks to the text. Checks the data against the schema, writes a hash of the fragment or paragraphs into the header, numbers the blocks if there are several. Throws `AtmeError` with a `code` field if the input breaks the specification |
| `decode(string, options?)` | Returns the base text, blocks, errors and warnings (specification, 7.3–7.5). Does not throw on damaged strings |
| `validateMetadata(type, data)` | The `schema_violation` check (specification, 7.4). An empty list means that the type is known and the data is valid. Items of a `bundle` are checked against their own schemas |
| `unusableCriticalBlocks(result)` | `critical` blocks that cannot be used, including damaged blocks that look critical (specification, 4.2). If the list is not empty, do not process the message automatically |
| `anchorText(text, anchor)` | The fragment the anchor points to, or `null` |
| `codePointIndex(text, offset)` | Converts a JavaScript offset (UTF-16) to code points. Needed for `anchor` and `position` if the text has emoji |

### Plain text

```js
const string = encode('Tomorrow we meet Acme Ltd at 3 PM', [{ metadataType: 11, data: 'Call back on Monday.' }]);
console.log(decode(string).blocks[0].data);  // Call back on Monday.
```

Type 11, `text`, is for a note without fields. Its data is a string, and the block holds only the text itself, so it is the shortest way to add a text.

### Several blocks

If a string has several blocks, `encode` gives them numbers and one `messageId`, 4 random bytes written as 8 hexadecimal digits. The decoder uses them to notice lost blocks and quotes from other messages. To set the value yourself, pass `{ messageId: '0f1e2d3c' }`. A single block has no such field: its `messageId` is `null`, and the same input always gives the same string.

### Shorter blocks

```js
const string = encode(text, blocks, { compress: 'table' });
```

| `compress` | How it works | A block with 250 characters of English text |
|---|---|---|
| `'table'` | One A12 symbol stands for a fragment from the table of 4,096 English fragments | About half as long |
| `'pairs'` | One A12 symbol stands for two characters. The codes follow from a rule, so a decoder needs no table | About 20% shorter |

Both are described in the specification, 8.3. Data that would not get shorter, for example text in capital letters, is written as usual, so the option never makes a block longer. The decoder of this library always reads such blocks. Compression is optional in the format, and a decoder without it answers `unsupported_compression`, so the option is off by default.

`source.start` and `source.end` of a block are its place in the original string, in UTF-16 units. An application can use them to collapse the block or hide it from a screen reader.

Data from a block is untrusted input: the CRC does not protect from forgery.

## What is missing

Optional features are not implemented, and the decoder answers them with an error code:

| Feature | Decoder answer |
|---|---|
| JSON payload (F-06) | `unsupported_format` |
| zlib compression (F-07) | `unsupported_compression` |
| Alphabets A8 (F-13) and A15 | `unsupported_alphabet` |
| B8 encoder (F-15) | — |

## Development

You need a Node.js version that runs TypeScript without a build.

```
npm test                                  types, vectors, schemas, 170,000 damaged strings
python ../reference/fuzz.py 20000 1       prepare strings for comparison with the reference
npm run crosscheck                        compare the decoder and the encoder with the reference
npm run registry                          update the built-in registry from docs/atme1-registry.json
npm run fragments                         update the built-in fragment table from docs/atme1-fragments-en.json
```
