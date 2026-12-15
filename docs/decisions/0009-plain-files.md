# 9. Plain files, no framework and no build step

**Decided by:** Claude, 2026-12-15, approved with the plan.

## Why

The old site was plain files on a plain web server, and that still works. Anyone can open `index.html` and change the text, and there are no packages to keep up to date.

## What it means for the site

- The content lives in `index.html` and reads as a normal page when scripts or WebGL are missing.
- The scripts are small modules. The layout maths is separate from the drawing, so it can be tested with `node --test`.
- jQuery, the Google Analytics code that no longer worked, and the `.ogg` copies of the songs were removed.
- FFmpeg is only needed to make new clips, not to run the site.
