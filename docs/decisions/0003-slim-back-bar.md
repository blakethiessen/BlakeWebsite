# 3. Back is a slim bar, not a quarter of the screen

**Decided by:** Blake, 2026-12-15

## Why

Back used to fill a quarter of the screen on every page below home, which was far too much for one button. Shrinking it gives the space to the other three quadrants.

## What it means for the site

- Back takes about 4% of a laptop screen and 6% of a phone.
- The other three quadrants always have equal areas. `tests/geometry.test.mjs` checks this.
- It stays big enough to tap, and it's still the corner the quadrants turn around.
