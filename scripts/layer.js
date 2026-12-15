/** One layer of quadrants: home, or the inside of a section. */
import {
  centreCross, clamp, ease, farCorner, isLeft, isTop, isWide, lerp, mix, movedCross, openness, paintOrder, place, ramp,
  restPoint, slotRect, tilesNeeded, travel,
} from './geometry.js';
import { chipRect, pageBoxes, tileBoxes } from './layout.js';
import { homeScheme, innerScheme } from './colors.js';

const CYCLE = 3600; // ms each clip gets when a home quadrant has room for fewer clips than its set has
const SWEEP = 650; // ms for one clip to dissolve into the next
const NUDGE = 0.05; // how far a quadrant leans open under the mouse
const CLOSED = 0.06; // a quadrant this close to shut counts as shut
const PEEL = 0.28; // how far the nameplate has to be dragged to open a quadrant
const PRINT_STRENGTH = 0.32; // ink of the faint print behind titles

const measure = document.createElement('canvas').getContext('2d');

/** The ways to break a title over one or two lines, with their widths at font size 1. */
function titleOptions(title) {
  measure.font = '100px "Rita Smith"';
  const width = (text) => measure.measureText(text).width / 100;
  const words = title.split(' ');
  const options = [{ lines: 1, width: width(title), text: [title] }];
  let best = null;
  for (let i = 1; i < words.length; i++) {
    const text = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const widest = Math.max(...text.map(width));
    if (!best || widest < best.width) best = { lines: 2, width: widest, text };
  }
  if (best) options.push(best);
  return options;
}

function make(tag, className, parent, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  parent?.append(element);
  return element;
}

function setRect({ style }, [l, t, r, b]) {
  style.left = `${l}px`;
  style.top = `${t}px`;
  style.width = `${Math.max(0, r - l)}px`;
  style.height = `${Math.max(0, b - t)}px`;
}

/** Padding that keeps a button's label out of the notch when the button touches the screen's edge. */
function setInset({ style }, slot, inset) {
  style.padding = [
    isTop(slot) ? inset.top : 0,
    isLeft(slot) ? 0 : inset.right,
    isTop(slot) ? 0 : inset.bottom,
    isLeft(slot) ? inset.left : 0,
  ].map((v) => `${v}px`).join(' ');
}

/** Cuts a hole in an element where the tile on top of it is, so its title does not show through. */
function cutOut([l, t, r, b], cover) {
  if (!cover) return '';
  const x = Math.max(l, cover[0]) - l;
  const y = Math.max(t, cover[1]) - t;
  const x2 = Math.min(r, cover[2]) - l;
  const y2 = Math.min(b, cover[3]) - t;
  if (x2 - x <= 0.5 || y2 - y <= 0.5) return '';
  return `path(evenodd, "M0 0H${r - l}V${b - t}H0ZM${x} ${y}H${x2}V${y2}H${x}Z")`;
}

class Spring {
  velocity = 0;

  constructor(value) {
    this.value = value;
  }

  step(target, stiffness, damping, dt) {
    this.velocity += (stiffness * (target - this.value) - damping * this.velocity) * dt;
    this.value += this.velocity * dt;
  }

  jump(value) {
    this.value = value;
    this.velocity = 0;
  }

  near(target, distance) {
    return Math.abs(this.value - target) < distance && Math.abs(this.velocity) < distance * 12;
  }
}

export class Layer {
  turnTarget = 0;
  turn = new Spring(0);
  openSlot = null; // the corner that is open or opening
  openTile = null; // the tile in it; kept until it has closed again
  lastSlot = null; // the corner openTile is in
  dragPoint = null; // the pointer, while the nameplate is being dragged
  dragSlot = null;
  hoverTarget = null; // the tile under the mouse, or the corner number for Back
  child = null;
  intro = 1;

  constructor(stage, node, parent = null, slot = null, hue = 0) {
    Object.assign(this, { stage, node, parent, hue });
    this.back = slot; // Back sits in the corner this layer was opened from
    this.isHome = slot === null;
    this.depth = parent ? parent.depth + 1 : 0;

    this.el = make('div', `layer ${this.isHome ? 'home' : 'section'}`, stage.el);
    this.el.style.zIndex = 50 - this.depth;
    this.el.tabIndex = -1;
    this.el.setAttribute('role', 'group');
    this.el.setAttribute('aria-label', node.title);

    if (!this.isHome) {
      this.bar = this.makeBack('bar');
      this.bar.addEventListener('pointerenter', () => this.hover(this.back));
      this.bar.addEventListener('pointerleave', () => this.hover(null));
    }
    this.fillRing();
    this.chip = this.makeBack('chip');
    this.makePlate();
    this.colour();
    this.resize();
  }

  /* ---- Building ---- */

  fillRing() {
    const { kids } = this.node;
    const [a, b, c, d] = kids;
    // The ring is listed counterclockwise from the last visible corner. Home then reads across the
    // top and across the bottom; a section reads clockwise from Back.
    const first = this.isHome ? [c, d, b, a, ...kids.slice(4)] : [c, b, a, ...kids.slice(3)];
    const ring = first.filter(Boolean);
    this.ringSize = ring.length;
    const nodes = [];
    while (nodes.length < tilesNeeded(this.isHome)) nodes.push(...ring);
    this.tiles = nodes.map((node, index) => this.makeTile(node, index));
  }

  makeTile(node, index) {
    const { library } = this.stage;
    const el = make('article', 'tile', this.el);
    const link = make('a', 'open', el);
    link.href = `#${node.id}`;
    link.draggable = false;
    link.setAttribute('aria-label', node.title);
    const tile = { node, index, el, link, options: titleOptions(node.title) };
    tile.title = make('div', 'title', el);
    tile.title.setAttribute('aria-hidden', 'true');
    if (this.isHome) {
      const sets = node.prints;
      tile.prints = sets[Math.floor(index / this.ringSize) % sets.length].map((name) => library.clip(name));
      // Start each visit on a different clip, so phones do not always show the same one first.
      tile.offset = Math.floor(Math.random() * tile.prints.length);
    } else {
      tile.clip = library.clip(node.media);
      tile.note = make('p', 'note', el);
      tile.note.innerHTML = node.note;
    }
    tile.shape = { tall: tile.clip?.tall, title: tile.options };
    link.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      if (this.openSlot === null) this.stage.router.visit(node, tile);
    });
    el.addEventListener('pointerenter', () => this.hover(tile));
    el.addEventListener('pointerleave', () => this.hover(null));
    return tile;
  }

  makeBack(kind) {
    const button = make('button', `back ${kind}`, this.el);
    button.type = 'button';
    const swatch = make('i', '', button);
    for (let i = 0; i < 4; i++) make('b', '', swatch);
    make('span', '', button, 'Back');
    button.addEventListener('click', () => this.stage.router.back());
    return button;
  }

  makePlate() {
    const { stage, node } = this;
    this.plate = make('div', 'plate', this.el);
    if (this.isHome) {
      this.name = make('button', 'name', this.plate, node.title);
      this.name.type = 'button';
      this.name.setAttribute('aria-label', `${node.title}: about me`);
      this.name.addEventListener('click', () => stage.router.visit(stage.tree.byId.get('hello')));
    } else {
      this.name = make('div', 'name', this.plate, node.title);
    }
    const row = make('div', 'row', this.plate);
    this.pips = make('div', 'pips', row);
    this.pips.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < this.ringSize; i++) make('i', '', this.pips);
    this.pauseButton = make('button', 'pause', row);
    this.pauseButton.type = 'button';
    this.pauseButton.addEventListener('click', () => stage.togglePause());
    this.nowPlaying = make('button', 'now-playing', this.plate);
    this.nowPlaying.type = 'button';
    this.nowPlaying.addEventListener('click', () => stage.music.toggle());
    stage.labelPlate(this);
  }

  /** Gives every tile a colour. `odd` is the tile that gets the complement. */
  colour(odd) {
    const scheme = this.isHome
      ? homeScheme(this.ringSize, odd && odd.index % this.ringSize)
      : innerScheme(this.ringSize, this.hue);
    for (const tile of this.tiles) {
      tile.colour = scheme[tile.index % this.ringSize];
      tile.el.style.setProperty('--paper', tile.colour.css);
    }
  }

  /* ---- State ---- */

  resize() {
    const { size, inset } = this.stage;
    this.rest = restPoint(this.back, size, inset);
    const [x, y] = this.openSlot === null ? [this.rest.x, this.rest.y] : farCorner(this.openSlot, size);
    this.x ??= new Spring(x);
    this.y ??= new Spring(y);
    this.x.jump(x);
    this.y.jump(y);
  }

  get point() {
    return { x: this.x.value, y: this.y.value };
  }

  /** The corner that the cross is currently moving for. */
  get activeSlot() {
    return this.openSlot ?? this.dragSlot ?? this.lastSlot;
  }

  opennessOf(slot, point = this.point) {
    return slot === null ? 0 : openness(slot, point, this.back, this.stage.size, this.stage.inset);
  }

  get progress() {
    return this.opennessOf(this.activeSlot);
  }

  get isPage() {
    return this.openTile !== null && this.child === null;
  }

  placeOf(tile, turn = this.turn.value) {
    return place(tile.index, turn, this.tiles.length, this.isHome);
  }

  isShown(tile) {
    const at = Math.round(this.placeOf(tile));
    return at >= (this.isHome ? 0 : 1) && at <= 3;
  }

  slotOf(tile) {
    const at = Math.round(this.placeOf(tile));
    return this.isHome ? clamp(at, 0, 3) : (this.back + at) & 3;
  }

  tileAt(slot) {
    return this.tiles.find((tile) => this.isShown(tile) && this.slotOf(tile) === slot);
  }

  hover(target) {
    this.hoverTarget = target;
    this.stage.wake();
  }

  rotate(steps) {
    if (this.openSlot !== null) return;
    this.turnTarget = Math.round(this.turnTarget) + steps;
    this.stage.wake();
  }

  /** Gets a tile ready to open: its inner layer or its page. */
  prepare(tile, slot) {
    if (this.openTile === tile && this.lastSlot === slot) return;
    this.discardOpen();
    this.openTile = tile;
    this.lastSlot = slot;
    if (tile.node.kids.length) this.child = new Layer(this.stage, tile.node, this, slot, tile.colour.hue);
    else this.buildPage(tile);
  }

  buildPage(tile) {
    tile.body = make('div', 'body', tile.el);
    tile.body.addEventListener('scroll', () => this.stage.wake(), { passive: true });
    tile.flow = make('div', 'flow', tile.body);
    tile.flow.append(...tile.node.body.cloneNode(true).childNodes);
    this.stage.enhance(tile);
  }

  discardOpen() {
    this.child?.destroy();
    this.child = null;
    const tile = this.openTile;
    if (tile?.body) {
      this.stage.music.leave(tile.flow);
      tile.body.remove();
      tile.player?.remove();
      tile.body = tile.flow = tile.player = null;
    }
    this.openTile = null;
    this.lastSlot = null;
  }

  /** Opens a section or page, bringing it round the ring first if it is hidden. */
  openNode(node, tile = null) {
    let target = tile && this.isShown(tile) ? tile : null;
    if (!target) {
      const all = this.tiles.filter((t) => t.node === node);
      target = all.find((t) => this.isShown(t));
      if (!target) {
        [target] = all;
        this.turnTarget = Math.round(this.turnTarget);
        this.turnTarget += 1 - this.placeOf(target, this.turnTarget);
        this.turn.jump(this.turnTarget);
      }
    }
    this.turnTarget = Math.round(this.turnTarget);
    const slot = this.slotOf(target);
    this.prepare(target, slot);
    this.openSlot = slot;
    if (this.stage.still) this.resize();
  }

  close() {
    // New colours only while the old ones are out of sight.
    if (this.isHome && this.progress > 0.95) this.colour(this.openTile);
    this.openSlot = null;
    if (this.openTile?.player) {
      this.openTile.player.remove();
      this.openTile.player = null;
    }
    if (this.stage.still) this.resize();
  }

  /** Lets go of the nameplate at `point`. Returns the corner to open, or null to spring back. */
  release(point) {
    this.dragPoint = null;
    this.dragSlot = null;
    let best = null;
    let most = PEEL;
    for (let slot = 0; slot < 4; slot++) {
      const open = this.opennessOf(slot, point);
      if (open > most) [best, most] = [slot, open];
    }
    this.stage.wake();
    return best;
  }

  /** Where the cross is heading, and how eagerly. */
  aim(isCurrent) {
    const { size, canHover } = this.stage;
    if (this.dragPoint) return { ...this.dragPoint, stiffness: 420, damping: 40 };
    const gentle = { stiffness: 74, damping: 16.6 };
    if (this.openSlot !== null) {
      const [x, y] = farCorner(this.openSlot, size);
      return { x, y, ...gentle };
    }
    const { x, y } = this.rest;
    const steady = Math.abs(this.turn.value - this.turnTarget) < 0.02;
    if (this.hoverTarget === null || !isCurrent || !canHover || !steady) return { x, y, ...gentle };
    const slot = typeof this.hoverTarget === 'number' ? this.hoverTarget : this.slotOf(this.hoverTarget);
    const [cornerX, cornerY] = farCorner(slot, size);
    return { x: lerp(x, cornerX, NUDGE), y: lerp(y, cornerY, NUDGE), ...gentle };
  }

  /** While the nameplate is dragged, gets whatever it is peeling open ready underneath. */
  followDrag() {
    this.dragSlot = null;
    let most = 0.05;
    for (let slot = 0; slot < 4; slot++) {
      const open = this.opennessOf(slot);
      if (open > most) [this.dragSlot, most] = [slot, open];
    }
    if (this.dragSlot === null || this.dragSlot === this.back) return;
    const tile = this.tileAt(this.dragSlot);
    if (tile) this.prepare(tile, this.dragSlot);
  }

  /** Moves the springs on. Returns true while anything is still moving. */
  step(dt, isCurrent) {
    if (this.intro < 1) this.intro = Math.min(1, this.intro + dt / 0.95);
    if (this.dragPoint) this.followDrag();
    const { x, y, stiffness, damping } = this.aim(isCurrent);

    if (this.stage.still) {
      this.turn.jump(this.turnTarget);
      this.x.jump(x);
      this.y.jump(y);
    } else {
      const steps = Math.ceil(dt / 0.008);
      for (let i = 0; i < steps; i++) {
        this.turn.step(this.turnTarget, 150, 23, dt / steps);
        this.x.step(x, stiffness, damping, dt / steps);
        this.y.step(y, stiffness, damping, dt / steps);
      }
      if (this.turn.near(this.turnTarget, 0.0005)) this.turn.jump(this.turnTarget);
      if (!this.dragPoint && this.x.near(x, 0.3) && this.y.near(y, 0.3)) {
        this.x.jump(x);
        this.y.jump(y);
      }
    }
    const settled = this.x.value === x && this.y.value === y && this.turn.value === this.turnTarget;
    if (this.openTile && this.openSlot === null && !this.dragPoint && settled && this.progress < CLOSED) this.discardOpen();
    return !settled || this.intro < 1;
  }

  /* ---- Drawing ---- */

  show() {
    if (this.press) return;
    this.press = this.stage.takePress();
    this.el.prepend(this.press.canvas);
    this.el.hidden = false;
  }

  hide() {
    this.el.hidden = true;
    if (this.press) this.stage.returnPress(this.press);
    this.press = null;
  }

  /**
   * @param revealed how far the layer above has opened, 0 to 1
   * @returns true while a dissolve between two clips is running
   */
  draw(revealed, now, isCurrent) {
    const { size, inset } = this.stage;
    const { progress } = this;
    this.cross = movedCross(this.point, this.back, size, inset);
    let { x, y } = this.point;
    if (this.parent) {
      // A new layer starts as four equal quarters and settles into place as it is uncovered.
      const t = ease(clamp(revealed * 1.05, 0, 1));
      this.cross = mix(centreCross(size), this.cross, t);
      x = lerp(size.w / 2, x, t);
      y = lerp(size.h / 2, y, t);
    }
    this.press.begin(size);
    const order = paintOrder(this.tiles.length, this.turn.value, this.back, this.cross, size);
    const shown = new Set(order.map(({ index }) => index));
    for (const tile of this.tiles) if (!shown.has(tile.index)) tile.el.style.display = 'none';

    const busy = this.isHome ? this.drawHome(order, progress, now) : this.drawSection(order, progress);
    this.drawControls(progress, revealed, x, y);

    this.el.inert = !isCurrent;
    for (const tile of this.tiles) {
      const isOpen = this.openSlot !== null && tile === this.openTile;
      tile.el.inert = this.openSlot !== null && !isOpen;
      tile.link.hidden = isOpen && this.isPage;
    }
    return busy;
  }

  placeTile(tile, at, rect) {
    const { style } = tile.el;
    style.display = '';
    setRect(tile.el, rect);
    const turning = at !== Math.floor(at);
    const rectAt = (other) => travel(other, this.back, this.cross, this.stage.size).rect;
    let cover = null;
    if (this.isHome && at < 0) cover = rectAt(at + 1);
    else if (turning && at >= 1) cover = rectAt(at - 1);
    style.clipPath = cutOut(rect, cover);
    style.zIndex = at < 0 ? 0 : Math.round(80 - at * 10);
  }

  setTitle(tile, { x, y, size, lines, turn = 0 }, rect) {
    if (tile.lines !== lines) {
      tile.lines = lines;
      const { text } = tile.options.find((option) => option.lines === lines);
      tile.title.replaceChildren(...text.flatMap((line, i) => (i ? [document.createElement('br'), line] : [line])));
    }
    // x and y are the middle of a home title, and the middle of the left end of any other.
    const anchor = this.isHome ? 'translate(-50%, -50%)' : 'translateY(-50%)';
    const spin = turn ? `rotate(${turn}deg) ` : '';
    tile.title.style.transform = `translate(${x - rect[0]}px, ${y - rect[1]}px) ${anchor} ${spin}scale(${size / 100})`;
  }

  drawHome(order, progress, now) {
    const { size, library, still } = this.stage;
    const { press } = this;
    // On arrival the sheets unfold from the middle.
    const unfold = 1 - (1 - this.intro) ** 4;
    const curtain = [1 - unfold, 1 - unfold, 1 + unfold, 1 + unfold].map((v, i) => (v * (i % 2 ? size.h : size.w)) / 2);
    const trim = ([l, t, r, b]) =>
      [Math.max(l, curtain[0]), Math.max(t, curtain[1]), Math.min(r, curtain[2]), Math.min(b, curtain[3])];
    const slot = this.activeSlot;
    const quarter = slotRect(slot ?? 0, centreCross(size), size);
    const origin = [(quarter[0] + quarter[2]) / 2, (quarter[1] + quarter[3]) / 2];
    const room = Math.max(1, Math.round(size.w / 2 / ((size.h / 2) * 0.5625))); // upright clips that fit side by side
    const clock = now / CYCLE;
    const sinceChange = (clock % 1) * CYCLE;
    let sweeping = false;

    for (const { index, at, rect, under, from, to, t } of order) {
      const tile = this.tiles[index];
      const window = trim(rect);
      const isOpen = tile === this.openTile && slot !== null;
      const dissolve = isOpen && !still ? ramp(0.1, 0.98, progress) : 0;
      press.ink(tile.colour, dissolve, origin);
      press.paper(window);

      // Clips share the quadrant, and take turns when there is not room for all of them.
      const { prints } = tile;
      const panels = Math.min(prints.length, prints[0].tall ? room : Math.max(1, Math.floor(room * 0.8)));
      const share = panels < prints.length;
      const turns = share && !library.paused;
      const cycle = (share ? tile.offset : 0) + (turns ? Math.floor(clock) : 0);
      const width = (rect[2] - rect[0]) / panels;
      const area = width * (rect[3] - rect[1]);
      for (let i = 0; i < panels; i++) {
        const box = [rect[0] + width * i, rect[1], rect[0] + width * (i + 1), rect[3]];
        const clip = prints[(i + cycle) % prints.length];
        press.picture(clip, box, window);
        library.want(clip, 0, area); // dots hide detail, so the small file will do
        if (turns && !under && !dissolve && cycle > 0 && sinceChange < SWEEP) {
          const previous = prints[(i + cycle - 1) % prints.length];
          press.ink(tile.colour, Math.max(0.001, sinceChange / SWEEP), [(box[0] + box[2]) / 2, box[3]]);
          press.picture(previous, box, window);
          library.want(previous, 0, 1);
          press.ink(tile.colour, 0, origin);
          sweeping = true;
        }
      }
      if (turns) this.stage.wakeIn(CYCLE - sinceChange);
      if (under) continue;

      if (window[2] - window[0] < 0.5 || window[3] - window[1] < 0.5) {
        tile.el.style.display = 'none';
        continue;
      }
      this.placeTile(tile, at, window);
      const option = tile.options.at(-1);
      const twoLines = option.lines > 1;
      const middle = mix(slotRect(from, this.cross, size), slotRect(to, this.cross, size), ease(t));
      this.setTitle(tile, {
        x: (middle[0] + middle[2]) / 2,
        y: lerp(middle[1], middle[3], twoLines ? 0.7 : 0.73),
        size: Math.min(size.h * (twoLines ? 0.125 : 0.2), ((size.w / 2) * 0.86) / option.width, size.w * 0.18),
        lines: option.lines,
      }, window);
      tile.title.style.opacity = isOpen ? 1 - ramp(0.05, 0.5, progress) : 1;
    }
    return sweeping;
  }

  drawSection(order, progress) {
    const { stage, press, back, cross } = this;
    const { size, inset, library, still } = stage;
    const view = { back, cross, size, inset };
    const slot = this.activeSlot;

    for (const { index, at, rect, under, from, to, t } of order) {
      const tile = this.tiles[index];
      const { shape } = tile;
      const isOpen = tile === this.openTile && slot !== null;
      const a = tileBoxes(from, to, view, shape);
      const b = tileBoxes(to, from, view, shape);
      const near = t < 0.5 ? a : b;
      const even = ease(t);
      let pic = mix(a.pic, b.pic, even);
      let cell = mix(a.cell, b.cell, even);
      const blend = (one, two, amount, lines) => ({
        x: lerp(one.x, two.x, amount),
        y: lerp(one.y, two.y, amount),
        size: lerp(one.size, two.size, amount),
        turn: lerp(one.turn, two.turn, amount),
        lines,
      });
      let title = blend(a.title, b.title, even, near.title.lines);

      const grow = isOpen && tile.body ? ramp(0, 1, progress) : 0;
      if (grow) {
        const page = pageBoxes(slot, stage, shape, tile.flow.offsetHeight + 1);
        pic = mix(pic, page.pic, grow);
        cell = mix(cell, page.cell, grow);
        title = blend(title, page.title, grow, grow > 0.5 ? page.title.lines : title.lines);
        const { x, y, w, h } = page.body;
        setRect(tile.body, [x - rect[0], y - rect[1], x + w - rect[0], y + h - rect[1]]);
        if (tile.player) setRect(tile.player, page.pic.map((v, i) => v - rect[i % 2]));
      }
      if (tile.body) {
        const visible = ramp(0.6, 1, progress);
        tile.body.style.opacity = visible;
        tile.body.style.visibility = visible > 0.01 ? 'visible' : 'hidden';
        const { scrollHeight, scrollTop, clientHeight } = tile.body;
        tile.body.classList.toggle('has-more', scrollHeight - scrollTop - clientHeight > 4);
      }

      const dissolve = isOpen && this.child && !still ? ramp(0.1, 0.98, progress) : 0;
      press.ink(tile.colour, dissolve, [(rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2]);
      press.paper(rect);
      const faint = PRINT_STRENGTH * ramp(110, 220, cell[3] - cell[1]) * (1 - grow * 0.65);
      if (faint > 0.01) press.picture(tile.clip, cell, rect, { amount: faint });
      const height = press.picture(tile.clip, pic, rect, { colour: true });
      library.want(tile.clip, height, Math.max(0, rect[2] - rect[0]) * Math.max(0, rect[3] - rect[1]));
      if (under) continue;

      this.placeTile(tile, at, rect);
      this.setTitle(tile, title, rect);
      // Fade through the moment a title changes between one line and two.
      const steady = a.title.lines === b.title.lines ? 1 : ramp(0.04, 0.16, Math.abs(t - 0.5));
      tile.title.style.opacity = (this.child && isOpen ? 1 - ramp(0.05, 0.5, progress) : 1) * steady;
      tile.note.style.width = `${near.note.w}px`;
      tile.note.style.transform = `translate(${near.note.x - rect[0]}px, ${near.note.y - rect[1]}px)`;
      tile.note.style.opacity = near.note.show * clamp(1 - Math.min(t, 1 - t) * 7, 0, 1)
        * (isOpen ? 1 - ramp(0, 0.35, progress) : 1);
    }
    return false;
  }

  drawControls(progress, revealed, x, y) {
    const { size, inset } = this.stage;
    const wide = isWide(size);
    if (this.bar) {
      const rect = slotRect(this.back, this.cross, size);
      const w = rect[2] - rect[0];
      const h = rect[3] - rect[1];
      setRect(this.bar, rect);
      setInset(this.bar, this.back, inset);
      this.bar.classList.toggle('upright', h > w * 1.3);
      this.bar.style.fontSize = `${clamp(Math.min(w, h) * 0.46, 20, 46)}px`;
      this.bar.inert = this.openSlot !== null;
      this.paintSwatch(this.bar, this.parent);
    }

    const slot = this.activeSlot;
    const arrived = this.isPage && slot !== null ? ramp(0.45, 1, progress) : 0;
    this.chip.hidden = !arrived;
    if (arrived) {
      const rect = chipRect(slot, size, inset);
      const away = (rect[2] - rect[0]) * (1 - arrived) * (isLeft(slot) ? -1 : 1);
      setRect(this.chip, [rect[0] + away, rect[1], rect[2] + away, rect[3]]);
      setInset(this.chip, slot, inset);
      this.chip.style.fontSize = `${(wide ? clamp(size.h * 0.1, 56, 96) : 60) * 0.4}px`;
      this.paintSwatch(this.chip, this);
    }

    const scale = this.isHome ? 1 : wide ? 0.82 : 0.74;
    this.plate.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${scale})`;
    const visible = (1 - ramp(0.35, 0.9, progress)) * (this.parent ? ramp(0.2, 0.8, revealed) : 1);
    this.plate.style.opacity = visible;
    this.plate.style.visibility = visible > 0.02 ? 'visible' : 'hidden';

    const first = this.isHome ? -0.5 : 0.5;
    const on = new Set(this.tiles
      .filter((tile) => this.placeOf(tile) > first && this.placeOf(tile) < 3.5)
      .map((tile) => tile.index % this.ringSize));
    [...this.pips.children].forEach((pip, i) => pip.classList.toggle('on', on.has(i)));
  }

  /** Four little squares in the colours of the layer that Back leads to. */
  paintSwatch(button, layer) {
    [0, 1, 3, 2].forEach((slot, i) => {
      button.firstChild.children[i].style.background = layer.tileAt(slot)?.colour.css ?? '#555';
    });
  }

  destroy() {
    this.discardOpen();
    this.hide();
    this.el.remove();
  }
}
