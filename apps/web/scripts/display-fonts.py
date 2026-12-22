"""Cuts the headline typeface into the few pieces the site and the docs use.

Google's file of Bricolage Grotesque carries every weight and width: 128 KB
that each page had to fetch before its headline looked right. These pieces
hold the same drawings at the weights and widths the pages use, and keep the
optical size axis, so the type looks the same.

    pip install fonttools brotli
    python apps/web/scripts/display-fonts.py <folder with latin.woff2, latin-ext.woff2, vietnamese.woff2>

The three inputs are the files behind Google's stylesheet for
`Bricolage+Grotesque:opsz,wdth,wght@12..96,75..100,200..800`. A changed file
needs a new name: browsers keep these for a year.
"""

import base64
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

APPS = Path(__file__).resolve().parents[2]
WEB = APPS / "web/public/fonts"
DOCS = APPS / "fumadocs/public/fonts"
SOURCE = Path(sys.argv[1])

# Plain English text and the signs the pages set beside it. Everything else
# is in the "more" files, which a browser fetches only for a letter in them.
CORE = set(range(0x20, 0x7F)) | {
    *(0xA0, 0xA9, 0xAB, 0xB7, 0xBB, 0xD7),
    *(0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026),
    *(0x20AC, 0x2122, 0x2191, 0x2193, 0x2212),
}
# Signs are always set in capitals (.bh-sign in site/base.css).
CAPITALS = CORE - set(range(ord("a"), ord("z") + 1))
WEIGHTS = (600, None, 800)


def cut(source, letters, targets, **axes):
    font = TTFont(SOURCE / f"{source}.woff2")
    options = subset.Options()
    options.layout_features = ["*"]
    options.name_IDs = ["*"]
    options.notdef_outline = True
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=letters)
    subsetter.subset(font)
    font = instancer.instantiateVariableFont(font, axes)
    font.flavor = "woff2"
    for target in targets:
        font.save(target)
        print(target.name, target.stat().st_size)


def letters_of(source):
    return set(TTFont(SOURCE / f"{source}.woff2").getBestCmap())


def css_range(letters):
    runs = []
    for letter in sorted(letters):
        if runs and letter == runs[-1][1] + 1:
            runs[-1][1] = letter
        else:
            runs.append([letter, letter])
    return ", ".join(f"U+{a:X}" if a == b else f"U+{a:X}-{b:X}" for a, b in runs)


cut("latin", CORE, [WEB / "bricolage-headline-1.woff2"], wght=640, wdth=96)
cut(
    "latin",
    CORE,
    [WEB / "bricolage-label-1.woff2", DOCS / "bricolage-label-1.woff2"],
    wght=WEIGHTS,
    wdth=100,
)
cut("latin", CAPITALS, [WEB / "bricolage-sign-1.woff2"], wght=700, wdth=88)

for name in ("latin", "latin-ext", "vietnamese"):
    letters = letters_of(name) - CORE
    file = f"bricolage-more-{name}-1.woff2"
    cut(name, letters, [WEB / file, DOCS / file], wght=WEIGHTS, wdth=(88, None, 100))
    if name == "latin":
        print("unicode-range:", css_range(letters))

# The word beside the mark in the nav: small enough to sit in chrome.css.
wordmark = SOURCE / "wordmark.woff2"
cut("latin", set(map(ord, "Backstage")), [wordmark], wght=680, wdth=100, opsz=18.88)
print("wordmark:", base64.b64encode(wordmark.read_bytes()).decode())
