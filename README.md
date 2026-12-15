# blakethiessen.com

Four quadrants that peel away to show four more, as many layers deep as you like. Plain HTML, CSS and JavaScript: no framework and no build step, so any web server can host the folder.

## Run it

```
node tools/serve.mjs          # http://localhost:8000
node tools/serve.mjs --lan    # also prints an address for a phone on the same Wi-Fi
node --test                   # checks the layout maths
```

## Add or change a section

Everything on the site is in `index.html`. A `<section>` inside a `<section>` is one layer deeper, so adding a page means adding a section:

```html
<section id="tennis" data-media="tennis">
    <h3>Tennis</h3>
    <p class="note">A few words under the title</p>
    <div class="body">
        <p>The text of the page.</p>
    </div>
</section>
```

- `id` is the page's address: `blakethiessen.com/#tennis`.
- `data-media` is the clip or photo it shows, by its name in `media/loops.json`.
- Give a section more sections instead of a `body` and it becomes a layer. Three or more work best.
- The order is clockwise from Back. The first three show first and the rest come round when you scroll.
- On home, `data-prints` lists the clips printed on a quadrant. Commas separate the sets shown each time it comes round.
- `<section id="..." data-same-as="other-id"></section>` shows another page here too.
- `<a class="video" href="https://www.youtube.com/watch?v=...">` plays in place. `<ol class="tracks">` with links to MP3s becomes a player.

## Add a clip or photo

1. Add a line to `media/loops.json`:

   ```json
   "shaking": {"from": "shaking.mp4", "cut": [[2.5, 9]], "fade": 0.3, "focus": [0.5, 0.4], "ink": [0.05, 0.6]}
   ```

   | Setting | Meaning |
   | --- | --- |
   | `from` or `photo` | the original file |
   | `cut` | the parts to use, in seconds, joined in order |
   | `fade` | seconds of the end to dissolve into the start, for a smooth loop |
   | `focus`, `focusTall` | the point to keep in view when cropped, from 0,0 (top left) to 1,1 |
   | `ink` | the darkest and lightest greys of the print: raise the second number if it prints too light |
   | `whole` | `true` never crops, for logos |
   | `quality`, `large` | compression (higher is smaller) and the long side of the large copy in pixels |

2. With [FFmpeg](https://ffmpeg.org) installed, run `node tools/make-loops.mjs --from <folder with the originals>`. Only missing clips are made; `--force --only shaking` redoes one. The original photos are in `images/`.

Each clip gets a small MP4, a large MP4, a still, and an animated WebP for phones that refuse to play video (iPhones in Low Power Mode).

## How it fits together

| File | Job |
| --- | --- |
| `scripts/geometry.js` | where the quadrants are at any moment; pure maths, tested |
| `scripts/layout.js` | clip, title and text inside a quadrant |
| `scripts/layer.js` | one layer: its ring of quadrants, its Back bar, its nameplate |
| `scripts/stage.js` | the stack of layers and the animation loop |
| `scripts/press.js` | WebGL: ink dots, full colour, and the dissolve |
| `scripts/media.js`, `webp-frames.js` | which clips are loaded and playing |
| `scripts/router.js`, `input.js` | addresses and history; scroll, drag and keys |
| `scripts/tree.js`, `colors.js`, `music.js`, `card.js` | reading the HTML, colour schemes, the player, the hello card |

The reasons behind the design are in [docs/decisions](docs/decisions/README.md).

If scripts or WebGL are missing, `index.html` shows as a plain readable page.

Libre Franklin is by Impallari Type, under the SIL Open Font License 1.1.
