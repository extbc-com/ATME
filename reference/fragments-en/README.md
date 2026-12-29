# Table of English fragments

This folder shows how `../../docs/atme1-fragments-en.json` was made and what it gives. The table belongs to ATME-1.0 (`compression = 3`, specification, 8.3) and never changes.

One A12 symbol has 4,096 values. Without compression it carries 1.5 bytes of data. With the table every value stands for a whole piece of text: ` meet`, `ing`, ` in front of`, the field name `start`.

The table contains:

- all 256 single bytes, so any data can be written and restored exactly
- 414 chosen entries: field names and values of the type registry, pairs of digits and of hexadecimal digits, parts of dates, time zones and links
- 3,426 fragments selected by a program from English texts. Names of people, places and companies are left out, with a few exceptions such as ` the United States`

## Results

Length of a whole block in symbols, median. 43 of them are the header and the framing. The texts were not used to build the table.

| Text | Characters | No compression | zlib | Brotli | Table | Saved |
|---|---|---|---|---|---|---|
| Short phrases | 33 | 65 | 71 | 67 | 51 | 22% |
| E-mail, reviews, answers | 60 | 83 | 86 | 80 | 61 | 27% |
| | 100 | 110 | 103 | 93 | 73 | 34% |
| | 250 | 210 | 161 | 137 | 113 | 46% |
| | 1,000 | 710 | 421 | 341 | 329 | 54% |
| | 3,000 | 2,043 | 1,070 | 853 | 913 | 55% |
| ATME specification | 250 | 210 | 163 | 140 | 127 | 40% |

Metadata in CBOR, sum of all blocks:

| Data | No compression | zlib | Brotli | Table | Saved |
|---|---|---|---|---|---|
| 10 examples of the registry | 964 | 972 | 903 | 712 | 26% |
| 20 invented records (`records.mjs`) | 2,231 | 2,170 | 1,939 | 1,534 | 31% |

The short phrases and the e-mail texts come from the same collections as the training texts, so their results are the most favourable. The specification and the invented records are independent.

Text in capitals and in other languages becomes longer. An encoder compresses a block only if it gets shorter.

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
