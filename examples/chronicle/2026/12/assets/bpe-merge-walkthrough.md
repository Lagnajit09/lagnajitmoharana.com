---
title: BPE merges, step by step
description: Running byte-pair encoding by hand on a four-word corpus to watch the vocabulary grow.
date: 2026-12-05
tags: [nlp, tokenization]
---

Start with a tiny corpus of words and how often each appears, split into single characters:

| Word | Count | Symbols |
| --- | --- | --- |
| low | 5 | `l o w` |
| lower | 2 | `l o w e r` |
| newest | 6 | `n e w e s t` |
| widest | 3 | `w i d e s t` |

## Round 1

Count every adjacent pair, weighted by word frequency. `e s` appears in *newest* (6) and *widest* (3), so it scores 9 — tied with `s t`. Ties go to the pair seen first, so `e s` becomes the new token `es`.

## The first five merges

| Merge | Pair | Count | New token |
| --- | --- | --- | --- |
| 1 | `e` + `s` | 9 | `es` |
| 2 | `es` + `t` | 9 | `est` |
| 3 | `l` + `o` | 7 | `lo` |
| 4 | `lo` + `w` | 7 | `low` |
| 5 | `n` + `e` | 6 | `ne` |

After five merges the corpus reads `low`, `low e r`, `ne w est`, `w i d est`.

> [!note] Why the counts matter
> Merges are chosen by frequency across the whole corpus, so common suffixes like *-est* become single tokens early — which is why frequent words end up as one token and rare words split into pieces.

Back to the [[2026-12#2026-12-05|Chronicle entry]].
