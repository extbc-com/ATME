# ATME-1.0 reference codecs

Two independent implementations of the format. They are used to check the test vectors, and the vectors are used to check any new library. The codecs are written for comparison, not for production.

| File | Purpose |
|---|---|
| `atme_ref.py` | Codec in Python: A8, A12, A15 and B8 |
| `verify.js` | Second codec, in JavaScript. Checks the vectors and the registry in `../docs` |
| `gen_vectors.py` | Builds `../docs/atme1-test-vectors.json` |
| `registry.py` | Type registry. Builds `../docs/atme1-registry.json` |
| `fuzz.py` | Damaged strings, headers and payloads: compares both codecs |
| `fragments-en/` | How the table of English fragments in `../docs/atme1-fragments-en.json` was made and measured |
| `mkfont.py` | Prototype font made of dots. Builds `../docs/atme-a12-prototype.ttf` |

## Installation

You need Python 3 and Node.js. Tested with Python 3.15 and Node.js 26.

```
cd reference
pip install -r requirements.txt
npm ci
```

## Check

```
python registry.py
python gen_vectors.py
python mkfont.py
node verify.js
python fuzz.py
node verify.js out/fuzz.json
```

The first three commands compare the result with the files in `../docs` and do not change them. The `fail` list printed by `verify.js` must be empty. On an error, `registry.py`, `gen_vectors.py`, `mkfont.py` and `verify.js` exit with code 1.

`mkfont.py` also writes the WOFF2 file of the A12 font and an A8 font for debugging to `out/`.

## Changing the format

1. Make the change in `atme_ref.py` and, separately, in `verify.js`. Do not copy code from one to the other: the check works only because the implementations are independent.
2. Add a vector to `gen_vectors.py` and run `python gen_vectors.py --write`. The script lists the added, removed and changed vectors.
3. For the registry, run `python registry.py --write`; for the font, `python mkfont.py --write`.
4. Repeat the check and update the specification.

The fragment table must not change either: old messages could not be read. All four values of `compression` are taken. A new method, such as a table for another language, takes one of the starts that `compression = 2` keeps for this (specification, 8.3).

Published vectors must not change. The exception is another version of zlib: it may compress the same data differently, and then `gen_vectors.py` reports differences in D-01, N-23 and N-36 (specification, 8.3).
