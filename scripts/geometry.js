/**
 * The shape of the quadrants. Pure maths, no DOM, so tests/geometry.test.mjs can check it.
 *
 * Corners ("slots") run clockwise: 0 top left, 1 top right, 2 bottom right, 3 bottom left.
 *
 * The four quadrants meet at a cross. A cross is [xTop, xBottom, yLeft, yRight]: where the
 * vertical seam sits in the top and bottom half, and where the horizontal seam sits in the
 * left and right half. Opening a quadrant, going back and the slim Back bar are all the same
 * thing: the cross moving.
 *
 * Rectangles are [left, top, right, bottom].
 */
export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
export const lerp = (from, to, t) => from + (to - from) * t;
export const mix = (from, to, t) => from.map((value, i) => lerp(value, to[i], t));
export const ease = (t) => t * t * (3 - 2 * t);
/** Eased 0 to 1 as `value` goes from `low` to `high`. */
export const ramp = (low, high, value) => ease(clamp((value - low) / (high - low), 0, 1));

export const isLeft = (slot) => slot === 0 || slot === 3;
export const isTop = (slot) => slot < 2;
export const isWide = ({ w, h }) => w > h * 1.1;

export const NO_INSET = { top: 0, right: 0, bottom: 0, left: 0 };

export function slotRect(slot, [xTop, xBottom, yLeft, yRight], { w, h }) {
  switch (slot & 3) {
    case 0: return [0, 0, xTop, yLeft];
    case 1: return [xTop, 0, w, yRight];
    case 2: return [xBottom, yRight, w, h];
    default: return [0, yLeft, xBottom, h];
  }
}

/** Where the cross goes when this slot fills the screen: the opposite corner. */
export const farCorner = (slot, { w, h }) => [isLeft(slot) ? w : 0, isTop(slot) ? h : 0];

export const centreCross = ({ w, h }) => [w / 2, w / 2, h / 2, h / 2];

/**
 * The cross at rest. Home (back === null) is four equal quarters. Inside a section the cross
 * shifts so Back is a slim bar and the other three quadrants have exactly equal areas:
 * with a bar `p` thick, that happens when its other side is 0.5 / (1.5 - p) of the screen.
 */
export function restCross(back, size, inset = NO_INSET) {
  if (back === null) return centreCross(size);
  const { w, h } = size;
  const left = isLeft(back);
  const top = isTop(back);

  if (isWide(size)) {
    const bar = clamp(h * 0.1, 68, 110) + (top ? inset.top : inset.bottom);
    const along = (0.5 / (1.5 - bar / h)) * w;
    const x = left ? along : w - along;
    const y = top ? bar : h - bar;
    return left ? [x, x, y, h / 2] : [x, x, h / 2, y];
  }
  const bar = clamp(w * 0.17, 60, 120) + (left ? inset.left : inset.right);
  const along = (0.5 / (1.5 - bar / w)) * h;
  const y = top ? along : h - along;
  const x = left ? bar : w - bar;
  return top ? [x, w / 2, y, y] : [w / 2, x, y, y];
}

/** The point of the cross that the nameplate sits on: the middle of the long seam. */
export function restPoint(back, size, inset = NO_INSET) {
  const cross = restCross(back, size, inset);
  if (back === null) return { x: size.w / 2, y: size.h / 2 };
  return isWide(size)
    ? { x: cross[0], y: isLeft(back) ? cross[3] : cross[2] }
    : { x: isTop(back) ? cross[1] : cross[0], y: cross[2] };
}

/** The cross when its point has been moved to `point`. At a corner, one quadrant fills the screen. */
export function movedCross(point, back, size, inset = NO_INSET) {
  const rest = restPoint(back, size, inset);
  const cross = restCross(back, size, inset);
  const toX = point.x >= rest.x ? size.w : 0;
  const toY = point.y >= rest.y ? size.h : 0;
  const tx = (point.x - rest.x) / (toX - rest.x);
  const ty = (point.y - rest.y) / (toY - rest.y);
  return [lerp(cross[0], toX, tx), lerp(cross[1], toX, tx), lerp(cross[2], toY, ty), lerp(cross[3], toY, ty)];
}

/** How far open `slot` is, 0 to 1, when the cross point is at `point`. */
export function openness(slot, point, back, size, inset = NO_INSET) {
  const rest = restPoint(back, size, inset);
  const [x, y] = farCorner(slot, size);
  return clamp(Math.min((point.x - rest.x) / (x - rest.x), (point.y - rest.y) / (y - rest.y)), 0, 1);
}

/* ---- The ring ----
 *
 * Tiles sit on a ring and turn clockwise as `turn` grows. A tile's place is how many slots it
 * is past the start: the Back bar inside a section, or the top left corner at home.
 *   home:    places 0..3 show; -1..0 waits under place 0, and 3..4 is being covered at place 3
 *   section: places 1..3 show; place 0 is hidden behind Back
 */
export const tilesNeeded = (home) => (home ? 5 : 4);

export function place(index, turn, count, home) {
  const start = home ? -1 : 0;
  const wrapped = (((3 - index + turn - start) % count) + count) % count;
  return wrapped + start;
}

const STAGGER = 0.34;
const leading = (t) => ease(clamp(t / (1 - STAGGER), 0, 1));
const trailing = (t) => ease(clamp((t - STAGGER) / (1 - STAGGER), 0, 1));

/** For a tile leaving slot n, how far each edge [left, top, right, bottom] has moved. */
const EDGES = [
  (lead, trail, even) => [trail, even, lead, even],
  (lead, trail, even) => [even, trail, even, lead],
  (lead, trail, even) => [lead, even, trail, even],
  (lead, trail, even) => [even, lead, even, trail],
];

/** A tile between two slots: its front edge goes first and its back edge catches up. */
export function travel(at, back, cross, size) {
  const home = back === null;
  if (home && (at < 0 || at > 3)) {
    const slot = at < 0 ? 0 : 3;
    return { from: slot, to: slot, t: 0, rect: slotRect(slot, cross, size) };
  }
  const step = Math.floor(at);
  const t = at - step;
  const from = ((back ?? 0) + step) & 3;
  const to = (from + 1) & 3;
  const a = slotRect(from, cross, size);
  if (t === 0) return { from, to, t, rect: a };
  const b = slotRect(to, cross, size);
  const moved = EDGES[from](leading(t), trailing(t), ease(t));
  return { from, to, t, rect: a.map((value, i) => lerp(value, b[i], moved[i])) };
}

const showing = (at, home) => (home ? at > -1 && at < 4 : at > 0 && at < 4);

/**
 * Everything to paint for a ring, bottom first, as { index, at, rect, under }.
 *
 * While the ring turns, each tile first paints the whole slot it is leaving (`under`), so there
 * is never a gap before the next tile arrives.
 */
export function paintOrder(count, turn, back, cross, size) {
  const home = back === null;
  const tiles = [];
  for (let index = 0; index < count; index++) {
    const at = place(index, turn, count, home);
    if (showing(at, home)) tiles.push({ index, at, under: false, ...travel(at, back, cross, size) });
  }
  const under = tiles
    .filter(({ at, t }) => t > 0 && at > 0 && !(at > 3 && home) && (home || at >= 1))
    .map(({ index, at, from }) => ({ index, at, under: true, from, to: from, t: 0, rect: slotRect(from, cross, size) }));
  const waiting = (at) => (at < 0 ? -Infinity : -at);
  tiles.sort((a, b) => waiting(a.at) - waiting(b.at));
  return [...under, ...tiles];
}
