"""Builds the ATME-1.0 test vectors with the Python reference codec.

python gen_vectors.py           compare with ../docs/atme1-test-vectors.json, change nothing
python gen_vectors.py --write   update that file and list the vectors that changed
"""
import hashlib, json, re, sys, zlib
from pathlib import Path
import cbor2
from atme_ref import *
from registry import TYPES

sys.stdout.reconfigure(encoding="utf-8")
MID = bytes.fromhex("0f1e2d3c")
MID2 = bytes.fromhex("a1b2c3d4")
MSG = "Tomorrow we meet Acme Ltd at 3 PM"
TEST = 0xFFFF
EX = {n: e for _, n, _, _, e in TYPES}
CODE = {n: c for c, n, *_ in TYPES}
vectors = []


def add(vid, title, string, mode="encode_decode", inp=None, frames=None):
    v = dict(id=vid, title=title, mode=mode)
    if inp: v["input"] = inp
    if frames: v["frames_hex"] = [f.hex() for f in frames]
    v["string"] = string; v["expected"] = decode(string)
    vectors.append(v); return v


def enc(vid, title, text, specs, n=12):
    """specs: list of dicts(type, fmt, data|payload, anchor, pos, comp, flags)"""
    placed, frames, inp = [], [], []
    for seq, s in enumerate(specs):
        fmt = s.get("fmt", CBOR); data = s.get("data")
        payload = s["payload"] if "payload" in s else cbor_enc(data) if fmt == CBOR else json_enc(data) if fmt == JSON else data.encode()
        if fmt == CBOR: assert cbor2.loads(payload) == data and cbor2.dumps(data, canonical=True) == payload
        comp = s.get("comp", 0); assert not comp or len(compressed(payload, comp)) < len(payload), vid
        a = s.get("anchor", (0, 0, 0)); pos = s.get("pos", len(text)); mid = MID if len(specs) > 1 else None
        b, f = block(payload, s["type"], n=n, fmt=fmt, comp=comp, anchor=a, text=text, seq=seq, mid=mid, flags=s.get("flags", 0))
        placed.append((pos, b)); frames.append(f)
        inp.append(dict(position=pos, metadata_type=s["type"], payload_format=fmt, compression=comp, flags=s.get("flags", 0),
                        anchor=dict(type=a[0], start=a[1], length=a[2]), sequence_no=seq, message_id=mid and mid.hex(),
                        **({"payload_hex": payload.hex()} if data is None else {"data": data})))
    v = add(vid, title, compose(text, placed), inp=dict(alphabet="B8" if n == B8 else f"A{n}", base_text=text, blocks=inp), frames=frames)
    assert v["expected"]["base_text"] == text and all(b["status"] == "ok" and b["warnings"] in ([], ["unknown_type"]) for b in v["expected"]["blocks"]), vid
    return v


raw = lambda b: [dict(type=TEST, fmt=RAW, payload=b)]
enc("P-01", "Empty raw payload", "", raw(b""))
enc("P-02", "1 byte", "", raw(b"\xab"))
enc("P-03", "2 bytes", "", raw(b"\xab\xcd"))
enc("P-04", "3 bytes", "", raw(b"\xab\xcd\xef"))
enc("P-05", "Zero bytes at the end of the payload are kept", "", raw(b"\x01\x00\x00\x00"))
enc("P-06", "All 256 byte values, the length takes 2 bytes", "", raw(bytes(range(256))))
enc("P-07", "Event, anchor: the whole text", MSG, [dict(type=CODE["event"], data=EX["event"])])
enc("P-08", "Main scenario: a bundle of event, priority and source", MSG, [dict(type=CODE["bundle"], data=EX["bundle"])])
t = "👍 " + MSG; s = t.index("Acme Ltd")
enc("P-09", "Range after an emoji (outside the BMP)", t,
    [dict(type=CODE["entity_reference"], data=EX["entity_reference"], anchor=(1, s, 8))])
enc("P-10", "Two blocks: inside the text and at the end", MSG,
    [dict(type=CODE["entity_reference"], data=EX["entity_reference"], anchor=(1, 17, 8), pos=25),
     dict(type=CODE["event"], data=EX["event"])])
enc("P-11", "Service symbols and foreign PUA in the base text",
    "a\ue000b\ue001c\ue002d\ue010e\ue011f\ue012g\ue200\uf8ff", raw(b"\x01"))
enc("P-12", "Anchor: paragraphs; CRLF and an empty line", "Agenda\r\n\r\nCafé at noon\nBudget: €40",
    [dict(type=CODE["context"], data={"topic": "Café"}, anchor=(2, 1, 2))])
enc("P-13", "Anchor: an external object; flags critical and sensitive", "", [dict(type=CODE["entity_reference"], data=EX["entity_reference"], anchor=(3, 0, 0), flags=3)])
enc("P-14", "JSON payload", MSG, [dict(type=CODE["classification"], data=EX["classification"], fmt=JSON)])
enc("P-15", "Frame P-07 in alphabet A8", MSG, [dict(type=CODE["event"], data=EX["event"])], n=8)
enc("P-16", "Frame P-07 in alphabet A15", MSG, [dict(type=CODE["event"], data=EX["event"])], n=15)

# Fragment table, compression = 3
SUMMARY = ("The customer wants to extend the contract for two years, but asks for a lower price on support and a fixed response time. "
           "We promised to send an offer by Friday. The next call is on Monday morning, and the sales manager will join it.")
enc("P-17", "Fragment table: the event from P-07", MSG, [dict(type=CODE["event"], data=EX["event"], comp=TABLE)])
enc("P-18", "Fragment table: English text", "", [dict(type=CODE["context"], data={"topic": "Contract renewal", "summary": SUMMARY}, comp=TABLE)])
enc("P-19", "Fragment table: text with characters that are not in the table", "",
    [dict(type=CODE["context"], data={"topic": "Meeting with Kováč & Syn in Žilina", "summary": "The budget is €1250 for the first month 👍"}, comp=TABLE)])
enc("P-20", "Fragment table: two blocks, one of them not compressed", MSG,
    [dict(type=CODE["entity_reference"], data=EX["entity_reference"], anchor=(1, 17, 8), pos=25, comp=TABLE),
     dict(type=TEST, fmt=RAW, payload=b"\xff\xfe\xfd")])
far = "The next paragraph is about the client. " * 5; at = far.rindex("client")
enc("P-21", "Range that starts after position 127, a number of 2 bytes", far, [dict(type=CODE["classification"], data={"labels": ["vip"]}, anchor=(1, at, 6))])
# Character pairs, compression = 2
enc("P-22", "Character pairs: the event from P-07", MSG, [dict(type=CODE["event"], data=EX["event"], comp=PAIRS)])
enc("P-23", "Character pairs: text with capital letters and other characters", "",
    [dict(type=CODE["context"], data={"topic": "Meeting with Kováč & Syn in Žilina", "summary": SUMMARY}, comp=PAIRS)])
enc("P-24", "Character pairs: 4, 5, 6 and 7 codes leave 0, 2, 4 and 6 free bits", "", [dict(type=TEST, fmt=RAW, payload=b"abcdefg"[:n], comp=PAIRS) for n in (4, 5, 6, 7)])
# Type text: the payload is the text itself
enc("P-25", "Type text with the fragment table", MSG, [dict(type=TEXT, fmt=RAW, data=SUMMARY, comp=TABLE)])
enc("P-26", "Type text with character pairs, several languages", MSG, [dict(type=TEXT, fmt=RAW, data="Wir treffen uns am Montag. Ďalší hovor je v pondelok ráno. 会议 👍", comp=PAIRS)])
assert DIRECT[0] == 0x20 and len(DIRECT) == 60 and all(pairs_dec(pairs_enc(bytes([i, j])), 2) == bytes([i, j]) for i in range(256) for j in range(256))

lists = [table_list(bytes.fromhex(b["payload_hex"])) for v in vectors[-10:-6] for b in v["expected"]["blocks"] if b["compression"] == TABLE]
assert {len(x) % 2 for x in lists} == {0, 1}   # both with and without the 4 bits at the end


def shortest_first(b):   # the same number of entries, but the wrong choice between equal lists
    number = fragments()[1]; left = {len(b): []}
    for i in range(len(b) - 1, -1, -1):
        left[i] = min(([number[b[i:j]]] + left[j] for j in range(i + 1, min(len(b), i + 32) + 1) if b[i:j] in number), key=len)
    return left[0]


assert all(len(x) == len(y) and x != y for x, y in ((x, shortest_first(b"".join(fragments()[0][i] for i in x))) for x in lists))

big = cbor_enc({"facts": [{"name": f"item_{i}", "value": i} for i in range(20)]})
b, f = block(big, CODE["structured_facts"], fmt=CBOR, comp=ZLIB)
add("D-01", "zlib compression (decoding only)", "x" + b, "decode_only", frames=[f])
b7, _ = block(cbor_enc(EX["event"]), CODE["event"], fmt=CBOR)
add("D-02", "Line breaks and spaces inside the block", MSG + "\n" + b7[:30] + "\r\n" + b7[30:70] + " \u200b" + b7[70:] + "\n", "decode_only")
long_form = bytes.fromhex("b90001" "7805") + b"facts" + bytes.fromhex("9801" "b90002" "64") + b"name" + bytes.fromhex("790001") + b"a" + b"\x65value" + bytes.fromhex("1b0000000000000001")
v = add("D-03", "CBOR numbers and lengths not in the shortest form", block(long_form, CODE["structured_facts"], fmt=CBOR)[0], "decode_only")
assert v["expected"]["blocks"][0]["data"] == {"facts": [{"name": "a", "value": 1}]} and v["expected"]["blocks"][0]["warnings"] == []

p17 = cbor_enc(EX["event"]); at = max(range(len(lists[0])), key=lambda i: len(fragments()[0][lists[0][i]]))
longer = lists[0][:at] + [*fragments()[0][lists[0][at]]] + lists[0][at + 1:]   # the longest fragment written byte by byte
add("D-04", "Fragment table: a longer list than necessary", MSG + block(p17, CODE["event"], fmt=CBOR, comp=TABLE, encoded=table_pack(longer))[0], "decode_only")
assert vectors[-1]["expected"]["blocks"][0]["data"] == EX["event"]

add("D-05", "Character pairs: all 256 byte values, longer than without compression", block(bytes(range(256)), TEST, comp=PAIRS)[0], "decode_only")
assert vectors[-1]["expected"]["blocks"][0]["payload_hex"] == bytes(range(256)).hex()

add("D-06", "Type text written as a CBOR string", block(cbor_enc("Café"), TEXT, fmt=CBOR)[0], "decode_only")
assert vectors[-1]["expected"]["blocks"][0]["data"] == "Café"

for c, n, _, _, e in TYPES: enc(f"R-{c:02d}", f"Type 0x{c:04X} {n}", MSG if n == "relations" else "", [dict(type=c, data=e, fmt=RAW if n == "text" else CBOR)])

ok = cbor_enc({"topic": "ok"})
def neg(vid, title, string, code, **options):
    v = add(vid, title, string, "decode_only"); v["expected"] = decode(string, **options); e = v["expected"]["blocks"]
    if options: v["options"] = {dict(limit="limit_bytes")[k]: x for k, x in options.items()}
    got = e[0].get("error") if e and e[0]["status"] == "error" else ",".join(e[0]["warnings"]) if e else "stray_service"
    assert got == code, (vid, got, code); v["checks"] = code
mk = lambda p=b"\xab\xcd", ty=TEST, **k: "T" + block(p, ty, **k)[0]
wrap = lambda frame, n=12: "T" + symbols(frame, n)                       # a frame that block() would not make
flip = lambda s, i: s[:i] + chr(ord(s[i]) ^ 1) + s[i + 1:]
good = mk(); data3 = header(TEST, 0)[:4]                                 # data3: the header without the length
assert len(good) == 3 + 9 and data3 == bytes.fromhex("003fffff")
neg("N-01", "No END", good[:-1], "truncated")
neg("N-02", "Cut inside the header", good[:4], "truncated")
neg("N-03", "Block shorter than the header, END present", good[:4] + "\ue001", "truncated")
neg("N-04", "One payload symbol missing", good[:-2] + "\ue001", "truncated")
neg("N-05", "Extra symbol before END", good[:-1] + "\ue200\ue001", "bad_length")
neg("N-06", "No symbols between the selector and END", "T\ue000\ue011\ue001", "truncated")
neg("N-07", "The version bit is 1", wrap(seal(bytes([0, 0x7F]) + b"\xff\xff\x00")), "unsupported_version")
neg("N-08", "The length is not written in the shortest form", wrap(seal(data3 + b"\x82\x00\xab\xcd")), "bad_header")
neg("N-09", "Wrong checksum", wrap(data3 + b"\x02\xab\xcd\xde\xad\xbe\xef"), "bad_crc")
neg("N-10", "Damaged header symbol (field metadata_type)", flip(good, 4), "bad_crc")
neg("N-11", "A number longer than 4 bytes", wrap(seal(data3 + b"\x82\x80\x80\x80\x00\xab\xcd")), "bad_header")
neg("N-12", "A type below 63 written in the long form", wrap(seal(b"\x00\x3f\x00\x3e\x02\xab\xcd")), "bad_header")
neg("N-13", "The symbols end inside anchor_hash", wrap(b"\x14\x02\x00\x01\xab\xcd"), "truncated")
neg("N-14", "payload_format = 3", mk(fmt=3), "unsupported_format")
RESERVED = pairs_pack([60, 0x20])      # a space written with a shift
neg("N-15", "Character pairs: a start that is kept for other methods", mk(comp=PAIRS, encoded=RESERVED + b"\xab\xcd"), "unsupported_compression")
neg("N-16", "The data is over the limit (16 bytes in this vector)", mk(bytes(17)), "too_large", limit=16)
neg("N-17", "The length in the header is less than the data", wrap(seal(data3 + b"\x01\xab\xcd\xef")), "bad_length")
neg("N-18", "Non-zero padding bits", mk(b"\xab").replace(mk(b"\xab")[-2], chr(ord(mk(b"\xab")[-2]) | 1)), "bad_padding")
neg("N-19", "Damaged payload symbol; the flag critical is still read", flip(mk(flags=1), 3 + 4), "bad_crc")
assert vectors[-1]["expected"]["blocks"][0]["flags"] == 1
neg("N-20", "A8 symbol inside an A12 block", good[:-2] + "\ue141\ue001", "bad_symbol")
neg("N-21", "Unknown selector U+E013", good.replace("\ue011", "\ue013"), "unsupported_alphabet")
neg("N-22", "START without a selector: ordinary text", "T\ue000x", "stray_service")
neg("N-23", "zlib: the decompressed data is over the limit (1,000 bytes in this vector)", mk(b"", comp=ZLIB, encoded=zlib.compress(b"0" * 100000)), "too_large", limit=1000)
neg("N-24", "Truncated CBOR", mk(ok[:-1], CODE["context"], fmt=CBOR), "bad_payload")
neg("N-25", "Repeated key in CBOR", mk(b"\xa2" + ok[1:] * 2, CODE["context"], fmt=CBOR), "bad_payload")
neg("N-26", "CBOR floating-point number", mk(bytes.fromhex("a16161f93e00"), TEST, fmt=CBOR), "bad_payload")
neg("N-27", "Unregistered type", mk(ok, 0x0123, fmt=CBOR), "unknown_type")
neg("N-28", "Range outside the text", mk(ok, 1, fmt=CBOR, anchor=(1, 0, 5)), "invalid_anchor")
neg("N-29", "Range: the largest start and length", mk(ok, 1, fmt=CBOR, anchor=(1, MAX_NUMBER, MAX_NUMBER)), "invalid_anchor")
neg("N-30", "Range of length 0", mk(ok, 1, fmt=CBOR, anchor=(1, 0, 0)), "invalid_anchor")
neg("N-31", "Text changed after the block was created", "The day after tomorrow" + block(ok, 1, fmt=CBOR, text="Tomorrow", anchor=(1, 0, 8))[0], "anchor_changed")
two = block(ok, 1, fmt=CBOR, seq=1, mid=MID)[0]
neg("N-32", "A damaged block does not affect the next one", good[:4] + two + "Z", "truncated")
neg("N-33", "The first block is missing", "T" + two, "sequence_gap")
neg("N-34", "Blocks of two different messages (a quote)", mk(ok, 1, fmt=CBOR, mid=MID) + block(ok, 1, fmt=CBOR, mid=MID2)[0], "mixed_message_id")
assert vectors[-3]["expected"]["blocks"][1]["status"] == "ok" and vectors[-3]["expected"]["base_text"] == "TZ"

s35 = "T" + "".join(block(b"", TEST, mid=MID, seq=i)[0] for i in range(3))
v = dict(id="N-35", title="More blocks than the limit (2 in this vector)", mode="decode_only", options=dict(max_blocks=2), string=s35,
         expected=decode(s35, max_blocks=2), checks="too_many_blocks")
assert [b.get("error", "ok") for b in v["expected"]["blocks"]] == ["ok", "ok", "too_many_blocks"]; vectors.append(v)
neg("N-36", "Extra byte after the zlib data", mk(ok, 1, fmt=CBOR, comp=ZLIB, encoded=zlib.compress(ok) + b"\0"), "bad_compression")
neg("N-37", "CBOR integer −2^53, below the allowed range", mk(bytes.fromhex("a161613b001fffffffffffff"), 1, fmt=CBOR), "bad_payload")
neg("N-38", "Invalid UTF-8 in JSON", mk(b'{"topic":"\xff"}', 1, fmt=JSON), "bad_payload")
neg("N-39", "NaN in JSON", mk(b'{"topic":NaN}', 1, fmt=JSON), "bad_payload")
neg("N-40", "Repeated key in CBOR, its length written in two forms", mk(b"\xa2" + ok[1:] + b"\x78\x05" + ok[2:], 1, fmt=CBOR), "bad_payload")
two_entries = table_list(b"The meeting"); assert len(two_entries) == 2
negt = lambda vid, title, encoded, code, **o: neg(vid, "Fragment table: " + title, mk(b"", TEST, comp=TABLE, encoded=encoded), code, **o)
negt("N-41", "extra byte after the list", table_pack(two_entries) + b"\0", "bad_compression")
odd = bytearray(table_pack(two_entries + [0x2E])); odd[-1] |= 1
negt("N-42", "the last 4 bits are not zero", bytes(odd), "bad_compression")
negt("N-43", "the decompressed data is over the limit (10 bytes in this vector)", table_pack(two_entries), "too_large", limit=10)
neg("N-44", "Two blocks without message_id: each is a message of its own (a quote)", mk(ok, 1, fmt=CBOR) + mk(ok, 1, fmt=CBOR)[1:], "mixed_message_id")
negp = lambda vid, title, encoded, code, **o: neg(vid, "Character pairs: " + title, mk(b"", TEST, comp=PAIRS, encoded=encoded), code, **o)
negp("N-45", "the free bits at the end are not ones", pairs_enc(b"abcde")[:-1] + bytes([pairs_enc(b"abcde")[-1] & 0xFE]), "bad_compression")
negp("N-46", "a shift without the next code", pairs_pack(pairs_codes(b"abc") + [61]), "bad_compression")
negp("N-47", "a character of the row is written with a shift", pairs_pack(pairs_codes(b"ab") + [61, 0x61 & 63]), "bad_compression")
negp("N-48", "extra byte at the end", pairs_enc(b"abcd") + b"\xff", "bad_compression")
negp("N-49", "the decompressed data is over the limit (10 bytes in this vector)", pairs_enc(b"the meeting"), "too_large", limit=10)
neg("N-50", "Type text: invalid UTF-8", mk("Café".encode()[:-1], TEXT), "bad_payload")

# ---------- B8: Braille ----------
b8 = lambda p=b"\xab\xcd", ty=TEST, **k: block(p, ty, n=B8, **k)[0]
def neg8(vid, title, string, codes, base, **opt):
    v = dict(id=vid, title=title, mode="decode_only"); 
    if opt: v["options"] = opt
    v["string"] = string; v["expected"] = e = decode(string, **opt)
    got = [b.get("error") or ",".join(b["warnings"]) or "ok" for b in e["blocks"]]
    assert got == codes and e["base_text"] == base, (vid, got, e["base_text"])
    v["checks"] = codes[0] if codes else "text"; vectors.append(v)
enc("B-01", "Event P-07 in Braille signs", MSG, [dict(type=CODE["event"], data=EX["event"])], n=B8)
enc("B-02", "All 256 byte values", "", raw(bytes(range(256))), n=B8)
enc("B-03", "Block inside the text, directly followed by “·” and Braille text", "Before·\u2803After", [dict(type=TEST, fmt=RAW, payload=b"\x00\x01\x00", pos=6)], n=B8)
enc("B-04", "Start of a block ⡁⡔⡍⡅ (letters ATME) inside the payload", "T", [dict(type=CODE["context"], data={"topic": "ATME and ATME"})], n=B8)
enc("B-05", "Start of a block ⡁⡔⡍⡅ as ordinary text: escaping", "x" + BRL + "\ue002" + BRL + "y", raw(b"\x01"), n=B8)
enc("B-06", "The same escaping with an A12 block", BRL, raw(b"\x01"))
good8 = b8(ok, 1, fmt=CBOR); next8 = b8(ok, 1, fmt=CBOR, seq=1, mid=MID); assert len(good8) == 4 + 3 + len(ok) + 4
neg8("B-07", "A12 and B8 blocks in a row", "T" + block(ok, 1, fmt=CBOR, mid=MID)[0] + next8 + "Z", ["ok", "ok"], "TZ")
neg8("B-08", "Line breaks and spaces inside the block", "T\n" + good8[:5] + "\r\n" + good8[5:9] + " " + good8[9:] + "\nZ", ["ok"], "T\n\nZ")
neg8("B-09", "Cut inside the header", "T" + good8[:6], ["truncated"], "T")
neg8("B-10", "Cut inside the checksum", "T" + good8[:-1] + "Z", ["truncated"], "TZ")
neg8("B-11", "Damaged header sign", "T" + good8[:5] + "\u2803" + good8[6:] + "Z", ["bad_crc"], "TZ")
neg8("B-12", "Damaged payload sign", "T" + flip(good8, 9) + "Z", ["bad_crc"], "TZ")
neg8("B-13", "Block cut inside the payload, directly followed by an intact block", "T" + good8[:12] + next8 + "Z", ["bad_crc", "sequence_gap"], "TZ")
long8 = b8(cbor_enc(EX["event"]), CODE["event"], fmt=CBOR)
neg8("B-14", "Lost payload sign, directly followed by an intact block", "T" + long8[:60] + long8[61:] + next8 + "Z", ["bad_crc", "sequence_gap"], "TZ")
neg8("B-15", "The length became smaller: the whole row of signs belongs to the block", "T" + good8[:6] + chr(ord(good8[6]) - 2) + good8[7:] + "Z", ["bad_crc"], "TZ")
dots = b8(b"\x00\x01\x00\x02", flags=1); assert dots.count("·") == 2
neg8("B-16", "The channel removed every “·”", "T" + dots.replace("·", "") + "Z", ["truncated"], "TZ")
broken = "\u2840" + good8[1:]
neg8("B-17", "Damaged start of the block: it stays in the text", "T" + broken, [], "T" + broken)
neg8("B-18", "More blocks than the limit (1 in this vector)", "T" + good8 + b8(seq=1, mid=MID) + b8(seq=2, mid=MID) + "Z", ["ok", "too_many_blocks"], "TZ", max_blocks=1)
at = dots.index("·")
neg8("B-19", "U+2800 instead of “·”: not in the alphabet, the block is cut", "T" + dots.replace("·", "\u2800", 1), ["truncated"], "T\u2800" + dots[at + 1:])
neg8("B-20", "Fragment table in a Braille block", "T" + b8(p17, CODE["event"], fmt=CBOR, comp=TABLE) + "Z", ["ok"], "TZ")
neg8("B-21", "“·” and Braille text after a block with an unknown compression stay in the text", "T" + b8(comp=PAIRS, encoded=RESERVED) + "·\u2803Z", ["unsupported_compression"], "T·\u2803Z")
neg8("B-22", "Character pairs in a Braille block", "T" + b8(p17, CODE["event"], fmt=CBOR, comp=PAIRS) + "Z", ["ok"], "TZ")
assert not any("\u2800" in v["string"] for v in vectors if v["id"] != "B-19")

prim = []
for n in (8, 12, 15):
    top = (1 << n) - 1; base = {8: 0xE100, 12: 0xE200, 15: 0xF0000}[n]
    for h in ("", "41", "abcd", "abcdef", "000000", "ffffff"):
        prim.append(dict(alphabet=f"A{n}", bytes_hex=h, code_points=[f"U+{ord(c):04X}" for c in pack(bytes.fromhex(h), n)]))
    prim.append(dict(alphabet=f"A{n}", values=[0, 1, top >> 1, top], code_points=[f"U+{base + v:04X}" for v in (0, 1, top >> 1, top)]))
crcs = [dict(ascii="", crc32="00000000"), dict(ascii="123456789", crc32=f"{crc(b'123456789'):08X}")]
assert crcs[1]["crc32"] == "CBF43926"

matrix = []
for L in (0, 1, 2, 3, 7, 8, 15, 16, 127, 128, 255, 256, 1024, 16383, 16384, 1048576):
    p = bytes((i * 31 + 7) & 255 for i in range(L))
    row = dict(payload_length=L, payload_sha256=hashlib.sha256(p).hexdigest())
    for n in (8, 12, 15, B8):
        s = block(p, TEST, n=n)[0]
        r = decode(s, 1 << 24)["blocks"][0]; assert r["status"] == "ok" and r["payload_hex"] == p.hex()
        row["B8" if n == B8 else f"A{n}"] = dict(code_points=len(s), string_utf8_sha256=hashlib.sha256(s.encode()).hexdigest())
    matrix.append(row)

for h in ("", "41", "abcdef", "000000", "ffffff"): prim.append(dict(alphabet="B8", bytes_hex=h, code_points=[f"U+{ord(c):04X}" for c in pack(bytes.fromhex(h), B8)]))
doc = dict(spec="ATME-1.0", date="2026-12-30", decoder_limit_bytes=MAX_PAYLOAD, decoder_max_blocks=MAX_BLOCKS,
           note="PUA and invisible characters are written as \\uXXXX. position, stray_service and anchor are counted in code points of the base text.",
           crc32=crcs, packing=prim, vectors=vectors,
           length_matrix=dict(rule="payload[i] = (i*31+7) mod 256; metadata_type 0xFFFF, raw, compression 0, flags 0, anchor 0, a single block", rows=matrix))
js = json.dumps(doc, ensure_ascii=False, indent=1)
js = re.sub("[\u200b\u2060\ufeff\ue000-\uf8ff\U000f0000-\U0010ffff]", lambda m: json.dumps(m.group())[1:-1], js)
assert json.loads(js) == doc
path = Path(__file__).resolve().parent.parent / "docs" / "atme1-test-vectors.json"
old = json.loads(path.read_text(encoding="utf-8")) if path.exists() else dict(vectors=[])
if "--write" in sys.argv: path.write_text(js + "\n", encoding="utf-8", newline="\n")
was, now = ({v["id"]: v for v in d["vectors"]} for d in (old, doc))
print(len(vectors), "vectors;", len(prim), "packing;", len(matrix) * 4, "length checks")
print("added:", [i for i in now if i not in was], "removed:", [i for i in was if i not in now], "changed:", [i for i in now if i in was and now[i] != was[i]])
print("same as" if old == doc else "UPDATED" if "--write" in sys.argv else "DIFFERENT from", path.name)
sys.exit(old != doc and "--write" not in sys.argv)
