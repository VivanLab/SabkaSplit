#!/usr/bin/env python3
"""Build public/fonts/noto-pdf.ttf: Noto Sans + Noto Sans Devanagari merged
and subset to Latin, rupee sign and Devanagari, for statement PDF export.
Needs fontTools and system Noto fonts; the built TTF is committed as an asset
and lazy-fetched only when a PDF report is made. OFL licence: see
public/fonts/NotoSansDevanagari-OFL.txt."""
from fontTools.merge import Merger
from fontTools import subset
import os

ROOT = os.path.join(os.path.dirname(__file__), '..')
OUT = os.path.join(ROOT, 'public', 'fonts', 'noto-pdf.ttf')
merger = Merger()
font = merger.merge([
    '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf',
    '/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf',
])
opts = subset.Options()
opts.layout_features = ['*']
opts.name_IDs = ['*']
opts.notdef_outline = True
sub = subset.Subsetter(opts)
sub.populate(unicodes=(
    list(range(0x20, 0x7F))
    + [0xA0, 0xB7, 0x2022, 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2026, 0x20B9]
    + list(range(0x900, 0x980))
    + list(range(0xA8E0, 0xA900))
))
sub.subset(font)
font.save(OUT)
print(OUT, os.path.getsize(OUT), 'bytes')
