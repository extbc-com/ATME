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
MID = bytes.fromhex("0f1e2d3c4b5a46789abcdef012345678")
MID2 = bytes.fromhex("a1b2c3d4e5f64a7b8c9d0e1f2a3b4c5d")
MSG = "Завтра встреча с клиентом в 15:00"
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
    """specs: list of dicts(type, fmt, data|payload, anchor, pos, comp, flags, mid)"""
    placed, frames, inp = [], [], []
    count = {}
    for s in specs:
        fmt = s.get("fmt", CBOR); data = s.get("data")
        payload = s["payload"] if "payload" in s else (cbor_enc(data) if fmt == CBOR else json_enc(data))
        if fmt == CBOR: assert cbor2.loads(payload) == data and cbor2.dumps(data, canonical=True) == payload
        mid = s.get("mid", MID); a = s.get("anchor", (0, 0, 0)); pos = s.get("pos", len(text))
        seq = count.get(mid, 0); count[mid] = seq + 1
        b, f = block(payload, s["type"], mid=mid, n=n, fmt=fmt, anchor=a, seq=seq, flags=s.get("flags", 0))
        placed.append((pos, b)); frames.append(f)
        inp.append(dict(position=pos, metadata_type=s["type"], payload_format=fmt, compression=0, flags=s.get("flags", 0),
                        anchor=dict(type=a[0], start=a[1], length=a[2]), sequence_no=seq, message_id=mid.hex(),
                        **({"payload_hex": payload.hex()} if data is None else {"data": data})))
    v = add(vid, title, compose(text, placed), inp=dict(alphabet="B8" if n == B8 else f"A{n}", base_text=text, blocks=inp), frames=frames)
    assert v["expected"]["base_text"] == text and all(b["status"] == "ok" for b in v["expected"]["blocks"]), vid
    return v


raw = lambda b: [dict(type=TEST, fmt=RAW, payload=b)]
enc("P-01", "Пустой raw-payload", "", raw(b""))
enc("P-02", "1 байт, дополнение 4 бита", "", raw(b"\xab"))
enc("P-03", "2 байта, дополнение 8 бит", "", raw(b"\xab\xcd"))
enc("P-04", "3 байта, без дополнения", "", raw(b"\xab\xcd\xef"))
enc("P-05", "Нулевые байты в конце payload сохраняются", "", raw(b"\x01\x00\x00\x00"))
enc("P-06", "Все 256 значений байта", "", raw(bytes(range(256))))
enc("P-07", "Событие, якорь «весь текст»", MSG, [dict(type=CODE["event"], data=EX["event"])])
enc("P-08", "Основной сценарий: bundle из события, приоритета и источника", MSG, [dict(type=CODE["bundle"], data=EX["bundle"])])
t = "👍 " + MSG; s = t.index("клиентом")
enc("P-09", "Диапазон после эмодзи (вне BMP) и anchor_hash", t,
    [dict(type=CODE["entity_reference"], data={**EX["entity_reference"], "anchor_hash": anchor_hash("клиентом")}, anchor=(1, s, 8))])
enc("P-10", "Два блока: внутри текста и в конце", MSG,
    [dict(type=CODE["entity_reference"], data=EX["entity_reference"], anchor=(1, 17, 8), pos=25),
     dict(type=CODE["event"], data=EX["event"])])
enc("P-11", "Служебные символы и чужой PUA в базовом тексте",
    "a\ue000b\ue001c\ue002d\ue010e\ue011f\ue012g\ue200\uf8ff", raw(b"\x01"))
enc("P-12", "Якорь «абзацы»: CRLF, пустая строка", "Первый\r\n\r\nВторой\nТретий",
    [dict(type=CODE["context"], data={"topic": "Тест", "anchor_hash": anchor_hash("Второй\nТретий")}, anchor=(2, 1, 2))])
enc("P-13", "Якорь «внешний объект», флаги critical и sensitive", "", [dict(type=CODE["entity_reference"], data=EX["entity_reference"], anchor=(3, 0, 0), flags=3)])
enc("P-14", "JSON-payload", MSG, [dict(type=CODE["classification"], data=EX["classification"], fmt=JSON)])
enc("P-15", "Кадр P-07 в алфавите A8", MSG, [dict(type=CODE["event"], data=EX["event"])], n=8)
enc("P-16", "Кадр P-07 в алфавите A15", MSG, [dict(type=CODE["event"], data=EX["event"])], n=15)

big = cbor_enc({"facts": [{"name": f"item_{i}", "value": i} for i in range(20)]})
b, f = block(big, CODE["structured_facts"], mid=MID, fmt=CBOR, comp=1)
add("D-01", "Сжатие zlib (только декодирование)", "x" + b, "decode_only", frames=[f])
b7, _ = block(cbor_enc(EX["event"]), CODE["event"], mid=MID, fmt=CBOR)
add("D-02", "Переносы строк и пробелы внутри блока", MSG + "\n" + b7[:30] + "\r\n" + b7[30:70] + " \u200b" + b7[70:] + "\n", "decode_only")

for c, n, _, _, e in TYPES: enc(f"R-{c:02d}", f"Тип 0x{c:04X} {n}", MSG if n == "relations" else "", [dict(type=c, data=e)])

ok = cbor_enc({"topic": "ok"})
def neg(vid, title, string, code):
    v = add(vid, title, string, "decode_only"); e = v["expected"]["blocks"]
    got = e[0].get("error") if e and e[0]["status"] == "error" else ",".join(e[0]["warnings"]) if e else "stray_service"
    assert got == code, (vid, got, code); v["checks"] = code
mk = lambda p=b"\xab\xcd", ty=TEST, **k: "T" + block(p, ty, mid=k.pop("mid", MID), **k)[0]
good = mk()
neg("N-01", "Нет END", good[:-1], "truncated")
neg("N-02", "Обрыв внутри заголовка", good[:20], "truncated")
neg("N-03", "Блок короче заголовка, END есть", good[:20] + "\ue001", "truncated")
neg("N-04", "Не хватает символа payload", good[:-2] + "\ue001", "truncated")
neg("N-05", "Лишний символ перед END", good[:-1] + "\ue200\ue001", "bad_length")
neg("N-06", "Неверный magic", mk(magic=b"ATMX"), "bad_magic")
neg("N-07", "major_version = 2", mk(major=2), "unsupported_version")
neg("N-08", "header_length = 64", mk(hlen=64), "bad_header")
neg("N-09", "Неверный header_crc32", mk(hcrc=0xDEADBEEF), "bad_header_crc")
neg("N-10", "Искажён символ заголовка (поле message_id)", good[:30] + chr(ord(good[30]) ^ 1) + good[31:], "bad_header_crc")
neg("N-11", "alphabet_id не совпадает с селектором", mk(alphabet=8), "alphabet_mismatch")
neg("N-12", "reserved = 1", mk(reserved=1), "reserved_nonzero")
neg("N-13", "Установлен бит 2 поля flags", mk(flags=4), "reserved_nonzero")
neg("N-14", "payload_format = 3", mk(fmt=3), "unsupported_format")
neg("N-15", "compression = 2", mk(comp=2, encoded=b"\xab\xcd"), "unsupported_compression")
neg("N-16", "payload_length = 0xFFFFFFFF", mk(plen=0xFFFFFFFF), "too_large")
neg("N-17", "Без сжатия длины не равны", mk(plen=3), "bad_length")
neg("N-18", "Ненулевые биты дополнения", good[:-2] + chr(ord(good[-2]) | 1) + "\ue001", "bad_padding")
neg("N-19", "Неверный payload_crc32", mk(pcrc=1), "bad_payload_crc")
neg("N-20", "Символ A8 внутри блока A12", good[:-2] + "\ue141\ue001", "bad_symbol")
neg("N-21", "Неизвестный селектор U+E013", good.replace("\ue011", "\ue013"), "unsupported_alphabet")
neg("N-22", "START без селектора: обычный текст", "T\ue000x", "stray_service")
neg("N-23", "Распакованный размер больше payload_length", mk(b"0123456789", comp=1, encoded=zlib.compress(b"0" * 100000)), "bad_compression")
neg("N-24", "Оборванный CBOR", mk(ok[:-1], CODE["context"], fmt=CBOR), "bad_payload")
neg("N-25", "Повтор ключа в CBOR", mk(b"\xa2" + ok[1:] * 2, CODE["context"], fmt=CBOR), "bad_payload")
neg("N-26", "Дробное число CBOR (float)", mk(bytes.fromhex("a16161f93e00"), TEST, fmt=CBOR), "bad_payload")
neg("N-27", "Незарегистрированный тип", mk(ok, 0x0123, fmt=CBOR), "unknown_type")
neg("N-28", "Диапазон за пределами текста", mk(ok, 1, fmt=CBOR, anchor=(1, 0, 5)), "invalid_anchor")
neg("N-29", "Диапазон: переполнение start + length", mk(ok, 1, fmt=CBOR, anchor=(1, 0xFFFFFFFF, 2)), "invalid_anchor")
neg("N-30", "anchor_type = 0 с ненулевой длиной", mk(ok, 1, fmt=CBOR, anchor=(0, 0, 1)), "invalid_anchor")
neg("N-31", "Текст изменён после создания блока", "Послезавтра" + block(cbor_enc({"topic": "ok", "anchor_hash": anchor_hash("Завтра")}), 1, mid=MID, fmt=CBOR)[0], "anchor_changed")
two = block(ok, 1, mid=MID, fmt=CBOR, seq=1)[0]
neg("N-32", "Повреждённый блок не мешает следующему", good[:20] + two + "Z", "truncated")
neg("N-33", "Пропущен первый блок", "T" + two, "sequence_gap")
neg("N-34", "Блоки двух разных сообщений (цитата)", mk(ok, 1, fmt=CBOR) + block(ok, 1, mid=MID2, fmt=CBOR)[0], "mixed_message_id")
assert vectors[-3]["expected"]["blocks"][1]["status"] == "ok" and vectors[-3]["expected"]["base_text"] == "TZ"

s35 = "T" + "".join(block(b"", TEST, mid=MID, seq=i)[0] for i in range(3))
v = dict(id="N-35", title="Блоков больше предела (предел в векторе — 2)", mode="decode_only", options=dict(max_blocks=2), string=s35,
         expected=decode(s35, max_blocks=2), checks="too_many_blocks")
assert [b.get("error", "ok") for b in v["expected"]["blocks"]] == ["ok", "ok", "too_many_blocks"]; vectors.append(v)
neg("N-36", "Лишний байт после сжатых данных zlib", mk(ok, 1, fmt=CBOR, comp=1, encoded=zlib.compress(ok) + b"\0"), "bad_compression")
neg("N-37", "Целое CBOR −2^53, меньше допустимого", mk(bytes.fromhex("a161613b001fffffffffffff"), 1, fmt=CBOR), "bad_payload")
neg("N-38", "Неверный UTF-8 в JSON", mk(b'{"topic":"\xff"}', 1, fmt=JSON), "bad_payload")
neg("N-39", "NaN в JSON", mk(b'{"topic":NaN}', 1, fmt=JSON), "bad_payload")

# ---------- B8: Braille ----------
b8 = lambda p=b"\xab\xcd", ty=TEST, **k: block(p, ty, mid=k.pop("mid", MID), n=B8, **k)[0]
def neg8(vid, title, string, codes, base, **opt):
    v = dict(id=vid, title=title, mode="decode_only"); 
    if opt: v["options"] = opt
    v["string"] = string; v["expected"] = e = decode(string, **opt)
    got = [b.get("error") or ",".join(b["warnings"]) or "ok" for b in e["blocks"]]
    assert got == codes and e["base_text"] == base, (vid, got, e["base_text"])
    v["checks"] = codes[0] if codes else "text"; vectors.append(v)
enc("B-01", "Событие P-07 символами Брайля", MSG, [dict(type=CODE["event"], data=EX["event"])], n=B8)
enc("B-02", "Все 256 значений байта", "", raw(bytes(range(256))), n=B8)
enc("B-03", "Блок внутри текста, сразу за ним — «·» и текст Брайля", "До·\u2803После", [dict(type=TEST, fmt=RAW, payload=b"\x00\x01\x00", pos=2)], n=B8)
enc("B-04", "Буквы ATME внутри payload", "Т", [dict(type=CODE["context"], data={"topic": "ATME и ATME"})], n=B8)
enc("B-05", "Начало блока ⡁⡔⡍⡅ как обычный текст: экранирование", "x" + BRL + "\ue002" + BRL + "y", raw(b"\x01"), n=B8)
enc("B-06", "То же экранирование при блоке A12", BRL, raw(b"\x01"))
okc = cbor_enc({"topic": "ok"}); good8 = b8(okc, 1, fmt=CBOR)
two12 = "T" + block(okc, 1, mid=MID, fmt=CBOR)[0] + b8(okc, 1, fmt=CBOR, seq=1) + "Z"
neg8("B-07", "Блоки A12 и B8 подряд", two12, ["ok", "ok"], "TZ")
neg8("B-08", "Переносы строк и пробелы внутри блока", "T\n" + good8[:20] + "\r\n" + good8[20:50] + " " + good8[50:] + "\nZ", ["ok"], "T\n\nZ")
neg8("B-09", "Обрыв внутри заголовка", "T" + good8[:40], ["truncated"], "T")
neg8("B-10", "Обрыв внутри payload", "T" + good8[:-1] + "Z", ["truncated"], "TZ")
neg8("B-11", "Искажён знак заголовка", "T" + good8[:40] + chr(ord(good8[40]) ^ 1) + good8[41:] + "Z", ["bad_header_crc"], "TZ")
neg8("B-12", "Искажён знак payload", "T" + good8[:-1] + chr(ord(good8[-1]) ^ 1) + "Z", ["bad_payload_crc"], "TZ")
neg8("B-13", "Обрыв заголовка, сразу следом целый блок", "T" + good8[:30] + b8(okc, 1, fmt=CBOR, seq=1) + "Z", ["bad_header_crc", "sequence_gap"], "TZ")
long8 = b8(cbor_enc(EX["event"]), CODE["event"], fmt=CBOR)
neg8("B-14", "Потерян знак payload, сразу следом целый блок", "T" + long8[:90] + long8[91:] + b8(okc, 1, fmt=CBOR, seq=1) + "Z", ["bad_payload_crc", "sequence_gap"], "TZ")
neg8("B-15", "alphabet_id = 0x0C в блоке Брайля", "T" + b8(alphabet=12) + "Z", ["alphabet_mismatch"], "TZ")
neg8("B-16", "Канал удалил все «·»", "T" + good8.replace("·", "") + "Z", ["truncated"], "TZ")
broken = "\u2840" + good8[1:]
neg8("B-17", "Искажено начало блока: остаётся текстом", "T" + broken, [], "T" + broken)
neg8("B-18", "Блоков больше предела (предел в векторе — 1)", "T" + good8 + b8(seq=1) + b8(seq=2) + "Z", ["ok", "too_many_blocks"], "TZ", max_blocks=1)
cut = good8.index("·")
neg8("B-19", "U+2800 вместо «·»: не входит в алфавит, блок обрывается", "T" + good8.replace("·", "\u2800", 1), ["truncated"], "T\u2800" + good8[cut + 1:])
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
for L in (0, 1, 2, 3, 7, 8, 15, 16, 255, 256, 1024, 1048576):
    p = bytes((i * 31 + 7) & 255 for i in range(L))
    row = dict(payload_length=L, payload_sha256=hashlib.sha256(p).hexdigest())
    for n in (8, 12, 15, B8):
        s = block(p, TEST, mid=MID, n=n)[0]
        r = decode(s, 1 << 24)["blocks"][0]; assert r["status"] == "ok" and r["payload_hex"] == p.hex()
        row["B8" if n == B8 else f"A{n}"] = dict(code_points=len(s), string_utf8_sha256=hashlib.sha256(s.encode()).hexdigest())
    matrix.append(row)

for h in ("", "41", "abcdef", "000000", "ffffff"): prim.append(dict(alphabet="B8", bytes_hex=h, code_points=[f"U+{ord(c):04X}" for c in pack(bytes.fromhex(h), B8)]))
doc = dict(spec="ATME-1.0", date="2026-12-29", decoder_limit_bytes=MAX_PAYLOAD, decoder_max_blocks=MAX_BLOCKS,
           note="PUA и невидимые символы записаны как \\uXXXX. position, stray_service и anchor считаются в кодовых точках базового текста.",
           crc32=crcs, packing=prim, vectors=vectors,
           length_matrix=dict(rule="payload[i] = (i*31+7) mod 256; metadata_type 0xFFFF, raw, compression 0, anchor 0/0/0, sequence_no 0, message_id " + MID.hex(), rows=matrix))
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
