"""Prepares the texts for build.mjs and measure.mjs. Downloads about 45 MB to corpus/, which is not kept in git."""
import bz2, html, json, random, re, urllib.request, zipfile
from pathlib import Path

here = Path(__file__).resolve().parent; d = here / "corpus"; d.mkdir(exist_ok=True)
EWT = "https://raw.githubusercontent.com/UniversalDependencies/UD_English-EWT/master/en_ewt-ud-"
SOURCES = {"eng.tsv.bz2": "https://downloads.tatoeba.org/exports/per_language/eng/eng_sentences.tsv.bz2",
           **{f"{n}.conllu": f"{EWT}{n}.conllu" for n in ("train", "test")}}
for name, url in SOURCES.items():
    if not (d / name).exists(): urllib.request.urlretrieve(url, d / name)


def ewt(name):
    docs = []
    for line in open(d / f"{name}.conllu", encoding="utf-8"):
        if line.startswith("# newdoc id"): docs.append([])
        elif line.startswith("# text = "): docs[-1].append(line[9:].rstrip("\n"))
    return [" ".join(x) for x in docs]


with bz2.open(d / "eng.tsv.bz2", "rt", encoding="utf-8") as f:
    short = sorted({line.rstrip("\n").split("\t")[2] for line in f if line.count("\t") >= 2})
random.Random(1).shuffle(short)
x = zipfile.ZipFile(here.parent.parent / "docs" / "ATME_SPEC_1.0.docx").read("word/document.xml").decode()
spec = [html.unescape("".join(re.findall(r"<w:t(?: [^>]*)?>([^<]*)</w:t>", p))) for p in re.findall(r"<w:p[ >].*?</w:p>", x, re.S)]
out = dict(train_short=short[2000:62000], train_mail=ewt("train"), test_short=short[:2000], test_mail=ewt("test"),
           test_spec=[p for p in spec if len(p) > 60 and p.count(" ") > 8])
(d / "texts.json").write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
print({k: len(v) for k, v in out.items()})
