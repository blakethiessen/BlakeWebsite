/** Holds the stack of layers, runs the animation, and moves to wherever the address says. */
import { Card } from './card.js';
import { Layer } from './layer.js';
import { Library } from './media.js';
import { MusicPlayer } from './music.js';
import { Press } from './press.js';
import { pathTo } from './tree.js';

export class Stage {
  presses = [];
  target = null;
  focusNext = null;
  lastTick = 0;

  constructor(el, tree, clips) {
    this.el = el;
    this.tree = tree;
    this.library = new Library(clips, () => this.wake());
    this.music = new MusicPlayer(() => this.labelPlates());
    this.canHover = matchMedia('(hover: hover) and (pointer: fine)').matches;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    this.still = reduced.matches;
    reduced.addEventListener('change', () => {
      this.still = reduced.matches;
      this.labelPlates();
    });

    this.probe = document.createElement('div');
    this.probe.className = 'inset-probe';
    el.append(this.probe);
    this.measure();
    this.presses.push(new Press(() => this.wake())); // throws when WebGL is missing, before anything is built

    this.card = new Card(this);
    this.home = new Layer(this, tree.home);
    new ResizeObserver(() => {
      this.measure();
      for (const layer of this.layers()) layer.resize();
      this.wake();
    }).observe(el);
  }

  measure() {
    const style = getComputedStyle(this.probe);
    this.size = { w: this.el.clientWidth, h: this.el.clientHeight };
    this.inset = {
      top: parseFloat(style.paddingTop),
      right: parseFloat(style.paddingRight),
      bottom: parseFloat(style.paddingBottom),
      left: parseFloat(style.paddingLeft),
    };
  }

  takePress() {
    return this.presses.pop() ?? new Press(() => this.wake());
  }

  returnPress(press) {
    press.clean();
    this.presses.push(press);
  }

  layers() {
    const list = [];
    for (let layer = this.home; layer; layer = layer.child) list.push(layer);
    return list;
  }

  /** The layer the visitor is in: the deepest one that has been opened. */
  get current() {
    let layer = this.home;
    while (layer.openSlot !== null && layer.child) layer = layer.child;
    return layer;
  }

  /* ---- Moving to a place ---- */

  /** @param tile the tile that was clicked, because a ring can show the same section twice */
  goTo(node, { instant = false, tile = null } = {}) {
    this.target = { path: pathTo(node), node, tile, moveFocus: this.el.contains(document.activeElement) };
    if (instant || this.still) {
      const { still } = this;
      this.still = true;
      for (let i = 0; i < 12 && this.target; i++) {
        this.advance();
        for (const layer of this.layers()) layer.step(0.016, false);
      }
      this.still = still;
      this.el.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
    } else {
      this.advance();
    }
    this.wake();
  }

  /** Takes the next step towards the target: open the next layer, or close a wrong one first. */
  advance() {
    if (!this.target) return;
    const { path, node, tile, moveFocus } = this.target;
    if (this.card.isOpen && !node.isCard) this.card.close();
    const route = node.isCard ? [] : path;

    let layer = this.home;
    for (const next of route) {
      if (layer.openSlot !== null && layer.openTile.node === next) {
        if (!layer.child) break;
        layer = layer.child;
        continue;
      }
      if (layer.openSlot !== null) {
        layer.close();
        return;
      }
      if (layer.openTile && layer.openTile.node !== next && layer.progress > 0.06) return; // still closing
      if (layer.parent && layer.parent.progress < 0.9) return; // still being uncovered
      layer.openNode(next, next === node ? tile : null);
      if (moveFocus) this.focusNext = layer.child?.el ?? layer.openTile.body;
      if (next !== node) return;
      layer = layer.child ?? layer;
    }

    // Everything on the way is open. Close whatever is open beyond it.
    const holder = this.layers().find((l) => l.openTile?.node === route.at(-1));
    const deepest = route.length ? holder?.child : this.home;
    if (deepest && deepest.openSlot !== null) {
      if (moveFocus) this.focusNext = deepest.openTile.link;
      deepest.close();
    }
    if (node.isCard && !this.card.isOpen) this.card.open(node);
    this.target = null;
  }

  /* ---- Animation ---- */

  wake() {
    this.frame ??= requestAnimationFrame((now) => {
      this.frame = null;
      this.tick(now);
    });
  }

  wakeIn(delay) {
    this.alarm ??= setTimeout(() => {
      this.alarm = null;
      this.wake();
    }, delay + 10);
  }

  tick(now) {
    const since = now - this.lastTick;
    const dt = since > 100 ? 0.016 : Math.max(0.001, since / 1000);
    this.lastTick = now;
    const { current } = this;
    let moving = false;
    for (const layer of this.layers()) moving = layer.step(dt, layer === current) || moving;
    if (this.target) {
      this.advance();
      moving = true;
    }

    let revealed = 1;
    for (const layer of this.layers()) {
      const { progress } = layer;
      const covered = layer.child !== null && layer.openSlot !== null && progress > 0.999;
      if (covered) {
        layer.hide();
      } else {
        layer.show();
        moving = layer.draw(revealed, now, layer === this.current && !this.card.isOpen) || moving;
      }
      revealed = progress;
    }
    this.library.settle();

    // Focus waits for a drawn frame, because a layer cannot take focus while it is inert.
    if (this.focusNext) {
      if (!this.focusNext.matches('a')) this.focusNext.tabIndex = -1;
      this.focusNext.focus({ preventScroll: true });
      this.focusNext = null;
    }
    if (moving) this.wake();
  }

  /* ---- Inner pages ---- */

  /** Brings a page's links to life: videos play in place, track lists get a player. */
  enhance(tile) {
    for (const link of tile.flow.querySelectorAll('a.video')) {
      link.addEventListener('click', (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        this.playVideo(tile, new URL(link.href).searchParams.get('v'), link.textContent);
      });
    }
    for (const list of tile.flow.querySelectorAll('.tracks')) this.music.attach(list);
    new ResizeObserver(() => this.wake()).observe(tile.flow);
  }

  playVideo(tile, id, title) {
    if (tile.player) return;
    this.music.pause();
    tile.player = document.createElement('div');
    tile.player.className = 'player';
    const frame = document.createElement('iframe');
    frame.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0`;
    frame.title = title;
    frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    tile.player.append(frame);
    tile.el.append(tile.player);
    this.wake();
  }

  /* ---- The nameplate's small controls ---- */

  togglePause() {
    this.library.setPaused(!this.library.paused);
    this.labelPlates();
  }

  labelPlates() {
    for (const layer of this.layers()) this.labelPlate(layer);
  }

  labelPlate({ pauseButton, nowPlaying }) {
    const { paused } = this.library;
    pauseButton.classList.toggle('is-paused', paused);
    pauseButton.setAttribute('aria-label', paused ? 'Play the clips' : 'Pause the clips');
    const { track, isPlaying } = this.music;
    nowPlaying.hidden = !track;
    nowPlaying.classList.toggle('is-playing', isPlaying);
    nowPlaying.textContent = track?.title ?? '';
    nowPlaying.setAttribute('aria-label', track ? `${isPlaying ? 'Pause' : 'Play'} ${track.title}` : '');
  }
}
