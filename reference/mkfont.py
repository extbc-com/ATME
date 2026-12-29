"""Builds the prototype ATME font made of dots.

python mkfont.py           compare the A12 font with ../docs/atme-a12-prototype.ttf, change nothing there
python mkfont.py --write   update that file

Both commands also write the WOFF2 file and the A8 font (for debugging) to out/.
One hex digit is one column of 4 dots, the top dot is the high bit: a large dot is 1, a small dot is 0.
"""
import math, sys
from io import BytesIO
from pathlib import Path
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

UPM = 1000; PITCH = 190; PAD = 135; ROWS = [640, 450, 260, 70]; LARGE = 78; SMALL = 26
BUILT = 3881391763   # seconds since 1904; fixed, so that the same script gives the same bytes


def circle(pen, cx, cy, r, n=8):
    k = r / math.cos(math.pi / n)
    on = [(cx + r * math.cos(2 * math.pi * i / n), cy - r * math.sin(2 * math.pi * i / n)) for i in range(n)]
    off = [(cx + k * math.cos(2 * math.pi * (i + .5) / n), cy - k * math.sin(2 * math.pi * (i + .5) / n)) for i in range(n)]
    q = lambda p: (round(p[0]), round(p[1]))
    pen.moveTo(q(on[0]))
    for i in range(n): pen.qCurveTo(q(off[i]), q(on[(i + 1) % n]))
    pen.closePath()


def dots(items):
    pen = TTGlyphPen(None)
    for x, y, r in items: circle(pen, x, y, r)
    return pen.glyph()


def build(family, alphabets):
    """alphabets: list of (first code point, number of symbols, hex digits per symbol)"""
    glyphs, widths, cmap = {}, {}, {}

    def add(name, glyph, width, cp=None):
        glyphs[name] = glyph; widths[name] = width
        if cp is not None: cmap[cp] = name

    pen = TTGlyphPen(None)
    for a, b in ((60, 0), (110, 50)):
        points = [(a, b), (a, 700 - b), (600 - a, 700 - b), (600 - a, b)]
        if b: points.reverse()
        pen.moveTo(points[0])
        for p in points[1:]: pen.lineTo(p)
        pen.closePath()
    add(".notdef", pen.glyph(), 600)
    for d in range(16):   # the shared columns: all data glyphs are composites of them
        add(f"col{d:X}", dots([(0, ROWS[r], LARGE if d >> (3 - r) & 1 else SMALL) for r in range(4)]), 0)

    line = [(y, 34) for y in range(70, 641, 95)]
    column = lambda ys: dots([(PAD, y, LARGE) for y in ys])
    add("START", dots([(130, y, r) for y, r in line] + [(225, 640, 34), (225, 70, 34)]), 330, 0xE000)
    add("END", dots([(200, y, r) for y, r in line] + [(105, 640, 34), (105, 70, 34)]), 330, 0xE001)
    add("ESC", column([355]), 270, 0xE002)
    add("SELA8", column([450, 260]), 270, 0xE010)
    add("SELA12", column([545, 355, 165]), 270, 0xE011)
    add("SELA15", column(ROWS), 270, 0xE012)
    for base, count, digits in alphabets:
        for v in range(count):
            pen = TTGlyphPen(glyphs)
            for c in range(digits): pen.addComponent(f"col{v >> (4 * (digits - 1 - c)) & 15:X}", (1, 0, 0, 1, PAD + PITCH * c, 0))
            add(f"uni{base + v:04X}", pen.glyph(), PAD * 2 + PITCH * (digits - 1), base + v)

    fb = FontBuilder(UPM, isTTF=True)
    fb.setupGlyphOrder(list(glyphs)); fb.setupCharacterMap(cmap); fb.setupGlyf(glyphs)
    glyf = fb.font["glyf"]
    fb.setupHorizontalMetrics({n: (widths[n], getattr(glyf[n], "xMin", 0)) for n in glyphs})
    fb.setupHorizontalHeader(ascent=800, descent=-200)
    ps = family.replace(" ", "") + "-Regular"
    # Windows does not install a font without uniqueFontIdentifier, fullName and psName. Browsers do not check them.
    fb.setupNameTable({"familyName": family, "styleName": "Regular", "uniqueFontIdentifier": f"1.000;ATME;{ps}",
                       "fullName": family, "version": "Version 1.000", "psName": ps})
    fb.setupOS2(sTypoAscender=800, sTypoDescender=-200, usWinAscent=800, usWinDescent=200)
    fb.setupPost(keepGlyphNames=False)
    fb.updateHead(created=BUILT, modified=BUILT); fb.font.recalcTimestamp = False
    return fb.font


def data(font, flavor=None):
    font.flavor = flavor; f = BytesIO(); font.save(f); return f.getvalue()


if __name__ == "__main__":
    here = Path(__file__).resolve().parent; path = here.parent / "docs" / "atme-a12-prototype.ttf"; out = here / "out"
    a12 = build("ATME A12 Proto", [(0xE200, 4096, 3)]); a8 = build("ATME A8 Proto", [(0xE100, 256, 2)])
    ttf = data(a12)
    out.mkdir(exist_ok=True)
    (out / "atme-a12-prototype.woff2").write_bytes(data(a12, "woff2"))
    (out / "atme-a8-prototype.ttf").write_bytes(data(a8))
    if "--write" in sys.argv: path.write_bytes(ttf)
    same = path.read_bytes() == ttf
    print(len(a12.getGlyphOrder()), "glyphs,", len(ttf), "bytes;", "same as" if same else "DIFFERENT from", path.name)
    sys.exit(not same)
