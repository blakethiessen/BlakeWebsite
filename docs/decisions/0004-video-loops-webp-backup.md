# 4. Clips are silent video, with WebP as backup

**Decided by:** Blake, 2026-12-15

## Why

Blake asked for large, GIF-style WebP animations. Three clips were encoded both ways at matching quality: about 10 MB as WebP and about 1.5 MB as video. Silent looping video looks the same to a visitor and downloads far faster.

## What was turned down

- **WebP only:** the clips would have to be smaller and choppier for phones to load them.

## What it means for the site

- Every clip has a small MP4, a large MP4, a still and an animated WebP.
- The WebP plays when a phone blocks video, as iPhones do in Low Power Mode.
- `tools/make-loops.mjs` makes all of them from the originals. The originals aren't in this repo.
- Blake picked the footage, including GodFighter from 2:14 on and only the first half of the Lindy video. The exact cuts are in `media/loops.json`.
- Full videos load from YouTube only when someone presses play.
