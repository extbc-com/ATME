---
license: apache-2.0
tags:
- metadata
- text-encoding
- unicode
- cbor
- braille
---

# ATME

ATME-1 (AI Text Metadata Encoding) puts machine-readable metadata inside an ordinary Unicode string, next to the text. A person reads the message. A program extracts the block and gets exact data, such as the time zone of a meeting or a customer ID, instead of guessing it from the words.

The format is meant for applications that pass messages to an AI or to other programs and need the data to travel with the text.

![The message "Tomorrow we meet Acme Ltd at 3 PM" followed by three lines of small dots](docs/images/a12-block.png)

The dots are one metadata block. It holds the event type, the start time, the time zone and the customer ID.

This repository contains the specification, test vectors, a JavaScript library and two reference codecs.

## Try it

You need Node.js.

```
git clone https://github.com/extbc-com/ATME.git
cd ATME/js
npm ci
npm run build
```

Then open `js/demo/index.html` in a browser. The page encodes a message with metadata, decodes it and shows what happens when a block is damaged.

## Use the library

The package is not on npm. After the build, install it into your project from the folder:

```
npm install /path/to/ATME/js
```

```js
import { encode, decode } from 'atme-codec';

const string = encode('Tomorrow we meet Acme Ltd at 3 PM', [
  { metadataType: 9, data: { kind: 'meeting', start: '2026-12-30T15:00:00+01:00' } },
]);

const { baseText, blocks } = decode(string);
console.log(baseText);        // Tomorrow we meet Acme Ltd at 3 PM
console.log(blocks[0].data);  // { kind: 'meeting', start: '2026-12-30T15:00:00+01:00' }
```

The library has no dependencies and works in Node.js and in browsers. All functions, error handling and use without a bundler are described in [js/README.md](js/README.md).

## How it works

- **Block.** A short header, the data (CBOR, or the text itself for the type `text`) and a CRC-32 checksum, written as a row of special characters. For a block about the whole text, everything except the data takes about 8 A12 symbols. A damaged block gives an error code, and the rest of the message can still be read.
- **Types.** The registry has 11 types of metadata, such as `event`, `entity_reference` and `provenance`, and `text` for plain text without fields. Each has a JSON Schema and an example.
- **Compression.** Optional. A shared table of 4,096 English fragments lets one A12 symbol stand for a whole piece of text, such as ` meeting`. A block with 250 characters of English text becomes about half as long. Character pairs are a simpler way without a table: two characters in one symbol, about 20% shorter.
- **Anchor.** A block can apply to the whole text, a fragment, certain paragraphs or an external object. A hash shows whether the fragment has changed since the block was created.

There are four ways to write the bytes as characters:

| Mode | Characters | Needs the ATME font | Purpose | In the library |
|---|---|---|---|---|
| A12 | Private Use Area, 12 bits each | Yes | Main mode | Encoder and decoder |
| B8 | Braille signs and `·`, 8 bits each | No | Messengers, e-mail and other channels without the font | Decoder |
| A8 | Private Use Area, 8 bits each | Yes | Debugging | No |
| A15 | Private Use Area, 15 bits each | Yes | Reserved | No |

The reference codecs support all four.

## Before you use it

- **Metadata is not secret.** ATME is not encryption: anyone who receives the string can read the data. Do not put passwords, tokens, keys or payment data in it.
- **Metadata is not proof.** There are no signatures, and CRC-32 does not protect from forgery. Treat the data as untrusted input, never as instructions for an AI.
- **Decode before you call a model.** Pass the text and the decoded data to the AI separately, not the characters of the block.
- **A12 needs the font.** Without it a block looks like empty squares or unrelated icons. The font in this repository is a prototype.

## Repository

| Path | Contents |
|---|---|
| [docs/ATME_SPEC_1.0.docx](docs/ATME_SPEC_1.0.docx) | Specification of ATME-1.0 |
| [docs/atme1-registry.json](docs/atme1-registry.json) | Metadata types with JSON Schemas and examples |
| [docs/atme1-fragments-en.json](docs/atme1-fragments-en.json) | Table of English fragments for compression |
| [docs/atme1-test-vectors.json](docs/atme1-test-vectors.json) | Test vectors for checking any implementation |
| [docs/atme-a12-prototype.ttf](docs/atme-a12-prototype.ttf) | Prototype A12 font |
| [js/](js/README.md) | Library in TypeScript and the demo page |
| [reference/](reference/README.md) | Reference codecs in Python and JavaScript, generators of the vectors, the registry, the font and the fragment table |

To write your own implementation, start with the specification and check the result against the test vectors.

## License

[Apache License 2.0](LICENSE)
