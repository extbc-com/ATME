"""ATME-1.0 reference codec (used to generate the test vectors)."""
import hashlib, json, zlib
from functools import cache
from pathlib import Path

START, END, ESC = 0xE000, 0xE001, 0xE002
SERVICE = {0xE000, 0xE001, 0xE002, 0xE010, 0xE011, 0xE012}
ALPH = {0xE010: (8, 0xE100), 0xE011: (12, 0xE200), 0xE012: (15, 0xF0000)}
SEL = {8: 0xE010, 12: 0xE011, 15: 0xE012}
IGN = {0x09, 0x0A, 0x0D, 0x20, 0xA0, 0x200B, 0x2060, 0xFEFF}
B8 = 28                       # Braille mode: byte 0 = U+00B7, bytes 1..255 = U+2800 + byte; no SELECTOR and END
DOT = 0xB7                    # U+2800 (blank) is not used: messengers turn it into a space
BRL = "".join(chr(0x2800 + x) for x in b"ATME")      # start of a Braille block, not a part of the frame
RAW, CBOR, JSON = 0, 1, 2
ZLIB, PAIRS, TABLE = 1, 2, 3    # compression
MAX_INT = 2**53 - 1
MAX_PAYLOAD = 1 << 20          # default decoder limit; format maximum is 16 MiB
MAX_BLOCKS = 64               # default limit of blocks per string
MAX_NUMBER = (1 << 28) - 1    # numbers in the header take 1 to 4 bytes
LONG_TYPE = 63                # types from 63 up are written in two more bytes
KNOWN = set(range(1, 12))
TEXT = 0x000B                 # the payload is the text itself, raw
crc = zlib.crc32


class AtmeError(Exception):
    pass


# ---------- CBOR subset: int, text, array, map(text keys), bool, null ----------
def _head(major, n):
    m = major << 5
    if n < 24: return bytes([m | n])
    if n < 1 << 8: return bytes([m | 24, n])
    if n < 1 << 16: return bytes([m | 25]) + n.to_bytes(2, "big")
    if n < 1 << 32: return bytes([m | 26]) + n.to_bytes(4, "big")
    return bytes([m | 27]) + n.to_bytes(8, "big")


def cbor_enc(v):
    if v is None: return b"\xf6"
    if v is True: return b"\xf5"
    if v is False: return b"\xf4"
    if isinstance(v, int):
        if abs(v) > MAX_INT: raise AtmeError("bad_payload")
        return _head(0, v) if v >= 0 else _head(1, -1 - v)
    if isinstance(v, str):
        b = v.encode("utf-8"); return _head(3, len(b)) + b
    if isinstance(v, list): return _head(4, len(v)) + b"".join(map(cbor_enc, v))
    if isinstance(v, dict):
        items = sorted((cbor_enc(k), cbor_enc(x)) for k, x in v.items())
        return _head(5, len(items)) + b"".join(k + x for k, x in items)
    raise AtmeError("bad_payload")


def cbor_dec(b):
    pos = 0

    def need(n):
        nonlocal pos
        if pos + n > len(b): raise AtmeError("bad_payload")
        r = b[pos:pos + n]; pos += n
        return r

    def item(depth):
        if depth > 16: raise AtmeError("bad_payload")
        ib = need(1)[0]; major, ai = ib >> 5, ib & 31
        if major == 7:
            if ai in (20, 21, 22): return {20: False, 21: True, 22: None}[ai]
            raise AtmeError("bad_payload")
        if ai < 24: n = ai
        elif ai <= 27: n = int.from_bytes(need(1 << (ai - 24)), "big")
        else: raise AtmeError("bad_payload")
        if major in (0, 1):
            v = n if major == 0 else -1 - n
            if abs(v) > MAX_INT: raise AtmeError("bad_payload")
            return v
        if major == 3:
            try: return need(n).decode("utf-8")
            except UnicodeDecodeError: raise AtmeError("bad_payload")
        if major == 4: return [item(depth + 1) for _ in _count(n)]
        if major == 5:
            d = {}
            for _ in _count(n):
                k = item(depth + 1)
                if not isinstance(k, str) or k in d: raise AtmeError("bad_payload")
                d[k] = item(depth + 1)
            return d
        raise AtmeError("bad_payload")

    def _count(n):
        if n > len(b) - pos: raise AtmeError("bad_payload")
        return range(n)

    v = item(1)
    if pos != len(b): raise AtmeError("bad_payload")
    return v


def json_dec(b):
    def bad(_): raise ValueError                    # NaN and Infinity are not JSON
    try: return json.loads(b.decode("utf-8"), parse_constant=bad)
    except (ValueError, RecursionError): raise AtmeError("bad_payload")


def json_enc(v):
    return json.dumps(v, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode("utf-8")


# ---------- fragment table, compression = 3 ----------
@cache
def fragments():
    doc = json.loads((Path(__file__).resolve().parent.parent / "docs" / "atme1-fragments-en.json").read_text(encoding="utf-8"))
    entries = [bytes([i]) for i in range(256)] + [e.encode("ascii") for e in doc["entries"]]
    assert len(entries) == 4096 and hashlib.sha256(b"".join(bytes([len(e)]) + e for e in entries)).hexdigest() == doc["sha256"]
    return entries, {e: i for i, e in enumerate(entries)}, max(map(len, entries))


def table_list(b):
    """The fewest entries; of several such lists the one with the longest first entry, then the second and so on."""
    _, number, longest = fragments()
    fits = lambda i: (k for k in range(1, min(longest, len(b) - i) + 1) if b[i:i + k] in number)
    left = [0] * (len(b) + 1)
    for i in range(len(b) - 1, -1, -1): left[i] = 1 + min(left[i + k] for k in fits(i))
    out, i = [], 0
    while i < len(b):
        k = max(k for k in fits(i) if left[i + k] == left[i] - 1)
        out.append(number[b[i:i + k]]); i += k
    return out


def table_pack(numbers):
    acc = 0
    for v in numbers: acc = acc << 12 | v
    if len(numbers) % 2: acc <<= 4
    return acc.to_bytes((len(numbers) * 3 + 1) // 2, "big")


def table_enc(b):
    return table_pack(table_list(b))


def table_dec(e, limit):
    entries = fragments()[0]; n = len(e) * 2 // 3
    numbers = [(e[k * 3 // 2] << 8 | e[k * 3 // 2 + 1]) >> (0 if k % 2 else 4) & 0xFFF for k in range(n)]
    if sum(len(entries[i]) for i in numbers) > limit: raise AtmeError("too_large")
    if len(e) != (n * 3 + 1) // 2 or n % 2 and e[-1] & 15: raise AtmeError("bad_compression")
    return b"".join(entries[i] for i in numbers)


# ---------- character pairs, compression = 2 ----------
DIRECT = bytes(range(0x20, 0x41)) + b"_" + bytes(range(0x61, 0x7B))   # codes 0 to 59; 60 to 63 and the next code give any other byte


def pairs_codes(b):
    return [c for x in b for c in ([DIRECT.index(x)] if x in DIRECT else [60 + (x >> 6), x & 63])]


def pairs_pack(codes):
    full = codes + [63] * (-len(codes) % 4)     # the free bits are ones
    return b"".join((a << 18 | b << 12 | c << 6 | d).to_bytes(3, "big") for a, b, c, d in zip(*[iter(full)] * 4))[:(len(codes) * 6 + 7) // 8]


def pairs_enc(b):
    return pairs_pack(pairs_codes(b))


def pairs_read(e):
    """All codes of 6 bits; the free bits at the end are completed with ones."""
    full = e + b"\xff" * (-len(e) % 3)
    return [(full[i] << 16 | full[i + 1] << 8 | full[i + 2]) >> s & 63 for i in range(0, len(full), 3) for s in (18, 12, 6, 0)]


def pairs_reserved(e):
    """A character of the row written with a shift at the very start: kept for other methods."""
    a, b = pairs_read(e[:2])[:2] if len(e) > 1 else (0, 0)
    return a >= 60 and ((a - 60) << 6 | b) in DIRECT


def pairs_dec(e, limit):
    codes = pairs_read(e); n = len(e) * 8 // 6; out = bytearray(); k = 0
    bad = any(c != 63 for c in codes[n:])
    while k < n:
        c = codes[k]; k += 1
        if c < 60: out.append(DIRECT[c]); continue
        if k == n: bad |= c != 63 or len(e) % 3 != 0; break     # only 3 bytes can end with a free code
        x = (c - 60) << 6 | codes[k]; k += 1
        out.append(x); bad |= x in DIRECT
    if len(out) > limit: raise AtmeError("too_large")
    if bad: raise AtmeError("bad_compression")
    return bytes(out)


def compressed(b, comp):
    return {0: lambda b: b, ZLIB: lambda b: zlib.compress(b, 9), PAIRS: pairs_enc, TABLE: table_enc}[comp](b)


# ---------- symbols ----------
def pack(data, n):
    if n == B8: return "".join(chr(0x2800 + x if x else DOT) for x in data)
    base = {8: 0xE100, 12: 0xE200, 15: 0xF0000}[n]
    out, acc, bits = [], 0, 0
    for byte in data:
        acc = (acc << 8) | byte; bits += 8
        while bits >= n:
            bits -= n; out.append(base + (acc >> bits)); acc &= (1 << bits) - 1
    if bits: out.append(base + (acc << (n - bits)))
    return "".join(map(chr, out))


def unpack(vals, n, nbytes):
    acc = bits = 0; out = bytearray()
    for v in vals:
        acc = (acc << n) | v; bits += n
        while bits >= 8 and len(out) < nbytes:
            bits -= 8; out.append(acc >> bits); acc &= (1 << bits) - 1
    return bytes(out), acc     # acc = padding bits, must be 0


# ---------- frame ----------
def number(v):
    """7 bits per byte, low bits first; bit 7 means that another byte follows."""
    assert 0 <= v <= MAX_NUMBER
    out = bytearray()
    while v > 127: out.append(v & 127 | 128); v >>= 7
    return bytes(out + bytes([v]))


def header(mtype, length, *, fmt=RAW, comp=0, flags=0, anchor=(0, 0, 0), check=bytes(4), seq=0, mid=None):
    """mid: 4 bytes if the message has several blocks, None for a single block."""
    h = bytes([flags << 6 | anchor[0] << 4 | fmt << 2 | comp, (mid is not None) << 7 | min(mtype, LONG_TYPE)])
    if mtype >= LONG_TYPE: h += mtype.to_bytes(2, "big")
    if anchor[0] in (1, 2): h += number(anchor[1]) + number(anchor[2]) + check
    if mid is not None: h += number(seq) + mid
    return h + number(length)


def seal(body):
    return body + crc(body).to_bytes(4, "big")


def symbols(frame, n):
    return BRL + pack(frame, n) if n == B8 else chr(START) + chr(SEL[n]) + pack(frame, n) + chr(END)


def block(payload, mtype, *, n=12, comp=0, encoded=None, text=None, anchor=(0, 0, 0), **fields):
    """text: the base text, needed for the check of a fragment or paragraphs. Returns the string and the frame."""
    if encoded is None: encoded = compressed(payload, comp)
    if text is not None and anchor[0] in (1, 2): fields["check"] = anchor_hash(fragment(text, anchor))
    frame = seal(header(mtype, len(encoded), comp=comp, anchor=anchor, **fields) + encoded)
    return symbols(frame, n), frame


def escape(t):
    return "".join(chr(ESC) + c if ord(c) in SERVICE else c for c in t).replace(BRL, chr(ESC) + BRL)


def compose(text, placed):
    """placed: [(position in base text, block string)], order kept for equal positions."""
    out, last = [], 0
    for pos, b in placed:
        out += [escape(text[last:pos]), b]; last = pos
    return "".join(out) + escape(text[last:])


# ---------- anchors ----------
def paragraphs(t):
    t = t.replace("\r\n", "\n")
    for c in "\r\u2028\u2029": t = t.replace(c, "\n")
    return [p for p in t.split("\n") if p.strip("\t \u00a0")]


def fragment(text, a):
    kind, s, l = a
    if kind == 0: return text if s == l == 0 else None
    if kind == 1: return text[s:s + l] if l and s + l <= len(text) else None
    if kind == 2:
        p = paragraphs(text)
        return "\n".join(p[s:s + l]) if l and s + l <= len(p) else None
    if kind == 3: return "" if s == l == 0 else None
    return None


def anchor_hash(frag):
    return hashlib.sha256(frag.encode("utf-8")).digest()[:4]


# ---------- decoder ----------
def is_sym(c):
    return 0xE100 <= c <= 0xF8FF or 0xF0000 <= c <= 0xFFFFD or 0x100000 <= c <= 0x10FFFD


def flags_of(first):
    """Flags of a block that was not read: from its first two bytes, before the checksum is checked."""
    return {} if len(first) < 2 or first[1] & 0x40 else dict(flags=first[0] >> 6)


def parse_block(sel, syms, closed, limit=MAX_PAYLOAD):
    if sel not in ALPH: return dict(status="error", error="unsupported_alphabet")
    n, base = ALPH[sel]
    vals = [c - base for c in syms]; two = -(-16 // n)
    known = flags_of(unpack(vals[:two], n, 2)[0]) if len(vals) >= two and all(0 <= v < 1 << n for v in vals[:two]) else {}
    try:
        if not closed: raise AtmeError("truncated")
        if any(not 0 <= v < 1 << n for v in vals): raise AtmeError("bad_symbol")
        f = read_header(unpack(vals, n, len(vals) * n // 8)[0])
        need = -(-f["size"] * 8 // n)
        if len(vals) < need: raise AtmeError("truncated")
        if len(vals) > need: raise AtmeError("bad_length")
        frame, pad = unpack(vals, n, f["size"])
        if pad: raise AtmeError("bad_padding")
        if seal(frame[:-4]) != frame: raise AtmeError("bad_crc")
        return read_payload(f, frame, limit)
    except AtmeError as e: return dict(status="error", error=str(e), **known)


def parse_braille(run, limit):
    """run: bytes of the whole Braille run after its start. Returns (result, bytes that belong to the block)."""
    used = len(run); whole = False
    try:
        f = read_header(run)
        if len(run) < f["size"]: raise AtmeError("truncated")
        frame = run[:f["size"]]
        if seal(frame[:-4]) != frame: raise AtmeError("bad_crc")
        whole = True
        return read_payload(f, frame, limit), len(frame)
    except AtmeError as e:
        nxt = run.find(b"ATME")
        return dict(status="error", error=str(e), **flags_of(run)), len(frame) if whole else used if nxt < 0 else nxt


def read_header(b):
    """b: all bytes of the block. The fields are read in order, the first problem stops the reading."""
    pos = 0

    def take(n):
        nonlocal pos
        if pos + n > len(b): raise AtmeError("truncated")
        pos += n
        return b[pos - n:pos]

    def read_number():
        v = 0
        for k in range(4):
            x = take(1)[0]; v |= (x & 127) << 7 * k
            if x < 128:
                if k and x == 0: raise AtmeError("bad_header")     # not the shortest form
                return v
        raise AtmeError("bad_header")

    first, second = take(2)
    if second & 0x40: raise AtmeError("unsupported_version")
    f = dict(flags=first >> 6, atype=first >> 4 & 3, fmt=first >> 2 & 3, comp=first & 3, mtype=second & 63, astart=0, alen=0, check=None, seq=0, mid=None)
    if f["mtype"] == LONG_TYPE:
        f["mtype"] = int.from_bytes(take(2), "big")
        if f["mtype"] < LONG_TYPE: raise AtmeError("bad_header")
    if f["atype"] in (1, 2): f["astart"] = read_number(); f["alen"] = read_number(); f["check"] = take(4)
    if second & 0x80: f["seq"] = read_number(); f["mid"] = take(4).hex()
    length = read_number()
    return dict(f, start=pos, length=length, size=pos + length + 4)


def read_payload(f, frame, limit):
    fmt, comp, enc = f["fmt"], f["comp"], frame[f["start"]:-4]
    if fmt > 2: raise AtmeError("unsupported_format")
    if comp == PAIRS and pairs_reserved(enc): raise AtmeError("unsupported_compression")
    if len(enc) > limit: raise AtmeError("too_large")
    if comp == TABLE: payload = table_dec(enc, limit)
    elif comp == PAIRS: payload = pairs_dec(enc, limit)
    elif comp == ZLIB:
        d = zlib.decompressobj()
        try: payload = d.decompress(enc, limit + 1)
        except zlib.error: raise AtmeError("bad_compression")
        if len(payload) > limit: raise AtmeError("too_large")
        if not d.eof or d.unused_data: raise AtmeError("bad_compression")
    else: payload = enc
    data = None
    if fmt == CBOR: data = cbor_dec(payload)
    elif fmt == JSON: data = json_dec(payload)
    elif f["mtype"] == TEXT:
        try: data = payload.decode("utf-8")
        except UnicodeDecodeError: raise AtmeError("bad_payload")
    r = dict(status="ok", metadata_type=f["mtype"], payload_format=fmt, compression=comp, flags=f["flags"],
             anchor=dict(type=f["atype"], start=f["astart"], length=f["alen"]), sequence_no=f["seq"], message_id=f["mid"],
             payload_hex=payload.hex(), warnings=[], check=f["check"])
    if fmt or f["mtype"] == TEXT: r["data"] = data
    return r


def decode(s, limit=MAX_PAYLOAD, max_blocks=MAX_BLOCKS):
    cps = [ord(c) for c in s]
    base, blocks, stray, i, n = [], [], [], 0, len(cps)
    brl = [ord(c) for c in BRL]
    while i < n:
        c = cps[i]; nx = cps[i + 1] if i + 1 < n else -1
        if c == ESC and nx in SERVICE:
            base.append(nx); i += 2; continue
        if c == ESC and cps[i + 1:i + 5] == brl:
            base += brl; i += 5; continue
        if c == brl[0] and cps[i:i + 4] == brl:
            j, at = i, []
            while j < n and (0x2801 <= cps[j] <= 0x28FF or cps[j] == DOT or cps[j] in IGN):
                if cps[j] not in IGN: at.append(j)
                j += 1
            if len(blocks) >= max_blocks: r, used = dict(status="error", error="too_many_blocks"), len(at)
            else:
                r, used = parse_braille(bytes(0 if cps[x] == DOT else cps[x] - 0x2800 for x in at[4:]), limit); used += 4
            r["position"] = len(base); blocks.append(r); i = at[used - 1] + 1; continue
        if c == START and 0xE010 <= nx <= 0xE01F:
            j = last = i + 2; syms = []; closed = False
            while j < n:
                if is_sym(cps[j]): syms.append(cps[j]); j += 1; last = j
                elif cps[j] in IGN: j += 1
                else: break
            if j < n and cps[j] == END: closed = True; last = j + 1
            if len(blocks) >= max_blocks: r = dict(status="error", error="too_many_blocks")
            else: r = parse_block(nx, syms, closed, limit)
            r["position"] = len(base)
            blocks.append(r); i = last; continue
        if c in SERVICE: stray.append(len(base))
        base.append(c); i += 1
    text = "".join(map(chr, base))
    seen = {}
    ok = [b for b in blocks if b["status"] == "ok"]
    mixed = len({b["message_id"] or i for i, b in enumerate(ok)}) > 1        # a block without message_id is a message of its own
    for b in ok:
        w, a = b["warnings"], b["anchor"]
        if b["metadata_type"] not in KNOWN: w.append("unknown_type")
        frag = fragment(text, (a["type"], a["start"], a["length"]))
        if frag is None: w.append("invalid_anchor")
        elif a["type"] in (1, 2) and b["check"] != anchor_hash(frag): w.append("anchor_changed")
        del b["check"]
        if b["message_id"]:
            k = seen.get(b["message_id"], 0); seen[b["message_id"]] = k + 1
            if b["sequence_no"] != k: w.append("sequence_gap")
        if mixed: w.append("mixed_message_id")
    return dict(base_text=text, blocks=blocks, stray_service=stray)
