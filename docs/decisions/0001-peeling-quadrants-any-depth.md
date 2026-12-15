# 1. Keep the peeling quadrants, at any depth

**Decided by:** Blake, 2026-12-15

## Why

Moving through four quadrants, and peeling them away to show more underneath, is the essence of the site. The old version stopped at two layers. Blake wanted to add layers as needed, with freedom to change the look but not the general way of getting around.

## What it means for the site

- A `<section>` inside a `<section>` in `index.html` is one layer deeper. No code changes are needed.
- A quadrant with nothing under it opens into a full page.
- GodFighter is the first section with a third layer.
- Back, Escape and the browser's back button all go up one layer, and every page has its own address.
