"""ATME-1.0 reference codec (used to generate the test vectors)."""
import hashlib, json, struct, zlib
from functools import cache
from pathlib import Path

START, END, ESC = 0xE000, 0xE001, 0xE002
SERVICE = {0xE000, 0xE001, 0xE002, 0xE010, 0xE011, 0xE012}
ALPH = {0xE010: (0x08, 8, 0xE100), 0xE011: (0x0C, 12, 0xE200), 0xE012: (0x0F, 15, 0xF0000)}
SEL = {8: 0xE010, 12: 0xE011, 15: 0xE012}
IGN = {0x09, 0x0A, 0x0D, 0x20, 0xA0, 0x200B, 0x2060, 0xFEFF}
B8 = 28                       # Braille mode: byte 0 = U+00B7, bytes 1..255 = U+2800 + byte; alphabet_id 0x28, no START/SELECTOR/END
DOT = 0xB7                    # U+2800 (blank) is not used: messengers turn it into a space
BRL = "".join(chr(0x2800 + x) for x in b"ATME")
RAW, CBOR, JSON = 0, 1, 2
ZLIB, TABLE = 1, 3              # compression; 2 is not assigned
MAX_INT = 2**53 - 1
MAX_PAYLOAD = 1 << 20          # default decoder limit; format maximum is 16 MiB
MAX_BLOCKS = 64               # default limit of blocks per string
KNOWN = set(range(1, 11))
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


def table_dec(e, plen):
    entries = fragments()[0]; out = bytearray(); n = 0
    while len(out) < plen:
        at = n * 3 // 2
        if at + 2 > len(e): raise AtmeError("bad_compression")
        pair = e[at] << 8 | e[at + 1]
        out += entries[pair & 0xFFF if n % 2 else pair >> 4]; n += 1
    if len(out) > plen or len(e) != (n * 3 + 1) // 2 or n % 2 and e[-1] & 15: raise AtmeError("bad_compression")
    return bytes(out)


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
def header(*, alphabet, mtype, fmt, comp, atype, plen, elen, astart, alen, seq, mid, pcrc,
           flags=0, reserved=0, magic=b"ATME", major=1, minor=0, hlen=60, hcrc=None):
    h = struct.pack(">4s4B2H4B5I", magic, major, minor, alphabet, flags, hlen, mtype, fmt, comp, atype,
                    reserved, plen, elen, astart, alen, seq) + mid + struct.pack(">I", pcrc)
    return h + struct.pack(">I", crc(h) if hcrc is None else hcrc)


def block(payload, mtype, *, mid, n=12, fmt=RAW, comp=0, anchor=(0, 0, 0), seq=0, flags=0, encoded=None, **over):
    if encoded is not None: enc = encoded
    else: enc = table_enc(payload) if comp == TABLE else zlib.compress(payload, 9) if comp else payload
    kw = dict(alphabet={8: 8, 12: 12, 15: 15, B8: 0x28}[n], mtype=mtype, fmt=fmt, comp=comp, atype=anchor[0], plen=len(payload),
              elen=len(enc), astart=anchor[1], alen=anchor[2], seq=seq, mid=mid, pcrc=crc(payload), flags=flags)
    kw.update(over)
    frame = header(**kw) + enc
    if n == B8: return pack(frame, n), frame
    return chr(START) + chr(SEL[n]) + pack(frame, n) + chr(END), frame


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
    return hashlib.sha256(frag.encode("utf-8")).hexdigest()[:16]


# ---------- decoder ----------
def is_sym(c):
    return 0xE100 <= c <= 0xF8FF or 0xF0000 <= c <= 0xFFFFD or 0x100000 <= c <= 0x10FFFD


def parse_block(sel, syms, closed, limit=MAX_PAYLOAD):
    if sel not in ALPH: raise AtmeError("unsupported_alphabet")
    if not closed: raise AtmeError("truncated")
    aid, n, base = ALPH[sel]
    vals = [c - base for c in syms]
    if any(not 0 <= v < 1 << n for v in vals): raise AtmeError("bad_symbol")
    hs = 480 // n
    if len(vals) < hs: raise AtmeError("truncated")
    f = read_header(unpack(vals[:hs], n, 60)[0])
    check_header(f, aid, limit)
    need = hs + (f["elen"] * 8 + n - 1) // n
    if len(vals) < need: raise AtmeError("truncated")
    if len(vals) > need: raise AtmeError("bad_length")
    enc, pad = unpack(vals[hs:], n, f["elen"])
    if pad: raise AtmeError("bad_padding")
    return read_payload(f, enc)


def parse_braille(run, limit):
    """run: bytes of the whole Braille run. Returns (result, signs that belong to the block)."""
    used = len(run)
    try:
        if len(run) < 60: raise AtmeError("truncated")
        f = read_header(run[:60])
        used = min(used, 60 + f["elen"])
        check_header(f, 0x28, limit)
        if len(run) < 60 + f["elen"]: raise AtmeError("truncated")
        return read_payload(f, run[60:used]), used
    except AtmeError as e:
        nxt = run.find(b"ATME", 1)
        return dict(status="error", error=str(e)), used if nxt < 0 else min(used, nxt)


def read_header(h):
    (magic, major, minor, alphabet, flags, hlen, mtype, fmt, comp, atype, reserved, plen, elen, astart, alen,
     seq) = struct.unpack(">4s4B2H4B5I", h[:36])
    pcrc, hcrc = struct.unpack(">2I", h[52:])
    if magic != b"ATME": raise AtmeError("bad_magic")
    if major != 1: raise AtmeError("unsupported_version")
    if hlen != 60: raise AtmeError("bad_header")
    if crc(h[:56]) != hcrc: raise AtmeError("bad_header_crc")
    return dict(alphabet=alphabet, flags=flags, mtype=mtype, fmt=fmt, comp=comp, atype=atype, reserved=reserved, plen=plen,
                elen=elen, astart=astart, alen=alen, seq=seq, mid=h[36:52], pcrc=pcrc)


def check_header(f, aid, limit):
    alphabet, reserved, flags, fmt, comp, plen, elen = (f[k] for k in "alphabet reserved flags fmt comp plen elen".split())
    if alphabet != aid: raise AtmeError("alphabet_mismatch")
    if reserved or flags & 0xFC: raise AtmeError("reserved_nonzero")
    if fmt > 2: raise AtmeError("unsupported_format")
    if comp not in (0, ZLIB, TABLE): raise AtmeError("unsupported_compression")
    if plen > limit or elen > limit: raise AtmeError("too_large")
    if comp == 0 and plen != elen: raise AtmeError("bad_length")


def read_payload(f, enc):
    fmt, comp, plen = f["fmt"], f["comp"], f["plen"]
    if comp == TABLE: payload = table_dec(enc, plen)
    elif comp == ZLIB:
        d = zlib.decompressobj()
        try: payload = d.decompress(enc, plen + 1)
        except zlib.error: raise AtmeError("bad_compression")
        if len(payload) != plen or not d.eof or d.unused_data: raise AtmeError("bad_compression")
    else: payload = enc
    if crc(payload) != f["pcrc"]: raise AtmeError("bad_payload_crc")
    data = None
    if fmt == CBOR: data = cbor_dec(payload)
    elif fmt == JSON: data = json_dec(payload)
    r = dict(status="ok", metadata_type=f["mtype"], payload_format=fmt, compression=comp, flags=f["flags"],
             anchor=dict(type=f["atype"], start=f["astart"], length=f["alen"]), sequence_no=f["seq"], message_id=f["mid"].hex(),
             payload_hex=payload.hex(), warnings=[])
    if fmt: r["data"] = data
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
            else: r, used = parse_braille(bytes(0 if cps[x] == DOT else cps[x] - 0x2800 for x in at), limit)
            r["position"] = len(base); blocks.append(r); i = at[used - 1] + 1; continue
        if c == START and 0xE010 <= nx <= 0xE01F:
            j = last = i + 2; syms = []; closed = False
            while j < n:
                if is_sym(cps[j]): syms.append(cps[j]); j += 1; last = j
                elif cps[j] in IGN: j += 1
                else: break
            if j < n and cps[j] == END: closed = True; last = j + 1
            try:
                if len(blocks) >= max_blocks: raise AtmeError("too_many_blocks")
                r = parse_block(nx, syms, closed, limit)
            except AtmeError as e: r = dict(status="error", error=str(e))
            r["position"] = len(base)
            blocks.append(r); i = last; continue
        if c in SERVICE: stray.append(len(base))
        base.append(c); i += 1
    text = "".join(map(chr, base))
    seen = {}
    ok = [b for b in blocks if b["status"] == "ok"]
    mixed = len({b["message_id"] for b in ok}) > 1
    for b in ok:
        w, a = b["warnings"], b["anchor"]
        if b["metadata_type"] not in KNOWN: w.append("unknown_type")
        frag = fragment(text, (a["type"], a["start"], a["length"]))
        if frag is None: w.append("invalid_anchor")
        elif a["type"] != 3 and isinstance(b.get("data"), dict) and "anchor_hash" in b["data"] \
                and b["data"]["anchor_hash"] != anchor_hash(frag): w.append("anchor_changed")
        k = seen.get(b["message_id"], 0); seen[b["message_id"]] = k + 1
        if b["sequence_no"] != k: w.append("sequence_gap")
        if mixed: w.append("mixed_message_id")
    return dict(base_text=text, blocks=blocks, stray_service=stray)
