"""Compares both codecs on damaged input: writes the Python results to out/fuzz.json, verify.js checks them.

python fuzz.py [strings] [seed]     default 6000 1229
node verify.js out/fuzz.json
"""
import json, random, sys, zlib
from collections import Counter
from pathlib import Path
from atme_ref import *

here = Path(__file__).resolve().parent
count, seed = (int(a) for a in (sys.argv[1:] + ["6000", "1229"][len(sys.argv) - 1:]))
r = random.Random(seed)
V = json.loads((here.parent / "docs" / "atme1-test-vectors.json").read_text(encoding="utf-8"))
POOL = [0xE000, 0xE001, 0xE002, 0xE010, 0xE011, 0xE012, 0xE013, 0xE05A, 0xE141, 0xE200, 0xF1FF, 0xF200, 0xF0000, 0xF7FFF, 0xF8000,
        0x20, 0x0A, 0x200B, 0x41, 0x42F, 0x1F44D, 0x2841, 0x2854, 0x2800, 0x28FF, 0xB7, 0xB7]
strings = [v["string"] for v in V["vectors"] if len(v["string"]) < 700]
strings += [s for s in strings if "\u2841" in s] * 3
data = [b["data"] for v in V["vectors"] for b in v["expected"]["blocks"] if b.get("payload_format") == CBOR]
plain = ["Call back on Monday.", "Ďalší hovor je v pondelok ráno.", "会议 👍 naïve"]
text_only = [{"topic": "Café", "labels": ["a", "b"], "on": True, "none": None}]   # no numbers: parsers differ in how they show 1.0


def damaged_string():
    """Symbols changed, added or lost. Mostly stopped by the checksum."""
    c = [ord(x) for x in r.choice(strings)]
    if r.random() < .2: c += [ord(x) for x in r.choice(strings)]
    for _ in range(r.randint(1, 3)):
        p = r.randrange(len(c)); k = r.random()
        if k < .3: c[p] = r.choice(POOL)
        elif k < .5: c[p] ^= 1 << r.randrange(12)
        elif k < .7: c.insert(p, r.choice(POOL))
        elif k < .85: del c[p]
        else: c = c[:p] + c[p + r.randint(1, 30):]
        if not c: c = [65]
    return "".join(chr(x) if not 0xD800 <= x <= 0xDFFF else "A" for x in c)


def damage(b):
    b = bytearray(b); p = r.randrange(len(b)); k = r.random()
    if k < .5: b[p] = r.choice((0, 0x20, 0x7F, 0x80, 0xC3, 0xFF, r.randrange(256)))
    elif k < .7: b.insert(p, r.randrange(256))
    elif k < .85: del b[p]
    else: b.append(r.randrange(256))
    return bytes(b)


def damaged_payload():
    """A payload that is wrong but has a correct checksum: tests CBOR, JSON and the kinds of compression themselves."""
    k = r.random(); n = r.choice((8, 12, 15, B8))
    if k < .5: return "T" + block(damage(cbor_enc(r.choice(data))), 1, n=n, fmt=CBOR)[0]
    if k < .55: return "T" + block(damage(r.choice(plain).encode()), TEXT, n=n, fmt=RAW)[0]
    if k < .75: return "T" + block(damage(json_enc(r.choice(text_only))), 1, n=n, fmt=JSON)[0]
    p = cbor_enc(r.choice(data))
    comp = r.choice((ZLIB, PAIRS, PAIRS, TABLE))
    return "T" + block(p, 1, n=n, fmt=CBOR, comp=comp, encoded=damage(compressed(p, comp)))[0]


def damaged_header():
    """A wrong or unusual header with a correct checksum: tests the reading of the fields themselves."""
    h = header(r.choice((1, 9, 11, 62, 63, 0x8001)), r.choice((2, 127, 128)), fmt=RAW, comp=r.choice((0, 0, 0, 2, 3)), flags=r.randrange(4),
               anchor=(r.randrange(4), r.choice((0, 3, 127, 128, 20000)), r.choice((0, 1, 200))), check=r.randbytes(4), seq=r.choice((0, 1, 130)), mid=r.choice((None, r.randbytes(4))))
    size = h[-1] if h[-1] < 128 and h[-2:] != b"\x80\x01" else 128
    if r.random() < .8: h = damage(h)
    if r.random() < .2: h = h[:r.randint(0, len(h))]
    return "Text " + symbols(seal(h + r.randbytes(size)), r.choice((8, 12, 15, B8))) + "end"


def compressed_block(i, comp):
    """Random fragments and bytes: both encoders must write the same bytes."""
    p = b""
    while len(compressed(p, comp)) >= len(p):   # an encoder compresses only if the result is shorter
        p = b"".join(r.choice(fragments()[0]) if r.random() < .9 else r.randbytes(2) for _ in range(r.randint(3, 40)))
    s, f = block(p, 0xFFFF, comp=comp)
    b = dict(position=0, metadata_type=0xFFFF, payload_format=RAW, compression=comp, flags=0, anchor=dict(type=0, start=0, length=0),
             sequence_no=0, message_id=None, payload_hex=p.hex())
    return dict(id=f"F{i}", title="", mode="encode_decode", input=dict(alphabet="A12", base_text="", blocks=[b]), frames_hex=[f.hex()], string=s, expected=decode(s))


out = []
for i in range(count):
    if i % 10 == 9: out.append(compressed_block(i, PAIRS if i % 20 == 9 else TABLE)); continue
    s = damaged_payload() if i % 3 == 2 else damaged_header() if i % 6 == 1 else damaged_string()
    out.append(dict(id=f"F{i}", title="", mode="decode_only", string=s, expected=decode(s)))
V["vectors"] = out
(here / "out").mkdir(exist_ok=True)
(here / "out" / "fuzz.json").write_text(json.dumps(V), encoding="utf-8")
print(dict(Counter(b.get("error", "ok") for v in out for b in v["expected"]["blocks"])))
