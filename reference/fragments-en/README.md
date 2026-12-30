# Table of English fragments

This folder shows how `../../docs/atme1-fragments-en.json` was made and what it gives. The table belongs to ATME-1.0 (`compression = 3`, specification, 8.3) and never changes.

One A12 symbol has 4,096 values. Without compression it carries 1.5 bytes of data. With the table every value stands for a whole piece of text: ` meet`, `ing`, ` in front of`, the field name `start`.

The table contains:

- all 256 single bytes, so any data can be written and restored exactly
- 414 chosen entries: field names and values of the type registry, pairs of digits and of hexadecimal digits, parts of dates, time zones and links
- 3,426 fragments selected by a program from English texts. Names of people, places and companies are left out, with a few exceptions such as ` the United States`

## Results

Length of a whole block in symbols, median. About 8 of them are the header, the checksum and the framing. The texts were not used to build the table.

| Text | Characters | No compression | Character pairs | zlib | Brotli | Table | Saved by the table |
|---|---|---|---|---|---|---|---|
| Short phrases | 33 | 30 | 25 | 35 | 32 | 16 | 47% |
| E-mail, reviews, answers | 60 | 48 | 39 | 51 | 45 | 26 | 46% |
| | 100 | 75 | 60 | 68 | 58 | 38 | 49% |
| | 250 | 175 | 139 | 126 | 103 | 78 | 55% |
| | 1,000 | 675 | 529 | 386 | 306 | 295 | 56% |
| | 3,000 | 2,009 | 1,571 | 1,035 | 818 | 878 | 56% |
| ATME specification | 250 | 175 | 139 | 128 | 103 | 89 | 49% |

Metadata in CBOR, sum of all blocks:

| Data | No compression | Character pairs | zlib | Brotli | Table | Saved by the table |
|---|---|---|---|---|---|---|
| 10 structured examples of the registry | 611 | 511 | 617 | 550 | 358 | 41% |
| 20 invented records (`records.mjs`) | 1,525 | 1,252 | 1,464 | 1,233 | 823 | 46% |

The short phrases and the e-mail texts come from the same collections as the training texts, so their results are the most favourable. The specification and the invented records are independent.

Character pairs (`compression = 2`) need no table: two characters take one symbol by a fixed rule.

Text in other languages with Latin letters also gets shorter, but less. Text in capital letters and in other scripts becomes longer. An encoder compresses a block only if it gets shorter.

## Files

| File | Purpose |
|---|---|
| `corpus.py` | Downloads the texts to `corpus/`, about 45 MB |
| `build.mjs` | Builds a table and compares it with the published one |
| `measure.mjs` | Compares the methods and checks that all data is restored |

```
python corpus.py
node build.mjs
node measure.mjs
```

Tatoeba updates its export, so a table built later may differ from the published one.

## Sources

- [Tatoeba](https://tatoeba.org), English sentences, CC BY 2.0 FR
- [Universal Dependencies English Web Treebank](https://github.com/UniversalDependencies/UD_English-EWT), CC BY-SA 4.0
